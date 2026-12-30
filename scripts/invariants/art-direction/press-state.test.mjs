import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkPress,
  pressScale,
  rawClickables,
  scanPress,
} from './press-state.mjs';

const FILE = 'apps/web/components/Example.tsx';

describe('press state', () => {
  it('flags every press scale, a token included', () => {
    const bad = [
      "<div className='active:scale-95' />",
      "<div className='hover:bg-x active:scale-[0.97]' />",
      '<m.div whileTap={{ scale: 0.9 }} />',
      '<m.div whileTap={{ scale: PRESS }} />',
      "<div className='active:scale-[var(--scale-press)]' />",
    ].join('\n');
    assert.equal(pressScale(bad, FILE).length, 5);
    assert.deepEqual(
      pressScale(
        "<div className='press scale-95 data-[state=open]:scale-100' />",
        FILE
      ),
      []
    );
  });

  it('flags a scale inside a pressed css rule, nested or not', () => {
    const red = [
      '.chip:active { transform: scale(0.9); }',
      '.chip:active { scale: var(--scale-press); }',
      '@utility press { &:active:not(:disabled) { filter: none; scale: 0.98; } }',
    ];
    for (const css of red) {
      assert.equal(pressScale(css, 'apps/web/app/x.css').length, 1, css);
    }
    assert.deepEqual(
      pressScale(
        '.chip { transform: scale(0.9); &:not(:active) { transition-property: scale; } }\n.chip:active { scale: none; filter: brightness(0.9); }',
        'apps/web/app/x.css'
      ),
      []
    );
  });

  it('flags a raw button or role=button that skips press', () => {
    const source = [
      "export const A = () => <button type='button'>a</button>;",
      "export const B = () => <div role='button'>b</div>;",
      "export const C = () => <button className='press px-2'>c</button>;",
      'export const D = () => <PlainButton>d</PlainButton>;',
    ].join('\n');
    assert.deepEqual(rawClickables(source, FILE), [
      `raw-clickable:${FILE}#1`,
      `raw-clickable:${FILE}#2`,
    ]);
  });

  it('matches the shrink-only baseline', () => {
    assert.deepEqual(checkPress().failures, []);
  });

  it('deliberate red: a new escape fails against the baseline', () => {
    const live = scanPress();
    const result = checkPress(undefined, live.slice(1));
    assert.ok(
      result.failures.some(failure => failure.includes('baseline is missing')),
      'an id missing from the baseline must fail'
    );
    const extra = checkPress(undefined, [...live, 'raw-clickable:gone.tsx#1']);
    assert.ok(
      extra.failures.some(failure => failure.includes('can only shrink')),
      'a stale baseline id must fail until deleted'
    );
  });
});
