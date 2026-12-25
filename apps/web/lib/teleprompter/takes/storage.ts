import 'server-only';

import { AwsClient } from 'aws4fetch';
import { env } from '@/lib/env-server';
import { TeleprompterTakeError } from './errors';
import { takeStorageOrigin } from './storage-origin';

/**
 * Private object storage for teleprompter takes: one Cloudflare R2 bucket per
 * environment, reached over its S3 API with a key limited to that bucket.
 * Nothing here is public. The browser only ever gets short-lived links to one
 * upload part or one video, signed after an owner check.
 */
const REQUEST_TIMEOUT_MS = 20_000;
const REQUEST_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 50;
const DELETE_CONCURRENCY = 10;
/** R2 allows 10,000 parts and returns at most 1,000 per page. */
const PART_LIST_MAX_PAGES = 10;

interface TakeStorageSettings {
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** Any other failure from storage. Carries no URL, key or credential. */
export class TakeStorageError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number,
    readonly code: string
  ) {
    super(`take storage ${operation} failed: ${status} ${code}`);
    this.name = 'TakeStorageError';
  }
}

function readSettings(): TakeStorageSettings | null {
  const endpoint = takeStorageOrigin(env.TELEPROMPTER_R2_ENDPOINT);
  const bucket = env.TELEPROMPTER_R2_BUCKET?.trim();
  const accessKeyId = env.TELEPROMPTER_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.TELEPROMPTER_R2_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

export function isTakeStorageConfigured(): boolean {
  return readSettings() !== null;
}

/** Throws before anything is reserved or signed when takes have no bucket. */
export function requireTakeStorage(): TakeStorageSettings {
  const settings = readSettings();
  if (!settings) {
    throw new TeleprompterTakeError('take-storage-not-configured', 503);
  }
  return settings;
}

function openStorage() {
  const { endpoint, bucket, accessKeyId, secretAccessKey } =
    requireTakeStorage();
  return {
    client: new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: 's3',
      region: 'auto',
    }),
    url(key: string, query: Record<string, string> = {}): string {
      const url = new URL(`${endpoint}/${bucket}${key ? `/${key}` : ''}`);
      for (const [name, value] of Object.entries(query)) {
        url.searchParams.set(name, value);
      }
      return url.toString();
    },
  };
}

const XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXml(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,
    (_, hex?: string, decimal?: string, name?: string) =>
      name
        ? (XML_ENTITIES[name.toLowerCase()] ?? '')
        : String.fromCodePoint(hex ? Number.parseInt(hex, 16) : Number(decimal))
  );
}

function encodeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function xmlElement(tag: string, inner: string): string {
  return `<${tag}>${inner}</${tag}>`;
}

/** Raw inner text of every `<tag>`. S3 answers are flat, so this is enough. */
function xmlBlocks(xml: string, tag: string): string[] {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g');
  return [...xml.matchAll(pattern)].map(match => match[1] ?? '');
}

function xmlText(xml: string, tag: string): string | undefined {
  const [value] = xmlBlocks(xml, tag);
  return value === undefined ? undefined : decodeXml(value).trim();
}

