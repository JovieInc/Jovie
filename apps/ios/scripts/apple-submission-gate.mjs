#!/usr/bin/env node
// Apple submission gate: block any iOS upload that Apple's delivery checks or
// App Review would flag. Two modes share one policy
// (apps/ios/app-store/apple-submission-policy.json):
//
//   source   Runs on every iOS change (Linux is fine). Checks that every iOS
//            build job targets the policy's Xcode runner, that each
//            required-reason API the code calls is declared in the privacy
//            manifest, and that each permission-gated API has its usage text.
//   archive  Runs in the TestFlight lane after the archive and before upload.
//            Reads the built app's Info.plist and refuses an SDK or Xcode
//            older than the policy, a missing privacy manifest, or missing
//            usage text in the shipped binary.
//
// The SDK floor is the highest requirement in apps/ios/config/app-store-min-sdk.json
// (JOV-13089, Apple-sourced rows): announced counts, not just in effect.
//
// Ratchet: apps/ios/app-store/apple-submission-baseline.json lists violation
// ids that predate a policy change. Listed ids warn; anything new fails. The
// baseline is empty today, and a new finding from Apple lands as a policy
// entry plus one paydown change that clears it.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePlist } from './validate-distribution-capabilities.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);

export const POLICY_PATH = 'apps/ios/app-store/apple-submission-policy.json';
export const BASELINE_PATH =
  'apps/ios/app-store/apple-submission-baseline.json';

/** Highest SDK major Apple has announced, whether or not it is in effect yet.
 * Apple warns (ITMS-90725) on every upload from the day it announces one. */
export function announcedSdkMajor(table) {
  const majors = (table?.rows ?? [])
    .map(row => Number(row.minSdkMajor))
    .filter(Number.isFinite);
  if (!majors.length)
    throw new Error('SDK requirement table has no rows with minSdkMajor.');
  return Math.max(...majors);
}

export function loadPolicy(root = repoRoot) {
  const policy = JSON.parse(readFileSync(path.join(root, POLICY_PATH), 'utf8'));
  const table = JSON.parse(
    readFileSync(path.join(root, policy.sdkRequirementTable), 'utf8')
  );
  const major = announcedSdkMajor(table);
  return { ...policy, minimumSdkMajor: major, minimumXcodeMajor: major };
}

export function loadBaseline(root = repoRoot) {
  const file = path.join(root, BASELINE_PATH);
  if (!existsSync(file)) return new Set();
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  return new Set(parsed.violations ?? []);
}

function violation(id, message) {
  return { id, message };
}

/** Major version from an SDK name like "iphoneos26.5" or a version "27.0". */
export function sdkMajor(value) {
  const match = String(value ?? '').match(/(\d+)(?:\.\d+)*\s*$/);
  return match ? Number(match[1]) : null;
}

/** DTXcode is "2650" for Xcode 26.5 and "2700" for Xcode 27.0. */
export function xcodeMajor(dtXcode) {
  const digits = String(dtXcode ?? '').trim();
  if (!/^\d{3,4}$/.test(digits)) return null;
  return Number(digits.slice(0, digits.length - 2));
}

/** Every runs-on label in an iOS workflow must be the policy's Xcode image
 * or the self-hosted Mac lane. Ubuntu jobs (routing, recording) are fine. */
export function checkWorkflowRunners(policy, readFile) {
  const out = [];
  const expected = `xcode-${policy.minimumXcodeMajor}`;
  if (policy.hostedRunnerLabel !== expected) {
    out.push(
      violation(
        `policy-runner:${policy.hostedRunnerLabel}`,
        `Apple has announced the iOS ${policy.minimumSdkMajor} SDK, but iOS builds still target ${policy.hostedRunnerLabel}. Move hostedRunnerLabel and the iOS workflows to ${expected}.`
      )
    );
  }
  for (const workflow of policy.iosWorkflows) {
    const text = readFile(workflow);
    if (text == null) {
      out.push(
        violation(
          `workflow-missing:${workflow}`,
          `${workflow} is listed in the policy but does not exist.`
        )
      );
      continue;
    }
    for (const [lineIndex, line] of text.split('\n').entries()) {
      const match = line.match(/^\s*runs-on:\s*(.+)$/);
      if (!match) continue;
      const labels = [
        ...match[1].matchAll(/['"]?([A-Za-z0-9][A-Za-z0-9._-]*)['"]?/g),
      ].map(m => m[1]);
      const macLabels = labels.filter(label => /^(macos|xcode)-/.test(label));
      for (const label of macLabels) {
        if (label !== policy.hostedRunnerLabel) {
          out.push(
            violation(
              `runner:${workflow}:${label}`,
              `${workflow}:${lineIndex + 1} builds on ${label}; iOS builds must run on ${policy.hostedRunnerLabel} (Xcode ${policy.minimumXcodeMajor}, iOS ${policy.minimumSdkMajor} SDK).`
            )
          );
        }
      }
    }
  }
  return out;
}

function listSwiftFiles(root, relative) {
  const absolute = path.join(root, relative);
  if (!existsSync(absolute)) return [];
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.swift')) files.push(full);
    }
  };
  walk(absolute);
  return files;
}

/** Strip line and block comments so a mention in a comment is not a call. */
export function stripSwiftComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

export function declaredReasonCategories(manifest) {
  return new Set(
    (manifest.NSPrivacyAccessedAPITypes ?? [])
      .filter(entry => (entry.NSPrivacyAccessedAPITypeReasons ?? []).length > 0)
      .map(entry => entry.NSPrivacyAccessedAPIType)
  );
}

