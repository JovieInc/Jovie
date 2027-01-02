import { gradeReleaseRange } from './release-range-risk.mjs';

const SHA = /^[0-9a-f]{40}$/;
const FILE_LIST_CEILING = 3000;
const PAGE_SIZE = 100;
const FILE_STATUSES = new Set([
  'added',
  'removed',
  'modified',
  'changed',
  'renamed',
  'copied',
]);
const SENSITIVE_PATHS = [
  /^(\.github|\.capy|\.cursor|ops|scripts|infra|supabase)\//i,
  /^(?:\.claude|\.agents|canon|docs\/agents)\//i,
  /^apps\/web\/(scripts|data\/marketing\/factory|eslint-rules|lib\/(a11y-gates|ovie|chat))\//i,
  /^apps\/web\/(?:constants\/platforms\.cjs|data\/marketingShowcaseSpecCopy\.ts|components\/molecules\/drawer\/entityRailConfig\.ts|lib\/images\/config\.ts)$/i,
  /^docs\/ACCESSIBILITY\.md$/i,
  /baseline|ratchet|allowlist|exemption|waiver|budget|registry|manifest|snapshot/i,
  /\.(?:json|jsonl|ndjson|csv|tsv|ya?ml|toml|txt|gen\.[^/]+)$/i,
  /(^|\/)\.[^/]+$/,
  /(^|\/)\.storybook\//i,
  /(^|\/)(?:\.(?:eslint|prettier|stylelint|babel)rc(?:\.[^/]+)?|\.(?:eslint|prettier|stylelint)ignore)$/i,
  /(^|\/)(?:(?:tsconfig|jsconfig|biome|turbo|jest|vitest|playwright)\.[^/]+|[^/]*\.config\.[^/]+|(?:makefile|cmakelists\.txt|pytest\.ini|pyproject\.toml|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc))$/i,
  /(^|\/)(?:CODEOWNERS|(?:AGENTS|CLAUDE|DESIGN)\.md)$/i,
  /^apps\/(console|desktop|eve-pilot|extension|ios|macos|ovie)\//i,
  /^apps\/web\/app\/(?!(?:\(home\)|\(marketing\)|brand|demo|ui)\/|globals\.css$)/i,
  /^apps\/web\/components\/(account|app|dashboard|jovie|features\/(admin|chat|dashboard|library-share|profile|settings|waitlist))\//i,
  /^apps\/web\/(middleware|proxy|instrumentation|next\.config|vercel\.json)\b/i,
  /auth|sign[-_]?in|sign[-_]?up|claim|session|passkey|onboard|credential|keychain/i,
  /payment|billing|checkout|entitlement|pricing|stripe|purchase|monetiz/i,
  /audience|customer|notification|messag|inbox|retention|privacy|export|migration|schema|database|drizzle/i,
  /(^|[\/._-])(db|fan|account|contact|subscriber|member|webhook|token)s?([\/._-]|$)/i,
  /security|headers|middleware|proxy|(^|[\/._-])env(?:ironment)?([\/._-]|$)|\.sql$/i,
  /(^|\/)(package\.json|vercel\.json|next\.config\.[^/]+|wrangler\.(toml|jsonc?))$/i,
  /merge[-_]?queue|cross[-_]?family|release[-_]?controller|lane[-_]?admission|review[-_]?gate/i,
];
const TEST_FILE =
  /\.(test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$|_test\.go$|Tests?\.swift$/i;
const TEST_TREE = /(^|\/)(?:__tests__|tests?|e2e)\//i;
const TEST_SUPPORT =
  /(^|\/)(?:__fixtures__|__mocks__|fixtures|mocks|test[-_](?:utils|helpers|support|harness|setup))\/|(?:^|[\/._-])(?:fixtures?|mocks?|helpers?|setup|(?:test|spec)[._-](?:utils|support|harness|setup))\.[^/.]+$/i;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|swift|sh|rb|java|kts?)$/i;
