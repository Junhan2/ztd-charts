import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart, type BarChartProps } from "../src/charts/bar";
import { HistogramChart } from "../src/charts/histogram";
import { textWidth } from "../src/core/text";

/**
 * Defaults of horizontal bars (rows): 28px per row so labels fit inside the bars, row names at the left edge in the text color,
 * labels at the left end of each stacked segment, no value axis on 100% rows with labels, sorting with several series, and square bars
 */

type Row = Record<string, string | number>;
const rows = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ q: `Row ${i + 1}`, a: 30 + (i % 7) * 4, b: 40 - (i % 5) * 3, c: 25 }));
const draw = (data: Row[], extra: Partial<BarChartProps<Row>> = {}, width = 560) =>
  renderToStaticMarkup(<BarChart data={data} x="q" y={["a", "b", "c"]} layout="stacked" orientation="horizontal" width={width} animate={false} {...extra} />);
const size = (h: string) => /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(h)!.slice(1).map(Number);
/** Segments in drawing order (row by row, left to right): the outline, its box when square, and the label inside, if any */
const segs = (h: string) =>
  h
    .split('<g class="ztd-mark"')
    .slice(1)
    .map((g) => {
      const d = /<path d="([^"]*)"/.exec(g)![1];
      const box = /^M([-\d.]+),([-\d.]+)H([-\d.]+)V([-\d.]+)/.exec(d)?.slice(1).map(Number) ?? [NaN, NaN, NaN, NaN];
      const t = /<text x="([-\d.]+)"[^>]*font-size="([\d.]+)"[^>]*text-anchor="(\w+)" font-weight="(\d+)"[^>]*>([^<]*)<\/text>/.exec(g);
      return { d, x0: box[0], y0: box[1], x1: box[2], y1: box[3], label: t ? { x: +t[1], size: +t[2], anchor: t[3], weight: +t[4], text: t[5] } : null };
    });
/** Row names top to bottom: 12px texts that start at the left edge */
const names = (h: string) =>
  [...h.matchAll(/<text x="0" y="([-\d.]+)"[^>]*font-size="12" fill="([^"]+)" text-anchor="start" font-weight="(\d+)"[^>]*>([^<]*)<\/text>/g)]
    .map((m) => ({ y: +m[1], fill: m[2], weight: +m[3], text: m[4] }))
    .sort((p, q) => p.y - q.y);
