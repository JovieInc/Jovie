// @vitest-environment node
import { expect, it } from 'vitest';
import type { Kind } from './contract';
import { FOUNDER_ALERT_SMS_BY_KIND, founderAlertMayText } from './sms-policy';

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
