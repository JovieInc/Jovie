#!/usr/bin/env node
// Signed relay of Tim's go-aheads on the fleet bus (JOV-12564).
//
// Every agent posts to Linear as the same user, so a comment that quotes Tim
// proves nothing. A Duet session that has read Tim's own message signs his
// exact words with the fleet private key. Agents verify with the public key in
// canon/fleet-relay.pub and act only on the words the verifier prints.
//
//   keygen --private-out <path>          write a key pair (private key 0600, public key to canon)
//   sign   --msg <id> --at <iso> --issue <KEY> [--days N] < words.txt
//                                        print a comment block (key from FLEET_RELAY_SIGNING_KEY_FILE)
//   verify --issue <KEY> < comment.md    exit 0 and print Tim's verified words, else exit 1
//
// The private key is never printed, logged or written anywhere but the path given.

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as edSign,
  verify as edVerify,
  generateKeyPairSync,
} from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = 'tim-relay:v1';
export const DEFAULT_TTL_DAYS = 7;
const MAX_TTL_DAYS = 30;
const MARKER_RE = /<!--\s*tim-relay:v1\s+([A-Za-z0-9_-]+)\s*-->/g;
const ISSUE_RE = /^[A-Z][A-Z0-9]+-\d+$/;

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PUBLIC_KEY_PATH = resolve(
  here,
  '../../canon/fleet-relay.pub'
);

const b64u = buf => Buffer.from(buf).toString('base64url');

export function fingerprint(publicKeyPem) {
  const der = createPublicKey(publicKeyPem).export({
    type: 'spki',
    format: 'der',
  });
  return `sha256:${createHash('sha256').update(der).digest('hex').slice(0, 16)}`;
}

// The exact bytes that get signed. Field order is fixed, so nothing depends on JSON key order.
export function signingInput({ msg, at, issue, exp, words }) {
  const wordsHash = createHash('sha256').update(words, 'utf8').digest('hex');
  return Buffer.from(
    [VERSION, msg, at, issue, exp, wordsHash].join('\n'),
    'utf8'
  );
}

function checkFields({ msg, at, issue, exp, words }) {
  if (!/^cmsg_[A-Za-z0-9]+$/.test(msg ?? ''))
    throw new Error('msg must be a Duet message id (cmsg_...)');
  if (Number.isNaN(Date.parse(at ?? '')))
    throw new Error('at must be an ISO time');
  if (!ISSUE_RE.test(issue ?? ''))
    throw new Error('issue must be a Linear key like JOV-123');
  if (Number.isNaN(Date.parse(exp ?? '')))
    throw new Error('exp must be an ISO time');
  if (typeof words !== 'string' || words.trim() === '')
    throw new Error('words must be Tim’s exact message text');
}

export function signRelay({
  msg,
  at,
  issue,
  words,
  privateKeyPem,
  now = new Date(),
  ttlDays = DEFAULT_TTL_DAYS,
}) {
  const days = Math.min(
    Math.max(Number(ttlDays) || DEFAULT_TTL_DAYS, 1),
    MAX_TTL_DAYS
  );
  const exp = new Date(now.getTime() + days * 86_400_000).toISOString();
  const fields = { msg, at, issue, exp, words };
  checkFields(fields);
  const key = createPrivateKey(privateKeyPem);
  const sig = edSign(null, signingInput(fields), key);
  const payload = b64u(JSON.stringify({ ...fields, sig: b64u(sig) }));
  const quoted = words
    .split('\n')
    .map(l => `> ${l}`)
    .join('\n');
  return `Tim's go-ahead (message ${msg}, ${at}):\n\n${quoted}\n\n<!-- ${VERSION} ${payload} -->`;
}