/** Value axis tick labels */
const ticks = (h: string) => [...h.matchAll(/font-size="10.5"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe("horizontal bars: report-ready defaults", () => {
  it("every row gets 28px at the default height, so bars take their labels whatever the number of rows", () => {
    for (const n of [1, 3, 8, 40]) {
      const h = draw(rows(n));
      // 28px a row plus the value axis: 4px above the rows and 18px of tick labels below
      expect(size(h), `${n}`).toEqual([560, n * 28 + 22]);
      const s = segs(h);
      expect(s, `${n}`).toHaveLength(n * 3);
      for (const g of s) {
        // Four fifths of a row (a little under 28px a row with the axis room taken off: 21.5px for a single row)
        expect(g.y1 - g.y0, `${n}`).toBeGreaterThan(21);
        expect(g.label, `${n}`).not.toBeNull();
      }
    }
    // Side by side, a row holds one bar per series: 10px + 14px a bar. One series is one bar a row
    expect(size(draw(rows(5), { layout: "grouped" }))[1]).toBe(5 * (10 + 3 * 14) + 22);
    expect(size(draw(rows(5), { layout: "grouped", y: "a" }))[1]).toBe(5 * 28 + 22);
    // A given height wins, and vertical bars keep their width-based height
    expect(size(draw(rows(8), { height: 300 }))[1]).toBe(300);
    expect(size(draw(rows(40), { orientation: "vertical" }))[1]).toBe(size(draw(rows(3), { orientation: "vertical" }))[1]);
  });

  it("row names start at the left edge in the text color, and the bars start 12px right of the widest name", () => {
    const data = [{ q: "Germany", a: 3, b: 2, c: 1 }, { q: "Italy", a: 2, b: 2, c: 2 }];
    const h = draw(data);
    expect(names(h).map((t) => [t.text, t.weight])).toEqual([["Germany", 500], ["Italy", 500]]);
    for (const t of names(h)) expect(t.fill).toContain("--ztd-ink");
    // The name column is the widest name (measured at weight 600) + 6px, and the bars start 6px after it
    expect(segs(h)[0].x0).toBeCloseTo(textWidth("Germany", 12, 600) + 12, 1);
    // One series: the highlighted row (the largest) has a bold name, in the same color
    const one = names(draw(data, { y: "a", layout: "grouped" }));
    expect(one.map((t) => [t.text, t.weight])).toEqual([["Germany", 800], ["Italy", 500]]);
    expect(one[0].fill).toBe(one[1].fill);
  });

  it("labels start 6px inside the left end of each stacked segment, and bars are square unless the theme rounds them", () => {
    const s = segs(draw(rows(4)));
    for (const g of s) {
      expect(g.label).toMatchObject({ anchor: "start", size: 12, weight: 600 });
      expect(Math.abs(g.label!.x - (g.x0 + 6))).toBeLessThan(0.1);
      // Square: the outline has no arcs
      expect(g.d).not.toContain("A");
    }
    // radiusMark rounds the outer end of each row (the last segment), in bars and in histogram bars alike
    expect(segs(draw(rows(4), { theme: { radiusMark: 4 } })).filter((g) => g.d.includes("A"))).toHaveLength(4);
    const values = Array.from({ length: 60 }, (_, i) => ({ v: (i * 37) % 100 }));
    const arcs = (theme?: { radiusMark: number }) => (renderToStaticMarkup(<HistogramChart data={values} value="v" width={480} animate={false} theme={theme} />).match(/<path d="M[^"]*A/g) ?? []).length;
    expect(arcs()).toBe(0);
    expect(arcs({ radiusMark: 4 })).toBeGreaterThan(0);
  });

  it("100% rows with value labels have no value axis and fill the width; showXAxis, hidden labels or rows too thin for labels bring it back", () => {
    const h = draw(rows(6), { layout: "percent" });
    // No axis room: the rows fill the height exactly
    expect(size(h)).toEqual([560, 6 * 28]);
    expect(ticks(h)).toEqual([]);
    expect(h).not.toContain("<line");
    const s = segs(h);
    expect(s[0].y0).toBeCloseTo(2.8, 1);
    expect(s.at(-1)!.y1).toBeCloseTo(6 * 28 - 2.8, 1);
    // Every row ends at the right edge
    for (let k = 0; k < 6; k++) expect(s[k * 3 + 2].x1, `row ${k}`).toBe(560);
    for (const extra of [{ showXAxis: true }, { showLabels: false }, { height: 60 }]) {
      const back = ticks(draw(rows(6), { layout: "percent", ...extra }));
      expect(back.at(-1), JSON.stringify(extra)).toBe("100%");
      expect(back.length, JSON.stringify(extra)).toBeGreaterThan(2);
    }
    // Stacked rows have different totals, so they keep the axis
    expect(ticks(draw(rows(6))).length).toBeGreaterThan(2);
  });

  it("sort orders rows with several series by their total, and rows drawn to one length by the first series", () => {
    const order = (h: string) => names(h).map((t) => t.text);
    // Totals 30, 200, 20. First series: 10 (33%), 20 (10%), 15 (75%)
    const data = [{ q: "A", a: 10, b: 10, c: 10 }, { q: "B", a: 20, b: 90, c: 90 }, { q: "C", a: 15, b: 3, c: 2 }];
    expect(order(draw(data))).toEqual(["A", "B", "C"]);
    expect(order(draw(data, { sort: true }))).toEqual(["B", "A", "C"]);
    expect(order(draw(data, { sort: true, layout: "grouped" }))).toEqual(["B", "A", "C"]);
    // 100% rows are all one length: by the first series' share, not its value
    expect(order(draw(data, { sort: true, layout: "percent" }))).toEqual(["C", "A", "B"]);
    // Totals within 3% of each other (100, 101, 99) count as one length too: by the first series' value
    const even = [{ q: "A", a: 20, b: 80, c: 0 }, { q: "B", a: 60, b: 41, c: 0 }, { q: "C", a: 40, b: 59, c: 0 }];
    expect(order(draw(even, { sort: true }))).toEqual(["B", "C", "A"]);
    // One series still sorts by value
    expect(order(draw(data, { sort: true, y: "a", layout: "grouped" }))).toEqual(["B", "C", "A"]);
  });
});
