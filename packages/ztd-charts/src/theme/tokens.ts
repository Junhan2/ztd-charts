import type { ReactElement } from "react";

/**
 * Color, font and corner radius tokens.
 * The light theme has white cards with a sky accent; the dark theme has ink-black cards with a lime accent.
 * The secondary accent accent2 is a pink in the same tone as the accent color, and accent3 is the other theme's accent color (lime in light, sky in dark).
 * The landing page uses these two themes as is, so the landing page, docs, CLI and MCP renders and user code all show the same colors.
 * Corners follow the landing page's nested radii (28/18/14): 18px for cards, 14px for code blocks.
 */
export interface ChartTheme {
  name: string;
  /** Page background */
  bg: string;
  /** Card background */
  panel: string;
  /** Body text, and shapes with secondary emphasis */
  ink: string;
  /** Secondary text. Passes WCAG AA (4.5:1) on the card background */
  muted: string;
  /** Faint non-text marks (axes, auxiliary lines) */
  dim: string;
  /** The single accent */
  accent: string;
  /** Accent color for text. Passes AA on the card background */
  accentText: string;
  /** Text on the accent color */
  onAccent: string;
  /** Secondary accent 1 (pink). For a small outcome placed beside the accent color (the first front-row series of the skyline). Shapes reach 3:1 on the card and neutralSoft */
  accent2: string;
  /** Secondary accent 2 (lime in light, sky in dark). The second front-row series of the skyline. Shapes reach 3:1 on the card and neutralSoft */
  accent3: string;
  /** Text on ink-colored shapes */
  onInk: string;
  /** Borders, gridlines */
  line: string;
  /** Auxiliary lines, tracks */
  line2: string;
  /** Default fill for the other items */
  neutral: string;
  /** A fill darker than neutral */
  neutralStrong: string;
  /** Text on neutralStrong */
  onNeutralStrong: string;
  /** A fill lighter than neutral, tracks */
  neutralSoft: string;
  /** Hovered or focused background */
  lift: string;
  /** Light accent background (intermediate badge) */
  tint: string;
  fontFamily: string;
  monoFamily: string;
  /** Card and button corner radius (px) */
  radius: number;
  /** Code block corner radius (px) */
  radiusCode: number;
  /** Corner radius of small shapes (cells, bars) (px). The built-in themes use 0, so bars and cells are square; set it to round them */
  radiusMark: number;
  /**
   * Surface of the data marks: "flat" (default, also when absent), "gradient" (each mark fades toward its base), "grain" (a fine print texture in the mark's own colour),
   * "dither" (a fine dot screen in each mark's own colour, fading toward its base).
   * Series lines keep their flat colour, and charts whose marks encode a value by colour stay flat. Not a colour token.
   * In React the name alone has no effect: build the theme with withSurface or lookTheme, which also set drawSurface. renderSpecToSVG, renderSpecToHTML and <Chart spec> do that themselves
   */
  surface?: Surface;
  /** Draws the surface that `surface` names. Set by withSurface and lookTheme, so a chart drawn without a surface carries none of its code. Not a colour token and never serialized */
  drawSurface?: SurfaceRenderer;
}

export type Surface = "flat" | "gradient" | "grain" | "dither";

/** Renders a surface's defs and scoped style inside the chart svg */
export type SurfaceRenderer = (props: { surface: Exclude<Surface, "flat">; axis?: "x" | "y" }) => ReactElement;

export type ColorToken = Exclude<keyof ChartTheme, "name" | "fontFamily" | "monoFamily" | "radius" | "radiusCode" | "radiusMark" | "surface" | "drawSurface">;

export const COLOR_TOKENS: readonly ColorToken[] = [
  "bg",
  "panel",
  "ink",
  "muted",
  "dim",
  "accent",
  "accentText",
  "onAccent",
  "accent2",
  "accent3",
  "onInk",
  "line",
  "line2",
  "neutral",
  "neutralStrong",
  "onNeutralStrong",
  "neutralSoft",
  "lift",
  "tint",
];

