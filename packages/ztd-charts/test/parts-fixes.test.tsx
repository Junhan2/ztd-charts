import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CalendarHeatmap } from "../src/charts/calendar";
import { autoLegend } from "../src/charts/Chart";
import { FunnelChart } from "../src/charts/funnel";
import { Heatmap } from "../src/charts/heatmap";
import { DonutChart, PieChart } from "../src/charts/pie";
import { SankeyChart } from "../src/charts/sankey";
import { allocateCells } from "../src/charts/waffle";
import { chordLayout } from "../src/layout/chord";
import { squarify } from "../src/layout/hierarchy";
import { sankeyLayout, sankeyLoops } from "../src/layout/sankey";
import { textWidth } from "../src/core/text";
import { renderSpecToSVG } from "../src/server";
import { darkTheme } from "../src/theme/tokens";

const paths = (html: string) => [...html.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);

describe("part-to-whole and flow fixes", () => {
  it("funnel draws each repeated stage label at its own width", () => {
    const data = [{ stage: "Visit", users: 1000 }, { stage: "Step", users: 600 }, { stage: "Step", users: 100 }];
    const html = renderToStaticMarkup(<FunnelChart data={data} label="stage" value="users" width={480} animate={false} />);
    const bars = paths(html).filter((d) => d.startsWith("M") && !d.includes("C"));
    expect(new Set(bars).size).toBe(bars.length);
  });

  it("funnel keeps a stage larger than the first inside the chart", () => {
    const html = renderToStaticMarkup(<FunnelChart data={[{ s: "a", n: 100 }, { s: "b", n: 300 }]} label="s" value="n" width={480} animate={false} />);
    const xs = paths(html).flatMap((d) => [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0])));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
  });

  it("chord gives a node that only receives its own arc", () => {
    const { groups } = chordLayout([[0, 10, 5], [0, 0, 0], [0, 0, 0]]);
    expect(groups.map((g) => g.value)).toEqual([15, 10, 5]);
    for (const g of groups) expect(g.a1 - g.a0).toBeGreaterThan(0);
  });

  it("sankey leaves out the link that closes a cycle and returns it as a loop", () => {
    const { nodes, links, loops } = sankeyLayout([], [{ source: "A", target: "B", value: 10 }, { source: "B", target: "C", value: 6 }, { source: "C", target: "A", value: 3 }, { source: "B", target: "B", value: 2 }], { width: 600, height: 300 });
    expect(Object.fromEntries(nodes.map((n) => [n.id, n.depth]))).toEqual({ A: 0, B: 1, C: 2 });
    expect(links.map((l) => `${l.source.id}>${l.target.id}`)).toEqual(["A>B", "B>C"]);
    // A's value no longer counts the 3 that came back from C
    expect(nodes.find((n) => n.id === "A")!.value).toBe(10);
    expect(loops).toEqual([
      { source: "C", target: "A", value: 3 },
      { source: "B", target: "B", value: 2 },
    ]);
  });

  it("sankey cuts the loops of a 20,000-node chain whose last node links back to every node (no call stack overflow, no path kept per loop)", () => {
    const n = 20_000;
    const chain = Array.from({ length: n }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}`, value: 1 }));
    const back = Array.from({ length: n }, (_, i) => ({ source: `n${n}`, target: `n${i}`, value: 1 }));
    const { links, loops } = sankeyLoops([], [...chain, ...back]);
    expect([links.length, loops.length, loops[0]]).toEqual([n, n, { source: `n${n}`, target: "n0", value: 1 }]);
  });

  it("sankey draws a first or last stage name that fits its room exactly (one-letter names used to vanish)", () => {
    const data = [{ s: "A", t: "B", v: 5 }, { s: "B", t: "C", v: 3 }, { s: "B", t: "D", v: 2 }];
    const html = renderToStaticMarkup(<SankeyChart data={data} source="s" target="t" value="v" width={480} animate={false} />);
    for (const name of ["A", "B", "C", "D"]) expect(html).toContain(`>${name}</text>`);
  });

  it("sankey names the left-out loops above the nodes and in the description", () => {
    const data = [{ s: "A", t: "B", v: 10 }, { s: "B", t: "C", v: 6 }, { s: "C", t: "A", v: 3 }];
    const html = renderToStaticMarkup(<SankeyChart data={data} source="s" target="t" value="v" width={600} animate={false} />);
    expect(html).toContain(">1 looping flow left out: C → A 3</text>");
    expect(/<desc[^>]*>([^<]*)<\/desc>/.exec(html)?.[1]).toContain("2 flows. Largest flows: A→B 10, B→C 6. 1 looping flow left out: C → A 3.");
    const ko = renderToStaticMarkup(<SankeyChart data={data} source="s" target="t" value="v" width={600} animate={false} locale="ko-KR" />);
    expect(ko).toContain(">되돌아가는 흐름 1개 제외: C → A 3</text>");
    // Without a loop there is no note, and the nodes start at the top
    const plain = renderToStaticMarkup(<SankeyChart data={data.slice(0, 2)} source="s" target="t" value="v" width={600} animate={false} />);
    expect(plain).not.toContain("left out");
  });

  it("waffle never hands out more cells than the total", () => {
    expect(allocateCells([60, 60], 100, 100).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("squarify still covers the box exactly", () => {
    const rects = squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 600, h: 400 });
    expect(rects.reduce((a, r) => a + r.w * r.h, 0)).toBeCloseTo(240000, 6);
  });

  it("donut legend rows stay inside the chart with many slices", () => {
    const data = Array.from({ length: 12 }, (_, i) => ({ label: `s${i}`, value: 12 - i }));
    const html = renderToStaticMarkup(<DonutChart data={data} width={480} animate={false} />);
    const vb = /viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(html);
    const ys = [...html.matchAll(/<text[^>]* y="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(Number(vb?.[1]));
  });

  it("a half donut (sweep 180) runs from 9 o'clock over the top to 3 o'clock with nothing below its flat base, and keeps the center text inside", () => {
    const html = renderToStaticMarkup(<DonutChart data={[{ label: "A", value: 5 }, { label: "B", value: 3 }, { label: "C", value: 2 }]} sweep={180} centerLabel="Seats" width={480} animate={false} />);
    // Slice corners: the move, each arc's end and the line between the arcs
    const pts = [...html.matchAll(/<path class="ztd-mark" d="([^"]+)"/g)].flatMap(([, d]) => [...d.matchAll(/(?:M|L|A[\d.]+,[\d.]+ 0 \d \d )(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    expect(pts).toHaveLength(12);
    const left = pts.reduce((a, b) => (b[0] < a[0] ? b : a));
    const right = pts.reduce((a, b) => (b[0] > a[0] ? b : a));
    const base = left[1];
    const R = (right[0] - left[0]) / 2;
    expect(right[1]).toBeCloseTo(base, 1);
    for (const [, y] of pts) expect(y).toBeLessThanOrEqual(base + 0.01);
    // A ends at 12 o'clock (half the total)
    expect(Math.min(...pts.map((p) => p[1]))).toBeCloseTo(base - R, 1);
    const center = [...html.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*>(10|Seats)<\/text>/g)];
    expect(center.map((m) => m[3])).toEqual(["10", "Seats"]);
    for (const m of center) {
      expect(Number(m[1])).toBeCloseTo((left[0] + right[0]) / 2, 0);
      expect(Number(m[2])).toBeLessThan(base);
      expect(Number(m[2])).toBeGreaterThan(base - R * 0.62);
    }
  });

  it("pie keeps outside labels inside the chart width", () => {
    const W = 240;
    const html = renderToStaticMarkup(<PieChart width={W} animate={false} labelMode="label" data={[{ label: "Big", value: 20 }, { label: "Television", value: 3 }, { label: "Rest", value: 77 }]} />);
    const texts = [...html.matchAll(/<text x="([\d.-]+)" y="[\d.-]+"[^>]*font-size="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*font-weight="(\d+)"[^>]*>([^<]*)<\/text>/g)];
    expect(texts.length).toBeGreaterThan(0);
    for (const m of texts) {
      const w = textWidth(m[5], Number(m[2]), Number(m[4]));
      const right = m[3] === "start" ? Number(m[1]) + w : m[3] === "middle" ? Number(m[1]) + w / 2 : Number(m[1]);
      expect(right).toBeLessThanOrEqual(W);
    }
  });
});

describe("pie slice names (labelMode auto, the default)", () => {
  const sales = [{ device: "Mobile", share: 72 }, { device: "Desktop", share: 23 }, { device: "Tablet", share: 5 }];
  const texts = (html: string) => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  const pie = (width: number, props: Record<string, unknown> = {}) => renderToStaticMarkup(<PieChart data={sales} label="device" value="share" width={width} animate={false} {...props} />);

  it("writes each slice's name with its share when every one fits, with no legend", () => {
    expect(texts(pie(480))).toEqual(["Mobile 72%", "Desktop 23%", "Tablet 5%"]);
  });

  it("falls back to shares plus its own legend when a name would be cut; below 300px the legend goes under the pie and the height grows", () => {
    expect(texts(pie(300))).toEqual(["72%", "23%", "5%", "Mobile", "72%", "Desktop", "23%", "Tablet", "5%"]);
    // 280px: the pie's own height (180) plus two legend rows (2 * 20 + 8)
    expect(/viewBox="0 0 280 ([\d.]+)"/.exec(pie(280))?.[1]).toBe("228");
  });

  it("labelMode percent keeps shares only, and the card legend stays for it but not for the default pie", () => {
    expect(texts(pie(480, { labelMode: "percent" }))).toEqual(["72%", "23%", "5%"]);
    const spec = { type: "pie", data: sales, encoding: { label: "device", value: "share" }, card: { legend: "auto" as const } };
    expect(autoLegend(spec, sales, "en-US")).toEqual([]);
    expect(autoLegend({ ...spec, options: { labelMode: "percent" } }, sales, "en-US").map((l) => l.label)).toEqual(["Mobile", "Desktop", "Tablet"]);
    expect(autoLegend({ ...spec, options: { showLabels: false } }, sales, "en-US")).toHaveLength(3);
  });

  it("keeps a label on its slice only when its whole box stays 3px clear of the slice's color, and moves it outside otherwise", () => {
    // Labels on a slice are 13px, labels outside it 12px
    const sizeOf = (html: string, text: string) => new RegExp(`font-size="(\\d+)"[^>]*>${text}</text>`).exec(html)?.[1];
    // 480px: "Desktop 23%" passes the arc-length rule, but its box reaches the edge of its slice
    const wide = pie(480);
    expect([sizeOf(wide, "Mobile 72%"), sizeOf(wide, "Desktop 23%")]).toEqual(["13", "12"]);
    // A short pie: "Mobile 72%" would run over the circle
    expect(sizeOf(pie(480, { height: 140 }), "Mobile 72%")).toBe("12");
    // The shares "auto" writes beside its legend follow the same rule; labelMode "percent" keeps the arc-length rule
    expect([sizeOf(pie(230, { height: 180 }), "72%"), sizeOf(pie(230, { height: 180, labelMode: "percent" }), "72%")]).toEqual(["12", "13"]);
  });

  it("puts a bottom legend in one column when two would cut a name, and the default height grows by its rows", () => {
    const six = [["Search", 34], ["Direct", 22], ["Social media", 15], ["Email newsletter", 12], ["Referral partners", 9], ["Paid display ads", 8]].map(([device, share]) => ({ device, share }));
    const html = renderToStaticMarkup(<PieChart data={six} label="device" value="share" width={230} animate={false} />);
    // The pie's 180px plus six legend rows (6 * 20 + 8), with every name whole
    expect(/viewBox="0 0 230 ([\d.]+)"/.exec(html)?.[1]).toBe("308");
    expect(texts(html)).toEqual(expect.arrayContaining(["Social media", "Email newsletter", "Referral partners", "Paid display ads"]));
    // The donut shares the legend (170 + 128); a fixed height keeps two columns when one would take more than half of it
    expect(/viewBox="0 0 230 ([\d.]+)"/.exec(renderToStaticMarkup(<DonutChart data={six} label="device" value="share" width={230} animate={false} />))?.[1]).toBe("298");
    expect(texts(renderToStaticMarkup(<PieChart data={six} label="device" value="share" width={230} height={220} animate={false} />))).toContain("Social…");
  });
});

describe("gauge", () => {
  it("reads as empty with no rows and no value", async () => {
    const { GaugeChart } = await import("../src/charts/radial");
    const html = renderToStaticMarkup(<GaugeChart data={[]} width={320} animate={false} />);
    expect(html).toMatch(/No data\.|데이터가 없어요/);
  });

  it("half circle keeps the number above its caption", async () => {
    const { GaugeChart } = await import("../src/charts/radial");
    for (const width of [480, 200]) {
      const html = renderToStaticMarkup(<GaugeChart value={73} unit="%" label="Goal reached" variant="semi" width={width} animate={false} />);
      const text = (content: string) => {
        const m = new RegExp(`<text[^>]* y="([\\d.]+)"[^>]* font-size="([\\d.]+)"[^>]*>${content}</text>`).exec(html);
        return { y: Number(m?.[1]), size: Number(m?.[2]) };
      };
      const num = text("73%");
      const cap = text("Goal reached");
      // Txt sets text 0.35em below y, so the baseline is y + 0.35em. The number's baseline stays above the top of the caption's 1em box
      expect(num.y + num.size * 0.35, `width ${width}`).toBeLessThanOrEqual(cap.y + cap.size * 0.35 - cap.size);
    }
  });

  it("half circle keeps the target label inside a narrow chart", async () => {
    const { GaugeChart } = await import("../src/charts/radial");
    for (const target of [85, 50]) {
      const html = renderToStaticMarkup(<GaugeChart value={73} target={target} unit="%" variant="semi" width={268} animate={false} />);
      const m = /<text[^>]* x="([\d.]+)" y="([\d.]+)"[^>]* font-size="10.5"[^>]* text-anchor="(\w+)"[^>]*>([^<]+)<\/text>/.exec(html);
      const [x, y, w] = [Number(m?.[1]), Number(m?.[2]), textWidth(m?.[4] ?? "", 10.5, 700)];
      const left = m?.[3] === "start" ? x : m?.[3] === "end" ? x - w : x - w / 2;
      // Within the 268px width, and the label's box (0.6em above its y) below the top edge
      expect([left >= 0, left + w <= 268, y - 6.3 >= 0], `target ${target}`).toEqual([true, true, true]);
    }
  });
});

describe("axis tick fallback", () => {
  it("keeps the chart's locale when rounded tick labels collide", async () => {
    const { tickLabels } = await import("../src/core/axis");
    expect(tickLabels([0, 0.25, 0.5], (v) => String(Math.round(v)), "de-DE")).toEqual(["0", "0,25", "0,5"]);
  });
});

describe("leftover chart edges", () => {
  it("sparkline with no values reads as empty", async () => {
    const { Sparkline } = await import("../src/charts/sparkline");
    const html = renderToStaticMarkup(<Sparkline data={[{ v: null }, { v: null }]} y="v" width={200} animate={false} />);
    expect(html).not.toContain("high 1");
  });
  it("calendar keeps a missing day missing in the table", async () => {
    const { CalendarHeatmap } = await import("../src/charts/calendar");
    const html = renderToStaticMarkup(<CalendarHeatmap data={[{ date: "2024-03-01", value: 5 }, { date: "2024-03-02", value: null }]} width={480} animate={false} />);
    const cells = [...html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(cells).toContain("-");
    expect(cells).not.toContain("0");
  });
  it("candlestick reads four-digit year strings as labels", async () => {
    const { CandlestickChart } = await import("../src/charts/candlestick");
    const html = renderToStaticMarkup(<CandlestickChart data={[{ date: "2020", open: 1, high: 2, low: 0.5, close: 1.5 }, { date: "2021", open: 1.5, high: 2.5, low: 1, close: 2 }]} width={480} animate={false} />);
    expect(html).not.toContain("Jan 1, 2020");
  });
});

describe("locale and date labels", () => {
  it("reads ko_KR as Korean", async () => {
    const { langOf } = await import("../src/core/i18n");
    expect(langOf("ko_KR")).toBe("ko");
  });
  it("slope names Date periods by day, not by Date.toString", async () => {
    const { SlopeChart } = await import("../src/charts/slope");
    const data = [{ k: "a", x: new Date(2024, 0, 1), v: 1 }, { k: "a", x: new Date(2024, 5, 1), v: 3 }];
    const html = renderToStaticMarkup(<SlopeChart data={data} label="k" x="x" value="v" width={480} animate={false} />);
    expect(html).not.toContain("GMT");
    expect(html).toContain("2024-01-01");
  });
});

describe("color scale options: reverse, center value, steps", () => {
  const cellOpacity = (html: string) => [...html.matchAll(/<path d="[^"]*" fill="([^"]*)" opacity="([\d.]+)" class="ztd-mark"/g)].map((m) => ({ fill: m[1], opacity: +m[2] }));
  const heat = (vals: number[], props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(<Heatmap data={vals.map((v, i) => ({ x: `c${i}`, y: "r", v }))} x="x" y="y" value="v" width={480} animate={false} {...props} />);
  it("with colorReverse, rank 1 (the smallest value) is darkest", () => {
    const cells = cellOpacity(heat([1, 2, 3, 4], { colorReverse: true }));
    expect(cells[0].opacity).toBe(1);
    expect(cells[3].opacity).toBeCloseTo(0.08, 5);
  });
  it("with colorReverse, the default highlight (outline) also goes to the smallest value, and a given highlight is followed", () => {
    const vals = [3, 1, 4, 2];
    expect(heat(vals, { colorReverse: true })).toBe(heat(vals, { colorReverse: true, highlight: "min" }));
    expect(heat(vals, { colorReverse: true })).not.toBe(heat(vals, { colorReverse: true, highlight: "max" }));
    expect(heat(vals)).toBe(heat(vals, { highlight: "max" }));
    // Calendar: the smallest real value is highlighted, not a day without data (0)
    const cal = (props: Record<string, unknown>) => renderToStaticMarkup(<CalendarHeatmap data={[{ date: "2024-03-01", value: 7 }, { date: "2024-03-05", value: 2 }, { date: "2024-03-09", value: 9 }]} width={480} animate={false} {...props} />);
    const outlined = (html: string) => [...html.matchAll(/<rect [^>]*stroke="var\(--ztd-ink[^"]*"[^>]*>/g)].length;
    expect(outlined(cal({ colorReverse: true }))).toBe(1);
    expect(cal({ colorReverse: true })).toBe(cal({ colorReverse: true, highlight: "2024-03-05" }));
  });
  it("colorCenter: cells below 0 are grey, equal sizes get equal shades (SVG export uses theme colors too)", () => {
    const cells = cellOpacity(heat([-4, -2, 2, 4], { colorCenter: 0 }));
    expect(cells.map((c) => (c.fill.startsWith("var(--ztd-neutral-strong") ? "gray" : c.fill.startsWith("var(--ztd-accent") ? "accent" : c.fill))).toEqual(["gray", "gray", "accent", "accent"]);
    expect(cells[0].opacity).toBeCloseTo(cells[3].opacity, 5);
    expect(cells[1].opacity).toBeCloseTo(cells[2].opacity, 5);
    const svg = renderSpecToSVG({ type: "heatmap", data: [-4, 4].map((v, i) => ({ x: `c${i}`, y: "r", v })), encoding: { x: "x", y: "y", value: "v" }, options: { colorCenter: 0 } });
    expect(svg).toContain(`fill="${darkTheme.neutralStrong}"`);
  });
  it("colorSteps: 3 gives 3 cell shades and a 3-cell legend", () => {
    const html = heat([1, 2, 3, 4, 5, 6, 7, 8, 9], { colorSteps: 3 });
    expect(new Set(cellOpacity(html).map((c) => c.opacity)).size).toBe(3);
    expect(html.match(/<rect x="[\d.]+" y="3" width="12" height="9" rx="2"/g)).toHaveLength(3);
  });
  it("calendar also greys days below the center value and accents days above it", () => {
    const html = renderToStaticMarkup(<CalendarHeatmap data={[{ date: "2024-03-01", value: -3 }, { date: "2024-03-02", value: 5 }]} colorCenter={0} width={480} animate={false} />);
    const fills = [...html.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" rx="[\d.]+" fill="([^"]*)"/g)].map((m) => m[1]);
    expect(fills.some((f) => f.startsWith("var(--ztd-neutral-strong"))).toBe(true);
    expect(fills.some((f) => f.startsWith("var(--ztd-accent"))).toBe(true);
  });
});
