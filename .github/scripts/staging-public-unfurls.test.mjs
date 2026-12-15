import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkPng,
  checkUnfurls,
  imageUrls,
  ORIGIN,
  readResponse,
} from './staging-public-unfurls.mjs';

const SHA = 'a'.repeat(40);
const DEPLOYMENT_ID = 'dpl_Test';

function pageHtml(ogUrl, twitterUrl) {
  return `
    <meta content="${ogUrl}" property="og:image">
    <meta property="og:image:alt" content="Release artwork">
    <meta name="twitter:image" content="${twitterUrl}">
    <meta content="Release artwork" name="twitter:image:alt">
  `;
}

function pngHeader(width, height) {
  const body = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000000000000000000000000000000000000000049454e44ae426082',
    'hex'
  );
  body.writeUInt32BE(width, 16);
  body.writeUInt32BE(height, 20);
  return body;
}

test('reads exact build-info on both sides of the literal image reads', async () => {
  const requests = [];
  const read = async (url, label, mime) => {
    requests.push(url);
    let body;
    if (label === 'build-info')
      body = Buffer.from(
        JSON.stringify({
          commitSha: SHA,
          deploymentId: DEPLOYMENT_ID,
          environment: 'preview',
        })
      );
    else if (mime === 'text/html') {
      const imageUrl = `${url}/opengraph-image?21b1bb0026ce0020`;
      body = Buffer.from(pageHtml(imageUrl, imageUrl));
    } else body = pngHeader(1200, 630);
    return { body, ttfb: 20 };
  };
  assert.equal((await checkUnfurls(SHA, DEPLOYMENT_ID, read)).length, 2);
  assert.deepEqual(requests, [
    `${ORIGIN}/api/health/build-info`,
    `${ORIGIN}/tim`,
    `${ORIGIN}/tim/opengraph-image?21b1bb0026ce0020`,
    `${ORIGIN}/tim/sober`,
    `${ORIGIN}/tim/sober/opengraph-image?21b1bb0026ce0020`,
    `${ORIGIN}/api/health/build-info`,
  ]);
});

test('rejects relative, protected, look-alike and bypass URLs', () => {
  const goodUrl = `${ORIGIN}/tim/opengraph-image`;
  for (const img of [
    '/tim/opengraph-image',
    'https://jovie-unique.vercel.app/tim/opengraph-image',
    'https://staging.jov.ie.example.test/tim/opengraph-image',
    `${goodUrl}?x-vercel-protection-bypass=synthetic`,
  ]) {
    assert.throws(
      () => imageUrls(pageHtml(goodUrl, img), '/tim'),
      /exact staging image route/
    );
  }
});

test('uses an anonymous request and rejects 200 auth HTML or a redirect', async () => {
  async function request(status) {
    return readResponse(
      ORIGIN,
      'image',
      'image/png',
      1000,
      async (url, init) => {
        assert.equal(url, ORIGIN);
        assert.equal(init.redirect, 'manual');
        assert.equal(init.credentials, 'omit');
        assert.deepEqual(Object.keys(init.headers), [
          'user-agent',
          'cache-control',
        ]);
        return new Response('Login', {
          status,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            location: 'https://other.test',
          },
        });
      }
    );
  }
  await assert.rejects(request(200), /HTTP 200 text\/html/);
  await assert.rejects(request(302), /HTTP 302/);
});

test('rejects a fake PNG and wrong dimensions', () => {
  assert.throws(
    () => checkPng(Buffer.from('<html>Login</html>'), '/tim'),
    /PNG signature/
  );
  assert.throws(() => checkPng(pngHeader(1200, 629), '/tim'), /got 1200x629/);
});

test('rejects a different build', async () => {
  await assert.rejects(
    checkUnfurls(SHA, DEPLOYMENT_ID, async () => ({
      body: Buffer.from('{"commitSha":"different","environment":"preview"}'),
    })),
    /exact expected preview/
  );
});