export const DEFAULT_FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, -apple-system, sans-serif';
export const DEFAULT_MONO = '"Roboto Mono", "Share Tech Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

/** Default dark theme: ink-black cards with a lime accent. Lime is bright enough for text on ink black, so accentText is the same color */
export const darkTheme: ChartTheme = {
  name: "dark",
  bg: "#14171B",
  panel: "#14171B",
  ink: "#F1F3F5",
  muted: "#A3ABB5",
  dim: "#5B636D",
  accent: "#D6FD70",
  accentText: "#D6FD70",
  onAccent: "#14171B",
  accent2: "#FF8CC1",
  accent3: "#38C6F6",
  onInk: "#14171B",
  line: "#2A2F36",
  line2: "#22272D",
  neutral: "#3A414A",
  neutralStrong: "#5F6772",
  onNeutralStrong: "#F1F3F5",
  neutralSoft: "#262B31",
  lift: "#1D2126",
  tint: "rgba(214, 253, 112, 0.14)",
  fontFamily: DEFAULT_FONT,
  monoFamily: DEFAULT_MONO,
  radius: 18,
  radiusCode: 14,
  radiusMark: 0,
};

/** Light theme: white cards with a sky accent. The sky blue (#38C6F6) is deepened so shapes pass 3:1 on white, and text uses an even deeper accentText */
export const lightTheme: ChartTheme = {
  name: "light",
  bg: "#FFFFFF",
  panel: "#FFFFFF",
  ink: "#14171B",
  muted: "#5D6570",
  dim: "#B3B9C2",
  accent: "#0B8FD8",
  accentText: "#006DA8",
  onAccent: "#14171B",
  accent2: "#D8488C",
  accent3: "#659815",
  onInk: "#FFFFFF",
  line: "#E6E9ED",
  line2: "#F0F2F5",
  neutral: "#D5DAE0",
  neutralStrong: "#9AA3AE",
  onNeutralStrong: "#14171B",
  neutralSoft: "#EEF1F4",
  lift: "#F4F6F8",
  tint: "rgba(11, 143, 216, 0.12)",
  fontFamily: DEFAULT_FONT,
  monoFamily: DEFAULT_MONO,
  radius: 18,
  radiusCode: 14,
  radiusMark: 0,
};

/**
 * Minimal preset, light: an indigo accent with cool slate grays. Unlike the default light theme, gray shapes (neutral) and auxiliary lines (dim) reach 3:1 on the white card.
 * accent2 and accent3 are sky and emerald one step deeper than their 500 shades, so shapes reach 3:1 on the card and on neutralSoft. Opt in with theme={minimalLightTheme}; corners stay as in the default themes
 */
export const minimalLightTheme: ChartTheme = {
  name: "minimal-light",
  bg: "#FFFFFF",
  panel: "#FFFFFF",
  ink: "#14171B",
  muted: "#5D6570",
  dim: "#87919E",
  accent: "#4F46E5",
  accentText: "#4338CA",
  onAccent: "#FFFFFF",
  accent2: "#0284C7",
  accent3: "#059669",
  onInk: "#FFFFFF",
  line: "#E6E9ED",
  line2: "#F0F2F5",
  neutral: "#8B95A3",
  neutralStrong: "#616B78",
  onNeutralStrong: "#FFFFFF",
  neutralSoft: "#EEF1F4",
  lift: "#F4F6F8",
  tint: "rgba(79, 70, 229, 0.12)",
  fontFamily: DEFAULT_FONT,
  monoFamily: DEFAULT_MONO,
  radius: 18,
  radiusCode: 14,
  radiusMark: 0,
};

/**
 * Minimal preset, dark: the same hues one step lighter on the ink-black card. Gray shapes and auxiliary lines also reach 3:1 on the card.
 * neutralStrong sits below the accent in lightness, so the highlight and the strong gray do not read as one color
 */