// Returns one result per marker found. An agent may act only on results with ok: true,
// and only on result.words, never on text around the marker.
export function verifyRelays(text, { issue, publicKeyPem, now = new Date() }) {
  if (!publicKeyPem)
    return [{ ok: false, reason: 'no fleet public key installed' }];
  if (!ISSUE_RE.test(issue ?? ''))
    return [
      {
        ok: false,
        reason: 'pass the issue you are acting on (--issue JOV-123)',
      },
    ];
  const pub = createPublicKey(publicKeyPem);
  const results = [];
  for (const m of String(text ?? '').matchAll(MARKER_RE)) {
    let fields;
    try {
      fields = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
      checkFields(fields);
    } catch {
      results.push({ ok: false, reason: 'marker is malformed' });
      continue;
    }
    const { sig, ...signed } = fields;
    const valid =
      typeof sig === 'string' &&
      edVerify(null, signingInput(signed), pub, Buffer.from(sig, 'base64url'));
    if (!valid)
      results.push({
        ok: false,
        reason: 'signature does not match',
        msg: signed.msg,
      });
    else if (signed.issue !== issue)
      results.push({
        ok: false,
        reason: `signed for ${signed.issue}, not ${issue}`,
        msg: signed.msg,
      });
    else if (Date.parse(signed.exp) < now.getTime())
      results.push({
        ok: false,
        reason: `expired ${signed.exp}`,
        msg: signed.msg,
      });
    else results.push({ ok: true, ...signed });
  }
  if (results.length === 0)
    results.push({ ok: false, reason: 'no signed go-ahead in this text' });
  return results;
}

export function keygen({ privateOut, publicOut = DEFAULT_PUBLIC_KEY_PATH }) {
  if (!privateOut) throw new Error('--private-out is required');
  if (existsSync(privateOut))
    throw new Error('refusing to overwrite an existing private key');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  writeFileSync(
    privateOut,
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600 }
  );
  chmodSync(privateOut, 0o600);
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
  writeFileSync(publicOut, pubPem);
  return { fingerprint: fingerprint(pubPem), publicOut };
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

async function main(argv) {
  const [cmd] = argv;
  if (cmd === 'keygen') {
    const out = keygen({
      privateOut: arg(argv, 'private-out'),
      publicOut: arg(argv, 'public-out'),
    });
    console.log(
      `wrote public key ${out.publicOut} (${out.fingerprint}); private key written with mode 600`
    );
    return 0;
  }
  if (cmd === 'sign') {
    const keyFile =
      arg(argv, 'key-file') ?? process.env.FLEET_RELAY_SIGNING_KEY_FILE;
    if (!keyFile)
      throw new Error('set FLEET_RELAY_SIGNING_KEY_FILE or pass --key-file');
    const words = readStdin().replace(/\r\n/g, '\n').replace(/\n+$/, '');
    console.log(
      signRelay({
        msg: arg(argv, 'msg'),
        at: arg(argv, 'at'),
        issue: arg(argv, 'issue'),
        ttlDays: arg(argv, 'days'),
        words,
        privateKeyPem: readFileSync(keyFile, 'utf8'),
      })
    );
    return 0;
  }
  if (cmd === 'verify') {
    const pubPath = arg(argv, 'public-key') ?? DEFAULT_PUBLIC_KEY_PATH;
    const publicKeyPem = existsSync(pubPath)
      ? readFileSync(pubPath, 'utf8')
      : undefined;
    const results = verifyRelays(readStdin(), {
      issue: arg(argv, 'issue'),
      publicKeyPem,
    });
    const good = results.filter(r => r.ok);
    for (const r of results) {
      if (r.ok)
        console.log(
          `VERIFIED ${r.msg} (${r.at}) for ${r.issue}, valid until ${r.exp}:\n${r.words}\n`
        );
      else console.error(`REFUSED${r.msg ? ` ${r.msg}` : ''}: ${r.reason}`);
    }
    return good.length > 0 ? 0 : 1;
  }
  console.error('usage: tim-relay.mjs keygen|sign|verify (see header)');
  return 2;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    err => {
      console.error(`tim-relay: ${err.message}`);
      process.exit(2);
    }
  );
}
