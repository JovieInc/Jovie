import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  applicableStates,
  storyExercisesState,
} from '../component-certificate-states.mjs';

describe('component-certificate-states (JOV-14425)', () => {
  it('state stories match args and data-state, not comments alone', () => {
    assert.equal(
      storyExercisesState(
        'export const Default = { args: { isLoading: true } };',
        'loading'
      ),
      true
    );
    assert.equal(
      storyExercisesState(
        'export const Default = { render: () => <X data-state="offline" /> };',
        'offline'
      ),
      true
    );
    assert.equal(
      storyExercisesState('// loading skeleton only', 'loading'),
      false
    );
  });

  it('applicableStates avoids import-path and onSubmit false positives', () => {
    const form = `
      import { roleQualification } from '@/lib/waitlist/role-qualification';
      export function Form({ onSubmit }: { onSubmit: () => void }) {
        return <form onSubmit={onSubmit}><ul className="list-decimal">{items.map(x => x)}</ul></form>;
      }`;
    const app = applicableStates(form);
    assert.equal(app.offline, false);
    assert.equal(app['permission-denied'], false);
    assert.equal(app.empty, false);
    const offlineUi = applicableStates(`
      export function Net({ isOffline }: { isOffline?: boolean }) {
        if (isOffline) return <p>offline</p>;
        return <p>ok</p>;
      }`);
    assert.equal(offlineUi.offline, true);
  });
});
