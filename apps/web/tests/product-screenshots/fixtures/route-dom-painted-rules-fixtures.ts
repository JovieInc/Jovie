import { expect, test } from '@playwright/test';
import {
  inspectPaintedRules,
  PAINTED_RULE_KINDS,
  type PaintedRuleKind,
  type PaintedSurface,
} from '../../e2e/utils/route-dom-painted-rules';

interface PlantedRule {
  /** The break. The check must report it. */
  readonly red: string;
  /** The closest thing the rule allows. The check must stay quiet. */
  readonly green: string;
  readonly surface?: PaintedSurface;
}

const cover =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'/%3E";
const pill = (style: string, label = 'Load Earlier Updates') =>
  `<section><button style="box-sizing:border-box;border:0;border-radius:999px;background:#2a2b30;color:#fff;font-size:12px;line-height:18px;${style}">${label}</button></section>`;
const table = (height: number) =>
  `<table style="border-collapse:collapse"><tbody><tr style="height:${height}px"><td style="padding:0">Night Ferry</td></tr></tbody></table>`;
const line = (style: string) => `<div style="width:800px;${style}"></div>`;

/** One planted break per painted rule. A new kind without one fails to compile. */
export const PLANTED_PAINTED_RULES: Readonly<
  Record<PaintedRuleKind, PlantedRule>
> = {
  // The changelog's "Load earlier updates", as it shipped until 2026-12-27.
  'control-inset': {
    red: pill('height:32px;padding:0 10px'),
    green: pill('height:32px;padding:0 16px'),
  },
  'control-height': {
    red: pill('height:44px;padding:0 24px'),
    green: pill('height:32px;padding:0 16px'),
  },
  'press-scale': {
    red: `<style>.go:active{scale:.98}</style><button class="go">Go</button>`,
    green: `<style>.go:active{background:#111}</style><button class="go">Go</button>`,
  },
  'small-text': {
    red: '<p style="font-size:11px">Fig 0.1</p>',
    green: '<p style="font-size:12px">Fig 0.1</p>',
  },
  'off-font': {
    red: '<p style="font-family:Poppins,sans-serif">Songs</p>',
    green: '<p style="font-family:Inter,sans-serif">Songs</p>',
  },
  'uppercase-label': {
    red: '<p style="text-transform:uppercase">For artists</p>',
    green: '<p>For artists</p>',
  },
  'accent-text': {
    red: '<p style="color:#a789f0">1,204 new followers</p>',
    green: '<p><span data-entity="artist" style="color:#a789f0">Ivo</span></p>',
  },
  'accent-fill': {
    red: '<div style="width:300px;height:200px;background:linear-gradient(#ff7800,transparent)"></div>',
    green:
      '<div style="width:300px;height:200px;background:radial-gradient(#3faff340,transparent)"></div>',
  },
  'two-hue-gradient': {
    red: '<div style="width:300px;height:200px;background:radial-gradient(#3faff3,#eb6ac6)"></div>',
    green:
      '<div style="width:300px;height:200px;background:radial-gradient(#3faff3,transparent)"></div>',
  },
  'mixed-accents': {
    red: '<div style="border:1px solid #3faff3">One</div><div style="border:1px solid #eb6ac6">Two</div>',
    green:
      '<div style="border:1px solid #3faff3">One</div><div style="border:1px solid #11afff">Two</div>',
  },
  'hard-divider': {
    red: line('border-top:1px solid #333'),
    green: line(
      'height:1px;background:linear-gradient(90deg,transparent,#333,transparent)'
    ),
  },
  bevel: {
    red: '<div style="box-shadow:inset 0 1px 0 rgb(255 255 255 / 30%)">Card</div>',
    green: '<div style="box-shadow:0 8px 24px rgb(0 0 0 / 40%)">Card</div>',
  },
  'cropped-art': {
    red: `<img alt="Album artwork" src="${cover}" style="width:320px;height:160px;object-fit:cover">`,
    green: `<img alt="Album artwork" src="${cover}" style="width:160px;height:160px;object-fit:cover">`,
  },
  'extra-page-header': {
    red: '<header><a href="/">Jovie</a><nav><a href="/pricing">Pricing</a></nav></header>',
    green: '<header><h2>Every listener, kept</h2></header>',
  },
  'two-primary-actions': {
    red: `<section>${['Start Free', 'Buy Pro'].map(label => pill('height:32px;padding:0 16px;background:#fff;color:#000', label).replace(/<\/?section>/g, '')).join('')}</section>`,
    green: pill(
      'height:32px;padding:0 16px;background:#fff;color:#000',
      'Start Free'
    ),
  },
  'text-columns': {
    red: '<section><div style="display:grid;grid-template-columns:1fr 1fr"><div style="height:80px">Every listener you reach is kept for good.</div><div style="height:80px">Two columns of words sit next to each other.</div></div></section>',
    green:
      '<section><div><p>Every listener you reach is kept for good.</p><p>One column of words, read straight down.</p></div></section>',
  },
  'table-row-height': { red: table(48), green: table(40), surface: 'app' },
};

const page = (body: string) =>
  `<body style="margin:0;background:#050608;color:#f5f5f5;font-family:Inter,sans-serif;font-size:16px"><header><a href="/">Jovie</a><nav><a href="/pricing">Pricing</a></nav></header><main>${body}</main></body>`;

export function registerPaintedRuleFixtures(): void {
  for (const kind of PAINTED_RULE_KINDS) {
    const { red, green, surface = 'marketing' } = PLANTED_PAINTED_RULES[kind];
    test(`painted rule ${kind}: catches its planted break, passes its neighbour`, async ({
      page: tab,
    }) => {
      await tab.setViewportSize({ width: 1440, height: 900 });
      const kinds = async (body: string) => {
        await tab.setContent(page(body));
        return (await inspectPaintedRules(tab, surface)).map(
          finding => finding.kind
        );
      };
      expect(await kinds(red)).toContain(kind);
      expect(await kinds(green)).toEqual([]);
    });
  }
}
