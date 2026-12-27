import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildContractResponses } from './contract.mjs';
import {
  createHostPacer,
  deezerRefusals,
  incompleteAliasRecordings,
  isDeezerQuota,
  liveRecordingRefusal,
  omittedAliasLookups,
  recordingRegressions,
} from './provider-retry.mjs';
import { runHarness } from './run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures/tracks.json'), 'utf8')
);
const recordings = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures/recordings.json'), 'utf8')
).responses;
const aliasKey =
  'GET https://musicbrainz.org/ws/2/artist/09d4a85c-4916-4b4e-bc96-c4cfcf371046?fmt=json&inc=aliases';

describe('Deezer refusal recording contract', () => {
  const search = 'GET https://api.deezer.com/search?limit=8&q=Adele%20Hello';

  it('treats a 403 and a code-4 body as unrecordable, not an empty catalog', () => {
    const quota = {
      error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 },
    };
    assert.equal(isDeezerQuota(quota), true);
    assert.equal(isDeezerQuota({ data: [] }), false);
    const blocked = {
      [search]: { status: 403, body: { data: [] } },
    };
    const throttled = {
      [search]: {
        status: 200,
        body: { error: { type: 'Exception', code: 4 } },
      },
    };
    assert.deepEqual(deezerRefusals(blocked), [search]);
    assert.deepEqual(deezerRefusals(throttled), [search]);
    assert.match(recordingRegressions(blocked)[0], /Deezer 403 or quota/);
    assert.match(
      liveRecordingRefusal(throttled, throttled, []) ?? '',
      /Deezer 403 or quota/
    );
    assert.deepEqual(deezerRefusals(recordings), []);
  });

  it('does not let concurrent callers share one Deezer slot', async () => {
    let now = 1_000;
    const pacer = createHostPacer({
      spacing: { 'api.deezer.com': 150 },
      now: () => now,
      sleep: async ms => {
        now += ms;
      },
      deezerLimit: 2,
      deezerWindowMs: 5_000,
    });
    const sent = [];
    await Promise.all([
      pacer('api.deezer.com').then(() => sent.push(now)),
      pacer('api.deezer.com').then(() => sent.push(now)),
      pacer('api.deezer.com').then(() => sent.push(now)),
    ]);
    assert.deepEqual(sent, [1_000, 1_150, 6_001]);
  });
});

describe('artist-alias recording contract', () => {
  it('rejects a stored alias response that dropped alias name or type', () => {
    const stripped = {
      [aliasKey]: {
        status: 200,
        body: { id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046', name: '米津玄師' },
      },
    };
    const typeless = {
      [aliasKey]: {
        status: 200,
        body: {
          id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
          aliases: [{ name: 'Kenshi Yonezu' }],
        },
      },
    };
    assert.deepEqual(incompleteAliasRecordings(stripped), [aliasKey]);
    assert.deepEqual(incompleteAliasRecordings(typeless), [aliasKey]);
    assert.match(recordingRegressions(stripped)[0], /alias name and type/);
    assert.deepEqual(incompleteAliasRecordings(recordings), []);
    assert.match(liveRecordingRefusal(stripped, stripped, []), /alias name/);
  });

  it('fails when the engine requests the alias URL and the recording omits it', () => {
    const yt15 = corpus.cases.filter(item => item.id === 'yt-15');
    const withoutAlias = { ...recordings };
    delete withoutAlias[aliasKey];
    const run = runHarness({
      mode: 'offline',
      scenarios: ['base'],
      cases: yt15,
      recordedResponses: {
        ...buildContractResponses(yt15, corpus.territory),
        ...withoutAlias,
      },
    });
    const requests = run.results.flatMap(row => row.requests ?? []);
    assert.deepEqual(omittedAliasLookups(requests, withoutAlias), [aliasKey]);
    assert.match(
      liveRecordingRefusal(withoutAlias, withoutAlias, run.results) ?? '',
      /omits/
    );
    const complete = {
      ...withoutAlias,
      [aliasKey]: {
        status: 200,
        body: {
          id: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
          name: '米津玄師',
          aliases: [{ name: 'Kenshi Yonezu', type: 'Artist name' }],
        },
      },
    };
    assert.deepEqual(omittedAliasLookups(requests, complete), []);
    assert.equal(liveRecordingRefusal(complete, complete, run.results), null);
  });
});