export const minimalDarkTheme: ChartTheme = {
  name: "minimal-dark",
  bg: "#14171B",
  panel: "#14171B",
  ink: "#F1F3F5",
  muted: "#A3ABB5",
  dim: "#6B7480",
  accent: "#818CF8",
  accentText: "#818CF8",
  onAccent: "#14171B",
  accent2: "#38BDF8",
  accent3: "#34D399",
  onInk: "#14171B",
  line: "#2A2F36",
  line2: "#22272D",
  neutral: "#5F6772",
  neutralStrong: "#7D8794",
  onNeutralStrong: "#14171B",
  neutralSoft: "#262B31",
  lift: "#1D2126",
  tint: "rgba(129, 140, 248, 0.14)",
  fontFamily: DEFAULT_FONT,
  monoFamily: DEFAULT_MONO,
  radius: 18,
  radiusCode: 14,
  radiusMark: 0,
};

/** A mood: a base theme with a few tokens changed. Each call is marked pure, so a bundle drops the moods it does not use (a plain spread at module level would be kept) */
const mood = (base: ChartTheme, changed: Partial<ChartTheme>): ChartTheme => ({ ...base, ...changed });

/**
 * Print mood: the light theme on an off-white sheet with slightly softer neutrals and square marks. Colours of the data stay the light theme's.
 * Opt in with theme={printTheme}. At step 2 its marks take the grain surface (MOOD_SURFACE)
 */
export const printTheme: ChartTheme = /* @__PURE__ */ mood(lightTheme, {
  name: "print",
  bg: "#F2F2EE",
  panel: "#FBFBF8",
  line: "#E8E8E3",
  line2: "#F0F0EC",
  neutral: "#D9DBDD",
  neutralStrong: "#A1A6AB",
  neutralSoft: "#EFEFEB",
  lift: "#F5F5F1",
});

/** Night mood: the dark theme on a deeper ink, with rounder marks. At step 2 its marks take the gradient surface */
export const nightTheme: ChartTheme = /* @__PURE__ */ mood(darkTheme, { name: "night", bg: "#0C0E11", panel: "#101317", radiusMark: 4 });

/** The moods by name */
export const moods = { print: printTheme, night: nightTheme } as const;
export type MoodName = keyof typeof moods;
/** The surface each mood's marks take at step 2 (at step 1 every mood is flat) */
export const MOOD_SURFACE: Readonly<Record<MoodName, Exclude<Surface, "flat">>> = { print: "grain", night: "gradient" };

export const themes = { dark: darkTheme, light: lightTheme } as const;
export type ThemeName = keyof typeof themes;

/** A token name as a CSS variable name: accentText -> --ztd-accent-text */
export function cssVarName(key: string): string {
  return `--ztd-${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
}

/** A theme as a CSS variables object */
export function themeToCssVars(theme: Partial<ChartTheme>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of COLOR_TOKENS) {
    const v = theme[k];
    if (typeof v === "string") out[cssVarName(k)] = v;
  }
  if (theme.fontFamily) out["--ztd-font"] = theme.fontFamily;
  if (theme.monoFamily) out["--ztd-mono"] = theme.monoFamily;
  if (theme.radius !== undefined) out["--ztd-radius"] = `${theme.radius}px`;
  if (theme.radiusCode !== undefined) out["--ztd-radius-code"] = `${theme.radiusCode}px`;
  if (theme.radiusMark !== undefined) out["--ztd-radius-mark"] = `${theme.radiusMark}px`;
  return out;
}

/** A CSS string such as `:root { --ztd-...: ... }`. `<` becomes a CSS escape (\3c), so it cannot close the tag even inside <style> */
export function themeToCss(theme: ChartTheme, selector = ":root"): string {
  const vars = themeToCssVars(theme);
  return `${selector} {\n${Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n")}\n}`.replace(/</g, "\\3c ");
}

export function mergeTheme(base: ChartTheme, over?: Partial<ChartTheme> | null): ChartTheme {
  if (!over) return base;
  const out: ChartTheme = { ...base };
  for (const k of Object.keys(over) as (keyof ChartTheme)[]) {
    const v = over[k];
    if (v !== undefined) (out as unknown as Record<string, unknown>)[k] = v;
  }
  return out;
}