export function checkRequiredReasons(policy, { sources, manifest }) {
  const out = [];
  const declared = declaredReasonCategories(manifest);
  for (const [category, patterns] of Object.entries(
    policy.requiredReasonApis
  )) {
    const regexes = patterns.map(pattern => new RegExp(pattern));
    const hit = sources.find(({ text }) =>
      regexes.some(regex => regex.test(text))
    );
    if (hit && !declared.has(category)) {
      out.push(
        violation(
          `privacy-reason:${category}`,
          `${hit.file} calls a ${category} API, but PrivacyInfo.xcprivacy declares no reason for it (Apple ITMS-91053).`
        )
      );
    }
  }
  return out;
}

export function checkUsageDescriptions(policy, { sources, infoPlist }) {
  const out = [];
  for (const rule of policy.usageDescriptions) {
    const regex = new RegExp(rule.api);
    const hit = sources.find(({ text }) => regex.test(text));
    if (!hit) continue;
    const present = rule.keys.some(
      key =>
        typeof infoPlist[key] === 'string' && infoPlist[key].trim().length >= 12
    );
    if (!present) {
      out.push(
        violation(
          `usage-description:${rule.keys[0]}`,
          `${hit.file} uses a permission-gated API, but Info.plist has no ${rule.keys.join(' or ')} text (Apple ITMS-90683, guideline 5.1.1).`
        )
      );
    }
  }
  return out;
}

export function checkArchive(policy, { info, hasPrivacyManifest }) {
  const out = [];
  const sdk = sdkMajor(info.DTSDKName ?? info.DTPlatformVersion);
  if (sdk == null || sdk < policy.minimumSdkMajor) {
    out.push(
      violation(
        'archive-sdk',
        `The archive was built with ${info.DTSDKName ?? 'an unknown SDK'}; Apple wants the iOS ${policy.minimumSdkMajor} SDK (ITMS-90725). Build on ${policy.hostedRunnerLabel}.`
      )
    );
  }
  const xcode = xcodeMajor(info.DTXcode);
  if (xcode == null || xcode < policy.minimumXcodeMajor) {
    out.push(
      violation(
        'archive-xcode',
        `The archive was built with Xcode build ${info.DTXcode ?? 'unknown'}; Apple wants Xcode ${policy.minimumXcodeMajor} or later.`
      )
    );
  }
  if (!hasPrivacyManifest) {
    out.push(
      violation(
        'archive-privacy-manifest',
        'The app bundle has no PrivacyInfo.xcprivacy (Apple ITMS-91053/91061).'
      )
    );
  }
  return out;
}

export function partition(violations, baseline) {
  return {
    blocking: violations.filter(v => !baseline.has(v.id)),
    baselined: violations.filter(v => baseline.has(v.id)),
  };
}

function readRepoFile(root) {
  return relative => {
    const file = path.join(root, relative);
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  };
}

export function runSource(root = repoRoot) {
  const policy = loadPolicy(root);
  const read = readRepoFile(root);
  const sources = readSources(policy, root);
  const manifest = parsePlist(
    read(policy.privacyManifest) ?? '<plist><dict></dict></plist>'
  );
  const infoPlist = parsePlist(
    read(policy.infoPlist) ?? '<plist><dict></dict></plist>'
  );
  return [
    ...checkWorkflowRunners(policy, read),
    ...checkRequiredReasons(policy, { sources, manifest }),
    ...checkUsageDescriptions(policy, { sources, infoPlist }),
  ];
}

export function runArchive(
  appPath,
  root = repoRoot,
  readInfo = readBinaryPlist
) {
  const policy = loadPolicy(root);
  const info = readInfo(path.join(appPath, 'Info.plist'));
  const hasPrivacyManifest = existsSync(
    path.join(appPath, 'PrivacyInfo.xcprivacy')
  );
  return [
    ...checkArchive(policy, { info, hasPrivacyManifest }),
    ...checkUsageDescriptions(policy, {
      sources: readSources(policy, root),
      infoPlist: info,
    }),
  ];
}

function readSources(policy, root) {
  return policy.sourceRoots
    .flatMap(relative => listSwiftFiles(root, relative))
    .map(file => ({
      file: path.relative(root, file),
      text: stripSwiftComments(readFileSync(file, 'utf8')),
    }));
}

/** Built Info.plist files are binary; plutil (macOS) converts them. */
function readBinaryPlist(file) {
  return JSON.parse(
    execFileSync('plutil', ['-convert', 'json', '-o', '-', file], {
      encoding: 'utf8',
    })
  );
}

function report(mode, violations, baseline) {
  const { blocking, baselined } = partition(violations, baseline);
  for (const v of baselined)
    console.log(
      `::warning::Apple submission gate (${mode}, baselined ${v.id}): ${v.message}`
    );
  for (const v of blocking)
    console.log(`::error::Apple submission gate (${mode}): ${v.message}`);
  if (blocking.length) {
    console.log(
      `Apple submission gate (${mode}) failed: ${blocking.length} issue(s) Apple would flag.`
    );
    return 1;
  }
  console.log(`Apple submission gate (${mode}) passed.`);
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [mode, ...rest] = process.argv.slice(2);
  const baseline = loadBaseline();
  if (mode === 'source') {
    process.exitCode = report('source', runSource(), baseline);
  } else if (mode === 'archive') {
    const appIndex = rest.indexOf('--app');
    const appPath = appIndex >= 0 ? rest[appIndex + 1] : undefined;
    if (!appPath || !existsSync(appPath)) {
      console.log(
        '::error::Apple submission gate (archive) needs --app <path to Jovie.app>.'
      );
      process.exitCode = 1;
    } else {
      process.exitCode = report('archive', runArchive(appPath), baseline);
    }
  } else {
    console.log(
      'Usage: apple-submission-gate.mjs source | archive --app <Jovie.app>'
    );
    process.exitCode = 2;
  }
}
