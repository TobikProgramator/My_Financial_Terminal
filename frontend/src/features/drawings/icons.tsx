import {
  Brush, Circle, Crosshair, Hand, Minus, MousePointer2, MoveHorizontal, MoveUpRight, MoveVertical, SeparatorVertical,
  Smile, Square, Type, type LucideProps,
} from "lucide-react";
import type { ComponentType } from "react";
import type { Tool } from "./model";

/** Line tools lucide has no glyph for, drawn on its 24px grid with the same stroke. */
function Svg({ children, size = 16, strokeWidth = 1.75, ...rest }: LucideProps & { children: React.ReactNode }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {children}
    </svg>
  );
}

const TrendLine = (p: LucideProps) => (
  <Svg {...p}><path d="M6.5 17.5 17.5 6.5" /><circle cx="5" cy="19" r="2" /><circle cx="19" cy="5" r="2" /></Svg>
);
const Ray = (p: LucideProps) => (
  <Svg {...p}><circle cx="5" cy="19" r="2" /><path d="M6.5 17.5 21 3" /><path d="M15 3h6v6" /></Svg>
);
const ExtendedLine = (p: LucideProps) => (
  <Svg {...p}><path d="M2 22 22 2" /><circle cx="8" cy="16" r="2" fill="var(--color-panel)" /><circle cx="16" cy="8" r="2" fill="var(--color-panel)" /></Svg>
);
const Channel = (p: LucideProps) => (
  <Svg {...p}><path d="M3 15 15 3" /><path d="M9 21 21 9" /><path d="M6 18 18 6" strokeDasharray="2 3" /></Svg>
);
const Callout = (p: LucideProps) => (
  <Svg {...p}><rect x="9" y="3" width="12" height="9" rx="2" /><path d="M9 10 4 19" /><circle cx="4" cy="19" r="1.5" /></Svg>
);
const DatePriceRange = (p: LucideProps) => (
  <Svg {...p}><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" /><path d="M7 17 17 7" /><path d="M12 7h5v5" /></Svg>
);

export const TOOL_ICONS: Record<Tool, ComponentType<LucideProps>> = {
  crosshair: Crosshair,
  pointer: MousePointer2,
  pan: Hand,
  trend: TrendLine,
  ray: Ray,
  extended: ExtendedLine,
  hline: Minus,
  vline: SeparatorVertical,
  channel: Channel,
  rect: Square,
  ellipse: Circle,
  brush: Brush,
  text: Type,
  callout: Callout,
  arrow: MoveUpRight,
  emoji: Smile,
  price_range: MoveVertical,
  date_range: MoveHorizontal,
  date_price_range: DatePriceRange,
};
