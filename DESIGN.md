---
name: TS Financial Intelligence
description: A minimalist, premium financial research terminal: charcoal surfaces, hairline borders, one restrained blue.
colors:
  background: "#040609"
  surface: "#0A0E15"
  elevated: "#101620"
  border: "#1A222D"
  text-primary: "#E8EDF3"
  text-secondary: "#8B98A9"
  accent-blue: "#4C8DFF"
  positive-green: "#35C98B"
  negative-red: "#F06464"
typography:
  page-title:
    fontFamily: "Inter Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Inter Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Inter Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Inter Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.08em"
  numeric:
    fontFamily: "JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "13px"
    fontWeight: 400
    letterSpacing: "-0.01em"
    fontFeature: "tnum"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  button-primary:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.background}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-subtle:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  button-ghost:
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.md}"
    height: "28px"
    padding: "0 10px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
  search-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.md}"
    height: "32px"
    padding: "0 10px"
  simulated-tag:
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "1px 6px"
---

# Design System: TS Financial Intelligence

## Overview

**Creative North Star: "The Quiet Terminal"**

A professional research terminal with Linear's restraint. The page is a deep charcoal plane, panels are one step lighter and separated by a single hairline border, and numbers sit in a tabular monospaced face. There is one accent, a restrained blue, used only for things you can act on or that are active. Nothing decorates: no gradients, glows, nested cards or ornamental icons. The one material is a restrained dark glass, reserved for layers that float above the page.

The system serves learners, so it is dense enough to feel like a real terminal yet calm enough to read, and every figure can be explained on the spot. Density is compact (11 to 14px text, 28px controls, 12 to 16px gutters); structure comes from borders and tone steps.

**Key Characteristics:**
- Dark void terminal by default, paired with an eye-friendly, calm light theme (soft warm-slate canvas, gentle contrast, zero harsh glare).
- Flat and tonal: surface steps and 1px hairline borders, with shadows only on floating layers.
- Clean non-serif tabular numerals for figures and Geist Variable for interface typography.
- One blue accent for primary actions, active states, links and focus; green and red mean direction only.
- Subtle radii: 4px tags, 6px controls, 8px panels and overlays.
- Teaching is built in: dotted-underlined terms with tooltips, "Why it matters" notes and a spotlight tour.

## Colors

A charcoal base with blue-grey text, one blue, and two direction colours. This is the complete palette.

