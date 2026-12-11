import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chart } from "../src/charts/Chart";
import { colorScaleOf, heatAccent, heatColor, scaleSwatch } from "../src/core/palette";
import { renderSpecToHTML, renderSpecToSVG } from "../src/server";
import { CHARTS, validateSpec } from "../src/spec";
import { COLOR_SCALE_TYPES } from "../src/spec/meta";
import { contrastRatio } from "../src/theme/color";
import { makePainter, ThemeProvider } from "../src/theme/context";
import { withHeatAccent } from "../src/theme/look";
import { darkTheme, lightTheme, minimalDarkTheme, minimalLightTheme, nightTheme, printTheme } from "../src/theme/tokens";

const LIGHT = ["#FAF5D3", "#F9DC82", "#FEB43A", "#F77F00", "#E53E09", "#B91319", "#80041A"];
const DARK = ["#4D1C1A", "#811E1B", "#BC2A12", "#E35D00", "#F69900", "#FBCA43", "#FEED8C"];
const TYPES = ["heatmap", "calendar", "cohort", "choropleth", "tileMap"];
const example = (type: string) => CHARTS.find((c) => c.type === type)!.example;

describe("heat colour scale", () => {
  it("runs through the seven stops of the card's side, linear in sRGB between them", () => {
    LIGHT.forEach((s, i) => expect(heatColor(lightTheme.panel, i / 6).toUpperCase()).toBe(s));
    DARK.forEach((s, i) => expect(heatColor(darkTheme.panel, i / 6).toUpperCase()).toBe(s));
    // Halfway between the first two light stops
    expect(heatColor(lightTheme.panel, 1 / 12).toUpperCase()).toBe("#FAE9AB");
  });

  it("text on every stop keeps 4.5:1", () => {
    for (const theme of [lightTheme, darkTheme, minimalLightTheme, minimalDarkTheme, printTheme, nightTheme]) {
      const p = makePainter(theme, false);
      for (let i = 0; i <= 6; i++) {
        const s = scaleSwatch(p, i / 6, 0.08, colorScaleOf(undefined, undefined, undefined, "heat"));
        expect(s.opacity).toBe(1);
        expect(contrastRatio(s.text, s.raw), `${theme.name} stop ${i}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("the five cell charts take it, and without the option they draw as before", () => {
    for (const type of TYPES) {
      const spec = example(type);
      const heat = renderSpecToSVG({ ...spec, options: { ...spec.options, colorScale: "heat" } }, { theme: "light" });
      expect(heat, type).toMatch(/#80041A|#B91319|#E53E09/i);
      expect(renderSpecToSVG(spec, { theme: "light" }), type).not.toMatch(/#80041A|#B91319/i);
      expect(validateSpec({ ...spec, options: { ...spec.options, colorScale: "heat" } }).errors, type).toEqual([]);
    }
    expect(validateSpec({ ...example("heatmap"), options: { colorScale: "fire" } }).errors.map((e) => e.path)).toContain("options.colorScale");
  });

  it("with colorCenter, values below the centre stay grey and values above take the heat scale", () => {
    const p = makePainter(lightTheme, false);
    const scale = colorScaleOf(undefined, 0, undefined, "heat");
    expect(scaleSwatch(p, -1, 0.08, scale).fill).toBe(lightTheme.neutralStrong);
    expect(scaleSwatch(p, 1, 0.08, scale).raw.toUpperCase()).toBe(LIGHT[6]);
  });

  it("a card drawn from the spec takes its accent from the scale, unless the look names a brand colour", () => {
    // The list the renderers go by is the set of charts that have the option
    expect(CHARTS.filter((c) => c.options.some((o) => o.name === "colorScale")).map((c) => c.type).sort()).toEqual([...COLOR_SCALE_TYPES].sort());
    for (const base of [lightTheme, darkTheme, printTheme, nightTheme]) {
      // The accent is the scale at .64
      expect(heatAccent(base.panel)).toBe(heatColor(base.panel, 0.64).toUpperCase());
      const t = withHeatAccent(base);
      expect(t.accent.toUpperCase(), base.name).toBe(heatAccent(base.panel).toUpperCase());
      // Only the accent, its text colour and its tint change: text on cells is picked among the theme's text colours, so it stays
      expect({ ...t, accent: 0, accentText: 0, tint: 0 }, base.name).toEqual({ ...base, accent: 0, accentText: 0, tint: 0 });
      expect(contrastRatio(t.onAccent, t.accent), `${base.name} text on the accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentText, t.panel), `${base.name} text`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentText, t.tint, t.panel), `${base.name} text on the chip`).toBeGreaterThanOrEqual(4.5);
      expect(withHeatAccent(t)).toEqual(t);
    }
    const heat = { ...example("heatmap"), options: { ...example("heatmap").options, colorScale: "heat" } };
    const text = withHeatAccent(lightTheme).accentText;
    // The server SVG: the card's number and its level chip
    const svg = renderSpecToSVG(heat as never, { theme: "light" });
    expect(svg).toContain(`font-weight="700" fill="${text}">10</text>`);
    expect(svg).not.toContain(lightTheme.accentText);
    expect(renderSpecToSVG(example("heatmap"), { theme: "light" })).toContain(`fill="${lightTheme.accentText}">10</text>`);
    // A brand colour stays
    expect(renderSpecToSVG({ ...heat, look: { accent: "#7A3FF2" } } as never, { theme: "light" })).not.toContain(text);
    // Without a card nothing follows the accent, so the drawing is the one the chart makes with the theme as it is
    expect(renderToStaticMarkup(<ThemeProvider theme="light"><Chart spec={{ ...heat, card: undefined } as never} width={480} animate={false} /></ThemeProvider>).match(/data-ztd-theme/g)).toHaveLength(1);
    // React: one wrapper with the scale's accent; the HTML page sets it once for the whole page
    const html = renderToStaticMarkup(<ThemeProvider theme="light"><Chart spec={heat as never} width={480} animate={false} /></ThemeProvider>);
    expect(html).toContain(`--ztd-accent-text:${text}`);
    expect(renderToStaticMarkup(<ThemeProvider theme="light"><Chart spec={example("heatmap")} width={480} animate={false} /></ThemeProvider>)).not.toContain(text);
    expect(renderSpecToHTML(heat as never, { theme: "light" }).match(/data-ztd-theme/g)).toHaveLength(1);
  });
});
