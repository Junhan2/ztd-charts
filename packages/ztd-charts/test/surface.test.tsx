import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart, Chart, ThemeProvider } from "../src";
import { GRADIENT_FLOOR, GRAIN_FLOOR } from "../src/core/surface";
import { renderSpecToHTML, renderSpecToSVG } from "../src/server";
import { CHARTS, variantSpec } from "../src/spec";
import { composite, contrastRatio, parseColor, toHex } from "../src/theme/color";
import { lookTheme, withSurface } from "../src/theme/look";
import { darkTheme, lightTheme, MOOD_SURFACE, moods, nightTheme, printTheme, type ChartTheme, type Surface } from "../src/theme/tokens";

const example = (type: string) => CHARTS.find((c) => c.type === type)!.example;
const svgOf = (type: string, theme: Partial<ChartTheme>) => renderSpecToSVG(example(type), { theme });
/** Charts whose marks encode a value by colour: a surface has no effect there */
const OPT_OUT = ["heatmap", "calendar", "cohort", "choropleth", "tileMap", "horizon", "bullet"];
/** Examples drawn as lines: every point is a value, so no surface reaches them. The sparkTable example shows trends without value bars */
const LINE_ONLY = ["line", "bump", "sparkline", "slope", "parallel", "radar", "sparkTable"];
const SHAPE = /<(?:path|rect|circle|ellipse|polygon)\b(?![^>]*fill="transparent")[^>]*>/;

/** Whether some shape in the markup is matched by the surface rule: a shape with a mark class, or a filled shape inside a ztd-mark group */
function hasSurfaceMark(svg: string): boolean {
  if (/<(?:path|rect|circle|ellipse|polygon)\b[^>]*class="[^"]*\bztd-(?:mark|sfm)\b/.test(svg)) return true;
  for (const m of svg.matchAll(/<g\b[^>]*class="[^"]*\bztd-mark\b[^"]*"[^>]*>/g)) {
    const inner = svg.slice(m.index! + m[0].length, svg.indexOf("</g>", m.index!));
    if (SHAPE.test(inner)) return true;
  }
  return false;
}

/** Whether the svg carries the surface's class and a shape its rules reach */
const takes = (svg: string, surface: Surface) => new RegExp(`class="ztd-sf-${surface}(?:-x)?"`).test(svg) && hasSurfaceMark(svg);

