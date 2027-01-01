// @vitest-environment node
import { expect, it } from 'vitest';
import type { Kind } from './contract';
import {
  customerVoiceFounderText,
  FOUNDER_ALERT_SMS_BY_KIND,
  FOUNDER_SMS_SPEND_PERCENTS,
  founderAlertMayText,
} from './sms-policy';

const kinds = Object.keys(FOUNDER_ALERT_SMS_BY_KIND) as Kind[];

for (const kind of kinds) {
  const route = FOUNDER_ALERT_SMS_BY_KIND[kind];
  it(`${kind} defaults to ${route}`, () => {
    const may = founderAlertMayText(kind, {
      headline: 'Routine headline',
      lines: ['Routine body'],
    });
    if (route === 'sms-payments') expect(may).toBe(true);
    else expect(may).toBe(false);
  });
}

it('texts overnight when a member is a payment, even without urgent facts', () => {
  expect(
    founderAlertMayText(
      'overnight',
      {
        headline: 'Overnight updates',
        lines: ['Ada just paid $12'],
      },
      { overnightMemberKinds: ['signup', 'paid', 'stuck'] }
    )
  ).toBe(true);
});

it('texts overnight only when facts declare prod-down, not from copy', () => {
  expect(
    founderAlertMayText(
      'overnight',
      {
        headline: 'Overnight updates',
        lines: ['Production is down on jov.ie'],
      },
      { founderSmsUrgent: 'prod-down' }
    )
  ).toBe(true);
  expect(
    founderAlertMayText('overnight', {
      headline: 'Overnight updates',
      lines: ['Production is down on jov.ie'],
    })
  ).toBe(false);
});

it('does not infer security SMS from signup copy', () => {
  expect(
    founderAlertMayText('signup', {
      headline: 'New sign-up: Ada',
      lines: ['Security incident on prod'],
    })
  ).toBe(false);
  expect(
    founderAlertMayText(
      'signup',
      { headline: 'New sign-up: Ada', lines: [] },
      { founderSmsUrgent: 'security' }
    )
  ).toBe(true);
});

it('keeps stuck checkout off SMS without urgent facts', () => {
  expect(
    founderAlertMayText('stuck', {
      headline: 'Stuck at checkout: Ada',
      lines: ["Opened checkout at least 45 minutes ago and hasn't paid."],
    })
  ).toBe(false);
});

it('texts spend, morning-brief, and metric-drop only via facts', () => {
  expect(
    founderAlertMayText(
      'test',
      { headline: 'Alerts are on', lines: [] },
      { founderSmsUrgent: 'spend' }
    )
  ).toBe(true);
  expect(
    founderAlertMayText(
      'test',
      { headline: 'Morning brief', lines: [] },
      { founderSmsUrgent: 'morning-brief' }
    )
  ).toBe(true);
  expect(
    founderAlertMayText(
      'test',
      { headline: 'Shipping dropped 20%', lines: [] },
      { founderSmsUrgent: 'metric-drop' }
    )
  ).toBe(true);
});

it('routes non-urgent customer voice to Ovie/dashboard and urgent to SMS', () => {
  expect(customerVoiceFounderText(false)).toBe('ovie-dashboard');
  expect(customerVoiceFounderText(true)).toBe('sms');
});

it('keeps Vercel 75 and 100 as the spend SMS percents', () => {
  expect([...FOUNDER_SMS_SPEND_PERCENTS]).toEqual([75, 100]);
});
