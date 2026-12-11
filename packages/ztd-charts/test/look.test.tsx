import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chart } from "../src/charts/Chart";
import { renderSpecToHTML, renderSpecToSVG } from "../src/server";
import { CHARTS, specSchema, validateSpec } from "../src/spec";
import { contrastRatio, parseColor } from "../src/theme/color";
import { ThemeProvider } from "../src/theme/context";
import { lookTheme, withSurface } from "../src/theme/look";
import { darkTheme, lightTheme, nightTheme, printTheme } from "../src/theme/tokens";

const bar = CHARTS.find((c) => c.type === "bar")!.example;

describe("lookTheme", () => {
  it("picks the mood's tokens and turns the surface on at step 2, in a daily place only when the look names one", () => {
    expect(lookTheme({ mood: "print" })).toEqual({ ...printTheme, surface: "flat" });
    expect(lookTheme({ mood: "print", step: 2 }).surface).toBe("grain");
    expect(lookTheme({ mood: "print", step: 2, place: "report" }).surface).toBe("grain");
    expect(lookTheme({ mood: "night", step: 2, place: "poster" })).toEqual(withSurface(nightTheme, "gradient"));
    expect(lookTheme({ mood: "night", step: 2, place: "daily" }).surface).toBe("flat");
    expect(lookTheme({ mood: "night", step: 2, place: "daily", surface: "grain" }).surface).toBe("grain");
    expect(lookTheme({ mood: "night", step: 1, place: "daily", surface: "grain" }).surface).toBe("flat");
    expect(lookTheme({ mood: "print", step: 1, place: "story" })).toEqual({ ...printTheme, surface: "flat" });
  });

  it("keeps the base theme without a mood", () => {
    expect(lookTheme({}, lightTheme)).toEqual({ ...lightTheme, surface: "flat" });
    expect(lookTheme({ step: 2 }, lightTheme).surface).toBe("gradient");
    expect(lookTheme({ step: 2 }).surface).toBe("gradient");
    expect(lookTheme({ step: 2 }, { ...lightTheme, surface: "grain" }).surface).toBe("grain");
  });

  it("derives the accent's dependent tokens so the contrast rules hold", () => {
    for (const mood of ["print", "night"] as const) {
      for (const accent of ["#E4572E", "#FFE066", "#1B1F3B", "rgb(0, 168, 120)"]) {
        const t = lookTheme({ mood, accent });
        expect(contrastRatio(t.accent, t.panel), `${mood} ${accent} shape`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(t.accentText, t.panel), `${mood} ${accent} text`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.accentText, t.tint, t.panel), `${mood} ${accent} text on tint`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.onAccent, t.accent), `${mood} ${accent} on accent`).toBeGreaterThanOrEqual(4.5);
        expect(parseColor(t.tint)?.[3]).toBeLessThan(1);
      }
    }
    // A colour that already reaches 3:1 is kept as given
    expect(lookTheme({ mood: "print", accent: "#E4572E" }).accent).toBe("#E4572E");
  });

  it("rejects an accent it cannot read", () => {
    expect(() => lookTheme({ accent: "brand-red" })).toThrow(/look\.accent/);
    expect(() => lookTheme({ accent: "rgba(0, 0, 0, 0.5)" })).toThrow(/look\.accent/);
  });
});

describe("spec look", () => {
  it("validates look", () => {
    expect(validateSpec({ ...bar, look: { mood: "print", step: 2, place: "report", accent: "#E4572E" } }).valid).toBe(true);
    const bad = validateSpec({ ...bar, look: { mood: "sepia", step: 3, place: "wall", accent: "red;}", palette: "greys", surface: "chrome" } as never });
    expect(bad.errors.map((e) => e.path)).toEqual(["look.mood", "look.step", "look.place", "look.palette", "look.surface", "look.accent"]);
    expect(bad.errors.every((e) => e.code === "bad_look")).toBe(true);
    expect(validateSpec({ ...bar, look: "print" as never }).errors[0]).toMatchObject({ path: "look", code: "bad_look" });
    expect(validateSpec({ ...bar, look: { tone: "warm" } as never }).warnings.some((w) => w.path === "look.tone" && w.code === "unknown_key")).toBe(true);
    // The schema lists look on every chart
    const schema = specSchema() as { $defs: Record<string, { properties: Record<string, unknown> }>; oneOf: { properties: Record<string, unknown> }[] };
    expect(Object.keys(schema.$defs.look.properties)).toEqual(["mood", "step", "place", "accent", "palette", "surface"]);
    expect(schema.oneOf.every((s) => "look" in s.properties)).toBe(true);
  });

  it("renderSpecToSVG, renderSpecToHTML and <Chart> honour look", () => {
    const spec = { ...bar, look: { mood: "night" as const, step: 2 as const } };
    const svg = renderSpecToSVG(spec);
    expect(svg).toContain(`fill="${nightTheme.panel}"`);
    expect(svg).toContain('class="ztd-sf-gradient"');
    expect(renderSpecToSVG({ ...spec, look: { ...spec.look, place: "daily" } })).not.toContain("ztd-sf");
    expect(renderSpecToHTML(spec)).toContain(`--ztd-panel: ${nightTheme.panel}`);
    // The React renderer lays the look over the surrounding theme
    const html = renderToStaticMarkup(
      <ThemeProvider theme="light">
        <Chart spec={{ ...bar, look: { step: 2, accent: "#E4572E" } }} width={480} animate={false} />
      </ThemeProvider>,
    );
    expect(html).toContain("--ztd-accent:#E4572E");
    expect(html).toContain("ztd-sf-gradient");
    // Without look the output is what it was
    expect(renderSpecToSVG(bar)).toBe(renderSpecToSVG({ ...bar, theme: "dark" }));
    expect(darkTheme.surface).toBeUndefined();
  });
});

