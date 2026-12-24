import type { ReactNode } from 'react';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { cn } from '@/lib/utils';
import { SettingsPlanGateLabel } from './SettingsPlanGateLabel';

export type SettingsRowTone = 'default' | 'destructive';
export type SettingsRowState = 'idle' | 'disabled' | 'gated';

export interface SettingsRowGate {
  readonly planName?: string;
  readonly featureContext?: string;
}

export interface SettingsRowProps {
  /** Row title: what the setting is. */
  readonly title: string;
  /** One muted line under the title. It wraps on phones, where there is no hover to read a cut line, and truncates from sm up. */
  readonly description?: string;
  /** Exactly one trailing control: a Select, Switch, Button or value. */
  readonly control?: ReactNode;
  readonly tone?: SettingsRowTone;
  readonly disabled?: boolean;
  /** Replaces the control with the plan upgrade label. */
  readonly gated?: SettingsRowGate;
  /** Base id: the title and description get `${id}-title`/`-description`. */
  readonly id?: string;
  /** Optional full-width body under the row, such as an inline editor. */
  readonly children?: ReactNode;
  readonly 'data-testid'?: string;
}

/** The ids a row's control points aria-labelledby/aria-describedby at. */
export function settingsRowIds(id: string, hasDescription = true) {
  return {
    titleId: `${id}-title`,
    descriptionId: hasDescription ? `${id}-description` : undefined,
  };
}

function getRowState(disabled: boolean, gated: boolean): SettingsRowState {
  if (gated) return 'gated';
  if (disabled) return 'disabled';
  return 'idle';
}

const TITLE_CLASS = {
  idle: 'text-primary-token',
  disabled: 'text-(--color-text-disabled-token)',
  gated: 'text-tertiary-token',
} as const;

/**
 * SettingsRow is the one settings row: a name on the left, one muted line of
 * description and one value, switch or small button on the right. Rows stack
 * inside a SettingsGroup with no inset, so both edges line up with the
 * column. A destructive row stays neutral: only its confirm dialog is red.
 */
export function SettingsRow({
  title,
  description,
  control,
  tone = 'default',
  disabled = false,
  gated,
  id,
  children,
  'data-testid': testId,
}: Readonly<SettingsRowProps>) {
  const state = getRowState(disabled, Boolean(gated));
  const ids = id ? settingsRowIds(id, Boolean(description)) : undefined;
  const trailing = gated ? (
    <SettingsPlanGateLabel
      planName={gated.planName ?? PRO_PLAN_DISPLAY_NAME}
      featureContext={gated.featureContext}
    />
  ) : (
    control
  );

  return (
    <div
      data-settings-row=''
      data-state={state}
      data-tone={tone}
      aria-disabled={disabled || undefined}
      data-testid={testId}
    >
      <div className='flex min-h-10 items-center gap-4 py-2'>
        <div className='min-w-0 flex-1'>
          <p
            id={ids?.titleId}
            className={cn('text-sm font-medium', TITLE_CLASS[state])}
          >
            {title}
          </p>
          {description ? (
            <p
              id={ids?.descriptionId}
              title={description}
              className={cn(
                'mt-0.5 text-xs text-pretty sm:truncate',
                state === 'idle'
                  ? 'text-secondary-token'
                  : 'text-tertiary-token'
              )}
            >
              {description}
            </p>
          ) : null}
        </div>
        {trailing ? (
          <div className='flex shrink-0 items-center'>{trailing}</div>
        ) : null}
      </div>
      {children ? <div className='pb-3'>{children}</div> : null}
    </div>
  );
}