### Primary
- **Accent Blue** (#4C8DFF): primary buttons (text on it is Background), active navigation icons, links, focus rings, and the tour spotlight and progress. It is never used for secondary states.

### Secondary
- **Selected Gray** (#1B1E23): the selected and hover tint for rows, options and chips, one step above Elevated. Secondary states use neutral gray so blue only marks where to act.

### Tertiary
- **Positive Green** (#35C98B) and **Negative Red** (#F06464): direction of change, always paired with a sign or arrow. Green also marks verified facts and ok status.

### Neutral
- **Background** (#040609): page and sidebar.
- **Surface** (#0A0E15): panels and chart areas.
- **Elevated** (#101620): panel hover, subtle buttons, dropdowns, dialogs, tooltips and the tour card.
- **Border** (#1A222D): every divider, outline and axis line.
- **Text Primary** (#E8EDF3) and **Text Secondary** (#8B98A9): all text; secondary is at least 5:1 on every surface.

### Chart series
Comparison charts need up to eight distinguishable lines, which the nine-colour palette cannot provide. They use a fixed categorical set (`series-1` to `series-8`), where slot 1 is Accent Blue, assigned in order and never cycled. This is the only place more hues appear. The real-estate map uses a blue sequential ramp built from the accent.

### Named Rules
**The Nine-Colour Rule.** Nothing outside the palette is introduced for UI. State is carried by tone, weight, borders and patterns, not by a new hue.
**The Simulated-By-Pattern Rule.** Simulated data is marked by a hatched, outlined, uppercase tag and the persistent Demo mode indicator, in Text Primary on Elevated; it has no colour of its own.
**The Colour-Is-Never-Alone Rule.** Direction is always signalled by sign or arrow as well as green or red.

## Typography

**Font:** Geist Variable (with Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif) for an ultra-clean, modern geometric reading experience.
**Mono Font:** Geist Mono Variable (with JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace) for code and keys.
**Numeric Font:** Geist Variable with tabular lining figures (`font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;`) for clean non-serif numerals across prices, statistics, and tables.

**Character:** Modern precision sans for reading, switchers, and numerals (clean, geometric, no serifs). Tabular figures ensure uniform width and columnar alignment without typewriter-style slab serifs.

### Hierarchy
- **Page title** (600, 20px, 1.2, -0.015em): one per page.
- **Title** (600, 14px): dialog titles, empty-state titles, in-panel primary text, tour step titles at 16px.
- **Body** (400, 13 to 14px, 1.6): explanations (14px on learning surfaces); keep prose to 65 to 75 characters.
- **Label** (600, 11px, uppercase, 0.08 to 0.18em tracking): panel headers, stat labels, table headers.
- **Numeric** (sans, tabular, -0.015em): prices, changes, statistics and dates, via `.num`.

### Named Rules
**The Eleven-Pixel Floor Rule.** Nothing is set below 11px, and lowercase text that carries meaning is 12px or larger. Sizes step 11 / 12 / 13 / 14 / 16 / 20 / 24.
**The Tabular Rule.** Every figure that can change or be compared uses clean sans-serif with tabular numerals (`.num`) and aligns right.
**The Defined-Term Rule.** A term a learner might not know gets a dotted underline and a tooltip.

## Layout

A 208px sidebar from `md` up, a sticky 48px top bar (search and the Demo mode indicator), a market ticker (sticky from `md`), and a main area padded 12px (16px from `md`). Below `md` the sidebar gives way to a fixed 56px bottom tab bar (Overview, Markets, Compare, Watchlists, More) with 44px targets. The dashboard leads with one dominant panel, the Market performance chart (8 of 12 columns) beside the watchlist, then the snapshot, cross-asset table, indicators and news in descending weight. Indicators are a compact table, not tiles; page headers carry no per-page SIMULATED tag, because the Demo mode indicator is always visible. Tables stay compact with right-aligned numbers. The asset page is an unboxed header (symbol, name, 30px price, one metadata line, actions and the source badge), a bordered chart panel with a hairline performance strip and About text beneath it (8 columns), one bordered key-statistics panel with label-left, value-right rows (4 columns), and a lower band of unboxed sections separated by dividers; focus moves to `main` on route change.

## Elevation & Depth

Flat and tonal. Depth is Background, Surface, Elevated, plus 1px Border lines. Shadows exist only on floating layers: tooltips, the command palette, modals, the tour card and the welcome dialog.

### Glass

Floating layers that sit over live content use `.glass` (index.css): Elevated at 78% opacity, 16px backdrop blur with slight saturation, a hairline light edge, an inset top highlight and one soft shadow. Used by popovers and menus, the command palette, the instrument picker, the watchlist menu and the mobile More sheet. Chart readouts that float over a plot use the lighter `.glass-readout`. Both fall back to solid Elevated when blur is unsupported or the viewer prefers reduced transparency.

**The Floating-Only Glass Rule.** Glass marks something floating. Never on panels, tables, charts, article text or calculator results, never nested, never as decoration.

### Named Rules
**The Flat-At-Rest Rule.** Nothing in the page flow casts a shadow; a shadow means the element is floating.

## Shapes

Quiet and consistent: 4px for tags and keycaps, 6px for controls (buttons, fields, segmented, nav items), 8px for panels and overlays. Borders are always 1px Border. The selected state is the neutral Selected Gray tint, never a coloured side stripe. The Simulated tag carries a faint diagonal hatch, the system's only patterned surface.

## Components

### Buttons
- **Primary:** Accent Blue fill, Background text, hover brightens slightly. **Subtle (default):** Elevated fill with a Border outline. **Ghost / Danger:** ghost is secondary text with an Elevated hover; danger is a red outline.
- **Focus:** a 2px Accent Blue outline offset 1px, keyboard focus only. 28px high, 6px radius.

### Panels
- **Style:** 8px radius, 1px Border, Surface fill, with an optional 36px header holding an uppercase 11px title, a secondary subtitle and right-aligned actions.

### Segmented control
- **Style:** Background inset with Border outline; the active option sits on a glass thumb with a 1px neutral underline.

### Chart workspace
- **Expanded chart:** the asset chart panel expands in place to a near-full-screen layer (`?chart=expanded`, Esc or Back to exit) over a dimmed page; the chart, range, interval and indicators are kept because it is the same panel. The plot stays solid and dominant.
- **Drawing rail:** a 48px docked rail on Surface (not glass), 32px icon buttons with hairline separators between groups (cursor, lines, shapes, annotations, measure; then view, history, visibility). Each group button arms its last-used tool; a narrow chevron opens a glass flyout menu. The active tool takes an Accent Blue tint.
- **Floating controls:** the selected drawing's properties bar, the tool hint and the note editor float near the bottom of the plot in glass; they never cover the plot as a sheet. Drawings render on the chart canvas in chart coordinates; the default palette is the terminal's own hues, and the light swatch follows the theme's text colour.

### Navigation
- **Sidebar:** 16px icons with 13px labels; icons take the label colour (gray, never blue). The active item takes the selected tint and Text Primary, hover fills Elevated. **Mobile:** a bottom tab bar from the same config, with a More sheet.
- **Tour entry:** "Start/Replay guided tour" sits in the sidebar footer (and in the mobile More sheet and the command palette); there is no second button in the top bar.

### Command palette
- **Style:** a combobox dialog on Elevated with grouped results (Learn, Pages, Instruments, Indicators, Regions), selected-tint active row and keycap footer. Focus is trapped in the input and restored on close.

### Start-here strip
- **Style:** a one-time dismissible strip on the dashboard: Surface fill, 1px Border, three underlined ways in.

### Provenance and status
- **Simulated tag:** 11px uppercase Text Primary on a faint hatch with a Border outline. **Source badge:** database icon, tag or a green Live or Official badge, source name and date.

### Tour overlay
- **Style:** four dim panels cut a spotlight around the target, outlined in Accent Blue with a pulse. The Elevated card carries progress bars, an accent chapter label, a "Why it matters" note and a "Try it" callout.

### States
- **Loading:** pulsing Elevated skeleton rows. **Empty:** centred title with secondary explanatory copy. **Error:** a message with a Retry button.

## Do's and Don'ts

### Do:
- **Do** use only the nine palette colours for UI; carry state with tone, weight and pattern.
- **Do** keep every figure in the mono face with tabular numerals, right-aligned in tables.
- **Do** label simulated data with the hatched tag and keep the Demo mode indicator visible.
- **Do** use Accent Blue for actions, active states, links and focus; green and red for direction only, with a sign or arrow.
- **Do** keep text at 11px or larger, and 12px or more where it carries meaning.
- **Do** prefer a hairline divider to a new container; separate groups with whitespace.
- **Do** keep keyboard focus visible and honour `prefers-reduced-motion`.

### Don't:
- **Don't** add gradients, glows, coloured side stripes or a second accent; glass only on floating layers (see Glass).
- **Don't** nest panels inside panels or give every row its own card.
- **Don't** put shadows on page-flow elements.
- **Don't** use more than the eight fixed series colours in charts, and don't cycle them.
- **Don't** express a yield change as a percentage return; use basis points.
- **Don't** use recommendation language or imagery; the product informs and does not advise.