const ACCEPTANCE_CODE_NAME =
  /(?:^|[\/._-])(?:contracts?|polic(?:y|ies)|rules?|guards?|gates?|ledgers?|census|catalogs?|quarantines?|invariants?|thresholds?|coverage|audits?|certified|approvals?|receipts?)(?=[\/._-]|$)/i;
const EVERYDAY_ASSET = /\.(?:md|css|avif|gif|ico|jpe?g|png|svg|webp)$/i;
const SCREEN_PATH =
  /^(?:apps\/web\/(?:components|app\/(?:\(home\)|\(marketing\)|brand|demo|ui))|packages\/ui)\/.+\.tsx$/i;
const SCREEN_SENSITIVE_NAME =
  /\b(?:accounts?|alerts?|clerk|turnstile|captcha|cookies?|consent|tracking|pixels?|analytics|upgrades?|plans?|offers?|prices?|subscribe|subscriptions?|referrals?|claims?|uploads?|downloads?|permissions?|access|flags?|admins?|operators?|settings?|providers?|pay|payouts?|tips?|donate|donations?|refunds?|invoices?|fees?|user button|connectors?|feedback|survey|library asset share)\b/;
const PROFILE_WRITE_NAME =
  /\b(?:add|create|creation|edit|editing|editor|new|save|update|delete|remove)\b/;
const SENSITIVE_SCREEN_LINE =
  /\b(?:fetch(?:ed|es|ing)?|requests?|axios|xml http request|ajax|quer(?:y|ies)|mutations?|actions?|server|auth(?:entication|orization)?|sign (?:in|up|out)|sign(?:in|up|out)|log (?:in|out)|login|logout|sessions?|clerk|payments?|billing|checkout|stripe|plans?|pricing|subscribe|subscriptions?|entitlements?|cookies?|storage|indexed db|indexeddb|env|environment variables?|tracking|track(?:ed|ing)?|analytics|pixels?|gtag|posthog|mixpanel|telemetry|beacon|pay|payouts?|prices?|amounts?|currency|donate|donations?|refunds?|invoices?|fees?)\b/;