describe("look palette: tints", () => {
  /** The accent mixed toward the card in sRGB, `share` of the accent */
  const mix = (a: string, b: string, share: number) => {
    const pa = parseColor(a)!;
    const pb = parseColor(b)!;
    return "#" + [0, 1, 2].map((i) => Math.round(pa[i] * share + pb[i] * (1 - share)).toString(16).padStart(2, "0")).join("").toUpperCase();
  };

  it("turns the three greys into shades of the accent and keeps everything else", () => {
    const plain = lookTheme({ mood: "print" });
    const t = lookTheme({ mood: "print", palette: "tints" });
    expect(t.neutralStrong.toUpperCase()).toBe(mix(plain.accent, plain.panel, 0.48));
    expect(t.neutral.toUpperCase()).toBe(mix(plain.accent, plain.panel, 0.24));
    // The lightest share steps down from .10 until accent2 and accent3 keep 3:1 on it (.09 on the print card)
    expect(t.neutralSoft.toUpperCase()).toBe(mix(plain.accent, plain.panel, 0.09));
    expect(lookTheme({ mood: "night", palette: "tints" }).neutralSoft.toUpperCase()).toBe(mix(nightTheme.accent, nightTheme.panel, 0.1));
    expect([plain.ink, plain.onInk, "#000000", "#FFFFFF"]).toContain(t.onNeutralStrong);
    const rest = (x: typeof t) => ({ ...x, neutralStrong: 0, neutral: 0, neutralSoft: 0, onNeutralStrong: 0 });
    expect(rest(t)).toEqual(rest(plain));
    // With a brand colour, the shades come from it
    const brand = lookTheme({ mood: "print", accent: "#E4572E", palette: "tints" });
    expect(brand.neutralStrong.toUpperCase()).toBe(mix(brand.accent, brand.panel, 0.48));
    // Any step and place
    expect(lookTheme({ mood: "night", step: 2, place: "daily", palette: "tints" }).neutral).toBe(lookTheme({ mood: "night", palette: "tints" }).neutral);
  });

  it("text on the new fills keeps its contrast", () => {
    const looks = [
      ...(["print", "night"] as const).map((mood) => [mood, lookTheme({ mood, palette: "tints" })] as const),
      ["light", lookTheme({ palette: "tints" }, lightTheme)] as const,
      ["dark", lookTheme({ palette: "tints" }, darkTheme)] as const,
      ["print + brand", lookTheme({ mood: "print", accent: "#E4572E", palette: "tints" })] as const,
      ["night + brand", lookTheme({ mood: "night", accent: "#2E7D32", palette: "tints" })] as const,
    ];
    for (const [name, t] of looks) {
      expect(contrastRatio(t.onNeutralStrong, t.neutralStrong), `${name} onNeutralStrong`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.ink, t.neutral), `${name} ink / neutral`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.ink, t.neutralSoft), `${name} ink / neutralSoft`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accent2, t.neutralSoft), `${name} accent2 / neutralSoft`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t.accent3, t.neutralSoft), `${name} accent3 / neutralSoft`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("look surface", () => {
  it("overrides the mood's surface at step 2 only, and turns it on in a daily place", () => {
    expect(lookTheme({ mood: "print", step: 2, surface: "gradient" }).surface).toBe("gradient");
    expect(lookTheme({ mood: "night", step: 2, place: "poster", surface: "grain" }).surface).toBe("grain");
    expect(lookTheme({ mood: "print", step: 1, surface: "gradient" }).surface).toBe("flat");
    expect(lookTheme({ mood: "print", step: 2, place: "daily", surface: "gradient" }).surface).toBe("gradient");
    expect(renderSpecToSVG({ ...bar, look: { mood: "print", step: 2, surface: "gradient" } })).toContain('class="ztd-sf-gradient"');
  });
});
