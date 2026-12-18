import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const { JSDOM } = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
)('jsdom');

export const ORIGIN = 'https://staging.jov.ie';
const PAGES = ['/tim', '/tim/sober'];
const MAX_HTML = 4 * 1024 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;
const PNG_HEADER = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');

export function imageUrls(html, page) {
  const { window } = new JSDOM(html);
  try {
    const urls = new Set();
    const expected = `${ORIGIN}${page}/opengraph-image`;
    for (const [attribute, tag] of [
      ['property', 'og:image'],
      ['name', 'twitter:image'],
    ]) {
      const values = suffix =>
        new Set(
          [
            ...window.document.querySelectorAll(
              `meta[${attribute}="${tag}${suffix}"]`
            ),
          ].map(meta => meta.getAttribute('content') ?? '')
        );
      const images = values('');
      const [url] = images;
      if (images.size !== 1 || !url)
        throw new Error(`${page}: expected one literal ${tag}`);
      const alts = values(':alt');
      if (alts.size !== 1 || ![...alts][0].trim())
        throw new Error(`${page}: missing or ambiguous ${tag}:alt`);
      if (
        url !== expected &&
        !(
          url.startsWith(expected) &&
          /^\?[a-f0-9]{16}$/.test(url.slice(expected.length))
        )
      )
        throw new Error(
          `${page}: ${tag} is not on the exact staging image route`
        );
      urls.add(url);
    }
    return [...urls];
  } finally {
    window.close();
  }
}

export function checkPng(body, page) {
  if (
    body.length < 45 ||
    !body.subarray(0, PNG_HEADER.length).equals(PNG_HEADER) ||
    !body.subarray(-PNG_END.length).equals(PNG_END)
  )
    throw new Error(`${page}: missing PNG signature, IHDR or IEND`);
  const width = body.readUInt32BE(16);
  const height = body.readUInt32BE(20);
  if (width !== 1200 || height !== 630)
    throw new Error(`${page}: expected 1200x630 PNG, got ${width}x${height}`);
}

export async function readResponse(
  url,
  label,
  expectedType,
  limit,
  transport = globalThis.fetch
) {
  const started = performance.now();
  try {
    const response = await transport(url, {
      redirect: 'manual',
      credentials: 'omit',
      headers: {
        'user-agent': 'facebookexternalhit/1.1',
        'cache-control': 'no-cache',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const ttfb = Math.round(performance.now() - started);
    const mime = response.headers
      .get('content-type')
      ?.split(';', 1)[0]
      .trim()
      .toLowerCase();
    if (response.status !== 200 || mime !== expectedType) {
      await response.body?.cancel();
      throw new Error(
        `${label}: expected HTTP 200 ${expectedType}, got HTTP ${response.status} ${mime ?? 'unknown'}`
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error(`${label}: missing response body`);
    const chunks = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error(`${label}: exceeded ${limit} bytes`);
      }
      chunks.push(value);
    }
    return { body: Buffer.concat(chunks, bytes), ttfb };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(`${label}:`))
      throw error;
    throw new Error(`${label}: request failed`);
  }
}

async function verifyBuild(sha, deploymentId, read) {
  const { body } = await read(
    `${ORIGIN}/api/health/build-info`,
    'build-info',
    'application/json',
    8192
  );
  let info;
  try {
    info = JSON.parse(body.toString());
  } catch {
    throw new Error('build-info: invalid JSON');
  }
  if (
    info?.commitSha !== sha ||
    info.deploymentId !== deploymentId ||
    info.environment !== 'preview'
  )
    throw new Error(
      'build-info: staging is not serving the exact expected preview'
    );
}

export async function checkUnfurls(sha, deploymentId, read = readResponse) {
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^dpl_[A-Za-z0-9]+$/.test(deploymentId))
    throw new Error('Invalid expected staging SHA or deployment ID');
  await verifyBuild(sha, deploymentId, read);
  const samples = [];
  const failures = [];
  for (const page of PAGES) {
    try {
      const { body: html } = await read(
        `${ORIGIN}${page}`,
        page,
        'text/html',
        MAX_HTML
      );
      for (const url of imageUrls(html.toString(), page)) {
        const { body, ttfb } = await read(
          url,
          `${page} image`,
          'image/png',
          MAX_IMAGE
        );
        checkPng(body, page);
        samples.push(
          `${page}: HTTP 200 image/png, 1200x630, ${body.length} bytes, ${ttfb}ms to headers`
        );
      }
    } catch (error) {
      failures.push(error.message);
    }
  }
  await verifyBuild(sha, deploymentId, read);
  if (failures.length) throw new Error(failures.join('; '));
  return samples;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const samples = await checkUnfurls(
      process.env.EXPECTED_COMMIT_SHA ?? '',
      process.env.EXPECTED_DEPLOYMENT_ID ?? ''
    );
    console.log(samples.join('\n'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