const SENSITIVE_SCREEN_IMPORT =
  /(?:['"`]|\/)(?:lib|actions?|hooks|api)(?=\/|['"`])/i;
const PATCH_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;
const TEST_CONTROL =
  /\b(?:skip|skipIf|runIf|only|todo|fixme|fails|x(?:it|describe|test)|retry|retries)\b(?:['"]\s*\]|['"]?(?:\s*[:.=(]|\s*$))/i;
const TEST_IMPORT =
  /^[ \t]*import[ \t]+(?:(?:type[ \t]+)?(?:[\w$]+[ \t]*,[ \t]*)?(?:\{[\w$,\s]*\}|\*[ \t]+as[ \t]+[\w$]+|[\w$]+)\s+from\s+)?(?:'[^'\r\n]+'|"[^"\r\n]+")[ \t]*;?[ \t]*$/gm;

const CAPY_ADVISORY_RE = /Advisory review by ([^,\r\n]+), a Capy agent/gi;
const REVIEWER_IDENTITY_RE =
  /^[ \t]*Reviewer-(model|provider|family):[ \t]*([^\r\n]*)$/gim;
const CAPY_UNAVAILABLE_SUFFIX_RE =
  /\bmodel,[ \t]*exact[ \t]+ID[ \t]+unavailable\b/gi;
const CAPY_SKILL_PACK_RE =
  /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;
const ATTESTATION_RE =
  /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;
const UNVERIFIABLE_CAPY_MODEL = 'unverifiable-model';

function capyProviderModel(provider, knownFamilies) {
  const normalized = String(provider ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (normalized === 'grok') return 'xai/grok';
  const family =
    normalized === 'z.ai'
      ? 'zai'
      : normalized === 'moonshot'
        ? 'moonshotai'
        : normalized;
  return knownFamilies.has(family)
    ? `vercel-ai-gateway/${family}`
    : UNVERIFIABLE_CAPY_MODEL;
}

export function readCapyModelDeclarations(text, knownFamilies) {
  const models = [];
  for (const [, model] of text.matchAll(CAPY_ADVISORY_RE)) {
    models.push(model.trim() || UNVERIFIABLE_CAPY_MODEL);
  }
  const prose = text.replace(REVIEWER_IDENTITY_RE, (_, field, identity) => {
    const [suffix] = identity.matchAll(CAPY_UNAVAILABLE_SUFFIX_RE);
    models.push(
      suffix
        ? capyProviderModel(identity.slice(0, suffix.index), knownFamilies)
        : field.toLowerCase() === 'model'
          ? identity.trim() || UNVERIFIABLE_CAPY_MODEL
          : capyProviderModel(identity, knownFamilies)
    );
    return '';
  });
  for (const match of prose.matchAll(CAPY_UNAVAILABLE_SUFFIX_RE)) {
    const prefix = prose.slice(Math.max(0, match.index - 80), match.index);
    const provider = prefix
      .split(/[\r\n"“(]/)
      .at(-1)
      ?.trim()
      .replace(
        /^(?:(?:reviewed|generated|run) (?:by|with|using)|the review for this head records) (?:an? )?/i,
        ''
      );
    models.push(capyProviderModel(provider, knownFamilies));
  }
  for (const { pattern, key } of [
    { pattern: CAPY_SKILL_PACK_RE, key: 'reviewer' },
    { pattern: ATTESTATION_RE, key: 'reviewerModel' },
  ]) {
    for (const [, receipt] of text.matchAll(pattern)) {
      try {
        const model = JSON.parse(receipt)?.[key];
        if (typeof model === 'string' && model.trim())
          models.push(model.trim());
        else if (model != null) models.push(UNVERIFIABLE_CAPY_MODEL);
      } catch {
        models.push(UNVERIFIABLE_CAPY_MODEL);
      }
    }
  }
  return models;
}

function isRepoPath(path) {
  return (
    typeof path === 'string' &&
    !/[\x00-\x1f\x7f\\]/u.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
  );
}

function usableCount(count) {
  return Number.isSafeInteger(count) && count > 0 && count < FILE_LIST_CEILING;
}

function isTestSupport(path) {
  return (
    TEST_SUPPORT.test(path) || (TEST_TREE.test(path) && !TEST_FILE.test(path))
  );
}

function isAcceptanceCode(path) {
  return (
    CODE_FILE.test(path) &&
    !TEST_FILE.test(path) &&
    ACCEPTANCE_CODE_NAME.test(
      path
        .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    )
  );
}

function words(value) {
  return value
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/gi, ' ')
    .toLowerCase();
}

function isEverydayScreenPath(path) {
  if (!SCREEN_PATH.test(path)) return false;
  const name = words(path);
  return (
    !SCREEN_SENSITIVE_NAME.test(name) &&
    !(/\bprofiles?\b/.test(name) && PROFILE_WRITE_NAME.test(name))
  );
}

function parseCompletePatch({ patch, additions, deletions }) {
  if (
    typeof patch !== 'string' ||
    !patch ||
    !Number.isSafeInteger(additions) ||
    !Number.isSafeInteger(deletions) ||
    additions < 0 ||
    deletions < 0 ||
    additions + deletions === 0
  ) {
    return null;
  }

  let added = 0;
  let removed = 0;
  let oldRemaining = 0;
  let newRemaining = 0;
  const hunks = [];
  let hunk;
  let afterContent = false;
  for (const line of patch.replace(/\r?\n$/, '').split(/\r?\n/)) {
    const header = PATCH_HEADER.exec(line);
    if (header) {
      if (oldRemaining || newRemaining) return null;
      oldRemaining = Number(header[2] ?? 1);
      newRemaining = Number(header[4] ?? 1);
      if (
        !Number.isSafeInteger(oldRemaining) ||
        !Number.isSafeInteger(newRemaining) ||
        (!oldRemaining && !newRemaining)
      ) {
        return null;
      }
      hunk = [];
      hunks.push(hunk);
      afterContent = false;
      continue;
    }
    if (line === '\\ No newline at end of file' && afterContent) {
      afterContent = false;
      continue;
    }

    const marker = line[0];
    if (!hunk || ![' ', '+', '-'].includes(marker)) return null;
    const content = line.slice(1);
    if (marker !== '+') oldRemaining -= 1;
    if (marker !== '-') newRemaining -= 1;
    if (oldRemaining < 0 || newRemaining < 0) return null;
    hunk.push({ marker, content });
    if (marker === '+') added += 1;
    if (marker === '-') removed += 1;
    afterContent = true;
  }
  return oldRemaining === 0 &&
    newRemaining === 0 &&
    added === additions &&
    removed === deletions
    ? hunks
    : null;
}

function hasEverydayScreenPatch(file) {
  return parseCompletePatch(file)?.every(hunk =>
    hunk.every(
      ({ marker, content }) =>
        !SENSITIVE_SCREEN_IMPORT.test(content) &&
        (marker === ' ' || !SENSITIVE_SCREEN_LINE.test(words(content)))
    )
  );
}

function hasEverydayTestPatch(file, path) {
  const hunks = parseCompletePatch(file);
  if (!hunks) return false;
  if (file.status === 'added' && file.deletions !== 0) return false;
  return hunks.every(hunk => {
    if (
      hunk.some(
        ({ marker, content }) => marker === '+' && TEST_CONTROL.test(content)
      )
    )
      return false;
    const before = hunk.filter(({ marker }) => marker !== '+');
    const source = before.map(({ content }) => content).join('\n');
    const imports = [...source.matchAll(TEST_IMPORT)];
    let offset = 0;
    return before.every(({ marker, content }) => {
      const start = offset;
      offset += content.length + 1;
      return (
        marker !== '-' ||
        !content.trim() ||
        imports.some(
          match =>
            match.index <= start &&
            start + content.length <= match.index + match[0].length
        ) ||
        (/\.go$/i.test(path) &&
          /^[ \t]*import[ \t]+(?:[\w.]+[ \t]+)?"[^"]+"[ \t]*$/.test(content)) ||
        (/\.py$/i.test(path) &&
          /^[ \t]*(?:from [\w.]+ )?import [\w.,* ]+$/.test(content)) ||
        (/\.swift$/i.test(path) &&
          /^[ \t]*(?:@testable )?import [\w.]+[ \t]*$/.test(content))
      );
    });
  });
}

export function classifyCrossFamilyChanges(changedFiles, expectedHead) {
  const { baseSha, headSha, count, files } = changedFiles ?? {};
  if (
    !SHA.test(baseSha ?? '') ||
    !SHA.test(headSha ?? '') ||
    headSha !== expectedHead ||
    !usableCount(count) ||
    !Array.isArray(files) ||
    files.length !== count
  ) {
    return { sensitive: true, reason: 'changed-files-incomplete' };
  }

  const destinations = new Set();
  const paths = new Set();
  for (const row of files) {
    const {
      filename,
      status,
      previous_filename: previous,
      additions,
      deletions,
    } = row ?? {};
    if (
      !isRepoPath(filename) ||
      destinations.has(filename) ||
      !FILE_STATUSES.has(status) ||
      ((status === 'renamed' || status === 'copied' || previous != null) &&
        (!isRepoPath(previous) || previous === filename))
    ) {
      return { sensitive: true, reason: 'changed-files-unreadable' };
    }
    const testPath = TEST_FILE.test(filename)
      ? filename
      : previous && TEST_FILE.test(previous)
        ? previous
        : '';
    if (
      testPath &&
      (status === 'removed' ||
        status === 'renamed' ||
        !Number.isSafeInteger(additions) ||
        !Number.isSafeInteger(deletions) ||
        additions < 0 ||
        deletions < 0 ||
        deletions > additions)
    ) {
      return { sensitive: true, reason: 'test-coverage-risk', path: testPath };
    }
    destinations.add(filename);
    paths.add(filename);
    if (previous) paths.add(previous);
  }

  for (const path of paths) {
    if (
      isTestSupport(path) ||
      isAcceptanceCode(path) ||
      SENSITIVE_PATHS.some(pattern => pattern.test(path))
    ) {
      return { sensitive: true, reason: 'sensitive-path', path };
    }
  }
  const risk = gradeReleaseRange({
    baseDeployedSha: baseSha,
    candidateSha: headSha,
    paths: [...paths],
  });
  const held = risk.paths.find(
    path => path.level === 'high' || !['safe', 'public-ui'].includes(path.class)
  );
  if (held) return { sensitive: true, reason: held.class, path: held.path };
  if (risk.unknown) return { sensitive: true, reason: 'unknown-risk' };
  for (const file of files) {
    for (const path of [file.filename, file.previous_filename]) {
      if (!path || EVERYDAY_ASSET.test(path)) continue;
      if (TEST_FILE.test(path)) {
        if (!hasEverydayTestPatch(file, path)) {
          return { sensitive: true, reason: 'test-coverage-risk', path };
        }
        continue;
      }
      if (!isEverydayScreenPath(path)) {
        return { sensitive: true, reason: 'outside-everyday-allowlist', path };
      }
      if (!hasEverydayScreenPatch(file)) {
        return { sensitive: true, reason: 'screen-patch-unverified', path };
      }
    }
  }
  return { sensitive: false, reason: 'everyday', path: files[0].filename };
}

export function hasCompleteEverydayReviewEvidence(input, head) {
  return (
    Array.isArray(input.reviewThreads) &&
    input.reviewThreads.length < 100 &&
    Array.isArray(input.inlineComments) &&
    input.inlineComments.every(
      comment =>
        typeof comment?.body === 'string' &&
        typeof comment?.user?.login === 'string' &&
        comment.user.login.trim()
    ) &&
    !classifyCrossFamilyChanges(input.changedFiles, head).sensitive
  );
}

export function readNamedCapyReviewBodies(body, inline, head, isCapy) {
  if (!Array.isArray(inline)) return null;
  const bodies = [body];
  for (const comment of inline) {
    const login = comment?.user?.login;
    if (typeof login !== 'string' || !login.trim()) return null;
    if (!isCapy(login)) continue;
    const commit = String(comment.original_commit_id ?? '').toLowerCase();
    if (!SHA.test(commit)) return null;
    if (commit !== head) continue;
    if (typeof comment.body !== 'string') return null;
    bodies.push(comment.body);
  }
  return bodies;
}

export async function readEverydayReviewEvidence(pullPath, head, readJson) {
  try {
    const changedFiles = await readCrossFamilyChangedFiles(
      pullPath,
      head,
      readJson
    );
    if (classifyCrossFamilyChanges(changedFiles, head).sensitive) return null;
    const inlineComments = await readCrossFamilyInlineComments(
      pullPath,
      readJson
    );
    return { changedFiles, inlineComments };
  } catch {
    return null;
  }
}

export async function readCrossFamilyChangedFiles(pullPath, headSha, readJson) {
  const before = await readJson(pullPath);
  const count = before?.changed_files;
  const baseSha = before?.base?.sha;
  if (
    before?.head?.sha !== headSha ||
    !SHA.test(baseSha ?? '') ||
    !usableCount(count)
  ) {
    return null;
  }
  const files = [];
  for (let page = 1; page <= Math.ceil(count / PAGE_SIZE); page += 1) {
    const rows = await readJson(
      `${pullPath}/files?per_page=${PAGE_SIZE}&page=${page}`
    );
    if (
      !Array.isArray(rows) ||
      rows.length !== Math.min(PAGE_SIZE, count - files.length)
    ) {
      return null;
    }
    files.push(...rows);
  }
  const after = await readJson(pullPath);
  if (
    after?.head?.sha !== headSha ||
    after?.base?.sha !== baseSha ||
    after?.base?.ref !== before.base.ref ||
    after?.changed_files !== count
  ) {
    return null;
  }
  return { baseSha, headSha, count, files };
}

export async function readCrossFamilyInlineComments(pullPath, readJson) {
  const comments = [];
  for (let page = 1; page <= 30; page += 1) {
    const rows = await readJson(
      `${pullPath}/comments?per_page=${PAGE_SIZE}&page=${page}`
    );
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) return null;
    comments.push(...rows);
    if (rows.length < PAGE_SIZE) return comments;
  }
  return null;
}