function xmlInteger(xml: string, tag: string): number | null {
  const text = xmlText(xml, tag);
  return text && /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Runs one request. Anything but a success throws with the storage code.
 *
 * The signed request is sent as a URL and a string body, never as a Request.
 * Next's fetch rebuilds a Request around a stream, which drops the length, and
 * storage refuses a write without one (411).
 */
async function request(
  operation: string,
  method: string,
  target: {
    readonly key: string;
    readonly query?: Record<string, string>;
    readonly headers?: Record<string, string>;
    readonly body?: string;
  }
): Promise<Response> {
  const storage = openStorage();
  const url = storage.url(target.key, target.query);
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  for (let attempt = 0; ; attempt += 1) {
    const signed = await storage.client.sign(url, {
      method,
      headers: target.headers,
      body: target.body,
    });
    const response = await fetch(signed.url, {
      method,
      headers: signed.headers,
      body: target.body,
      cache: 'no-store',
      signal,
    });
    if (response.ok) return response;
    const code = xmlText(await response.text(), 'Code') ?? 'unknown';
    const retryable = response.status >= 500 || response.status === 429;
    if (!retryable || attempt >= REQUEST_RETRIES) {
      throw new TakeStorageError(operation, response.status, code);
    }
    const delay = Math.random() * RETRY_BASE_DELAY_MS * 2 ** attempt;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

/**
 * Gone means storage named the missing upload or object. A missing bucket is
 * also a 404, and must stay an error.
 */
function isGone(
  error: unknown,
  code: 'NoSuchUpload' | 'NoSuchKey'
): error is TakeStorageError {
  return error instanceof TakeStorageError && error.code === code;
}

export async function createTakeUpload(
  key: string,
  contentType: string
): Promise<string> {
  const response = await request('create-upload', 'POST', {
    key,
    query: { uploads: '' },
    headers: { 'Content-Type': contentType },
  });
  const uploadId = xmlText(await response.text(), 'UploadId');
  if (!uploadId) {
    throw new TakeStorageError('create-upload', response.status, 'no-id');
  }
  return uploadId;
}

async function signLink(
  method: 'GET' | 'PUT',
  key: string,
  query: Record<string, string>,
  expiresInSeconds: number
): Promise<string> {
  const storage = openStorage();
  const signed = await storage.client.sign(
    storage.url(key, { ...query, 'X-Amz-Expires': String(expiresInSeconds) }),
    { method, aws: { signQuery: true } }
  );
  return signed.url;
}

/** One link per part, numbered from 1. Each can write only its own part. */
export async function signTakePartUploads(input: {
  readonly key: string;
  readonly uploadId: string;
  readonly partCount: number;
  readonly expiresInSeconds: number;
}): Promise<string[]> {
  return Promise.all(
    Array.from({ length: input.partCount }, (_, index) =>
      signLink(
        'PUT',
        input.key,
        { partNumber: String(index + 1), uploadId: input.uploadId },
        input.expiresInSeconds
      )
    )
  );
}

/** Call only after checking that the signed-in person owns the take. */
export async function signTakePlayback(
  key: string,
  expiresInSeconds: number
): Promise<string> {
  return signLink('GET', key, {}, expiresInSeconds);
}

export interface StoredTakePart {
  readonly partNumber: number;
  readonly etag: string;
  readonly size: number;
}

/** Every stored part, or null when the upload was completed or aborted. */
export async function listTakeUploadParts(
  key: string,
  uploadId: string
): Promise<StoredTakePart[] | null> {
  const parts: StoredTakePart[] = [];
  let marker: string | undefined;
  for (let page = 0; page < PART_LIST_MAX_PAGES; page += 1) {
    let xml: string;
    try {
      const response = await request('list-parts', 'GET', {
        key,
        query: {
          uploadId,
          ...(marker ? { 'part-number-marker': marker } : {}),
        },
      });
      xml = await response.text();
    } catch (error) {
      if (isGone(error, 'NoSuchUpload')) return null;
      throw error;
    }
    for (const part of xmlBlocks(xml, 'Part')) {
      const partNumber = xmlInteger(part, 'PartNumber');
      const etag = xmlText(part, 'ETag');
      const size = xmlInteger(part, 'Size');
      if (partNumber === null || !etag || size === null) {
        throw new TakeStorageError('list-parts', 200, 'unreadable-part');
      }
      parts.push({ partNumber, etag, size });
    }
    const truncated = xmlText(xml, 'IsTruncated');
    if (truncated === 'false') return parts;
    const next = xmlText(xml, 'NextPartNumberMarker');
    if (truncated !== 'true' || !next || next === marker) break;
    marker = next;
  }
  // A partial list would undercount the upload, so it is never returned.
  throw new TakeStorageError('list-parts', 200, 'incomplete-list');
}

/**
 * Joins exactly the given parts. Returns false when the upload no longer
 * exists. A part replaced since it was listed has a new ETag, so storage
 * refuses the whole request.
 */
export async function completeTakeUpload(
  key: string,
  uploadId: string,
  parts: readonly StoredTakePart[]
): Promise<boolean> {
  const listed = [...parts]
    .sort((a, b) => a.partNumber - b.partNumber)
    .map(part =>
      xmlElement(
        'Part',
        xmlElement('PartNumber', String(part.partNumber)) +
          xmlElement('ETag', encodeXml(part.etag))
      )
    );
  const body = xmlElement('CompleteMultipartUpload', listed.join(''));
  try {
    const response = await request('complete-upload', 'POST', {
      key,
      query: { uploadId },
      headers: { 'Content-Type': 'application/xml' },
      body,
    });
    // S3 can answer 200 and then report the failure in the body.
    const xml = await response.text();
    const code = xmlBlocks(xml, 'Error').length > 0 && xmlText(xml, 'Code');
    if (code) {
      throw new TakeStorageError('complete-upload', response.status, code);
    }
    return true;
  } catch (error) {
    if (isGone(error, 'NoSuchUpload')) return false;
    throw error;
  }
}

/** Discards the upload and its parts. Already finished counts as success. */
export async function abortTakeUpload(
  key: string,
  uploadId: string
): Promise<void> {
  try {
    await request('abort-upload', 'DELETE', { key, query: { uploadId } });
  } catch (error) {
    if (!isGone(error, 'NoSuchUpload')) throw error;
  }
}

export async function putTakeRecord(key: string, json: string): Promise<void> {
  await request('put-record', 'PUT', {
    key,
    headers: { 'Content-Type': 'application/json' },
    body: json,
  });
}

/** Null only when storage says the record does not exist. */
export async function readTakeRecord(key: string): Promise<string | null> {
  try {
    return await (await request('read-record', 'GET', { key })).text();
  } catch (error) {
    if (isGone(error, 'NoSuchKey')) return null;
    throw error;
  }
}

/**
 * The stored size of exactly this key. Null only when storage says it does
 * not exist; `size` is null when storage gives no usable length.
 */
export async function readTakeStoredSize(
  key: string
): Promise<{ size: number | null } | null> {
  let response: Response;
  try {
    response = await request('read-size', 'HEAD', { key });
  } catch (error) {
    // A HEAD answer has no body, so there is no storage code to read.
    if (error instanceof TakeStorageError && error.status === 404) return null;
    throw error;
  }
  const length = response.headers.get('content-length') ?? '';
  return { size: /^\d+$/.test(length) ? Number(length) : null };
}

async function deleteTakeObject(key: string): Promise<void> {
  try {
    await request('delete', 'DELETE', { key });
  } catch (error) {
    if (!isGone(error, 'NoSuchKey')) throw error;
  }
}

/** Keys that are already gone count as deleted. Any other failure throws. */
export async function deleteTakeObjects(
  keys: readonly string[]
): Promise<void> {
  for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
    await Promise.all(
      keys.slice(i, i + DELETE_CONCURRENCY).map(deleteTakeObject)
    );
  }
}

export interface StoredTakeObject {
  readonly key: string;
  readonly size: number;
  readonly uploadedAt: Date;
}

export async function listTakeObjects(input: {
  readonly prefix: string;
  readonly cursor?: string;
  readonly limit?: number;
}): Promise<{ objects: StoredTakeObject[]; cursor?: string }> {
  const response = await request('list', 'GET', {
    key: '',
    query: {
      'list-type': '2',
      prefix: input.prefix,
      'max-keys': String(input.limit ?? 1000),
      ...(input.cursor ? { 'continuation-token': input.cursor } : {}),
    },
  });
  const xml = await response.text();
  const objects = xmlBlocks(xml, 'Contents').map(entry => {
    const key = xmlText(entry, 'Key');
    const size = xmlInteger(entry, 'Size');
    const uploadedAt = new Date(xmlText(entry, 'LastModified') ?? '');
    if (!key || size === null || Number.isNaN(uploadedAt.getTime())) {
      throw new TakeStorageError('list', response.status, 'unreadable-entry');
    }
    return { key, size, uploadedAt };
  });
  const cursor =
    xmlText(xml, 'IsTruncated') === 'true'
      ? xmlText(xml, 'NextContinuationToken')
      : undefined;
  return { objects, ...(cursor ? { cursor } : {}) };
}
