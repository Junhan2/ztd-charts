import { compositeHex, contrastRatio, mixHex, parseColor, pickText, toHex } from "./color";
import { heatAccent } from "../core/palette";
import { SurfaceBlock } from "../core/surface";
import { MOODS, PLACES } from "./lookValues";
import { darkTheme, MOOD_SURFACE, moods, type ChartTheme, type MoodName, type Surface } from "./tokens";

/** Where a chart will be seen. A screen looked at every day ("daily") stays flat unless the look names a surface itself */
export type LookPlace = "daily" | "report" | "story" | "poster";

/** A look: a mood, a step and a place, plus an optional brand colour. lookTheme turns it into a theme; a spec takes the same object as `look` */
export interface Look {
  /** "print" (off-white sheet) or "night" (deep ink). Without it the base theme's tokens are used */
  mood?: MoodName;
  /** 1: colours and shapes only (default). 2: also a surface on the data marks (the mood's: print grain, night gradient) */
  step?: 1 | 2;
  /** Where the chart is seen. "daily" stays flat at step 2 too, unless `surface` is named */
  place?: LookPlace;
  /** Brand colour that replaces the accent, such as "#E4572E". Accent text, text on the accent and the tint are derived from it */
  accent?: string;
  /** The surface at step 2 in place of the mood's own (print grain, night gradient). "dither": a fine dot screen in each mark's own colour, fading toward its base. No effect at step 1. In a daily place, naming it is what turns the surface on */
  surface?: "gradient" | "grain" | "dither";
  /** "tints" turns the three grey fills into lighter shades of the accent, so a chart reads as one hue in several strengths. Without it the greys stay */
  palette?: "tints";
}

export const LOOK_MOODS: readonly MoodName[] = MOODS;
export const LOOK_PLACES: readonly LookPlace[] = PLACES;

/** Moves `c` toward `to` in small steps until `ok` holds (or `to` is reached) */
function nudge(c: string, to: string, ok: (x: string) => boolean): string {
  for (let t = 0; t <= 1; t += 0.05) {
    const x = mixHex(to, c, t);
    if (ok(x)) return x;
  }
  return to;
}

/** The theme with `accent` as its accent: shapes keep 3:1 on the card, accent text 4.5:1 on the card and on the tint, text on the accent 4.5:1 */
function withAccent(theme: ChartTheme, accent: string): ChartTheme {
  const parsed = parseColor(accent);
  if (!parsed || parsed[3] < 1) throw new Error(`look.accent must be an opaque CSS colour such as "#E4572E" or "rgb(228, 87, 46)", got ${JSON.stringify(accent)}`);
  const panel = theme.panel;
  // A colour too faint for a shape on this card moves toward the ink until it reaches 3:1
  const fill = nudge(toHex(parsed), theme.ink, (x) => contrastRatio(x, panel) >= 3);
  const tintAlpha = parseColor(theme.tint)?.[3] ?? 0.12;
  const rgb = parseColor(fill)!;
  const tint = `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${tintAlpha})`;
  const tintOnPanel = compositeHex(fill, panel, tintAlpha);
  const accentText = nudge(fill, theme.ink, (x) => contrastRatio(x, panel) >= 4.5 && contrastRatio(x, tintOnPanel) >= 4.5);
  const onAccent = pickText(fill, [theme.ink, theme.onInk, "#000000", "#FFFFFF"]);
  return { ...theme, accent: fill, accentText, onAccent, tint };
}

/**
 * `theme` with the heat scale's accent, for the card around a chart drawn with colorScale "heat": the card's number, the accent word of its title
 * and its level chip then match the cells. The spec renderers (<Chart spec>, renderSpecToSVG, renderSpecToHTML) do this themselves; a card built by hand takes it through <ThemeProvider theme={withHeatAccent(theme)}>
 */
export function withHeatAccent(theme: ChartTheme): ChartTheme {
  const t = withAccent(theme, heatAccent(theme.panel));
  // Text on cells is picked among the theme's text colours, onAccent among them: where the theme's own still reads on the new accent (it does on the built-in themes) it stays, so the cells do not change
  return contrastRatio(theme.onAccent, t.accent) >= 4.5 ? { ...t, onAccent: theme.onAccent } : t;
}

/**
 * The theme with its three grey fills as the accent mixed toward the card in sRGB: shares .48, .24 and .10. Text on the strongest is the best of ink, onInk, black and white (one of the last two reaches 4.58:1 on any colour).
 * The lightest share drops by .01 from .10 until accent2 and accent3 keep 3:1 on it, as on the grey it replaces
 */
function withTints(theme: ChartTheme): ChartTheme {
  const neutralStrong = compositeHex(theme.accent, theme.panel, 0.48);
  let soft = 0.1;
  const softOk = (s: number) => {
    const x = compositeHex(theme.accent, theme.panel, s);
    return contrastRatio(theme.accent2, x) >= 3 && contrastRatio(theme.accent3, x) >= 3;
  };
  while (soft > 0 && !softOk(soft)) soft = Math.round((soft - 0.01) * 100) / 100;
  return {
    ...theme,
    neutralStrong,
    neutral: compositeHex(theme.accent, theme.panel, 0.24),
    neutralSoft: compositeHex(theme.accent, theme.panel, soft),
    onNeutralStrong: pickText(neutralStrong, [theme.ink, theme.onInk, "#000000", "#FFFFFF"]),
  };
}

/**
 * `theme` with `surface` (default: the one it names) that also draws in React: sets the name and the renderer. For hand-built themes; lookTheme does this already.
 * A flat or absent surface returns the theme without a renderer
 */
export function withSurface(theme: ChartTheme, surface: Surface | undefined = theme.surface): ChartTheme {
  if (!surface || surface === "flat") return surface === theme.surface ? theme : { ...theme, surface };
  return { ...theme, surface, drawSurface: SurfaceBlock };
}

/**
 * A look as a theme. `mood` picks the mood's tokens (without it, `base`, which defaults to the dark theme); the surface is on at step 2, and in a daily place only when the look names one;
 * `accent` replaces the accent colour; `palette: "tints"` then turns the greys into shades of the accent. Throws when the accent cannot be read as a colour. Pass the result to <ThemeProvider theme={…}> or a chart's theme
 */
export function lookTheme(look: Look, base: ChartTheme = darkTheme): ChartTheme {
  const start = look.mood ? moods[look.mood] : base;
  if (!start) throw new Error(`look.mood must be one of ${LOOK_MOODS.join(", ")}, got ${JSON.stringify(look.mood)}`);
  // A daily screen reads the same every day, so it stays flat by default; a surface written out in the look wins over that rule
  const on = look.step === 2 && (look.place !== "daily" || look.surface !== undefined);
  // Without a mood, step 2 keeps a surface the base already names, otherwise the gradient
  const own = base.surface && base.surface !== "flat" ? base.surface : "gradient";
  const surface: Surface = !on ? "flat" : look.surface ?? (look.mood ? MOOD_SURFACE[look.mood] : own);
  const theme = withSurface(start, surface);
  const accented = look.accent === undefined ? theme : withAccent(theme, look.accent);
  return look.palette === "tints" ? withTints(accented) : accented;
}
