import { describe, expect, it } from "vitest";
import { renderSpecToSVG } from "../src/server";
import { CHARTS, validateSpec } from "../src/spec";
import { textWidth, type Box } from "../src/core/text";
import type { ChartSpec } from "../src/spec/types";
import { darkTheme } from "../src/theme/tokens";

const example = (type: string) => CHARTS.find((c) => c.type === type)!.example;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** One bar per month with its value written on it: crowded at 390px */
const BARS: ChartSpec = { type: "bar", data: MONTHS.map((m, i) => ({ m, v: [42, 48, 51, 55, 61, 58, 66, 72, 69, 75, 81, 88][i] })), encoding: { x: "m", y: "v" }, options: { showValues: true } };
const withNotes = (spec: ChartSpec, notes: unknown[]): ChartSpec => ({ ...spec, options: { ...spec.options, annotations: notes } }) as ChartSpec;

/** Boxes of the note plates in the SVG: the rect right after a note's leader (and ring) */
function noteBoxes(svg: string): Box[] {
  return [...svg.matchAll(/<line x1="[\d.-]+" y1="[\d.-]+" x2="[\d.-]+" y2="[\d.-]+" stroke="[^"]+" stroke-width="1"><\/line>(?:<circle[^>]*><\/circle>)?<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" rx="5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
}
/** Boxes of the bar value labels (the centred numbers) */
function valueBoxes(svg: string): Box[] {
  return [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"[^>]*font-size="([\d.]+)"[^>]*text-anchor="middle" font-weight="(\d+)"[^>]*>(\d+)<\/text>/g)].map((m) => {
    const size = +m[3];
    const w = textWidth(m[5], size, +m[4]);
    return { x: +m[1] - w / 2, y: +m[2] - size * 0.6, w, h: size * 1.2 };
  });
}
/** Leaders of the notes: the line right before each note plate (and its ring) */
function leaders(svg: string): number[][] {
  return [...svg.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)" stroke="[^"]+" stroke-width="1"><\/line>(?:<circle[^>]*><\/circle>)?<rect [^>]*rx="5"/g)].map((m) => m.slice(1, 5).map(Number));
}
/** Whether the polyline through pts passes through box b (sampled every half pixel) */
function crosses(pts: { x: number; y: number }[], b: Box): boolean {
  for (let k = 1; k < pts.length; k++) {
    const n = Math.ceil(Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y) * 2);
    for (let i = 0; i <= n; i++) {
      const x = pts[k - 1].x + ((pts[k].x - pts[k - 1].x) * i) / n;
      const y = pts[k - 1].y + ((pts[k].y - pts[k - 1].y) * i) / n;
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return true;
    }
  }
  return false;
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("note annotation", () => {
  it("validates x, label and an optional number y", () => {
    const bad = (a: unknown) => validateSpec(withNotes(BARS, [a]) as never).errors.map((e) => e.code);
    expect(bad({ type: "note", x: "Mar", label: "Price change" })).toEqual([]);
    expect(bad({ type: "note", x: "Mar", y: 40, label: "Price change" })).toEqual([]);
    expect(bad({ type: "note", label: "Price change" })).toEqual(["bad_annotation"]);
    expect(bad({ type: "note", x: "Mar" })).toEqual(["bad_annotation"]);
    expect(bad({ type: "note", x: "Mar", y: "high", label: "Price change" })).toEqual(["bad_annotation"]);
  });

  it("draws the text, a leader and, on lines, a ring at the point; the description lists it", () => {
    const line = example("line");
    const svg = renderSpecToSVG(withNotes(line, [{ type: "note", x: "2025-03", label: "Launch week" }]));
    expect(svg).toMatch(/<line [^>]*stroke-width="1"><\/line><circle [^>]*r="3.5"/);
    expect(svg).toContain(">Launch week</text>");
    expect(svg).toContain("note at Mar: Launch week");
    // A bar has no ring; an x that is not found draws nothing
    const bars = renderSpecToSVG(withNotes(BARS, [{ type: "note", x: "Mar", label: "Price change" }, { type: "note", x: "Nope", label: "Missing" }]));
    expect(noteBoxes(bars)).toHaveLength(1);
    expect(bars).not.toContain(">Missing</text>");
    expect(bars).not.toContain('r="3.5"');
  });

  it("does not cover a value label on a crowded bar chart at 390px, and two notes stay apart", () => {
    const svg = renderSpecToSVG(withNotes(BARS, [{ type: "note", x: "Jun", label: "Price change" }, { type: "note", x: "Jul", y: 70, label: "Summer sale" }]), { width: 390 });
    const notes = noteBoxes(svg);
    const values = valueBoxes(svg);
    expect(notes).toHaveLength(2);
    expect(values.length).toBe(12);
    for (const n of notes) for (const v of values) expect(overlaps(n, v), JSON.stringify([n, v])).toBe(false);
    expect(overlaps(notes[0], notes[1])).toBe(false);
  });

  it("a note near the right edge stays inside the plot", () => {
    for (const width of [390, 600]) {
      const svg = renderSpecToSVG(withNotes(BARS, [{ type: "note", x: "Dec", label: "Best month of the year by far" }]), { width, frame: false, padding: 0 });
      const [b] = noteBoxes(svg);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(width - 2 + 0.05);
    }
  });

  it("long text wraps to two lines with an ellipsis, by character for CJK", () => {
    const long = renderSpecToSVG(withNotes(BARS, [{ type: "note", x: "Mar", label: "A very long remark that keeps going well past two lines of text in the note" }]), { width: 390 });
    expect(noteBoxes(long)[0].h).toBe(36);
    expect(long).toMatch(/…<\/text>/);
    const ko = renderSpecToSVG(withNotes(BARS, [{ type: "note", x: "Mar", label: "가격을올린뒤처음으로주문이줄어든달이에요그래서다시내렸어요" }]), { width: 390 });
    expect(noteBoxes(ko)[0].h).toBe(36);
  });

  it("a note whose x is not found leaves the chart exactly as it was", () => {
    const line = withNotes(example("line"), [{ type: "event", x: "2025-06", label: "Launch" }]);
    const plus = withNotes(example("line"), [{ type: "event", x: "2025-06", label: "Launch" }, { type: "note", x: "1999-01", label: "Nowhere" }]);
    expect(renderSpecToSVG(plus).replace(/ Annotations:.*?\.<\/desc>/, "")).toBe(renderSpecToSVG(line).replace(/ Annotations:.*?\.<\/desc>/, ""));
  });

  it("keeps off the highlighted line it points at", () => {
    const line = example("line");
    const xs = [...new Set((line.data as Record<string, unknown>[]).map((r) => r[line.encoding!.x as string]))];
    for (const width of [600, 390]) {
      const svg = renderSpecToSVG(withNotes(line, [{ type: "note", x: xs[2], label: "Launch week brought the first jump" }]), { width });
      // The highlighted series' drawn points, in the chart's own coordinates
      const accent = darkTheme.accent.toLowerCase();
      const pts = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="3" fill="([^"]+)"/g)].filter((m) => m[3].toLowerCase() === accent).map((m) => ({ x: +m[1], y: +m[2] })).sort((a, b) => a.x - b.x);
      expect(pts.length, "highlighted points").toBe(xs.length);
      const [box] = noteBoxes(svg);
      expect(crosses(pts, box), `${width}px ${JSON.stringify(box)}`).toBe(false);
      const [l] = leaders(svg);
      expect(Math.hypot(l[2] - l[0], l[3] - l[1])).toBeGreaterThanOrEqual(10);
    }
  });

  it("on bars: a note without y sits above with a vertical leader; a note with y has a ring", () => {
    const bar = example("bar");
    const svg = renderSpecToSVG(withNotes(bar, [{ type: "note", x: "Q3", label: "Launch week" }]));
    const [l] = leaders(svg);
    expect(Math.abs(l[2] - l[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(l[3] - l[1])).toBeGreaterThanOrEqual(10);
    expect(svg).not.toContain('r="3.5"');
    const withY = renderSpecToSVG(withNotes(bar, [{ type: "note", x: "Q3", y: 40, label: "Price change" }]));
    expect(withY).toMatch(/<circle cx="[\d.-]+" cy="[\d.-]+" r="3.5"/);
    // On stacked bars the notes keep off the labels inside the segments
    const both = renderSpecToSVG(withNotes(bar, [{ type: "note", x: "Q3", label: "Launch week brought the first jump" }, { type: "note", x: "Q3", y: 40, label: "Price change" }]));
    const values = valueBoxes(both);
    expect(values).toHaveLength(8);
    for (const n of noteBoxes(both)) for (const v of values) expect(overlaps(n, v), JSON.stringify([n, v])).toBe(false);
  });
});
