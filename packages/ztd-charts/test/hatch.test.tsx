import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chart, autoLegend } from "../src/charts/Chart";
import { HATCH_OPACITY, hatchPick, saysNotFinal, saysPlanned } from "../src/core/hatch";
import { renderSpecToSVG } from "../src/server";
import { CHARTS, validateSpec } from "../src/spec";
import { legendToggles } from "../src/spec/meta";
import { mixHex } from "../src/theme/color";
import { darkTheme, lightTheme } from "../src/theme/tokens";

// Stacked bars: Q1 to Q4, Domestic (neutral) under Overseas (accent)
const bar = CHARTS.find((c) => c.type === "bar")!.example;
const spec = (hatch: unknown, more: Record<string, unknown> = {}) => ({ ...bar, options: { ...bar.options, hatch, ...more } }) as typeof bar;
const draw = (hatch: unknown, theme: "light" | "dark" = "light") => renderSpecToSVG(spec(hatch), { theme });
/** The stripes of the hatched marks, in document order: [colour, opacity] of each */
const stripes = (svg: string) => [...svg.matchAll(/<g mask="url\(#ztd-hatch\)"><path [^>]*fill="([^"]+)" fill-opacity="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]);

describe("hatch", () => {
  it("names pick a category, a series, or the segment where both meet", () => {
    expect(stripes(draw(["Q4"]))).toHaveLength(2);
    expect(stripes(draw(["Q3", "Q4"]))).toHaveLength(4);
    expect(stripes(draw(["Domestic"]))).toHaveLength(4);
    expect(stripes(draw(["Q4", "Overseas"]))).toHaveLength(1);
    // "last" is the last category, whatever its name
    expect(draw(["last"])).toBe(draw(["Q4"]));
    // One mask for every hatched mark of the chart
    expect(draw(["Domestic"]).match(/<mask id="ztd-hatch"/g)).toHaveLength(1);
    const pick = hatchPick(["b", "y", "nope"], ["a", "b"], ["x", "y"])!;
    expect([pick.has(1, 1), pick.has(1, 0), pick.has(0, 1)]).toEqual([true, false, false]);
    expect(pick.names).toEqual(["b", "y"]);
    expect(hatchPick(["last"], ["a", "b"], ["x", "last"])!.names).toEqual(["b", "last"]);
  });

  it("draws exactly as before without names, or with names that match nothing", () => {
    const plain = renderSpecToSVG(bar, { theme: "light" });
    expect(plain).not.toContain("ztd-hatch");
    expect(draw([])).toBe(plain);
    expect(draw(["Q9"])).toBe(plain);
    expect(hatchPick(["Q9"], ["Q1"], ["Domestic"])).toBeNull();
  });

  it("stripes take the colour of text on the mark, and a label on them gets an edge in the mark's colour", () => {
    // Dark theme: light text on the neutral segment, dark text on the accent one
    expect(stripes(draw(["Q4"], "dark"))).toEqual([[darkTheme.ink, HATCH_OPACITY], [darkTheme.onAccent, HATCH_OPACITY]]);
    const svg = draw(["Q4"]);
    // Thin lines far apart: 1.4px in every 7px, at 45 degrees
    expect(svg).toContain('<pattern id="ztd-hatchp" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.4" height="7" fill="#fff"/></pattern>');
    expect(svg.match(/<g stroke="[^"]+" stroke-width="3" stroke-linejoin="round" paint-order="stroke"><text/g)).toHaveLength(2);
    expect(svg).toContain(`<g stroke="${lightTheme.accent}" stroke-width="3"`);
    // The line between stacked segments is drawn again on the stripes, so it does not look dashed under them
    expect(svg.match(new RegExp(`fill-opacity="${HATCH_OPACITY}" stroke="${lightTheme.panel}" stroke-width="1"`, "g"))).toHaveLength(2);
    // With a surface, the stripes sit inside the mark's group, where the surface rule reaches them too
    const print = renderSpecToSVG({ ...spec(["Q4"]), look: { mood: "print", step: 2 } });
    expect(print).toContain('class="ztd-sf-grain"');
    expect(stripes(print)).toHaveLength(2);
  });

  it("a hatched series carries the stripes on its legend mark, unless a category narrows it to one segment", () => {
    const mark = new RegExp(`<rect [^>]*width="14" height="14"[^>]*fill-opacity="${HATCH_OPACITY}" mask="url\\(#ztd-hatch\\)"/>`, "g");
    expect(draw(["Domestic"]).match(mark)).toHaveLength(1);
    expect(draw(["Q4", "Domestic"]).match(mark)).toBeNull();
    expect(draw(["last", "Domestic"]).match(mark)).toBeNull();
    expect(draw(["Q4"]).match(mark)).toBeNull();
    // A mixed grey (the fourth series of five): the chart and the legend name the same stripe colour, the theme's ink
    const five = { type: "bar", data: ["A", "B", "C", "D", "E"].map((team, i) => ({ q: "Q1", team, v: 10 + i })), encoding: { x: "q", y: "v", series: "team" }, options: { layout: "stacked", hatch: ["D"] }, card: { legend: "auto" as const } };
    const svg5 = renderSpecToSVG(five, { theme: "dark" });
    expect(stripes(svg5)).toEqual([[darkTheme.ink, HATCH_OPACITY]]);
    expect(svg5).toContain(`height="14" rx="2" fill="${darkTheme.ink}" fill-opacity="${HATCH_OPACITY}" mask="url(#ztd-hatch)"/>`);
    // The browser card draws the same stripes in CSS
    expect(renderToStaticMarkup(<Chart spec={spec(["Domestic"])} />).match(/repeating-linear-gradient\(135deg/g)).toHaveLength(1);
  });

  it("names the hatched parts in the description", () => {
    expect(draw(["Q4", "Overseas", "Q9"])).toContain("2 series (Domestic, Overseas). Hatched: Q4, Overseas.</desc>");
    expect(renderSpecToSVG(spec(["Q4"], { locale: "ko" }))).toContain("빗금 표시: Q4.</desc>");
  });

  it("pie and donut slices take the same names, with stripes on their legend marks and an edge on slice labels", () => {
    const donut = CHARTS.find((c) => c.type === "donut")!.example;
    const ring = renderSpecToSVG({ ...donut, options: { ...donut.options, hatch: ["last"] } }, { theme: "light" });
    expect(stripes(ring)).toHaveLength(1);
    // The donut's own legend row, and the description
    expect(ring.match(/<rect [^>]*width="10" height="10"[^>]*mask="url\(#ztd-hatch\)"/g)).toHaveLength(1);
    expect(ring).toContain("Hatched: Call.</desc>");
    expect(renderSpecToSVG({ ...donut, options: { ...donut.options, hatch: ["Nope"] } }, { theme: "light" })).toBe(renderSpecToSVG(donut, { theme: "light" }));
    const pie = CHARTS.find((c) => c.type === "pie")!.example;
    const named = renderSpecToSVG({ ...pie, options: { ...pie.options, hatch: ["Mobile"], labelMode: "label" } }, { theme: "light" });
    expect(stripes(named)).toHaveLength(1);
    // The name written on the hatched slice, and the card legend mark
    expect(named.match(/paint-order="stroke"><text/g)).toHaveLength(1);
    expect(named.match(/<rect [^>]*width="14" height="14"[^>]*mask="url\(#ztd-hatch\)"/g)).toHaveLength(1);
  });

  it("an area chart hatches named series, with the legend mark and the description", () => {
    const area = CHARTS.find((c) => c.type === "area")!.example;
    const withHatch = (hatch: string[], more: Record<string, unknown> = {}) => ({ ...area, options: { ...area.options, hatch, ...more } });
    const svg = renderSpecToSVG(withHatch(["Direct"]), { theme: "light" });
    expect(stripes(svg)).toHaveLength(1);
    expect(svg.match(/<rect [^>]*width="14" height="14"[^>]*mask="url\(#ztd-hatch\)"/g)).toHaveLength(1);
    expect(svg).toContain("Hatched: Direct.</desc>");
    expect(stripes(renderSpecToSVG(withHatch(["Search", "Referral"], { stack: "none" }), { theme: "dark" }))).toHaveLength(2);
    // Area charts hatch series only: an x value draws nothing and validateSpec says so
    expect(renderSpecToSVG(withHatch(["Dec"]), { theme: "light" })).toBe(renderSpecToSVG(area, { theme: "light" }));
    expect(validateSpec(withHatch(["Dec", "Direct"])).warnings.map((w) => `${w.code}: ${w.message}`)).toEqual(['hatch_not_found: Could not find "Dec" to hatch among the series']);
  });

  it('"forecast" among the names is the range of the forecast annotation, on bars and on areas', () => {
    const fore = { annotations: [{ type: "forecast", from: "Q3" }] };
    // Bars: Q3 and Q4, both series; with a series named, only that series there
    expect(stripes(renderSpecToSVG(spec(["forecast"], fore), { theme: "light" }))).toHaveLength(4);
    expect(stripes(renderSpecToSVG(spec(["forecast", "Overseas"], fore), { theme: "light" }))).toHaveLength(2);
    expect(renderSpecToSVG(spec(["forecast"], fore), { theme: "light" })).toContain("Hatched: Q3, Q4.");
    // Without the word a forecast annotation draws as before, and the word without an annotation names nothing
    expect(renderSpecToSVG({ ...bar, options: { ...bar.options, ...fore } }, { theme: "light" })).not.toContain("ztd-hatch");
    expect(draw(["forecast"])).toBe(renderSpecToSVG(bar, { theme: "light" }));
    expect(validateSpec(spec(["forecast"])).warnings.map((w) => w.code)).toEqual(["hatch_not_found"]);
    expect(validateSpec(spec(["forecast"], fore)).warnings).toEqual([]);
    // Areas: every series from the forecast on (clipped), or the named one
    const area = CHARTS.find((c) => c.type === "area")!.example;
    const areaSpec = (hatch: string[]) => ({ ...area, options: { ...area.options, hatch, annotations: [{ type: "forecast", from: "Oct" }] } });
    const clipped = (svg: string) => svg.match(/<g clip-path="url\(#[^)]+post\)"><g mask="url\(#ztd-hatch\)">/g);
    const all = renderSpecToSVG(areaSpec(["forecast"]), { theme: "light" });
    expect(clipped(all)).toHaveLength(4);
    expect(all).toContain("Hatched: the forecast range.");
    expect(all).not.toMatch(/<rect [^>]*width="14" height="14"[^>]*mask="url\(#ztd-hatch\)"/);
    expect(clipped(renderSpecToSVG(areaSpec(["forecast", "Direct"]), { theme: "light" }))).toHaveLength(1);
  });

  it('"auto" picks the forecast range, or else the names that mark an estimate', () => {
    expect(["2025E", "FY26F", "Q4 2025 (E)", "4Q25P", "Q4E", "'25E", "Q4 (est.)", "Revenue forecast", "Projected", "예상", "4분기(예상)"].filter((x) => !saysNotFinal(x))).toEqual([]);
    expect(["2025", "FY24A", "12F", "iPhone 16e", "Vitamin E", "Best", "CO2e", "Plan", "Target"].filter(saysNotFinal)).toEqual([]);
    // Categories that say so: those bars only
    const years = (hatch: string[], more: Record<string, unknown> = {}) => ({ type: "bar", data: ["2023", "2024", "2025E", "2026E"].map((year, i) => ({ year, sales: 40 + i * 6 })), encoding: { x: "year", y: "sales" }, options: { hatch, ...more } });
    const svg = renderSpecToSVG(years(["auto"]), { theme: "light" });
    expect(stripes(svg)).toHaveLength(2);
    expect(svg).toContain("Hatched: 2025E, 2026E.");
    // With a forecast annotation its range is the choice, whatever the names say: the same picture as "forecast" with the legend line auto writes
    const fore = { annotations: [{ type: "forecast", from: "Q3" }] };
    expect(renderSpecToSVG(years(["auto"], { annotations: [{ type: "forecast", from: "2024" }] }), { theme: "light" })).toContain("Hatched: 2024, 2025E, 2026E.");
    expect(renderSpecToSVG(spec(["auto"], fore), { theme: "light" })).toBe(renderSpecToSVG(spec(["forecast"], { ...fore, hatchLabel: "Forecast" }), { theme: "light" }));
    // No category says so: the series that does, with its legend mark
    const kinds = { type: "bar", data: ["Q1", "Q2"].flatMap((q, i) => [{ q, kind: "Actual", v: 30 + i }, { q, kind: "Forecast", v: 34 + i }]), encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", hatch: ["auto"] }, card: { legend: "auto" as const } };
    const byKind = renderSpecToSVG(kinds, { theme: "light" });
    expect(stripes(byKind)).toHaveLength(2);
    expect(byKind.match(/<rect [^>]*width="14" height="14"[^>]*mask="url\(#ztd-hatch\)"/g)).toHaveLength(1);
    // Slices go by their names
    const pie = renderSpecToSVG({ type: "pie", data: [{ k: "Sold", v: 60 }, { k: "Pipeline (est.)", v: 40 }], encoding: { label: "k", value: "v" }, options: { hatch: ["auto"] } }, { theme: "light" });
    expect(stripes(pie)).toHaveLength(1);
    expect(pie).toContain("Hatched: Pipeline (est.).");
    // An area: its forecast range when it has one, otherwise the series that says so
    const area = CHARTS.find((c) => c.type === "area")!.example;
    const range = { annotations: [{ type: "forecast", from: "Oct" }] };
    expect(renderSpecToSVG({ ...area, options: { ...area.options, ...range, hatch: ["auto"] } }, { theme: "light" })).toBe(renderSpecToSVG({ ...area, options: { ...area.options, ...range, hatch: ["forecast"], hatchLabel: "Forecast" } }, { theme: "light" }));
    const lines = { type: "area", data: ["Jan", "Feb", "Mar"].flatMap((m, i) => [{ m, kind: "Actual", v: 20 + i }, { m, kind: "Forecast", v: 8 + i }]), encoding: { x: "m", y: "v", series: "kind" }, options: { hatch: ["auto"] } };
    expect(renderSpecToSVG(lines, { theme: "light" })).toContain("Hatched: Forecast.");
    // Nothing to choose from: the plain chart, and validateSpec says so
    expect(draw(["auto"])).toBe(renderSpecToSVG(bar, { theme: "light" }));
    expect(validateSpec(spec(["auto"])).warnings.map((w) => w.code)).toEqual(["hatch_not_found"]);
    expect(validateSpec(years(["auto"])).warnings).toEqual([]);
    expect(validateSpec(spec(["auto"], fore)).warnings).toEqual([]);
  });

  it("hatchLabel puts a striped line for the stripes in the card legend, only when something is hatched", () => {
    const key = { label: "Estimate", color: "neutral", hatch: true };
    const years = (options: Record<string, unknown>, card: Record<string, unknown> | null = { title: "Sales" }) => ({ type: "bar", data: ["2023", "2024", "2025E"].map((year, i) => ({ year, sales: 40 + i * 6 })), encoding: { x: "year", y: "sales" }, options, ...(card && { card }) });
    // A card with no legend set shows that line alone, in the image and in the page
    const svg = renderSpecToSVG(years({ hatch: ["auto"], hatchLabel: "Estimate" }), { theme: "light" });
    expect(svg).toContain(">Estimate</text>");
    expect(svg.match(/<rect [^>]*width="14" height="14"[^>]*mask="url\(#ztd-hatch\)"/g)).toHaveLength(1);
    expect(renderToStaticMarkup(<Chart spec={years({ hatch: ["auto"], hatchLabel: "Estimate" })} />)).toMatch(/<ul aria-label="Legend"[^>]*>.*Estimate<\/span><\/li><\/ul>/);
    // Nothing hatched, or no card to hold it: no line, the same picture as without the label
    expect(renderSpecToSVG(years({ hatch: ["2030"], hatchLabel: "Estimate" }), { theme: "light" })).toBe(renderSpecToSVG(years({ hatch: ["2030"] }), { theme: "light" }));
    expect(renderSpecToSVG(years({ hatch: ["auto"], hatchLabel: "Estimate" }, null), { theme: "light" })).toBe(renderSpecToSVG(years({ hatch: ["auto"] }, null), { theme: "light" }));
    // After the series of an auto legend; a pie that names its own slices, and an area's forecast range, get it too
    const rows = bar.data as Record<string, unknown>[];
    expect(autoLegend(spec(["Q4"], { hatchLabel: "Estimate" }), rows, "en-US")).toEqual([...autoLegend(spec(["Q4"]), rows, "en-US"), key]);
    expect(autoLegend({ type: "pie", data: [], encoding: { label: "k", value: "v" }, options: { hatch: ["auto"], hatchLabel: "Estimate" } }, [{ k: "Sold", v: 60 }, { k: "Pipeline (est.)", v: 40 }], "en-US")).toEqual([key]);
    const area = CHARTS.find((c) => c.type === "area")!.example;
    const areaRows = area.data as Record<string, unknown>[];
    expect(autoLegend({ ...area, options: { hatch: ["forecast"], hatchLabel: "Estimate", annotations: [{ type: "forecast", from: "Oct" }] } }, areaRows, "en-US").at(-1)).toEqual(key);
    expect(autoLegend({ ...area, options: { hatch: ["forecast"], hatchLabel: "Estimate" } }, areaRows, "en-US")).not.toContainEqual(key);
    // With the line in it, a toggle legend is a plain one, and validateSpec says why
    expect(legendToggles("bar", {}, { hatchLabel: "Estimate" })).toBe(false);
    expect(validateSpec({ ...spec(["Q4"], { hatchLabel: "Estimate" }), card: { legend: "toggle" } }).warnings.map((w) => w.message)).toEqual(['With hatchLabel the legend has a line that is not a series, so card.legend "toggle" draws a plain legend']);
    // A label with no stripes, no card, or a legend written as a list does nothing, and validateSpec says so
    expect(validateSpec(years({ hatch: ["auto"], hatchLabel: "Estimate" })).warnings).toEqual([]);
    for (const s of [years({ hatchLabel: "Estimate" }), years({ hatch: ["auto"], hatchLabel: "Estimate" }, null), years({ hatch: ["auto"], hatchLabel: "Estimate" }, { legend: [{ label: "Sales" }] })]) expect(validateSpec(s).warnings.map((w) => w.code)).toContain("hatch_label_unused");
  });

  it('"auto" writes its own legend line: a forecast range as a forecast, names that mark an estimate as estimates', () => {
    const key = (label: string) => ({ label, color: "neutral", hatch: true });
    const years = { type: "bar", data: ["2023", "2024", "2025E"].map((year, i) => ({ year, sales: 40 + i * 6 })), encoding: { x: "year", y: "sales" } };
    const auto = (more: Record<string, unknown> = {}) => ({ ...years, options: { hatch: ["auto"], ...more } });
    const yearRows = years.data as Record<string, unknown>[];
    const barRows = bar.data as Record<string, unknown>[];
    // Categories picked by their names: Estimate, or 예상치 in Korean
    expect(autoLegend(auto(), yearRows, "en-US")).toEqual([key("Estimate")]);
    expect(autoLegend(auto(), yearRows, "ko-KR")).toEqual([key("예상치")]);
    // The forecast range: Forecast, on bars and on areas
    const fore = { annotations: [{ type: "forecast", from: "Q3" }] };
    expect(autoLegend(spec(["auto"], fore), barRows, "en-US").at(-1)).toEqual(key("Forecast"));
    const area = CHARTS.find((c) => c.type === "area")!.example;
    expect(autoLegend({ ...area, options: { hatch: ["auto"], annotations: [{ type: "forecast", from: "Oct" }] } }, area.data as Record<string, unknown>[], "ko-KR").at(-1)).toEqual(key("예측"));
    // hatchLabel says it instead, and "" leaves the line out
    expect(autoLegend(auto({ hatchLabel: "Projected" }), yearRows, "en-US")).toEqual([key("Projected")]);
    expect(autoLegend(auto({ hatchLabel: "" }), yearRows, "en-US")).toEqual([]);
    // A series picked whole carries the stripes on its own mark, and with nothing picked there is nothing to say
    const kinds = { type: "bar", data: ["Q1", "Q2"].flatMap((q, i) => [{ q, kind: "Actual", v: 30 + i }, { q, kind: "Forecast", v: 34 + i }]), encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", hatch: ["auto"] } };
    expect(autoLegend(kinds, kinds.data, "en-US").map((it) => it.label)).toEqual(["Actual", "Forecast"]);
    expect(autoLegend(spec(["auto"]), barRows, "en-US")).toEqual(autoLegend(bar, barRows, "en-US"));
    // In a card: the image shows it, and a toggle legend is a plain one (its items are no buttons), which validateSpec says
    expect(renderSpecToSVG({ ...auto(), card: { title: "Sales" } }, { theme: "light" })).toContain(">Estimate</text>");
    const toggle = { ...spec(["auto"], fore), card: { legend: "toggle" as const } };
    expect(renderToStaticMarkup(<Chart spec={{ ...bar, card: { legend: "toggle" } }} />)).toContain("aria-pressed");
    expect(renderToStaticMarkup(<Chart spec={toggle} />)).not.toContain("aria-pressed");
    expect(validateSpec(toggle).warnings.map((w) => w.message)).toEqual(['With hatch "auto" the legend has a line that is not a series, so card.legend "toggle" draws a plain legend']);
    expect(renderToStaticMarkup(<Chart spec={{ ...toggle, options: { ...toggle.options, hatchLabel: "" } }} />)).toContain("aria-pressed");
    expect(validateSpec({ ...toggle, options: { ...toggle.options, hatchLabel: "" } }).warnings).toEqual([]);
  });

  it("hollow draws named bars as a faint face with a line at the value end: the accent on a highlighted bar, the text colour on the rest", () => {
    const hollowSpec = (hollow: unknown, more: Record<string, unknown> = {}) => ({ ...bar, options: { ...bar.options, hollow, ...more } }) as typeof bar;
    /** The hollow marks in document order: [shape, face, band [x, y, width, height], line colour] of each; the line is the bar's own shape cut to the band */
    const hollows = (svg: string) => [...svg.matchAll(/<path d="([^"]+)" fill="([^"]+)" stroke="[^"]+" stroke-width="1"><\/path><svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" overflow="hidden"><path d="\1" transform="[^"]+" fill="([^"]+)"/g)].map((m) => [m[1], m[2], m.slice(3, 7).map(Number), m[7]] as const);
    const faces = (t: typeof lightTheme) => [mixHex(t.neutral, t.panel, 0.5), mixHex(t.accent, t.panel, 0.22)];
    const plain = renderSpecToSVG(bar, { theme: "light" });
    // Q4: the pale Domestic segment takes the ink, the accent Overseas segment keeps its colour, in both themes
    const q4 = renderSpecToSVG(hollowSpec(["Q4"]), { theme: "light" });
    for (const [theme, t] of [["light", lightTheme], ["dark", darkTheme]] as const)
      expect(hollows(renderSpecToSVG(hollowSpec(["Q4"]), { theme })).map(([, face, , line]) => [face, line])).toEqual([[faces(t)[0], t.ink], [faces(t)[1], t.accent]]);
    expect(q4).toContain("Hollow: Q4.");
    // The face is the bar's own shape, so the bar keeps its size, and the line is a 2.5px band along its top
    const [[shape, , band]] = hollows(q4);
    expect(shape).toBe([...plain.matchAll(/<path d="([^"]+)" fill="#D5DAE0"/g)].at(-1)![1]);
    const [x0, y0] = shape.match(/^M([\d.]+),([\d.]+)/)!.slice(1).map(Number);
    expect([band[0], band[1], band[3]]).toEqual([x0, y0, 2.5]);
    // A horizontal row has it at its right end
    const [[row, , side]] = hollows(renderSpecToSVG(hollowSpec(["Q4"], { orientation: "horizontal" }), { theme: "light" }));
    expect(side[0] + side[2]).toBeCloseTo(Number(row.match(/H([\d.]+)/)![1]), 1);
    expect(side[2]).toBe(2.5);
    // Names that match nothing, and "last", which is only a name here, draw the plain chart
    for (const names of [[], ["Q9"], ["last"]]) expect(renderSpecToSVG(hollowSpec(names), { theme: "light" })).toBe(plain);
    // A series: its legend mark too, in the image and in the page; with a category named, only their segment and a plain mark
    const rows = bar.data as Record<string, unknown>[];
    expect(autoLegend(hollowSpec(["Domestic"]), rows, "en-US").find((it) => it.label === "Domestic")).toMatchObject({ hollow: true });
    expect(renderSpecToSVG(hollowSpec(["Domestic"]), { theme: "light" })).toContain(`fill="${faces(lightTheme)[0]}"/><svg x="44" y="105" width="14" height="2.5" overflow="hidden"><rect width="14" height="14" rx="2" fill="${lightTheme.ink}"/></svg>`);
    expect(renderToStaticMarkup(<Chart spec={hollowSpec(["Domestic"])} />)).toContain("box-shadow:inset 0 2.5px 0 0");
    expect(hollows(renderSpecToSVG(hollowSpec(["Q4", "Overseas"]), { theme: "light" }))).toHaveLength(1);
    expect(autoLegend(hollowSpec(["Q4", "Domestic"]), rows, "en-US").find((it) => it.label === "Domestic")).not.toHaveProperty("hollow");
    // Stripes on a hollow bar take the card's text colour
    expect(stripes(renderSpecToSVG(hollowSpec(["Q4"], { hatch: ["Q4"] }), { theme: "light" }))).toEqual([[lightTheme.ink, HATCH_OPACITY], [lightTheme.ink, HATCH_OPACITY]]);
    // hollowLabel: a hollow line after the series, only when something is hollow
    expect(autoLegend(hollowSpec(["Q4"], { hollowLabel: "Plan" }), rows, "en-US").at(-1)).toEqual({ label: "Plan", color: "neutral", hollow: true });
    expect(autoLegend(hollowSpec(["Q9"], { hollowLabel: "Plan" }), rows, "en-US")).toEqual(autoLegend(bar, rows, "en-US"));
    // validateSpec: names that match nothing ("last" too), a label with nothing hollow, and the toggle legend
    const missing = validateSpec(hollowSpec(["Q9", "Q4", "last"])).warnings;
    expect(missing.map((w) => w.code)).toEqual(["hollow_not_found"]);
    expect(missing[0].message).toContain('"Q9", "last" to draw hollow');
    expect(validateSpec(hollowSpec(["Q4"], { hollowLabel: "Plan" })).warnings).toEqual([]);
    expect(validateSpec(hollowSpec(undefined, { hollowLabel: "Plan" })).warnings.map((w) => w.code)).toEqual(["hollow_label_unused"]);
    expect(validateSpec({ ...hollowSpec(["Q4"], { hollowLabel: "Plan" }), card: { legend: "toggle" } }).warnings.map((w) => w.message)).toEqual(['With hollowLabel the legend has a line that is not a series, so card.legend "toggle" draws a plain legend']);
  });

  it('hollow "auto" picks the names that say they are a plan: categories first, then series', () => {
    const plans = ["Plan", "Target", "Budget", "Targets", "계획", "목표", "예산", "목표치", "2026 plan", "FY26 budget", "FY2026 Budget", "Q4 target", "Q4 2026 target", "4Q26 plan", "1H26 budget", "'26 plan", "2026 (plan)", "4분기 목표", "2026년 계획", "하반기 목표", "26년 상반기 예산"];
    expect(plans.filter((x) => !saysPlanned(x))).toEqual([]);
    expect(["Pro plan", "Team plan", "Revenue target", "Planned", "Plan B", "26 plan", "2025E", "Forecast", "Target market"].filter(saysPlanned)).toEqual([]);
    const years = (data: string[], options: Record<string, unknown>) => ({ type: "bar", data: data.map((year, i) => ({ year, sales: 40 + i * 6 })), encoding: { x: "year", y: "sales" }, options, card: { title: "Sales" } }) as typeof bar;
    const four = ["2023", "2024", "2025", "2026 plan"];
    const svg = (s: typeof bar) => renderSpecToSVG(s, { theme: "light" });
    // A category: the same picture as naming it with its word as hollowLabel, and its legend line with hollowLabel
    expect(svg(years(four, { hollow: ["auto"] }))).toBe(svg(years(four, { hollow: ["2026 plan"], hollowLabel: "Plan" })));
    expect(autoLegend(years(four, { hollow: ["auto"], hollowLabel: "Plan" }), years(four, {}).data as Record<string, unknown>[], "en-US")).toEqual([{ label: "Plan", color: "neutral", hollow: true }]);
    // With hatch "auto" on the same chart, each takes its own names and writes its own line
    const both = years(["2023", "2024", "2025E", "2026 plan"], { hatch: ["auto"], hollow: ["auto"], hollowLabel: "Plan" });
    expect(autoLegend(both, both.data as Record<string, unknown>[], "en-US").map((it) => it.label)).toEqual(["Estimate", "Plan"]);
    expect(svg(both)).toContain("Hatched: 2025E. Hollow: 2026 plan.");
    // A series when no category is a plan: the bars and its legend mark; with a category that is one, only that category
    const kinds = (q: string[]) => ({ type: "bar", data: q.flatMap((x, i) => [{ q: x, kind: "Actual", v: 10 + i }, { q: x, kind: "Target", v: 12 + i }]), encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", hollow: ["auto"] } }) as typeof bar;
    const named = (s: typeof bar, hollow: string[]) => ({ ...s, options: { ...s.options, hollow } }) as typeof bar;
    expect(svg(kinds(["Q1", "Q2"]))).toBe(svg(named(kinds(["Q1", "Q2"]), ["Target"])));
    expect(autoLegend(kinds(["Q1", "Q2"]), kinds(["Q1", "Q2"]).data as Record<string, unknown>[], "en-US").find((it) => it.label === "Target")).toMatchObject({ hollow: true });
    expect(svg(kinds(["Q1", "Q2 plan"]))).toBe(svg(named(kinds(["Q1", "Q2 plan"]), ["Q2 plan"])));
    expect(autoLegend(kinds(["Q1", "Q2 plan"]), kinds(["Q1", "Q2 plan"]).data as Record<string, unknown>[], "en-US").find((it) => it.label === "Target")).not.toHaveProperty("hollow");
    // Nothing that is a plan: the plain chart, and a warning of its own. Found, no warning, and no hint to add it
    const none = { ...bar, options: { ...bar.options, hollow: ["auto"] } } as typeof bar;
    expect(svg(none)).toBe(svg(bar));
    expect(validateSpec(none).warnings.map((w) => w.message)).toEqual(['"auto" found nothing to draw hollow: no name that is a plan, a target or a budget ("Plan", "2026 plan", "Q4 target")']);
    expect(validateSpec(years(four, { hollow: ["auto"], hollowLabel: "Plan" })).warnings).toEqual([]);
    expect(validateSpec(years(four, {})).warnings).toEqual([]);
  });

  it('hollow "auto" writes its own legend line for the categories it picks: their word in the chart\'s language, a plan when they mix', () => {
    const key = (label: string) => ({ label, color: "neutral", hollow: true });
    const years = (data: string[], options: Record<string, unknown> = {}) => ({ type: "bar", data: data.map((year, i) => ({ year, sales: 40 + i * 6 })), encoding: { x: "year", y: "sales" }, options: { hollow: ["auto"], ...options } }) as typeof bar;
    const line = (data: string[], locale = "en-US", options?: Record<string, unknown>) => autoLegend(years(data, options), years(data).data as Record<string, unknown>[], locale);
    expect([line(["2025", "2026 plan"]), line(["FY25", "FY26 budget"]), line(["Q3", "Q4 target"]), line(["2025", "2026 budget", "2027 plan"])]).toEqual([[key("Plan")], [key("Budget")], [key("Target")], [key("Plan")]]);
    expect([line(["2025년", "2026년 계획"], "ko-KR"), line(["Q3", "Q4 target"], "ko-KR")]).toEqual([[key("계획")], [key("목표")]]);
    // hollowLabel says it instead, and "" leaves it out; a series picked whole has a hollow mark of its own and no line
    expect(line(["2025", "2026 plan"], "en-US", { hollowLabel: "Goal" })).toEqual([key("Goal")]);
    expect(line(["2025", "2026 plan"], "en-US", { hollowLabel: "" })).toEqual([]);
    const kinds = { type: "bar", data: ["Q1", "Q2"].flatMap((q, i) => [{ q, kind: "Target", v: 12 + i }, { q, kind: "Actual", v: 10 + i }]), encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", hollow: ["auto"] } } as typeof bar;
    expect(autoLegend(kinds, kinds.data as Record<string, unknown>[], "en-US").map((it) => [it.label, !!it.hollow])).toEqual([["Target", true], ["Actual", false]]);
    // In a card: the image shows the line, and a toggle legend is a plain one, which validateSpec says
    const card = { ...years(["2025", "2026 plan"]), card: { title: "Sales" } };
    expect(renderSpecToSVG(card, { theme: "light" })).toContain(">Plan</text>");
    expect(validateSpec({ ...card, card: { legend: "toggle" as const } }).warnings.map((w) => w.message)).toEqual(['With hollow "auto" the legend has a line that is not a series, so card.legend "toggle" draws a plain legend']);
  });

  it("overlap puts the plan and its actual in one place: around it, or as a line across it", () => {
    const data = ["Q1", "Q2"].flatMap((q, i) => [{ q, kind: "Plan", v: 30 + i }, { q, kind: "Actual", v: 25 + i * 8 }]);
    const pa = (options: Record<string, unknown>, rows = data) => ({ type: "bar", data: rows, encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", highlight: "Actual", ...options } }) as typeof bar;
    const svg = (s: typeof bar) => renderSpecToSVG(s, { theme: "light" });
    /** The marks in document order: where the hover band starts and how wide it is, whether it is the plan (it has the hollow line) and whether it has a face */
    const marks = (s: string, horizontal = false) =>
      [...s.matchAll(/<g class="ztd-mark[^"]*"[^>]*><rect ([^>]*)><\/rect>([\s\S]*?)<\/g>/g)].map((m) => {
        const at = (k: string) => Number(new RegExp(` ${k}="([-\\d.]+)"`).exec(` ${m[1]}`)![1]);
        return { at: at(horizontal ? "y" : "x"), th: at(horizontal ? "height" : "width"), plan: m[2].includes('overflow="hidden"'), face: m[2].startsWith("<path") };
      });
    // The pair takes the room the two grouped bars had
    const g = marks(svg(pa({ hollow: ["auto"] })));
    const room = g[1].at + g[1].th - g[0].at;
    // inside: the plan first in each quarter, as wide as the pair, then the actual half as wide in its middle; series order does not matter
    const inside = marks(svg(pa({ overlap: "inside" })));
    expect(inside.map((m) => m.plan)).toEqual([true, false, true, false]);
    expect([inside[0].at, inside[0].th, inside[1].at - inside[0].at, inside[1].th]).toEqual([g[0].at, room, room / 4, room / 2].map((x) => expect.closeTo(x, 1)));
    expect(marks(svg(pa({ overlap: "inside" }, [...data].reverse()))).map((m) => m.plan)).toEqual([true, false, true, false]);
    // line: the actual, then the plan as its line alone, 1.3 bars wide across it
    const line = marks(svg(pa({ overlap: "line" })));
    expect(line.map((m) => [m.plan, m.face])).toEqual([[false, true], [true, false], [false, true], [true, false]]);
    expect([line[1].th, line[0].at - line[1].at, line[0].th]).toEqual([room, (0.15 * room) / 1.3, room / 1.3].map((x) => expect.closeTo(x, 1)));
    // Rows of horizontal bars the same way down
    const rows = marks(svg(pa({ overlap: "inside", orientation: "horizontal" })), true);
    expect([rows[1].at - rows[0].at, rows[1].th]).toEqual([rows[0].th / 4, rows[0].th / 2].map((x) => expect.closeTo(x, 1)));
    // Without hollow the plan is the series "auto" picks, with its legend mark; with nothing to pair, or bars that are not grouped, the chart is as without overlap, and validateSpec says why
    expect(svg(pa({ overlap: "inside" }))).toBe(svg(pa({ overlap: "inside", hollow: ["Plan"] })));
    expect(autoLegend(pa({ overlap: "inside" }), data, "en-US").map((it) => [it.label, !!it.hollow])).toEqual([["Plan", true], ["Actual", false]]);
    const plain = { ...bar, options: { ...bar.options, layout: "grouped" } } as typeof bar;
    expect(svg({ ...plain, options: { ...plain.options, overlap: "inside" } })).toBe(svg(plain));
    expect(svg(pa({ overlap: "inside", layout: "stacked", hollow: ["Plan"] }))).toBe(svg(pa({ layout: "stacked", hollow: ["Plan"] })));
    expect(validateSpec(pa({ overlap: "inside" })).warnings).toEqual([]);
    // The form that set the actual off the plan behind it is gone
    expect(validateSpec(pa({ overlap: "shift" })).errors.map((e) => e.code)).toEqual(["bad_enum"]);
    expect(validateSpec({ ...plain, options: { ...plain.options, overlap: "line" } }).warnings.map((w) => w.message)).toEqual(['overlap draws nothing here: it needs one plan series: name it in hollow (["Plan"]) or call the series Plan, Target or Budget']);
    expect(validateSpec(pa({ overlap: "line", layout: "stacked" })).warnings.map((w) => w.message)).toEqual(["overlap draws nothing here: it works on grouped bars"]);
  });

  it("overlapped bars keep their numbers apart: the plan's values are all labelled or all left to the tooltip", () => {
    const plans = [33, 38, 43, 47];
    /** Which of the plans' and the actuals' values the chart writes */
    const written = (actuals: number[], options: Record<string, unknown>) => {
      const data = ["Q1", "Q2", "Q3", "Q4"].flatMap((q, i) => [{ q, kind: "Plan", v: plans[i] }, { q, kind: "Actual", v: actuals[i] }]);
      const s = renderSpecToSVG({ type: "bar", data, encoding: { x: "q", y: "v", series: "kind" }, options: { layout: "grouped", ...options } } as typeof bar, { theme: "light" });
      return [...plans, ...actuals].map((n) => s.includes(`>${n}</text>`));
    };
    for (const overlap of ["inside", "line"])
      for (const orientation of ["vertical", "horizontal"]) {
        // Every actual well short of its plan: each number has a spot
        expect(written([21, 26, 24, 29], { overlap, orientation })).toEqual(Array(8).fill(true));
        // One actual just under its plan: its number goes past the plan's line, where the plan's would go, so the plans' values are left out, all four
        expect(written([21, 37, 24, 29], { overlap, orientation })).toEqual([false, false, false, false, true, true, true, true]);
      }
  });

  it("validateSpec suggests the stripes when names mark an estimate and the chart has no hatch option", () => {
    const years = (options?: Record<string, unknown>) => ({ type: "bar", data: ["2024", "2025E", "2026E"].map((year, i) => ({ year, sales: 40 + i })), encoding: { x: "year", y: "sales" }, ...(options && { options }) });
    const hint = validateSpec(years()).warnings;
    expect(hint.map((w) => `${w.path} ${w.code}`)).toEqual(["options.hatch hatch_suggested"]);
    expect(hint[0].message).toContain("2025E");
    expect(hint[0].message).toContain('look like estimates. hatch: ["auto"] sets them apart with stripes');
    expect(validateSpec({ ...years(), type: "pie", encoding: { label: "year", value: "sales" } }).warnings.map((w) => w.code)).toEqual(["hatch_suggested"]);
    // Said either way, the hint ends
    expect(validateSpec(years({ hatch: ["auto"] })).warnings).toEqual([]);
    expect(validateSpec(years({ hatch: [] })).warnings).toEqual([]);
    // A chart without the option gets no hint, and names that say nothing get none
    expect(validateSpec({ ...years(), type: "line" }).warnings.map((w) => w.code)).not.toContain("hatch_suggested");
    expect(validateSpec(bar).warnings).toEqual([]);
  });

  it("validateSpec reports names that match nothing and a value that is not a list", () => {
    const missing = validateSpec(spec(["Q9", "Q4", "Overseas"]));
    expect(missing.warnings.map((w) => w.code)).toEqual(["hatch_not_found"]);
    expect(missing.warnings[0].message).toContain('"Q9"');
    expect(missing.warnings[0].message).not.toContain("Q4");
    expect(validateSpec(spec("Q4")).errors.map((e) => e.code)).toEqual(["bad_option_type"]);
    expect(validateSpec(spec(["Q4", "last"])).warnings).toEqual([]);
  });
});
