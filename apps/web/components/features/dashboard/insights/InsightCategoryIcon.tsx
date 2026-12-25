import {
  Clock,
  DollarSign,
  MapPin,
  Music,
  Share2,
  Ticket,
  TrendingUp,
  Users,
} from 'lucide-react';
import { IconGlyphFrame } from '@/components/atoms/IconGlyphFrame';
import type { InsightCategory } from '@/types/insights';

/**
 * Glyph per insight category. Categories are peers, so every glyph uses the
 * same neutral token: the shape names the category, colour never does.
 */
const CATEGORY_ICONS: Record<
  InsightCategory,
  React.ComponentType<React.SVGProps<SVGSVGElement>>
> = {
  geographic: MapPin,
  growth: TrendingUp,
  content: Music,
  revenue: DollarSign,
  tour: Ticket,
  platform: Share2,
  engagement: Users,
  timing: Clock,
};

interface InsightCategoryIconProps {
  readonly category: InsightCategory;
  readonly size?: 'sm' | 'md';
}

export function InsightCategoryIcon({
  category,
  size = 'md',
}: InsightCategoryIconProps) {
  const IconComponent = CATEGORY_ICONS[category];
  const chipSize = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  return (
    <IconGlyphFrame className={chipSize}>
      <IconComponent
        aria-hidden
        className={`${iconSize} text-tertiary-token`}
      />
    </IconGlyphFrame>
  );
}
