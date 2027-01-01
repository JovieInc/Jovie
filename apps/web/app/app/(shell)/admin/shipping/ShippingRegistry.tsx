'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ShippingField,
  ShippingRegistryView,
} from '@/lib/ovie/shipping-registry/fields';
import {
  startShippingRegistryClock,
  startShippingRegistryRefresh,
} from '@/lib/ovie/shipping-registry/refresh-schedule';

function ageLabel(sourceAt: string | null, nowMs: number): string {
  if (!sourceAt) return 'source time unknown';
  const age = Math.max(0, nowMs - Date.parse(sourceAt));
  if (!Number.isFinite(age)) return 'source time unknown';
  if (age < 60_000) return 'source just now';
  if (age < 3_600_000) return `source ${Math.floor(age / 60_000)}m ago`;
  return `source ${Math.floor(age / 3_600_000)}h ago`;
}

function FieldRow({
  field,
  nowMs,
}: Readonly<{ field: ShippingField; nowMs: number }>) {
  const shown = field.value ?? 'unknown';
  return (
    <div
      className='border-t border-subtle py-2'
      data-testid={`shipping-field-${field.id}`}
    >
      <div className='flex items-baseline justify-between gap-3'>
        <p className='text-xs text-secondary-token'>{field.label}</p>
        <p className='text-sm text-primary-token tabular-nums'>{shown}</p>
      </div>
      <p className='text-2xs text-tertiary-token'>
        {field.state}
        {field.window ? ` · ${field.window}` : ''}
        {` · ${ageLabel(field.sourceAt, nowMs)}`}
        {field.sourceAt ? ` · ${field.sourceAt}` : ''}
      </p>
      <p className='text-2xs text-tertiary-token'>{field.source}</p>
      {field.reason ? (
        <p className='text-2xs text-secondary-token'>{field.reason}</p>
      ) : null}
    </div>
  );
}

export function ShippingRegistry() {
  const [view, setView] = useState<ShippingRegistryView | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/hud/shipping-registry', {
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        throw new Error(`Shipping registry unavailable (${response.status})`);
      }
      const next = (await response.json()) as ShippingRegistryView;
      if (next.schema !== 'jovie.shipping-registry/v1') {
        throw new Error('Shipping registry receipt could not be validated');
      }
      setView(next);
      setWarning(null);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      const message =
        error instanceof Error
          ? error.message
          : 'Shipping registry refresh failed';
      setWarning(message);
    }
  }, []);

  useEffect(() => {
    void load();
    const stop = startShippingRegistryRefresh(() => {
      void load();
    });
    function onResume() {
      if (document.visibilityState === 'visible') void load();
    }
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    const stopClock = startShippingRegistryClock(() => setNowMs(Date.now()));
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      stopClock();
    };
  }, [load]);

  const fetchedAge =
    view === null
      ? null
      : ageLabel(view.fetchedAt, nowMs).replace('source', 'fetched');

  return (
    <section
      className='space-y-4 p-4'
      data-testid='shipping-registry'
      aria-labelledby='shipping-registry-title'
    >
      <h2
        id='shipping-registry-title'
        className='line-clamp-2 text-balance text-sm font-semibold text-primary-token'
      >
        Factory Registry
      </h2>
      <p className='text-xs text-secondary-token'>
        Registry {view?.registryPath ?? '.github/factory/ratchets.json'}
        {view?.registryEmittedAt ? ` · emitted ${view.registryEmittedAt}` : ''}
        {fetchedAge ? ` · ${fetchedAge}` : ''}
      </p>
      {warning ? (
        <p
          className='text-pretty text-xs text-secondary-token'
          data-testid='shipping-registry-warning'
          role='status'
        >
          Refresh failed. Showing the last good values
          {view ? ` from ${view.fetchedAt}` : ''}. {warning}
        </p>
      ) : null}
      {view?.sections.map(section => (
        <div key={section.id} data-testid={`shipping-section-${section.id}`}>
          <h3 className='line-clamp-2 text-balance text-xs font-semibold text-primary-token'>
            {section.title}
          </h3>
          <p className='text-2xs text-tertiary-token'>
            {section.state} · {section.source} ·{' '}
            {ageLabel(section.sourceAt, nowMs)}
            {section.sourceAt ? ` · ${section.sourceAt}` : ''}
          </p>
          {section.fields.map(field => (
            <FieldRow key={field.id} field={field} nowMs={nowMs} />
          ))}
        </div>
      ))}
    </section>
  );
}