describe("mark surfaces", () => {
  it("a surface adds its class, defs and scoped style to the server SVG", () => {
    const g = svgOf("bar", { ...lightTheme, surface: "gradient" });
    expect(g).toContain('class="ztd-sf-gradient"');
    expect(g).toContain('<mask id="ztd-sf-gradient"');
    expect(g).toContain('<mask id="ztd-sf-gradient-r"');
    expect(g).toContain(`stop-opacity="${GRADIENT_FLOOR}"`);
    expect(g).toMatch(/<style>\.ztd-sf-gradient \.ztd-mark path/);
    const grain = svgOf("waffle", { ...lightTheme, surface: "grain" });
    expect(grain).toMatch(/<filter id="ztd-sf-grainn"[\s\S]*<feTurbulence/);
    expect(grain).toContain(`stop-opacity="${GRAIN_FLOOR}"`);
    expect(grain).toContain("filter:url(#ztd-sf-grainn);mask:url(#ztd-sf-grain)");
    // Horizontal bars fade along their length
    expect(renderSpecToSVG({ ...example("bar"), options: { orientation: "horizontal" } }, { theme: { ...lightTheme, surface: "gradient" } })).toContain('class="ztd-sf-gradient-x"');
    // The browser HTML (CSS variables) carries the same block
    expect(renderSpecToHTML(example("bar"), { theme: { ...darkTheme, surface: "gradient" } })).toMatch(/<style>\.ztd-sf-gradient /);
  });

  it("bars below their baseline fade the other way", () => {
    const spec = { type: "bar", data: [{ q: "A", v: 4 }, { q: "B", v: -3 }], encoding: { x: "q", y: "v" } };
    const on = renderSpecToSVG(spec, { theme: { ...lightTheme, surface: "gradient" } });
    expect(on.match(/class="ztd-mark ztd-rev"/g)).toHaveLength(1);
    expect(on).toContain("{mask:url(#ztd-sf-gradient-r)}");
    expect(renderSpecToSVG(spec, { theme: lightTheme })).not.toContain("ztd-rev");
  });

  it("dither lays a dot screen and a fade filter on filled marks and leaves circles solid", () => {
    const look = { mood: "print", step: 2, surface: "dither" } as const;
    const bar = renderSpecToSVG({ ...example("bar"), look });
    expect(bar).toContain('class="ztd-sf-dither"');
    // The mask's region stays around each mark (objectBoundingBox, the default), its content in user space
    expect(bar).toMatch(/<mask id="ztd-sf-dithers" x="-.5" y="-.5" width="2" height="2"[^>]*><rect [^>]*fill="url\(#ztd-sf-ditherp\)"/);
    expect(bar).not.toMatch(/<mask id="ztd-sf-dithers"[^>]*maskUnits=/);
    expect(bar).toMatch(/<filter id="ztd-sf-dither" [^>]*primitiveUnits="objectBoundingBox"/);
    expect(bar).toMatch(/\.ztd-sf-dither \.ztd-mark rect[^{]*\{mask:url\(#ztd-sf-dithers\);filter:url\(#ztd-sf-dither\)\}/);
    // Beeswarm dots carry ztd-sfm, which the other surfaces reach; no dither rule names a circle or a bare ztd-sfm
    const swarm = renderSpecToSVG({ ...example("beeswarm"), look });
    expect(swarm).toContain('<circle class="ztd-sfm"');
    const rules = /<style>(\.ztd-sf-dither[^<]*)<\/style>/.exec(swarm)?.[1];
    expect(rules).toContain("path.ztd-sfm");
    expect(rules).not.toMatch(/circle|ellipse| \.ztd-sfm/);
  });

  it("text on a dithered mark takes an edge in that mark's colour, on no other surface", () => {
    const edge = 'stroke-width="3" stroke-linejoin="round" paint-order="stroke"';
    for (const type of ["bar", "pie", "treemap", "sunburst", "marimekko", "segmented", "stream", "timeline"]) {
      const svg = renderSpecToSVG({ ...example(type), look: { mood: "night", step: 2, surface: "dither" } }, { width: 600 });
      const colors = [...svg.matchAll(new RegExp(`<g stroke="([^"]+)" ${edge}>(?:<g [^>]*>)?<text`, "g"))].map((m) => m[1]);
      expect(colors.length, type).toBeGreaterThan(0);
      for (const c of colors) expect(svg, `${type} ${c}`).toContain(`fill="${c}"`);
      expect(renderSpecToSVG({ ...example(type), look: { mood: "night", step: 2, surface: "grain" } }, { width: 600 }), type).not.toContain(edge);
    }
  });

  it("every chart takes a surface unless it encodes a value by colour or is drawn as lines", () => {
    const missing: string[] = [];
    const lined: string[] = [];
    for (const c of CHARTS) {
      for (const surface of ["gradient", "grain"] as const) {
        const svg = renderSpecToSVG(c.example, { theme: { ...lightTheme, surface } });
        if (OPT_OUT.includes(c.type)) expect(svg, c.type).not.toContain("ztd-sf");
        else if (LINE_ONLY.includes(c.type) === takes(svg, surface)) (LINE_ONLY.includes(c.type) ? lined : missing).push(`${c.type} ${surface}`);
      }
    }
    expect(missing).toEqual([]);
    expect(lined).toEqual([]);
    // With value bars, a spark table's bars take the surface
    expect(takes(renderSpecToSVG(variantSpec(CHARTS.find((c) => c.type === "sparkTable")!, "ranked")!, { theme: { ...lightTheme, surface: "grain" } }), "grain")).toBe(true);
  });

  it("flat, absent and opted-out charts carry no surface markup", () => {
    for (const s of ["flat", undefined] as (Surface | undefined)[]) {
      const out = svgOf("bar", { ...lightTheme, surface: s });
      expect(out).toBe(svgOf("bar", lightTheme));
      expect(out).not.toContain("ztd-sf");
      expect(out).not.toContain("<style>");
    }
    const optOut = OPT_OUT.map(example);
    optOut.push(variantSpec(CHARTS.find((c) => c.type === "scatter")!, "hex")!);
    for (const spec of optOut) {
      for (const surface of ["gradient", "grain"] as const) {
        const out = renderSpecToSVG(spec, { theme: { ...darkTheme, surface } });
        expect(out, `${spec.type} ${surface}`).not.toContain("ztd-sf");
        expect(out).toBe(renderSpecToSVG(spec, { theme: darkTheme }));
      }
    }
  });

  it("text on a mark keeps 4.5:1 at the faded end", () => {
    for (const [t, floor] of [[printTheme, GRAIN_FLOOR], [printTheme, GRADIENT_FLOOR], [lightTheme, GRADIENT_FLOOR], [nightTheme, GRADIENT_FLOOR], [nightTheme, GRAIN_FLOOR], [darkTheme, GRADIENT_FLOOR]] as const) {
      const panel = parseColor(t.panel)!;
      const faded = (fill: string) => {
        const c = parseColor(fill)!;
        return toHex(composite([c[0], c[1], c[2], floor], panel));
      };
      for (const [text, fill] of [["onAccent", "accent"], ["onInk", "ink"], ["onNeutralStrong", "neutralStrong"], ["ink", "neutral"]] as const) {
        expect(contrastRatio(t[text], faded(t[fill])), `${t.name} ${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("moods are flat themselves and name their step-2 surface", () => {
    for (const [name, t] of Object.entries(moods)) {
      expect(t.surface ?? "flat", name).toBe("flat");
      expect(svgOf("bar", { ...t, surface: MOOD_SURFACE[name as keyof typeof moods] })).toContain(`ztd-sf-${MOOD_SURFACE[name as keyof typeof moods]}`);
    }
  });

  it("in React a surface draws only with its renderer (withSurface, lookTheme); JSON themes get it from the spec renderers", () => {
    const rows = [{ q: "A", v: 4 }, { q: "B", v: 6 }];
    const bar = (theme: Partial<ChartTheme>) => renderToStaticMarkup(<ThemeProvider theme={theme}><BarChart data={rows} x="q" y="v" animate={false} /></ThemeProvider>);
    const named = bar({ ...lightTheme, surface: "grain" });
    expect(named).not.toContain("ztd-sf");
    expect(named).not.toContain("ztd-mark ztd-rev");
    expect(bar(withSurface(lightTheme, "grain"))).toContain('class="ztd-svg ztd-sf-grain"');
    expect(bar(lookTheme({ step: 2, place: "report" }, lightTheme))).toContain('class="ztd-svg ztd-sf-gradient"');
    expect(withSurface(lightTheme, "flat")).not.toHaveProperty("drawSurface");
    // A spec's theme is JSON, so it names the surface only: the server and <Chart spec> attach the renderer
    const spec = { ...example("bar"), theme: { surface: "grain" } };
    expect(renderSpecToSVG(spec as never)).toContain('class="ztd-sf-grain"');
    expect(renderToStaticMarkup(<Chart spec={spec as never} animate={false} />)).toContain("ztd-sf-grain");
    // The renderer is a function: CSS variables and JSON leave it out
    expect(JSON.stringify(withSurface(lightTheme, "grain"))).not.toContain("drawSurface");
  });

  it("default-theme output of a few charts is unchanged", () => {
    const sha = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 12);
    expect(["bar", "line", "donut", "heatmap"].map((t) => sha(renderSpecToSVG(example(t))))).toEqual(GUARD);
  });
});

/** sha1 prefixes of the dark-theme SVGs of bar, line, donut and heatmap before surfaces existed */
const GUARD = ["8f53003cfa01", "d4dcc2d7321e", "5e16077abad7", "410c40424711"];
