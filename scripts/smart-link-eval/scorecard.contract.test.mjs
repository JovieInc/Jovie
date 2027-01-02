/**
 * Scorecard contract (JOV-17367): target-service labels, the published vendor
 * lists, and a render that never invents a vendor per-song result.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  musicfetchCoverage,
  parseChartmetricDocsUrl,
  parseChartmetricReference,
  parseMusicfetchServices,
  parseReviewedOn,
  publicServiceLabel,
  renderScorecard,
  serviceVerdict,
  tally,
} from './scorecard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

function track(overrides = {}) {
  return {
    id: 'dz-01',
    bucket: 'deezer',
    negative: false,
    input: 'https://www.deezer.com/track/1',
    expected: {
      identity: { isrc: 'USAAA0000001', artist: 'A', title: 'T' },
      providers: {
        deezer: {
          status: 'present',
          url: 'https://www.deezer.com/track/1',
        },
        spotify: {
          status: 'present',
          url: 'https://open.spotify.com/track/abc',
        },
      },
    },
    ...overrides,
  };
}

describe('service verdict', () => {
  it('counts a matching link as correct and a miss as abstained', () => {
    const testCase = track();
    assert.equal(
      serviceVerdict(
        testCase,
        {
          status: 'resolved',
          providers: [{ key: 'deezer', url: 'https://www.deezer.com/track/1' }],
        },
        'deezer'
      ),
      'correct'
    );
    assert.equal(
      serviceVerdict(testCase, { status: 'resolved', providers: [] }, 'deezer'),
      'abstained'
    );
    assert.equal(
      serviceVerdict(
        testCase,
        { status: 'upstream_failure', providers: [] },
        'deezer'
      ),
      'abstained'
    );
  });

  it('counts an unexpected id as wrong, including a hit plus an extra', () => {
    const testCase = track();
    assert.equal(
      serviceVerdict(
        testCase,
        {
          status: 'resolved',
          providers: [
            { key: 'deezer', url: 'https://www.deezer.com/track/1' },
            { key: 'deezer', url: 'https://www.deezer.com/track/2' },
          ],
        },
        'deezer'
      ),
      'wrong'
    );
  });

  it('does not treat an unscored present expectation as a match', () => {
    const testCase = track();
    assert.equal(
      serviceVerdict(
        testCase,
        {
          status: 'resolved',
          providers: [
            { key: 'spotify', url: 'https://open.spotify.com/track/abc' },
          ],
        },
        'spotify'
      ),
      'unsupported'
    );
    const counts = tally(
      [testCase],
      [{ scenario: 'base', caseId: 'dz-01' }],
      'spotify'
    );
    assert.equal(counts.unsupported, 1);
    assert.equal(counts.correct, 0);
  });

  it('scores a YouTube URL as identity and leaves a negative out of the target denominator', () => {
    const youtube = track({
      id: 'yt-01',
      bucket: 'youtube',
      input: 'https://www.youtube.com/watch?v=abc',
    });
    const negative = track({ id: 'ng-01', negative: 'fake_isrc' });
    assert.equal(
      serviceVerdict(youtube, { status: 'resolved', providers: [] }, 'deezer'),
      'abstained'
    );
    assert.equal(
      serviceVerdict(negative, { status: 'resolved', providers: [] }, 'deezer'),
      null
    );
    const counts = tally(
      [youtube, negative],
      [
        { scenario: 'base', caseId: 'yt-01' },
        { scenario: 'base', caseId: 'ng-01' },
      ],
      'deezer'
    );
    assert.equal(counts.n, 1);
    assert.equal(counts.abstained, 1);
  });
});

describe('published lists', () => {
  const permissions = fs.readFileSync(
    path.join(ROOT, 'apps/web/lib/music-resolver/parity/permissions.ts'),
    'utf8'
  );
  const chartmetric = fs.readFileSync(
    path.join(
      ROOT,
      'apps/web/lib/music-resolver/parity/chartmetric-endpoints.ts'
    ),
    'utf8'
  );

  it('reads the committed Musicfetch and Chartmetric lists', () => {
    const services = parseMusicfetchServices(permissions);
    assert.ok(services.includes('deezer'));
    assert.ok(services.includes('apple-music'));
    assert.equal(parseReviewedOn(permissions), '2026-10-08');
    assert.equal(
      parseChartmetricDocsUrl(permissions),
      'https://apidocs.chartmetric.com/llms.txt'
    );
    assert.deepEqual(parseChartmetricReference(chartmetric), {
      count: 157,
      version: '1.0.1575',
      retrievedOn: '2026-10-15',
    });
    assert.equal(musicfetchCoverage('deezer').mark, 'rights-blocked');
    assert.match(musicfetchCoverage('deezer').reason, /2026-10-27/);
    assert.match(
      musicfetchCoverage('deezer').reason,
      /developers\.deezer\.com\/termsofuse/
    );
    assert.equal(musicfetchCoverage('apple-music').mark, 'planned');
    assert.equal(musicfetchCoverage('spotify').mark, 'not possible');
    assert.equal(musicfetchCoverage('anghami').mark, 'not possible');
  });

  it('marks every published service and leaves vendor per-song results unknown', () => {
    const services = parseMusicfetchServices(permissions);
    const markdown = renderScorecard({
      cases: [track()],
      observations: [
        {
          scenario: 'base',
          caseId: 'dz-01',
          status: 'resolved',
          providers: [{ key: 'deezer', url: 'https://www.deezer.com/track/1' }],
        },
      ],
      musicfetchServices: services,
      musicfetchReviewedOn: parseReviewedOn(permissions),
      chartmetric: parseChartmetricReference(chartmetric),
    });
    for (const slug of services) {
      const label = publicServiceLabel(slug);
      if (label === slug) {
        assert.match(markdown, new RegExp(`\\| ${slug} \\|`));
      } else {
        assert.equal(label, 'redacted-slug');
        assert.doesNotMatch(markdown, new RegExp(`\\b${slug}\\b`, 'i'));
      }
    }
    assert.match(markdown, /\| redacted-slug \| not possible \|/);
    assert.doesNotMatch(markdown, /\bchartmetric\b/i);
    assert.match(markdown, /157 endpoints, OpenAPI 1\.0\.1575/);
    assert.match(markdown, /Per-song Musicfetch results are unknown/);
    assert.match(markdown, /Per-song results are unknown/);
    assert.match(markdown, /Coverage: not possible/);
    assert.doesNotMatch(markdown, /Musicfetch matched \d+/);
    assert.match(markdown, /## Known gaps/);
    assert.match(markdown, /am-10, am-14/);
    assert.match(markdown, /yt-20/);
    assert.match(markdown, /identity miss, not a pass/);
    assert.doesNotMatch(markdown, /not an identity miss/);
    assert.doesNotMatch(markdown, /not a missed link/);
    const corpus = JSON.parse(
      fs.readFileSync(path.join(HERE, 'fixtures/tracks.json'), 'utf8')
    );
    for (const id of ['am-10', 'am-14', 'yt-20']) {
      const row = corpus.cases.find(testCase => testCase.id === id);
      assert.ok(row, `${id} left the corpus`);
      assert.notEqual(row.negative, true);
    }
    assert.equal(
      markdown,
      renderScorecard({
        cases: [track()],
        observations: [
          {
            scenario: 'base',
            caseId: 'dz-01',
            status: 'resolved',
            providers: [
              { key: 'deezer', url: 'https://www.deezer.com/track/1' },
            ],
          },
        ],
        musicfetchServices: services,
        musicfetchReviewedOn: parseReviewedOn(permissions),
        chartmetric: parseChartmetricReference(chartmetric),
      })
    );
  });
});
