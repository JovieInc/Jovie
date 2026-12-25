/* eslint @next/next/no-img-element: "off" -- ImageResponse requires standard img */
import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';
import type { RetargetingLayoutPlan } from './plan';

export const RETARGETING_BRAND = {
  ink: DESIGN_TOKENS.brand.ink,
  cream: DESIGN_TOKENS.brand.cream,
  accent: DESIGN_TOKENS.interactive.accent,
} as const;

const COPY_JUSTIFY = {
  top: 'flex-start',
  bottom: 'flex-end',
  left: 'center',
  right: 'center',
} as const;

export interface RetargetingCreativeProps {
  readonly plan: RetargetingLayoutPlan;
  /** Hero already cropped to `plan.hero`, with any overlay scrim baked in. */
  readonly heroDataUrl: string;
  readonly headline: string;
  readonly ctaLabel: string;
  /** Smart link shown under the CTA, without scheme. */
  readonly ctaDisplayUrl: string;
}

export function RetargetingCreative({
  plan,
  heroDataUrl,
  headline,
  ctaLabel,
  ctaDisplayUrl,
}: RetargetingCreativeProps) {
  const landscape = plan.width > plan.height;
  const base = landscape ? plan.height : plan.width;
  const headlineSize = Math.round(
    base * (landscape ? 0.085 : 0.072) * (headline.length > 36 ? 0.84 : 1)
  );
  const pillHeight = Math.round(base * (landscape ? 0.1 : 0.08));
  const gap = Math.round(base * 0.028);

  return (
    <div
      style={{
        display: 'flex',
        position: 'relative',
        width: plan.width,
        height: plan.height,
        background: RETARGETING_BRAND.ink,
        fontFamily: 'Satoshi',
        color: RETARGETING_BRAND.cream,
      }}
    >
      <img
        src={heroDataUrl}
        alt=''
        width={plan.hero.width}
        height={plan.hero.height}
        style={{
          position: 'absolute',
          left: plan.hero.x,
          top: plan.hero.y,
          width: plan.hero.width,
          height: plan.hero.height,
        }}
      />
      {plan.mode === 'panel' ? (
        <div
          style={{
            display: 'flex',
            position: 'absolute',
            left: plan.backdrop.x,
            top: plan.backdrop.y,
            width: plan.backdrop.width,
            height: plan.backdrop.height,
            background: RETARGETING_BRAND.ink,
          }}
        />
      ) : null}
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          left: plan.copy.x,
          top: plan.copy.y,
          width: plan.copy.width,
          height: plan.copy.height,
          flexDirection: 'column',
          justifyContent: COPY_JUSTIFY[plan.band],
          alignItems: 'flex-start',
          gap,
        }}
      >
        <div
          style={{
            display: 'flex',
            fontSize: Math.round(base * 0.034),
            fontWeight: 700,
            letterSpacing: '-0.02em',
          }}
        >
          Jovie
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: headlineSize,
            fontWeight: 700,
            lineHeight: 1.04,
            letterSpacing: '-0.03em',
            wordBreak: 'break-word',
          }}
        >
          {headline}
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: Math.round(gap * 0.6),
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              height: pillHeight,
              paddingLeft: Math.round(pillHeight * 0.5),
              paddingRight: Math.round(pillHeight * 0.5),
              borderRadius: 9999,
              background: RETARGETING_BRAND.accent,
              color: RETARGETING_BRAND.ink,
              fontSize: Math.round(pillHeight * 0.4),
              fontWeight: 700,
              letterSpacing: '-0.01em',
            }}
          >
            {ctaLabel}
          </div>
          <div
            style={{
              display: 'flex',
              fontFamily: 'DM Sans',
              fontSize: Math.round(base * 0.028),
              fontWeight: 400,
              opacity: 0.78,
            }}
          >
            {ctaDisplayUrl}
          </div>
        </div>
      </div>
    </div>
  );
}
