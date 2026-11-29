/**
 * Claims registry check (ASR-027) over production visible text. Detectors
 * find claim-shaped copy; each hit must belong to a registered claim whose
 * proof holds against production pages or the codebase checkout.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from './checks-chrome.mjs';
import { findAll, visibleText } from './html.mjs';

const CONTEXT = 48;

/** Claim-shaped hits in one page's visible text. */
export function detectClaims(text, registry) {
  const hits = [];
  for (const detector of registry.detectors) {
    const re = new RegExp(
      detector.pattern,
      detector.flags.includes('g') ? detector.flags : `${detector.flags}g`
    );
    for (const m of text.matchAll(re)) {
      const start = Math.max(0, m.index - CONTEXT);
      const end = Math.min(text.length, m.index + m[0].length + CONTEXT);
      hits.push({
        detector: detector.id,
        match: m[0],
        number: Number((/\d+/.exec(m[0]) ?? [])[0] ?? Number.NaN),
        after: text.slice(m.index + m[0].length, m.index + m[0].length + 24),
        context: text.slice(start, end).trim(),
      });
    }
  }
  return hits;
}

/**
 * The registered claim a hit belongs to, or null. A claim's `match` is read
 * against the hit and the words right after it ("47 services recognized").
 */
export function claimFor(hit, registry) {
  const span = `${hit.match}${hit.after ?? ''}`;
  return (
    registry.claims.find(
      claim =>
        claim.detector === hit.detector &&
        new RegExp(claim.match, 'i').test(span)
    ) ?? null
  );
}

/** Distinct streaming services a release page links. */
export function releaseServiceCount(page) {
  const keys = new Set();
  for (const el of findAll(
    page.doc.body,
    e => 'data-dsp-provider' in e.attrs || 'data-dsp-icon' in e.attrs
  ))
    keys.add(el.attrs['data-dsp-provider'] || el.attrs['data-dsp-icon']);
  return keys.size;
}

/** Run one proof. Returns { ok, detail }. */
export function runProof(proofStep, hit, ctx) {
  const pageText = path => {
    const page = ctx.pages.find(
      p => p.path === path && p.doc && p.status === 200
    );
    return page ? { page, text: visibleText(page.doc.body) } : null;
  };
  switch (proofStep.kind) {
    case 'codebase-contains':
    case 'codebase-matches': {
      const file = join(ctx.repoRoot, proofStep.file);
      if (!existsSync(file))
        return { ok: false, detail: `${proofStep.file} does not exist` };
      const source = readFileSync(file, 'utf8');
      const ok =
        proofStep.kind === 'codebase-contains'
          ? source.includes(proofStep.text)
          : new RegExp(proofStep.pattern, 's').test(source);
      return {
        ok,
        detail: ok
          ? `${proofStep.file} backs it`
          : `${proofStep.file} does not back it`,
      };
    }
    case 'page-mentions': {
      const read = pageText(proofStep.page);
      if (!read)
        return {
          ok: false,
          detail: `${proofStep.page} was not read, so the claim is unproven`,
        };
      const ok = new RegExp(proofStep.pattern, 'i').test(read.text);
      return {
        ok,
        detail: ok
          ? `${proofStep.page} states it`
          : `${proofStep.page} does not state it`,
      };
    }
    case 'release-lists-at-least': {
      const read = pageText(proofStep.page);
      if (!read)
        return {
          ok: false,
          detail: `${proofStep.page} was not read, so the claim is unproven`,
        };
      if (!Number.isFinite(hit.number))
        return { ok: false, detail: 'claim has no number to check' };
      const listed = releaseServiceCount(read.page);
      const ok = listed >= hit.number;
      return {
        ok,
        detail: `claims ${hit.number}; live ${proofStep.page} lists ${listed}`,
      };
    }
    case 'never':
      return { ok: false, detail: proofStep.why };
    default:
      return { ok: false, detail: `unknown proof kind ${proofStep.kind}` };
  }
}

export function checkClaims(ctx) {
  const rule = RULES.claims;
  const title = 'Every public claim is registered and proven';
  const findings = [];
  const registry = ctx.registry;
  let checked = 0;
  const proven = new Set();
  for (const page of ctx.pages.filter(
    p => p.kind === 'marketing' || p.kind === 'artist'
  )) {
    if (!page.doc || page.status !== 200) {
      findings.push({
        rule,
        url: page.url,
        message: `page could not be read (${page.error ?? `HTTP ${page.status}`})`,
      });
      continue;
    }
    checked++;
    const text = visibleText(page.doc.body);
    const reported = new Set();
    for (const hit of detectClaims(text, registry)) {
      const claim = claimFor(hit, registry);
      if (!claim) {
        const key = `unregistered:${hit.detector}:${hit.match.toLowerCase()}`;
        if (reported.has(key)) continue;
        reported.add(key);
        findings.push({
          rule,
          url: page.url,
          claim: null,
          message: `unregistered ${hit.detector} claim "${hit.match}" in "…${hit.context}…"`,
        });
        continue;
      }
      const results = claim.proof.map(step => runProof(step, hit, ctx));
      const failed = results.filter(r => !r.ok);
      const key = `${claim.id}:${hit.match.toLowerCase()}`;
      if (!failed.length) {
        proven.add(claim.id);
        continue;
      }
      if (reported.has(key)) continue;
      reported.add(key);
      findings.push({
        rule,
        url: page.url,
        claim: claim.id,
        message: `claim ${claim.id} "${hit.match}" is unproven: ${failed.map(r => r.detail).join('; ')} (in "…${hit.context}…")`,
      });
    }
  }
  return { rule, title, findings, checked, proven: [...proven] };
}
