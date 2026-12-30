import { useMemo, type ReactNode } from "react";
import { AnnotationsOver, AnnotationsUnder, annotationYs, describeAnnotations, forecastFrom, type Annotation, type AnnotationGeom } from "../core/annotations";
import { AXIS_FONT, AxisPill, AxisXBand, GridY, thinLabels, yAxisWidth } from "../core/axis";
import { bandBounds, bandRuns } from "../core/band";
import { ChartFrame, Txt } from "../core/ChartFrame";
import { HATCH_AUTO, hatchedText, hatchPick, saysPlanned } from "../core/hatch";
import { Hatch, HatchDefs, OnHatch, onDots } from "../core/hatchMark";
import { markClass } from "../core/surface";
import { makeTickFormatter } from "../core/format";
import { polyline, r2, roundRectPath } from "../core/geometry";
import { resolveHighlight } from "../core/highlight";
import { limitGuard, limitLine, limitSpot, limitTexts, type LimitSpot } from "../core/limit";
import type { Mark } from "../core/motion";
import { categorical, emphasis, hatchInk, hollowEdge, hollowFace, type Swatch } from "../core/palette";
import { barRowsHeight, extent, fitDomain, scaleBand, scaleLinear } from "../core/scale";
import { prepSeries, syncKeyOf, visibleSeries, type Aggregate } from "../core/series";
import { labelBox, overlaps, textWidth, truncate, type Box } from "../core/text";
import type { Accessor, BaseChartProps, ChartEvent, Row, TooltipData, TooltipRow } from "../core/types";
import { useChart } from "../core/useChart";
import { useSync } from "../core/sync";
import { useMotion } from "../core/useMotion";
import { divergingLead, divergingStack, stack } from "../layout/stack";
import { plural, type ChartLang } from "../core/i18n";
import { readProps } from "../core/readProps";
import { compositeHex } from "../theme/color";

const en = {
  kind: "Bar chart",
  desc: (cats: number, nS: number, names: string) => `${plural(cats, "category", "categories")}${nS > 1 ? `, ${nS} series (${names})` : ""}`,
  lines: (names: string[]) => `, ${names.length > 1 ? "lines" : "line"}: ${names.join(", ")}`,
  sides: (neg: string, pos: string) => `negative ${neg}, positive ${pos}`,
  /** Tooltip row of an error bar */
  range: "Range",
};
const MSG: Record<ChartLang, typeof en> = {
  en,
  ko: {
    kind: "막대 차트",
    desc: (cats, nS, names) => `${cats}개 범주${nS > 1 ? `, 계열 ${nS}개(${names})` : ""}`,
    lines: (names) => `, 선: ${names.join(", ")}`,
    sides: (neg, pos) => `음수 쪽 ${neg}, 양수 쪽 ${pos}`,
    range: "범위",
  },
};

/** Height of one line of value text (11px text). In a diverging stack, value labels are dropped when a row's band is narrower than this */
const LABEL_LINE = 12;
/** Text size of horizontal bars: row names and value labels */
const ROW_FONT = 12;
/** Thinnest horizontal bar (px) that takes a value label inside */
const SEG_MIN = 14;
/** Fill opacity of bars in the forecast range */
const FORECAST_FILL = 0.42;
/** Room (px) above horizontal bars for the limit line's label */
const LIMIT_TOP = 16;
/** A label and its spot: [text, x, y, size, anchor, weight] */
type Spot = [string, number, number, number, "start" | "middle" | "end", number];
/** A bar's error bar ends in pixels, when the chart has no error bars */
const NO_ENDS: readonly number[] = [];

export interface BarChartProps<T = Row> extends BaseChartProps<T> {
  /** Category field. Default "x" (horizontal bars also pass the category as x) */
  x?: Accessor<T, string>;
  /** Value field. An array means several columns of a wide table */
  y?: Accessor<T, number> | string[];
  /** Series field (long table) */
  series?: Accessor<T, string>;
  /** "grouped" | "stacked" | "percent" | "diverging". Default "grouped". "diverging" stacks to both sides of the zero line (Likert, population pyramid) */
  layout?: "grouped" | "stacked" | "percent" | "diverging";
  /** "vertical" | "horizontal". Default "vertical", or "horizontal" with layout "diverging" */
  orientation?: "vertical" | "horizontal";
  /** Sort largest first. Default false (data order). One series: by value. Several series: by the row total, or by the first series when every row has about the same total (100% bars). With layout "diverging", "positive" | "negative" puts the rows with the largest total on that side first */
  sort?: boolean | "positive" | "negative";
  /** layout "diverging": names of the series placed left of the zero line (below it when vertical), in order outward from the zero line. y field names for a wide table, series values for a long table. The other series go on the right in data order, and values that are already negative go left by their sign */
  negative?: readonly string[];
  /** layout "diverging": name of the series split in half across the zero line (usually "Neutral") */
  neutral?: string;
  /** layout "diverging": show each segment as its share (%) of the row's absolute total. Default false */
  percent?: boolean;
  /** layout "diverging" with horizontal bars and no neutral series: the row names go in a column at the zero line instead of on the left (population pyramid). The value axis is split around the column, so a unit is the same length on both sides. Default false */
  centerLabels?: boolean;
  /** How to combine several rows with the same category and series. Default "sum" */
  aggregate?: Aggregate;
  /** What to highlight: a category with one series, a series with several. Default "max" / the first series. With several series, a predicate function receives the series name, not the row: (name, index) => boolean */
  highlight?: BaseChartProps<T>["highlight"];
  /** Annotations: target band, period, reference line, event, forecast, trend line. Drawn on vertical bars only. Bars after the forecast start are faint with a dashed outline */
  annotations?: Annotation[];
  /** Value field of a line drawn over vertical bars on the same axis (target, last year, etc.). An array for several. Without highlight the bars are gray, and with a series field the values at the same x are averaged. Not drawn on horizontal or 100% bars */
  line?: string | string[];
  /** Lower end of each bar's error bar (a confidence interval, a range of estimates). One field with one y; for a wide table, an array in the same order as y; a long table reads one field per row. Give it together with upper. Drawn on single and grouped bars only, not with layout "stacked", "percent" or "diverging". The value axis takes it in */
  lower?: Accessor<T, number> | string[];
  /** Upper end of each bar's error bar. Same shape as lower */
  upper?: Accessor<T, number> | string[];
  /** Names of series to hide. Colors and highlight are set from all series, so the remaining series keep their colors. The value axis fits the visible series. No effect with a single series. Hiding every series gives an empty chart */
  hidden?: readonly string[];
  /** Names of what to draw with diagonal stripes, to set a part apart (an estimate, a month still being counted, a plan). A category name hatches that bar ("last" is the last category, "forecast" the bars of the forecast annotation's range), a series name that series, and both together only the segment where they meet. "auto" lets the chart choose: the forecast range when there is a forecast annotation, otherwise the names that mark an estimate themselves ("2025E", "Q4 (est.)", "Forecast"). Names that match nothing are ignored */
  hatch?: readonly string[];
  /** Names to draw hollow, the way plans and targets are marked: a faint face with a line at the value end in the theme's ink (a highlighted bar keeps the accent), the bar keeping its size. A category name hollows that bar, a series name that series (and its legend mark), and both together only the segment where they meet. "auto" picks the names that say they are a plan: a category or series named just plan, target or budget, or a period followed by one ("2026 plan", "FY26 budget", "Q4 target"), categories first. Stripes (hatch) can sit on a hollow bar. Names that match nothing are ignored */
  hollow?: readonly string[];
  /** Plan and actual in one place on grouped bars, so each actual reads against its plan: "inside" draws the actual as a bar half as wide inside the plan, "line" keeps the actual bar and marks the plan with a line 1.3 bars wide across it (a bullet graph's target). The plan is the one series drawn hollow (without hollow, the series "auto" picks by its name), paired with the first other series; other series keep their place. The pair takes the room the two bars had. Value labels go where they touch no bar, line or other label, and the plan's values are labelled all or none, so none of them comes and goes from bar to bar. Off by default */
  overlap?: "inside" | "line";
  /** A limit on the value axis, for single and grouped bars: a dashed line at that value, the part of each bar past it in the theme's secondary accent (accent2), and each bar's distance from it after its value label ("+7.5 over", "0.8 left"). Values above the limit are past it. Not drawn with layout "stacked", "percent" or "diverging" */
  limit?: number;
  /** Word before the limit value on the line's label. Default "Limit" (the Korean word in Korean charts) */
  limitLabel?: string;
  /** Fixed value axis range [min, max] (the horizontal axis for horizontal bars). Not used for 100% bars. Small multiples (ChartFacets) use it to match heights across panels */
  yDomain?: [number, number];
  /** Bottom axis labels (categories for vertical bars, values for horizontal bars). Default true. false removes only the labels and keeps their space. 100% horizontal bars with value labels leave the whole value axis out (labels, grid lines and space) unless this is true */
  showXAxis?: boolean;
  /** Left axis labels (values for vertical bars, categories for horizontal bars). Default true. false removes the labels and their space */
  showYAxis?: boolean;
}

interface BarSeg {
  key: string;
  k: number;
  s: number;
  cat: string;
  series: string;
  value: number;
  v0: number;
  v1: number;
  sw: Swatch;
  hi: boolean;
  /** diverging: the segment's position counted from the zero line (0 for the middle series). Used for the entrance order and rounded corners */
  ring?: number;
  /** diverging: whether this is the segment at the low end of the row (rounded corners) */
  endLo?: boolean;
  /** diverging: whether this is the segment at the high end of the row (rounded corners) */
  endHi?: boolean;
  /** Error bar [low, high] (lower, upper). NaN where a bound is missing, and on layouts that draw none */
  err?: [number, number];
}

/** Bar chart: grouped, stacked, 100% and diverging bars, plus horizontal bars */
export function BarChart<T = Row>(props: BarChartProps<T>) {
  props = readProps("bar", props);
  const layout = props.layout ?? "grouped";
  const diverging = layout === "diverging";
  const horizontal = props.orientation === "horizontal" || (diverging && props.orientation === undefined);
  // Categories are text (a band scale), so the series matrix needs no locale and is built before the chart setup, which sizes horizontal bars by their rows
  const model0 = useMemo(() => prepSeries(props.data, props.x, props.y as never, props.series, { xType: "band", aggregate: props.aggregate }), [props.data, props.x, props.y, props.series, props.aggregate]);
  // 100% horizontal bars with value labels: every row spans the full width and each segment carries its share, so the value axis says nothing more
  const axisOff = horizontal && layout === "percent" && props.showLabels !== false && props.showXAxis !== true;
  // The limit, on single and grouped bars only (null otherwise). Horizontal bars grow by the room for its label above them
  const lim = layout === "grouped" && Number.isFinite(props.limit) ? (props.limit as number) : null;
  const c = useChart(props, { height: (w) => (horizontal ? barRowsHeight(model0.keys.length, layout === "grouped" ? model0.series.length : 1, !axisOff) + (lim === null ? 0 : LIMIT_TOP) : Math.max(200, Math.min(290, w * 0.52))), duration: 750, stagger: 60 });
  const { p, width: W, height: H } = c;
  const msg = MSG[c.lang];

  // Series positions in the diverging stack (based on all series; names that match no series are dropped)
  const negKey = props.negative?.join("\u0001") ?? "";
  const divOpts = useMemo(() => {
    if (!diverging) return null;
    const at = (name: string) => model0.series.indexOf(name);
    return { negative: (negKey ? negKey.split("\u0001") : []).map(at).filter((i) => i >= 0), neutral: props.neutral === undefined ? undefined : at(props.neutral), percent: props.percent === true };
  }, [diverging, model0.series, negKey, props.neutral, props.percent]);
  const sorted = useMemo(() => {
    const by = (score: number[]) => {
      const idx = model0.keys.map((_, k) => k).sort((a, b) => (score[b] || 0) - (score[a] || 0));
      return { ...model0, keys: idx.map((k) => model0.keys[k]), labels: idx.map((k) => model0.labels[k]), xnum: idx.map((_, i) => i), values: model0.values.map((row) => idx.map((k) => row[k])), rows: model0.rows.map((row) => idx.map((k) => row[k])) };
    };
    // The diverging stack sorts by that side's total (set from all series regardless of hidden ones, so rows do not move when series are hidden)
    if (divOpts && (props.sort === "positive" || props.sort === "negative")) {
      const st = divergingStack(model0.values, divOpts);
      return by(props.sort === "positive" ? st.pos : st.neg);
    }
    if (!props.sort || (diverging && model0.series.length !== 1)) return model0;
    if (model0.series.length === 1) return by(model0.values[0]);
    // Several series: by the row total. Rows drawn to one length go by the first series, the order a reader sees: its share in 100% bars, its value when the totals are within 3% of each other
    const totals = model0.keys.map((_, k) => model0.values.reduce((s, r) => s + (Number.isFinite(r[k]) ? r[k] : 0), 0));
    const [lo, hiT] = extent(totals);
    const first = model0.values[0];
    return by(layout === "percent" ? first.map((x, k) => x / totals[k]) : hiT - lo <= Math.abs(hiT) * 0.03 ? first : totals);
  }, [model0, props.sort, divOpts, layout, diverging]);
  // With one series, highlight per bar. With several, draw without the hidden series. Highlight and colors are set from all series first, then picked (the remaining series keep their colors)
  const single = sorted.series.length === 1;
  const hiddenKey = single ? "" : (props.hidden?.join("\u0001") ?? "");
  const [model, keep] = useMemo(() => visibleSeries(sorted, hiddenKey), [sorted, hiddenKey]);
  const nS = model.series.length;
  // Error bars: [low, high] per visible series and category, read like the line chart's range band (crossed bounds swapped, NaN where a bound is missing).
  // Only single and grouped bars draw them: on other layouts every category comes before the start, so all are NaN and the marks keep their length when the layout changes
  const { lower, upper } = props;
  const errs = useMemo(() => {
    if (lower === undefined || upper === undefined) return null;
    const b = bandBounds(sorted.rows, lower, upper, Array.isArray(props.y), props.data, layout === "grouped" ? 0 : sorted.keys.length);
    return model === sorted ? b : keep.map((i) => b[i]);
  }, [sorted, model, keep, lower, upper, props.y, props.data, layout]);
  // Lines on the same axis (target, last year): vertical bars only. Matched by key to the bar categories (after sorting); in a long table the values at the same x are averaged (so a target repeated per series does not double). An empty list is the same as no line
  const drawLines = !!props.line?.length && !horizontal && layout !== "percent" && !diverging;
  const lineModel = useMemo(
    () => (drawLines ? prepSeries(props.data, props.x, (Array.isArray(props.line) ? props.line : [props.line]) as never, undefined, { xType: "band", locale: c.locale, aggregate: props.series === undefined ? props.aggregate : "mean" }) : null),
    [drawLines, props.data, props.x, props.line, props.series, props.aggregate, c.locale],
  );
  const lineAt = useMemo(() => new Map((lineModel?.keys ?? []).map((k, i) => [k, i])), [lineModel]);
  /** Value of line li at category k (NaN when missing) */
  const lineVal = (li: number, k: number) => {
    const j = lineAt.get(model.keys[k]);
    return lineModel && j !== undefined ? lineModel.values[li][j] : Number.NaN;
  };

  const hiAll = useMemo(() => {
    // With lines, the line takes the accent color, so bars are highlighted only when highlight is set
    if (single) return resolveHighlight(props.highlight, sorted.rows[0] as T[], sorted.labels, sorted.values[0], drawLines ? "none" : "max");
    // In a diverging stack with no highlight and with negative set, highlight the outermost positive series (from ink at the left end to the accent color at the right end)
    const lead = divOpts && props.highlight === undefined ? divergingLead(sorted.series.length, divOpts.negative, divOpts.neutral) : -1;
    if (lead >= 0) return new Set([lead]);
    const totals = sorted.values.map((r) => r.reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0));
    return resolveHighlight(props.highlight as never, sorted.series as never[], sorted.series, totals, drawLines ? "none" : "first");
  }, [sorted, single, props.highlight, drawLines, divOpts]);
  const colorsAll = useMemo(() => (single ? emphasis(p, sorted.keys.length, hiAll) : categorical(p, sorted.series.length, hiAll)), [single, p, sorted.keys.length, hiAll, sorted.series.length]);
  // Map to the visible series positions (unchanged when nothing is hidden)
  const hi = useMemo(() => (model === sorted ? hiAll : new Set(keep.flatMap((i, j) => (hiAll.has(i) ? [j] : [])))), [model, sorted, hiAll, keep]);
  const colors = useMemo(() => (model === sorted ? colorsAll : keep.map((i) => colorsAll[i])), [model, sorted, colorsAll, keep]);

  // Diverging stack: a hidden series only leaves its slot empty and stays in the percent denominator. The value axis and end-label space are set from all series (divAll), so only the side with the hidden series restacks
  const [div, divAll] = useMemo(() => {
    if (!divOpts) return [null, null];
    const all = divergingStack(sorted.values, divOpts);
    return [keep.length === sorted.series.length ? all : divergingStack(sorted.values, { ...divOpts, skip: new Set(sorted.series.flatMap((_, i) => (keep.includes(i) ? [] : [i]))) }), all];
  }, [divOpts, sorted, keep]);

  const segs = useMemo(() => {
    const out: BarSeg[] = [];
    const st = div ? { y0: keep.map((i) => div.y0[i]), y1: keep.map((i) => div.y1[i]) } : layout === "grouped" ? null : stack(model.values, layout === "percent" ? "expand" : "zero");
    model.keys.forEach((cat, k) => {
      const row: BarSeg[] = [];
      model.series.forEach((s, si) => {
        const v = model.values[si][k];
        if (!Number.isFinite(v)) return;
        const v0 = st ? st.y0[si][k] : 0;
        const v1 = st ? st.y1[si][k] : v;
        const one: BarSeg = { key: `${cat}|${s}`, k, s: si, cat: model.labels[k], series: s, value: v, v0, v1, sw: single ? colors[k] : colors[si], hi: single ? hi.has(k) : hi.has(si) };
        if (errs) one.err = [errs[si].lo[k], errs[si].hi[k]];
        row.push(one);
      });
      if (div) {
        // Left-to-right order (the keyboard follows it too), position from the zero line, and the segments at both ends of the row
        row.sort((a, b) => Math.min(a.v0, a.v1) - Math.min(b.v0, b.v1));
        const lo = Math.min(...row.map((g) => Math.min(g.v0, g.v1)));
        const hiEnd = Math.max(...row.map((g) => Math.max(g.v0, g.v1)));
        const isMid = (g: BarSeg) => g.v0 < 0 && g.v1 > 0;
        const down = row.filter((g) => !isMid(g) && g.v1 < g.v0).length;
        let left = 0;
        let up = 0;
        row.forEach((g) => {
          g.ring = isMid(g) ? 0 : g.v1 < g.v0 ? down - left++ : ++up;
          g.endLo = Math.min(g.v0, g.v1) === lo;
          g.endHi = Math.max(g.v0, g.v1) === hiEnd;
        });
      }
      out.push(...row);
    });
    return out;
  }, [model, layout, colors, single, hi, div, keep, errs]);

  const vals = divAll ? [...divAll.y0.flat(), ...divAll.y1.flat()] : segs.flatMap((s) => [s.v0, s.v1]);
  // The value axis takes the error bars in too
  if (errs) for (const sg of segs) if (sg.err?.every(Number.isFinite)) vals.push(...sg.err);
  // Annotations are drawn on vertical bars only. 100% bars, fixed at 0~100%, do not widen their range for annotation values. Not drawn on diverging stacks
  const notes = horizontal || diverging ? undefined : props.annotations;
  if (layout !== "percent") vals.push(...annotationYs(notes));
  if (lineModel) for (const row of lineModel.values) for (const x of row) if (Number.isFinite(x)) vals.push(x);
  if (lim !== null) vals.push(lim);
  const [mn, mx] = extent(vals.length ? vals : [0, 1]);
  const ticksWanted = horizontal ? Math.max(2, Math.round(W / 120)) : Math.max(2, Math.round(H / 70));
  // A diverging stack fits each side to its own data end (the longest row on that side, half of the middle series included). It does not widen to the next tick; ticks are picked inside that range (the zero line need not be centered).
  // With yDomain (the shared value axis of small multiples), use that range
  const dom: [number, number] = layout === "percent" ? [0, 100] : props.yDomain ?? (diverging && mn < mx ? [mn, mx] : fitDomain(mn, mx, ticksWanted));
  const baseTick = layout === "percent" || (diverging && props.percent) ? (v: number) => `${v}%` : makeTickFormatter(props.format, c.locale, Math.max(Math.abs(dom[0]), Math.abs(dom[1])));
  // Diverging stack ticks show magnitude only (the left side is positive too)
  const tickFmt = diverging ? (v: number) => baseTick(Math.abs(v)) : baseTick;
  const showValues = c.showLabels && (single || layout !== "grouped" || nS <= 3);
  const valueText = (sg: BarSeg) => (layout === "percent" ? c.pct(sg.v1 - sg.v0) : diverging ? (props.percent ? c.pct(Math.abs(sg.v1 - sg.v0)) : c.fmt(Math.abs(sg.value))) : c.fmt(sg.value));
  /** Text for one side's total in a diverging stack */
  const sideText = (x: number) => (props.percent ? c.pct(x) : c.fmt(x));
  // The limit line's texts: its label ("Limit 5%", the name shortened to fit), a bar's distance from the limit ("+7.5% over", "0.8% left") and the description's sentence
  const lt = limitTexts(c.lang, lim, props.limitLabel, c.fv, W * (horizontal ? 0.6 : 0.3));

  // Layouts where bars do not stack (grouped, one series)
  const solo = layout === "grouped" || nS === 1;
  // Axis layout. Removing the left labels removes their space too
  const showY = props.showYAxis !== false;
  // The value axis is left out (axisOff) only while the bars are thick enough for their labels, so a short chart that drops the labels keeps its axis
  const noAxis = axisOff && (H / Math.max(1, model.keys.length)) * 0.8 >= SEG_MIN;
  const showX = props.showXAxis !== false && !noAxis;
  // Center labels (diverging, horizontal, no neutral series, which would sit across the column): the names leave the left side for a column at the zero line,
  // as wide as the widest name + 16px (at most 34% of the width). The value scale ends that much earlier and the right side moves right by it
  const colW = divOpts && horizontal && showY && props.centerLabels === true && (divOpts.neutral ?? -1) < 0 ? Math.min(W * 0.34, Math.max(0, ...model.labels.map((l) => textWidth(l, ROW_FONT, 600))) + 16) : 0;
  // Row names start at the left edge, in line with the card text above; the bars start 12px right of the widest name
  const catW = horizontal && showY && !colW ? Math.min(W * 0.32, Math.max(...model.labels.map((l) => textWidth(l, ROW_FONT, 600)), 24) + 6) : 0;
  const ticks = scaleLinear(dom, [0, 1]).ticks(horizontal ? Math.max(2, Math.round(W / 130)) : Math.max(2, Math.round(H / 70)));
  const left = horizontal ? catW + 6 : showY ? yAxisWidth(ticks, tickFmt, c.locale) : 0;
  // With a limit, horizontal bars keep a row above them for the limit line's label, and vertical bar labels a second line for the distance from it
  const top = horizontal ? (noAxis ? 0 : 4) + (lim === null ? 0 : LIMIT_TOP) : showValues ? (lim === null ? 16 : 28) : 8;
  const bottom = horizontal ? (noAxis ? 0 : 18) : 22;
  // Rows of horizontal bars: the gap is a quarter of the bar thickness. Without the value axis the rows fill the height exactly
  const rowBand = horizontal ? scaleBand(model.keys, [top, H - bottom], 0.2, noAxis ? 0.1 : 0.12) : null;
  // Diverging stack value labels: when a row's band is narrower than one line of text (horizontal) or than the total label (vertical), drop both the end totals and the in-segment labels (so dense rows do not overlap). Values remain in the tooltip and table
  const rowStep = divAll ? (rowBand ?? scaleBand(model.keys, [left + 4, W - 2], 0.32, 0.12)).step : 0;
  const totalW = divAll ? Math.max(0, ...[...divAll.neg, ...divAll.pos].map((x) => textWidth(sideText(x), 11, 600))) : 0;
  const divLabels = showValues && rowStep >= (horizontal ? LABEL_LINE : totalW + 4);
  // End total labels: per row, [left (bottom), right (top)]. null when that side has no segment
  const totals = div && divLabels ? model.keys.map((_, k) => [div.neg[k] > 0 ? sideText(div.neg[k]) : null, div.pos[k] > 0 ? sideText(div.pos[k]) : null]) : [];
  const sidePad = (j: number) => (divAll && divLabels ? Math.max(0, ...[divAll, div ?? divAll].flatMap((d) => (j ? d.pos : d.neg).map((x) => (x > 0 ? textWidth(sideText(x), 11, 600) + 10 : 0)))) : 0);
  // Room right of the bars for the value labels at their ends (stacked segments carry their labels inside, so they need none)
  // (with a limit, each bar's distance from it follows its value label)
  const valPad = horizontal && showValues && layout !== "percent" && (diverging || solo) ? (diverging ? sidePad(1) : Math.max(...segs.map((s) => textWidth(valueText(s), ROW_FONT, 700) + (lim === null ? 0 : 6 + textWidth(lt.gap(s.value), 11))), 0) + 10) : 0;
  // Half of the last tick label, when it sits on the right edge
  const tickPad = horizontal && showX && ticks[ticks.length - 1] === dom[1] ? textWidth(tickFmt(dom[1]), AXIS_FONT) / 2 : 0;
  // Negative value labels on vertical bars go below the bar end. Leave room for the label under the lowest bar
  const negPad = !horizontal && (diverging ? divLabels : showValues) && mn < 0 && (single || layout === "grouped" || diverging) ? (lim === null ? 16 : 28) : 0;
  const limW = textWidth(lt.shown, AXIS_FONT, 600);
  // On vertical bars the label sits inside the plot just above the line, at the plot's right end, else at its left end (limEnd): the first spot that touches no bar
  // or value label (each counted as shown) of the full-width plot, trying the value alone at both ends when the whole label fits at neither. Distances give way
  // to it. With every spot taken, and with lines or an overlapping pair (whose marks are not checked), the whole label goes right of the plot, which keeps room for it
  const vy = scaleLinear(dom, [H - bottom - negPad, top]);
  /** Bands of vertical bars with room kept right of the plot, and the series bands inside a band */
  const bandAt = (room: number) => scaleBand(model.keys, [left + 4, W - 2 - room], nS > 1 && layout === "grouped" ? 0.24 : 0.32, 0.12);
  const innerOf = (band: { bandwidth: number }) => (layout === "grouped" && nS > 1 ? scaleBand(model.series, [0, band.bandwidth], 0.12, 0) : null);
  /** Where a vertical bar's value label goes: above the bar end (below when negative), past the far end of its error bar (e, its ends in pixels) when that reaches further */
  const valueAt = (sg: BarSeg, pos: number, th: number, a: number, b: number, e: readonly number[] = []) => ({ x: pos + th / 2, y: sg.v1 < sg.v0 || sg.value < 0 ? Math.max(a, b, ...e) + 8 : Math.min(a, b, ...e) - 8, size: th < 26 ? 10 : 11 });
  let limEnd: LimitSpot | null = null;
  if (lim !== null && !horizontal && !lineModel && !props.overlap) {
    const band0 = bandAt(0);
    const inner0 = innerOf(band0);
    const taken: Box[] = [];
    for (const sg of segs) {
      const th = inner0 ? inner0.bandwidth : band0.bandwidth;
      const pos = band0(model.keys[sg.k]) + (inner0 ? inner0(sg.series) : 0);
      const [a, b] = [vy(sg.v0), vy(sg.v1)];
      taken.push({ x: pos, y: Math.min(a, b), w: th, h: Math.abs(b - a) });
      // An error bar is in the way too, and pushes the value label past its far end
      const e = sg.err?.every(Number.isFinite) ? sg.err.map(vy) : [];
      if (e.length) taken.push({ x: pos + th / 2 - 4, y: Math.min(...e), w: 8, h: Math.abs(e[1] - e[0]) });
      if (!showValues) continue;
      const text = valueText(sg);
      const at = valueAt(sg, pos, th, a, b, e);
      if (!inner0 || th >= textWidth(text, 11, 700) * 0.8) taken.push(labelBox(text, at.x, at.y, at.size, "middle", sg.hi ? 800 : 500));
    }
    limEnd = limitSpot(lt.shown, c.fv(lim), vy(lim), left + 4, W - 2, taken);
  }
  const limRoom = lim === null || horizontal || limEnd ? 0 : limW + 8;
  const x0 = horizontal ? left + (diverging ? sidePad(0) : 0) : left + 4;
  const x1 = horizontal ? W - Math.max(noAxis ? 0 : 8, valPad, tickPad) : W - 2 - limRoom;
  const band = rowBand ?? bandAt(limRoom);
  const v = horizontal ? scaleLinear(dom, [x0, x1 - colW]) : vy;
  const inner = innerOf(band);
  const r = Math.min(p.theme.radiusMark, (inner ? inner.bandwidth : band.bandwidth) / 4);
  /** Center of category k's band (where the line's point sits) */
  const mid = (k: number) => band(model.keys[k]) + band.bandwidth / 2;
  const lineInk = (li: number) => p.paint(lineToken(li));

  // Annotation x values: find the band center by category key. Ranges and forecasts extend to the band edge (half the band width)
  const fFrom = forecastFrom(notes);
  const fk = fFrom === undefined ? -1 : band.index(String(fFrom));
  // "forecast" among the hatch names is the forecast range: the bars from fk on
  const hatchKey = props.hatch?.join("\u0001") ?? "";
  const hatch = useMemo(() => hatchPick(hatchKey ? hatchKey.split("\u0001") : undefined, model.labels, model.series, fk), [hatchKey, model, fk]);
  // In hollow "last" is only a name, and "auto" picks the names that say they are a plan. Grouped bars with overlap and no hollow pick their plan that way
  const overlap = layout === "grouped" && inner ? props.overlap : undefined;
  const hollowKey = (props.hollow ?? (overlap ? [HATCH_AUTO] : undefined))?.join("\u0001") ?? "";
  const hollow = useMemo(() => hatchPick(hollowKey ? hollowKey.split("\u0001") : undefined, model.labels, model.series, -1, saysPlanned), [hollowKey, model]);
  // overlap: the plan (the one series hollow all through) shares a slot with the actual (the first other series)
  const plans = overlap && hollow ? model.series.flatMap((_, s) => (model.keys.every((_, k) => hollow.has(k, s)) ? [s] : [])) : [];
  const pair = plans.length === 1 ? { plan: plans[0], actual: plans[0] ? 0 : 1 } : null;
  // Where series sit in their band, [offset, thickness], with overlap. The pair takes one slot where the first of the two was: "inside" one bar, the actual half as wide in
  // its middle; "line" the plan's line 1.3 bars wide across the actual bar. The slots fill the band the grouped bars filled, so the pair is as wide as the two bars were
  // and thin bars do not get thinner
  let slots: Map<number, [number, number]> | null = null;
  // One bar's width and the pair's, with overlap
  let barW = 0;
  let pairW = 0;
  if (pair && inner) {
    const gap = inner.step - inner.bandwidth;
    const wide = overlap === "line" ? 1.3 : 1;
    const order = model.series.flatMap((_, s) => (s === pair.plan || s === pair.actual ? (s === Math.min(pair.plan, pair.actual) ? [-1] : []) : [s]));
    const w = (barW = (band.bandwidth - gap * (order.length - 1)) / (order.length - 1 + wide));
    pairW = wide * w;
    let at = 0;
    slots = new Map();
    for (const s of order) {
      if (s >= 0) slots.set(s, [at, w]);
      else if (overlap === "line") slots.set(pair.actual, [at + 0.15 * w, w]).set(pair.plan, [at, pairW]);
      else slots.set(pair.plan, [at, w]).set(pair.actual, [at + w / 4, w / 2]);
      at += (s < 0 ? pairW : w) + gap;
    }
  }
  // Drawing order within a category: the plan just behind its actual, or just in front of it as a line
  const depth = (s: number) => (pair && s === pair.plan ? pair.actual + (overlap === "line" ? 0.5 : -0.5) : s);
  const ag: AnnotationGeom = {
    p,
    lang: c.lang,
    xAt: (val) => {
      const k = band.index(String(val));
      return k < 0 ? null : band(model.keys[k]) + band.bandwidth / 2;
    },
    half: band.step / 2,
    edge: true,
    y: v,
    x0,
    x1,
    top,
    bottom: H - bottom,
    // Trend line: the values with one series, the highlighted series for grouped bars, the category totals for stacked bars. None for 100% bars
    noteAbove: true,
    // A note's point: the top of the bar at x (the tallest bar of a group, the top of a stack)
    noteY: (val) => {
      const k = band.index(String(val));
      if (k < 0) return null;
      const vals = model.values.map((row) => row[k]).filter(Number.isFinite);
      if (!vals.length) return null;
      const top = layout === "percent" ? 100 : layout === "stacked" ? vals.reduce((s, x) => s + Math.max(0, x), 0) : Math.max(...vals);
      return v(top);
    },
    points: () => {
      if (layout === "percent") return [];
      const hs = [...hi][0] ?? 0;
      return model.keys.map((key, k) => {
        const val = single ? model.values[0][k] : layout === "grouped" ? model.values[hs][k] : model.values.reduce((s, row) => s + (Number.isFinite(row[k]) ? row[k] : 0), 0);
        const at = slots?.get(hs);
        return { x: band(key) + (at ? at[0] + at[1] / 2 : inner ? inner(model.series[hs]) + inner.bandwidth / 2 : band.bandwidth / 2), y: v(val) };
      });
    },
  };

  const geom = (sg: BarSeg) => {
    const [off, th] = slots?.get(sg.s) ?? [inner ? inner(sg.series) : 0, inner ? inner.bandwidth : band.bandwidth];
    const pos = band(model.keys[sg.k]) + off;
    // Center labels: a segment on the right side (by its series and sign, as the stack places it, so a 0 there stays right too) moves right by the column
    const dx = colW && sg.value >= 0 && !divOpts?.negative.includes(keep[sg.s]) ? colW : 0;
    const a = v(sg.v0) + dx;
    const b = v(sg.v1) + dx;
    return { pos, th, a, b };
  };

  // Value labels of single-series vertical bars: thinned out so they do not overlap when wider than the band (the highlighted bar's label stays)
  const shownValues = useMemo(
    () => (single && !horizontal && showValues ? new Set(thinLabels(segs.map((sg) => band(model.keys[sg.k]) + band.bandwidth / 2), segs.map(valueText), band.bandwidth < 26 ? 10 : 11, 4, 500, new Set(segs.flatMap((sg, j) => (sg.hi ? [j] : []))))) : null),
    // band and valueText are determined by the values below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segs, single, horizontal, showValues, layout, W, H, c.fmt, limRoom],
  );

  /** An error bar's two ends in pixels, or none */
  const errPx = (sg: BarSeg) => (sg.err?.every(Number.isFinite) ? sg.err.map(v) : []);
  // Position of the value label above a vertical bar (below when negative), past the far end of its error bar when that reaches further (e, its ends in pixels). null when thinned out (one series) or wider than the band (grouped). Shared by drawing and the boxes below
  const valueSpot = (sg: BarSeg, i: number, pos: number, th: number, a: number, b: number, tw: number, e: readonly number[] = []) => {
    if (nS === 1 ? shownValues !== null && !shownValues.has(i) : th < tw * 0.8) return null;
    const spot = valueAt(sg, pos, th, a, b, e);
    // Drop the label when a line point overlaps it (the value remains in the tooltip)
    const px = mid(sg.k);
    if (lineModel && Math.abs(px - spot.x) < tw / 2 + 5 && lineModel.series.some((_, li) => Math.abs(v(lineVal(li, sg.k)) - spot.y) < spot.size / 2 + 6)) return null;
    return spot;
  };

  // Labels of an overlapping pair. Where a label of each kind sits, from the plan's and the actual's [pos, th, a, b]: past the actual's tip ("own"), or past the plan's line,
  // across from the label's own bar ("line") or from the stub of the line that the actual leaves showing before it ("stub")
  const pairSize = horizontal ? ROW_FONT : barW < 26 ? 10 : 11;
  const pairLab = (kind: string, plan: boolean, [pp, pt, pa, pb]: number[], [ap, at, aa, ab]: number[], neg: boolean): { x: number; y: number; anchor?: "middle" | "end" } => {
    // The value axis outward, and the tip the label sits past
    const out = horizontal !== neg ? 1 : -1;
    const [t0, t1] = kind === "own" ? [aa, ab] : [pa, pb];
    const along = (out > 0 ? Math.max(t0, t1) : Math.min(t0, t1)) + out * (horizontal ? 6 : 8);
    const across = kind === "stub" ? (pp + ap) / 2 : plan ? pp + pt / 2 : ap + at / 2;
    return horizontal ? { x: along, y: across, anchor: out > 0 ? undefined : "end" } : { x: across, y: along, anchor: "middle" };
  };
  // Which kind each pair's labels take, [actual, plan] per category, picked on the finished bars: the first spot inside the chart that touches no bar, no plan line and no label
  // placed before (the actuals' first). A pair's own plan face is no obstacle, so a label may sit on it, and a plan's label stays in its own category. Plan values are labelled
  // all or none: none when one finds no spot or its actual's label sits past its line, so numbers do not come and go from bar to bar. No label, the value stays in the tooltip
  const pairKinds = new Map<number, (string | null)[]>();
  const pairBoxes: Box[] = [];
  if (pair && showValues) {
    const by = new Map(segs.map((sg) => [`${sg.k}:${sg.s}`, sg]));
    const at = (sg: BarSeg) => {
      const g = geom(sg);
      return [g.pos, g.th, g.a, g.b];
    };
    const shapes: { box: Box; k: number }[] = [];
    for (const sg of segs) {
      const [pos, th, a, b] = at(sg);
      const bar = horizontal ? { x: Math.min(a, b), y: pos, w: Math.abs(b - a), h: th } : { x: pos, y: Math.min(a, b), w: th, h: Math.abs(b - a) };
      const neg = sg.v1 < sg.v0 || sg.value < 0;
      if (sg.s !== pair.plan) shapes.push({ box: bar, k: -1 });
      else shapes.push({ box: horizontal ? { ...bar, x: neg ? bar.x : bar.x + bar.w - 2.5, w: 2.5 } : { ...bar, y: neg ? bar.y + bar.h - 2.5 : bar.y, h: 2.5 }, k: -1 }, ...(overlap === "line" ? [] : [{ box: bar, k: sg.k }]));
      // An error bar is in the way too
      const e = errPx(sg);
      if (e.length) shapes.push({ box: horizontal ? { x: Math.min(...e), y: pos + th / 2 - 4, w: Math.abs(e[1] - e[0]), h: 8 } : { x: pos + th / 2 - 4, y: Math.min(...e), w: 8, h: Math.abs(e[1] - e[0]) }, k: -1 });
    }
    const pick = (k: number, plan: boolean, kinds: string[]) => {
      const [sp, sa] = [by.get(`${k}:${pair.plan}`), by.get(`${k}:${pair.actual}`)];
      const sg = plan ? sp : sa;
      if (!sg) return null;
      const text = valueText(sg);
      const tw = textWidth(text, pairSize, 700);
      // As elsewhere on grouped bars, a label much wider than its bars is left out
      if (!horizontal && pairW < tw * 0.8) return null;
      // The category's band, across
      const b0 = band(model.keys[k]) - 1;
      for (const kind of kinds) {
        const l = pairLab(kind, plan, at(sp ?? sg), at(sa ?? sg), sg.v1 < sg.v0 || sg.value < 0);
        const box = { x: l.anchor === "middle" ? l.x - tw / 2 : l.anchor === "end" ? l.x - tw : l.x, y: l.y - pairSize / 2 - 1, w: tw, h: pairSize + 2 };
        const [c0, c1] = horizontal ? [box.y, box.y + box.h] : [box.x, box.x + box.w];
        if (box.x >= (horizontal ? 0 : left) && box.x + box.w <= W && box.y >= 0 && box.y + box.h <= H && (!plan || (c0 >= b0 && c1 <= b0 + band.bandwidth + 2)) && !shapes.some((s) => s.k !== k && overlaps(s.box, box)) && !pairBoxes.some((p) => overlaps(p, box))) {
          pairBoxes.push(box);
          return kind;
        }
      }
      return null;
    };
    const ks = [...new Set(segs.map((sg) => sg.k))];
    const firsts = ks.map((k) => pick(k, false, ["own", "line"]));
    const placed = pairBoxes.length;
    const planKinds = ks.map((k, j) => (firsts[j] === "line" ? null : pick(k, true, ["line", "stub"])));
    const all = ks.every((k, j) => planKinds[j] || !by.has(`${k}:${pair.plan}`));
    if (!all) pairBoxes.length = placed;
    ks.forEach((k, j) => pairKinds.set(k, [firsts[j], all ? planKinds[j] : null]));
  }

  // Boxes of the value labels above and below bars. Annotation labels (reference line, forecast) avoid them (fixes "Goal 100" covering a value at 390px)
  const labelBoxes: Box[] = [];
  // Notes also keep off the labels inside stacked segments, and off the bars themselves where they can
  // Whether a stacked segment is big enough for its value label. The label is drawn, and notes keep off it, only then
  const segFits = (len: number, th: number, tw: number) => len >= (horizontal ? tw + 10 : 16) && (horizontal ? th >= SEG_MIN : th >= tw + 6);
  const hasNote = !!notes?.some((a) => a.type === "note");
  const barBoxes: Box[] = [];
  if (showValues && !horizontal && notes?.length && (solo || hasNote)) {
    // An overlapping pair's labels are in pairBoxes
    labelBoxes.push(...pairBoxes);
    segs.forEach((sg, i) => {
      if (pairKinds.has(sg.k) && (sg.s === pair?.plan || sg.s === pair?.actual)) return;
      const { pos, th, a, b } = geom(sg);
      const tw = textWidth(valueText(sg), 11, 700);
      if (solo) {
        const at = valueSpot(sg, i, pos, th, a, b, tw, errPx(sg));
        if (at) labelBoxes.push({ x: at.x - tw / 2 - 1, y: at.y - at.size / 2 - 1, w: tw + 2, h: at.size + 2 });
      } else if (segFits(Math.abs(b - a), th, tw)) labelBoxes.push({ x: pos + th / 2 - tw / 2 - 1, y: (a + b) / 2 - 6.5, w: tw + 2, h: 13 });
    });
  }
  if (hasNote && !horizontal)
    segs.forEach((sg) => {
      const { pos, th, a, b } = geom(sg);
      barBoxes.push({ x: pos, y: Math.min(a, b), w: th, h: Math.abs(b - a) });
    });
  // The limit line's pixel row (column on horizontal bars), and its label: above the line on horizontal bars, at limEnd on vertical bars, else the whole label right of the plot
  const limAt = lim === null ? NaN : Math.round(v(lim));
  const limTxt = lim === null ? null : horizontal ? { text: lt.shown, x: Math.min(W - limW / 2 - 2, Math.max(limW / 2 + 2, v(lim))), y: top - 10, anchor: "middle" as const } : (limEnd ?? { text: lt.shown, x: W - limRoom + 6, y: v(lim), anchor: "start" as const });
  // Distances and notes keep off the label
  const limGuard = limTxt && limitGuard(limTxt);
  if (limGuard && !horizontal) labelBoxes.push(limGuard);
  // Vertical bars with a limit: a bar's distance from it goes one line past its value label, where that line stays in the chart and touches no bar, value label,
  // limit label or distance placed before. Otherwise that bar leaves it out (grouped bars, where room is tight). Overlapping pairs leave it out
  const gapOK = new Set<number>();
  if (limGuard && showValues && !horizontal && !pair) {
    const taken: Box[] = [limGuard];
    const spots = segs.map((sg, i) => {
      const { pos, th, a, b } = geom(sg);
      const text = valueText(sg);
      const at = valueSpot(sg, i, pos, th, a, b, textWidth(text, 11, 700));
      taken.push({ x: pos, y: Math.min(a, b), w: th, h: Math.abs(b - a) }, ...(at ? [labelBox(text, at.x, at.y, at.size, "middle", sg.hi ? 800 : 500)] : []));
      return at;
    });
    segs.forEach((sg, i) => {
      const at = spots[i];
      const box = at && labelBox(lt.gap(sg.value), at.x, at.y + (sg.value < 0 ? 13 : -13), 10, "middle");
      // Like a value label, it is left out where a line point sits on it
      if (!box || box.x < left || box.x + box.w > W || box.y < 0 || box.y + box.h > H - bottom || taken.some((t) => overlaps(t, box)) || lineModel?.series.some((_, li) => Math.abs(v(lineVal(li, sg.k)) - box.y - 6) < 11)) return;
      gapOK.add(i);
      taken.push(box);
      labelBoxes.push(box);
    });
  }

  const stg = c.motion.stagger ?? 60;
  const marks = useMemo<Mark<BarSeg>[]>(
    () =>
      segs.map((sg) => {
        const g = geom(sg);
        const base = v(Math.max(dom[0], Math.min(0, dom[1])));
        // In a diverging stack the middle series grows both ways from the zero line. Segments appear in order outward from the zero line
        const a0 = sg.ring === 0 ? v(0) : g.a;
        const mark = { key: sg.key, to: [g.pos, g.th, g.a, g.b], from: [g.pos, g.th, layout === "grouped" ? base : a0, layout === "grouped" ? base : a0], enter: [g.pos, g.th, a0, a0], delay: sg.k * stg + (sg.ring ?? sg.s) * (layout === "grouped" ? 30 : 70), data: sg };
        // An error bar's two ends follow [pos, th, a, b] and grow with the bar from the same start
        for (const x of sg.err ?? []) {
          mark.to.push(v(x));
          mark.from.push(base);
          mark.enter.push(a0);
        }
        return mark;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segs, W, H, dom[0], dom[1], stg, layout, horizontal, colW, lim, limRoom],
  );
  const m = useMotion(marks, c.motion);
  // Each bar's moving [pos, th, a, b] by category and series, for the labels of an overlapping pair
  const live = new Map(pair ? m.items.map((it) => [`${it.data.k}:${it.data.s}`, it.v]) : []);

  // Line points: ordered after the bars, so the keyboard visits all bars before the lines
  const linePts = useMemo(() => {
    const out: { li: number; k: number; name: string; value: number; datum: T | null }[] = [];
    lineModel?.series.forEach((name, li) =>
      model.keys.forEach((key, k) => {
        const j = lineAt.get(key);
        if (j === undefined || !Number.isFinite(lineModel.values[li][j])) return;
        out.push({ li, k, name, value: lineModel.values[li][j], datum: lineModel.rows[li][j] as T | null });
      }),
    );
    return out;
  }, [lineModel, lineAt, model]);
  /** An error bar's range as text, "5.6 – 6.6" ("" without one) */
  const rangeOf = (sg?: BarSeg) => (sg?.err?.every(Number.isFinite) ? `${c.fv(sg.err[0])} – ${c.fv(sg.err[1])}` : "");
  // The hidden table and the live region read the error bar's range after the value
  const events: ChartEvent<T>[] = segs.map((sg, i) => {
    const range = rangeOf(sg);
    return { datum: (model.rows[sg.s]?.[sg.k] as T) ?? null, index: i, key: sg.key, label: sg.cat, series: sg.series || undefined, value: sg.value, formatted: `${c.fv(sg.value)}${layout === "percent" || (diverging && props.percent) ? ` (${c.pct(Math.abs(sg.v1 - sg.v0))})` : ""}${range && ` (${range})`}` };
  });
  linePts.forEach((pt, j) => events.push({ datum: pt.datum, index: segs.length + j, key: `${model.keys[pt.k]}|${pt.name}`, label: model.labels[pt.k], series: pt.name, value: pt.value, formatted: c.fv(pt.value) }));
  const segIndex = new Map(segs.map((sg, i) => [sg.key, i]));
  const syncKeys = useMemo(() => {
    const ks = [...segs, ...linePts].map((x) => x.k);
    return { keys: ks.map((k) => syncKeyOf(model.keys[k])), labels: ks.map((k) => model.labels[k]) };
  }, [segs, linePts, model]);
  useSync(c, props.syncId, syncKeys.keys, syncKeys.labels);
  // The active category. With several series, all bars in that category stay bright and other categories dim (the tooltip shows every series in the category too). Pointing at a line point also selects its category
  const activePt = c.active !== null && c.active >= segs.length ? linePts[c.active - segs.length] ?? null : null;
  const activeCat = c.active !== null ? activePt?.k ?? segs[c.active]?.k ?? null : null;

  /** Tooltip rows with one more, the pointed bar's error bar range, under that bar's row */
  const withRange = (rows: TooltipRow[], sg?: BarSeg) => {
    const range = rangeOf(sg);
    return sg && range ? [...rows.slice(0, sg.s + 1), { label: msg.range, value: range, strong: false }, ...rows.slice(sg.s + 1)] : rows;
  };
  let tip: TooltipData | null = null;
  if (lineModel && activeCat !== null) {
    // With lines, pointing at any layer shows that category's bar values and all line values (the pointed row in bold)
    const k = activeCat;
    const sg: BarSeg | undefined = segs[c.active ?? -1];
    const yName = typeof props.y === "string" ? props.y : c.t.value;
    const rows = [
      ...model.series.map((s, si) => ({ label: s || yName, value: Number.isFinite(model.values[si][k]) ? c.fv(model.values[si][k]) : "-", color: (single ? colors[k] : colors[si]).fill, strong: sg?.s === si })),
      ...lineModel.series.map((name, li) => ({ label: name, value: Number.isFinite(lineVal(li, k)) ? c.fv(lineVal(li, k)) : "-", color: lineInk(li), strong: activePt?.li === li })),
    ];
    const ys = [...segs.filter((x) => x.k === k).map((x) => Math.min(v(x.v0), v(x.v1), ...errPx(x))), ...lineModel.series.map((_, li) => v(lineVal(li, k))).filter(Number.isFinite)];
    tip = { x: mid(k), y: Math.min(...ys), title: model.labels[k], rows: withRange(rows, sg) };
  } else if (c.active !== null && segs[c.active]) {
    const sg = segs[c.active];
    const g = geom(sg);
    const rows = withRange(nS > 1 ? model.series.map((s, si) => ({ label: s, value: Number.isFinite(model.values[si][sg.k]) ? c.fv(model.values[si][sg.k]) : "-", color: colors[si].fill, strong: si === sg.s })) : [{ label: c.t.value, value: c.fv(sg.value), color: sg.sw.fill }], sg);
    // At the bar end, or at the far end of its error bar
    tip = horizontal ? { x: Math.max(g.a, g.b, ...errPx(sg)), y: g.pos, title: sg.cat, rows } : { x: g.pos + g.th / 2, y: Math.min(g.a, g.b, ...errPx(sg)), title: sg.cat, rows };
  }
  // With a limit, a bar's tooltip ends with its distance from it
  const tipSeg = segs[c.active ?? -1];
  if (tip && lim !== null && tipSeg) tip.rows.push({ label: lt.name, value: lt.gap(tipSeg.value) });

  /** Start of a diverging stack row sentence: "Support: negative 46%, positive 32%" */
  const rowSides = (k: number) => (div ? `${model.labels[k]}: ${msg.sides(sideText(div.neg[k]), sideText(div.pos[k]))}` : "");
  const auto = `${msg.kind}. ${msg.desc(model.keys.length, nS, model.series.join(", "))}${lineModel ? msg.lines(lineModel.series) : ""}. ${div ? model.keys.map((_, k) => rowSides(k)).slice(0, 8).join("; ") : single ? model.labels.map((l, k) => `${l} ${c.fv(model.values[0][k])}`).slice(0, 8).join(", ") : ""}`;
  // A segment chosen by keyboard: read the row's two side totals first
  const activeSeg = div && c.via === "keyboard" && c.active !== null ? segs[c.active] : undefined;
  const announce = activeSeg ? `${rowSides(activeSeg.k)}. ${activeSeg.series ? `${activeSeg.series}: ` : ""}${events[c.active ?? 0].formatted} (${(c.active ?? 0) + 1}/${events.length})` : undefined;
  /** [low end, high end] values of diverging stack row k */
  const rowEnds = (k: number) => {
    const row = segs.filter((g) => g.k === k);
    return [Math.min(0, ...row.map((g) => Math.min(g.v0, g.v1))), Math.max(0, ...row.map((g) => Math.max(g.v0, g.v1)))];
  };
  // Hatched and hollow parts are named in the description too, so the distinction is not only visual
  const marked = hatch ? `${auto.trimEnd().replace(/\.?$/, ".")}${hatchedText(c.lang, hatch.names)}` : auto;
  const said = hollow ? `${marked.trimEnd().replace(/\.?$/, ".")}${hatchedText(c.lang, hollow.names, true)}` : marked;
  // A limit adds how many bars are past it
  const told = lim === null ? said : `${said.trimEnd().replace(/\.?$/, ".")} ${lt.past(segs.filter((sg) => sg.value > lim).length, segs.length)}`;
  const desc = props.description ?? (notes?.length ? `${told.trimEnd().replace(/\.?$/, ".")}${describeAnnotations(notes, c.lang, c.fv)}` : told);
  // Bar labels moved over the limit line (filled while the bars are drawn), and the line's stroke
  const onTop: ReactNode[] = [];
  const limStroke = limitLine(p.paint("ink"));
  /** A bar's opacity: faded while it exits, dimmed while another category is active */
  const dimOf = (it: { exiting: boolean; data: BarSeg }) => (it.exiting ? 0.4 : activeCat === null || activeCat === it.data.k ? 1 : 0.38);
  // Where the line runs through one of those labels, a card-coloured box 2px larger than the text goes behind it and cuts the line there, appearing with the label
  const under: ReactNode[] = [];
  const cutLine = ([text, x, y, size, anchor, weight]: Spot, o: number) => {
    const { x: bx, w } = labelBox(text, x, y, size, anchor, weight);
    const b = [bx - 2, y - size * 0.45 - 2, bx + w + 2, y + size * 0.45 + 2];
    // Only a box across the middle of the line cuts it, and then across its whole stroke (a box that only grazes it would leave it thinner there)
    const [i, j] = horizontal ? [0, 2] : [1, 3];
    if (!(b[i] < limAt && b[j] > limAt)) return;
    b[i] = Math.min(b[i], limAt - 1);
    b[j] = Math.max(b[j], limAt + 1);
    under.push(<rect key={under.length} x={r2(b[0])} y={r2(b[1])} width={r2(b[2] - b[0])} height={r2(b[3] - b[1])} fill={p.paint("panel")} opacity={o < 1 ? o : undefined} />);
  };

  return (
    <ChartFrame c={c} surface={horizontal ? "x" : undefined} kind={msg.kind} ariaLabel={props.ariaLabel} description={desc} events={events} tip={tip} announce={announce} renderTip={props.tooltip} className={props.className} style={props.style} theme={props.theme}>
      {noAxis ? null : horizontal ? (
        <g aria-hidden="true">
          {/* With center labels the zero tick goes on both edges of the name column (thin dim lines in place of the bold zero line), and the ticks right of it move right by the column */}
          {ticks.flatMap((t) => (colW && !t ? [v(0), v(0) + colW] : [v(t) + (t > 0 ? colW : 0)]).map((x, j) => [t, x, j])).map(([t, x, j]) => (
            <g key={`${t}:${j}`}>
              <line x1={Math.round(x) + 0.5} x2={Math.round(x) + 0.5} y1={top} y2={H - bottom} stroke={p.paint(t === 0 ? "dim" : "line")} />
              {showX ? (
                <Txt x={x} y={H - bottom + 11} anchor="middle" size={AXIS_FONT} fill={p.paint("muted")}>
                  {tickFmt(t)}
                </Txt>
              ) : null}
            </g>
          ))}
        </g>
      ) : (
        <>
          {/* Diverging stack tick labels show magnitude only, so both sides read the same. GridY turns identical labels into signed numbers, so these labels are drawn separately */}
          <GridY p={p} ticks={ticks} y={v} x0={left} x1={W - limRoom} fmt={tickFmt} locale={c.locale} labels={showY && !diverging} />
          {diverging && showY ? (
            <g aria-hidden="true">
              {ticks.map((t) => (
                <Txt key={t} x={left - 6} y={Math.round(v(t)) + 0.5} anchor="end" size={AXIS_FONT} fill={p.paint("muted")}>
                  {tickFmt(t)}
                </Txt>
              ))}
            </g>
          ) : null}
        </>
      )}
      <AnnotationsUnder list={notes} g={ag} />
      {hatch ? <HatchDefs /> : null}
      {/* With overlap the plan is drawn behind its actual, or in front of it as a line */}
      {(pair ? [...m.items].sort((x, y) => x.data.k - y.data.k || depth(x.data.s) - depth(y.data.s)) : m.items).map((it) => {
        const sg = it.data;
        const [pos, th, a, b] = it.v;
        // The error bar's moving ends (none without one)
        const e = errs ? it.v.slice(4).filter(Number.isFinite) : NO_ENDS;
        const i = segIndex.get(sg.key) ?? 0;
        const neg = sg.v1 < sg.v0 || sg.value < 0;
        const stackedTop = layout === "grouped" || sg.s === nS - 1;
        // In a diverging stack only the segments at both ends of a row get rounded outer corners
        const corners = diverging ? { ...(sg.endLo && (horizontal ? { tl: r, bl: r } : { bl: r, br: r })), ...(sg.endHi && (horizontal ? { tr: r, br: r } : { tl: r, tr: r })) } : horizontal ? (stackedTop ? (neg ? { tl: r, bl: r } : { tr: r, br: r }) : {}) : stackedTop ? (neg ? { bl: r, br: r } : { tl: r, tr: r }) : {};
        // A hollow mark (hollow): a faint face (hollowFace) with a line at the value end (hollowEdge), the way a target level is marked. Text and stripes on it read as on a pale bar
        const empty = !!hollow?.has(sg.k, sg.s);
        // overlap "line" draws the plan as its line alone
        const bare = overlap === "line" && sg.s === pair?.plan;
        const [bx, by, bw, bh] = horizontal ? [Math.min(a, b), pos, Math.abs(b - a), th] : [pos, Math.min(a, b), th, Math.abs(b - a)];
        const d = roundRectPath(bx, by, bw, bh, corners);
        const face = empty ? { ...sg.sw, fill: hollowFace(p, sg.sw.role === "accent"), text: p.paint("ink") } : sg.sw;
        // That line is a 2.5px band at the end the bar grows to: the top going up, the bottom going down, the right end of a row going right
        const cap = Math.min(2.5, horizontal ? bw : bh);
        const end = (horizontal ? [neg ? bx : bx + bw - cap, by, cap, bh] : [bx, neg ? by + bh - cap : by, bw, cap]).map(r2);
        const lo = m.fade(sg.k * stg + 320, 260);
        // Bars in the forecast range: faint fill and a dashed outline (stacked bars keep their dividers). A hollow bar keeps its own look
        const projected = fk >= 0 && sg.k >= fk && !empty;
        const outline = projected && solo;
        const striped = !!hatch?.has(sg.k, sg.s);
        // Past the limit: the part of the bar beyond the limit line (right of it on horizontal bars, above it on vertical bars), so it grows with the bar, and the rest.
        // Such a bar is drawn as these two pieces of its own shape, cut at a whole pixel, so no edge of one shows around the other
        const lp = lim !== null && sg.value > lim && !empty ? limAt : null;
        const cut = lp === null ? null : (horizontal ? [Math.max(bx, lp), by, bx + bw - Math.max(bx, lp), bh] : [bx, by, bw, Math.min(by + bh, lp) - by]).map(r2);
        const rest = cut && (horizontal ? [bx, by, cut[0] - bx, bh] : [bx, cut[1] + cut[3], bw, by + bh - cut[1] - cut[3]]).map(r2);
        const body = (fill: string, edge: string, tf?: string) => <path d={d} transform={tf} fill={fill} fillOpacity={projected ? FORECAST_FILL : undefined} stroke={outline ? edge : solo ? "none" : p.paint("panel")} strokeWidth={outline ? 1.2 : 1} strokeDasharray={outline ? "3 2" : undefined} />;
        /** Something drawn in the bar's own frame, cut to the box [x, y, width, height] */
        const clip = (at: number[], draw: (tf: string) => ReactNode) => (
          <svg x={at[0]} y={at[1]} width={at[2]} height={at[3]} overflow="hidden">
            {draw(`translate(${-at[0]} ${-at[1]})`)}
          </svg>
        );
        const piece = (at: number[], fill: string) => (at[horizontal ? 2 : 3] > 0 ? clip(at, (tf) => body(fill, fill, tf)) : null);
        const op = dimOf(it);
        let label: ReactNode = null;
        let gap: ReactNode = null;
        /** A label at its spot. With a limit it goes over the line, which is cut behind it where it runs through */
        const put = (s: Spot, fill = p.paint("muted")) => {
          if (lim !== null) cutLine(s, op * lo);
          return (
            <Txt x={s[1]} y={s[2]} anchor={s[4]} size={s[3]} weight={s[5]} fill={fill} opacity={lo}>
              {s[0]}
            </Txt>
          );
        };
        // In a diverging stack the row-end totals are the value labels. In-segment labels appear only with several series, skipping the middle series (crossed by the zero line) and a segment alone on its side (same number as the total)
        const aloneOnSide = sg.ring === 1 && (sg.v1 < sg.v0 ? sg.endLo : sg.endHi);
        if (showValues && !(diverging && (!divLabels || solo || sg.ring === 0 || aloneOnSide))) {
          const text = valueText(sg);
          // Segments of horizontal stacked rows: the label starts at the segment's left end, so labels line up down the rows (a diverging stack keeps them centered, since its segments run both ways)
          const inRow = horizontal && !solo && !diverging;
          const tw = textWidth(text, inRow ? ROW_FONT : 11, 700);
          const len = Math.abs(b - a);
          // An overlapping pair's labels go where pairKinds placed them, following the two bars as they move
          const kinds = pair && (sg.s === pair.plan || sg.s === pair.actual) ? pairKinds.get(sg.k) : undefined;
          if (solo && kinds) {
            const plan = sg.s === pair?.plan;
            const kind = kinds[plan ? 1 : 0];
            const l = kind ? pairLab(kind, plan, live.get(`${sg.k}:${pair?.plan}`) ?? it.v, live.get(`${sg.k}:${pair?.actual}`) ?? it.v, neg) : null;
            label = l ? put([text, l.x, l.y, pairSize, l.anchor ?? "start", sg.hi ? 800 : 500], p.paint(sg.hi ? "ink" : "muted")) : null;
          } else if (solo) {
            // Past the bar end, or past the far end of its error bar
            const at = horizontal ? null : valueSpot(sg, i, pos, th, a, b, tw, e);
            const ink = p.paint(sg.hi ? "ink" : "muted");
            label = horizontal ? put([text, Math.max(a, b, ...e) + 6, pos + th / 2, ROW_FONT, "start", sg.hi ? 800 : 500], ink) : at ? put([text, at.x, at.y, at.size, "middle", sg.hi ? 800 : 500], ink) : null;
            // The distance from the limit, smaller and muted after the value label: on its line for horizontal bars, one line further out for vertical bars where it fits
            const gt = pair ? "" : lt.gap(sg.value);
            if (gt && horizontal) {
              const gx = Math.max(a, b, ...e) + 12 + textWidth(text, ROW_FONT, sg.hi ? 800 : 500);
              if (gx + textWidth(gt, 11) <= W) gap = put([gt, gx, pos + th / 2, 11, "start", 400]);
            } else if (gt && at && gapOK.has(i)) gap = put([gt, at.x, at.y + (neg ? 13 : -13), 10, "middle", 400]);
          } else if (segFits(len, th, tw)) {
            label = (
              <Txt x={inRow ? Math.min(a, b) + 6 : horizontal ? (a + b) / 2 : pos + th / 2} y={horizontal ? pos + th / 2 : (a + b) / 2} anchor={inRow ? undefined : "middle"} size={inRow ? ROW_FONT : 11} weight={inRow ? 600 : 700} fill={face.text} opacity={lo}>
                {text}
              </Txt>
            );
            // The edge takes the bar's colour as drawn: on the dither surface's dots of a forecast bar, its faint fill over the card (a full-colour edge would sit on it as a patch)
            label = onDots(p.theme, striped || !projected ? face.fill : p.cssVars ? `color-mix(in srgb, ${face.fill} ${FORECAST_FILL * 100}%, ${p.paint("panel")})` : compositeHex(face.fill, p.theme.panel, FORECAST_FILL), label, undefined, striped);
          }
        }
        // With a limit, the labels go over its line, after every bar
        if (lim !== null && (label || gap)) {
          onTop.push(
            <g key={it.key} opacity={op}>
              {label}
              {gap}
            </g>,
          );
          label = null;
        }
        return (
          <g key={it.key} className={markClass(p.theme, neg)} opacity={op} onPointerEnter={(e) => c.setActive(i, e.pointerType === "touch" ? "touch" : "pointer")} onClick={() => c.click(i)} style={{ cursor: props.onClick ? "pointer" : undefined }}>
            {solo ? (
              // The whole band is the hover area even when the bar is 0 or very short (a 0 bar could not be hit if only the painted part counted)
              horizontal ? <rect x={x0} y={pos} width={Math.max(0, x1 - x0)} height={th} fill="transparent" /> : <rect x={pos} y={top} width={th} height={Math.max(0, H - bottom - top)} fill="transparent" />
            ) : null}
            {bare ? null : cut && rest && cut[horizontal ? 2 : 3] > 0 ? (
              <>
                {piece(rest, face.fill)}
                {piece(cut, p.paint("accent2"))}
              </>
            ) : (
              body(face.fill, sg.sw.fill)
            )}
            {striped && !bare ? <Hatch d={d} color={hatchInk(p, face)} outline={solo ? undefined : { stroke: p.paint("panel"), strokeWidth: 1 }} /> : null}
            {/* The bar's own shape cut to that band, so the line follows rounded corners */}
            {empty ? clip(end, (tf) => <path d={d} transform={tf} fill={hollowEdge(p, sg.sw)} />) : null}
            {c.active === i && c.via === "keyboard" ? <path d={horizontal ? roundRectPath(Math.min(a, b) - 2, pos - 2, Math.abs(b - a) + 4, th + 4, 4) : roundRectPath(pos - 2, Math.min(a, b) - 2, th + 4, Math.abs(b - a) + 4, 4)} fill="none" stroke={p.paint("ink")} strokeWidth={2} /> : null}
            {label}
          </g>
        );
      })}
      {errs ? (
        // Error bars over the bars, in the text colour: a line along the value axis through the bar's middle with a cap across the bar at each end.
        // Outside the bars' groups, so a mark surface leaves them crisp; they dim with their bar.
        // A thin outline in the card colour keeps them readable over a bar of any colour, a near-black series included
        <g aria-hidden="true" fill="none">
          {m.items.map((it) => {
            const [pos, th, , , lo, hi] = it.v;
            if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
            const cx = pos + th / 2;
            const w = Math.min(8, th / 2) / 2;
            const at = (along: number, across: number) => (horizontal ? `${r2(along)},${r2(across)}` : `${r2(across)},${r2(along)}`);
            const d = `M${at(lo, cx)}L${at(hi, cx)}M${at(lo, cx - w)}L${at(lo, cx + w)}M${at(hi, cx - w)}L${at(hi, cx + w)}`;
            return (
              <g key={it.key} opacity={dimOf(it)}>
                <path d={d} stroke={p.paint("panel")} strokeWidth={3.5} />
                <path d={d} stroke={p.paint("ink")} strokeWidth={1.5} opacity={0.7} />
              </g>
            );
          })}
        </g>
      ) : null}
      {limTxt ? (
        // The limit line over the bars, with its label. Both appear with the axis
        <g aria-hidden="true" pointerEvents="none" opacity={m.fade(0, 300)}>
          {horizontal ? <line x1={limAt} x2={limAt} y1={top - 3} y2={H - bottom} {...limStroke} /> : <line x1={left} x2={W - limRoom} y1={limAt} y2={limAt} {...limStroke} />}
          <Txt x={limTxt.x} y={limTxt.y} anchor={limTxt.anchor} size={AXIS_FONT} weight={600} fill={p.paint("muted")}>
            {limTxt.text}
          </Txt>
        </g>
      ) : null}
      {under.length ? (
        <g aria-hidden="true" pointerEvents="none">
          {under}
        </g>
      ) : null}
      {/* Labels over the limit line, outlined in the card colour so the line passes behind them */}
      {onTop.length ? <OnHatch fill={p.paint("panel")}>{onTop}</OnHatch> : null}
      {diverging ? (
        <g aria-hidden="true">
          {totals.map(([lo, hi], k) => {
            const [a, b] = rowEnds(k).map((x, j) => v(x) + j * colW);
            const c0 = band(model.keys[k]) + band.bandwidth / 2;
            const op = m.fade(k * stg + 320, 260) * (activeCat === null || activeCat === k ? 1 : 0.38);
            const txt = (text: string | null, end: number, side: -1 | 1) =>
              text === null ? null : (
                <Txt key={side} x={horizontal ? end + side * 6 : c0} y={horizontal ? c0 : end - side * 8} anchor={horizontal ? (side < 0 ? "end" : "start") : "middle"} size={11} weight={600} fill={p.paint("ink")} opacity={op}>
                  {text}
                </Txt>
              );
            return (
              <g key={model.keys[k]}>
                {txt(lo, a, -1)}
                {txt(hi, b, 1)}
              </g>
            );
          })}
          {colW ? null : horizontal ? <line x1={Math.round(v(0)) + 0.5} x2={Math.round(v(0)) + 0.5} y1={top} y2={H - bottom} stroke={p.paint("ink")} strokeWidth={1.5} /> : <line x1={x0} x2={W} y1={Math.round(v(0)) + 0.5} y2={Math.round(v(0)) + 0.5} stroke={p.paint("ink")} strokeWidth={1.5} />}
        </g>
      ) : null}
      {lineModel ? (
        // Lines appear after the bars finish growing. The first line is in the accent color, the rest gray. They break at missing values, and an isolated point is drawn as a point only
        <g opacity={m.fade((model.keys.length - 1) * stg + 320, 320)}>
          {lineModel.series.map((name, li) => (
            <path key={name} d={lineRuns(model.keys.map((_, k) => [mid(k), v(lineVal(li, k))]))} fill="none" stroke={lineInk(li)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {linePts.map((pt, j) => {
            const i = segs.length + j;
            const x = mid(pt.k);
            const y = v(pt.value);
            return (
              <g key={`${model.keys[pt.k]}|${pt.name}`} className="ztd-mark" onPointerEnter={(e) => c.setActive(i, e.pointerType === "touch" ? "touch" : "pointer")} onClick={() => c.click(i)} style={{ cursor: props.onClick ? "pointer" : undefined }}>
                <circle cx={x} cy={y} r={9} fill="transparent" />
                <circle cx={x} cy={y} r={c.active === i ? 4.5 : 3} fill={lineInk(pt.li)} stroke={p.paint("panel")} strokeWidth={1.5} />
                {c.active === i && c.via === "keyboard" ? <circle cx={x} cy={y} r={8} fill="none" stroke={p.paint("ink")} strokeWidth={2} /> : null}
              </g>
            );
          })}
        </g>
      ) : null}
      <AnnotationsOver list={notes} g={{ ...ag, avoid: labelBoxes, noteMarks: barBoxes }} />
      {horizontal && showY ? (
        <g aria-hidden="true">
          {model.keys.map((key, k) => {
            const strong = single && hi.has(k);
            // Names are the first thing read in a row, so they take the text color (the highlighted row is bold). Center labels: in the middle of the column, with 8px to spare on each side
            return (
              <Txt key={key} x={colW ? v(0) + colW / 2 : 0} y={band(key) + band.bandwidth / 2} anchor={colW ? "middle" : undefined} size={ROW_FONT} weight={strong ? 800 : 500} fill={p.paint("ink")}>
                {truncate(model.labels[k], colW ? colW - 16 : catW - 6, ROW_FONT, strong ? 800 : 500)}
              </Txt>
            );
          })}
        </g>
      ) : null}
      {!horizontal && showX ? <AxisXBand p={p} width={W} labels={model.labels} centers={model.keys.map((key) => band(key) + band.bandwidth / 2)} y={H - bottom + 13} strong={single ? hi : undefined} /> : null}
      {!horizontal && activeCat !== null ? <AxisPill p={p} x={band(model.keys[activeCat]) + band.bandwidth / 2} y={H - bottom + 13} label={model.labels[activeCat]} width={W} /> : null}
    </ChartFrame>
  );
}

/** A polyline that breaks at missing values (NaN). An isolated point is drawn as a point without a line */
function lineRuns(pts: [number, number][]): string {
  const ys = pts.map((pt) => pt[1]);
  return bandRuns(ys, ys)
    .map(([a, b]) => polyline(pts.slice(a, b + 1)))
    .join("");
}

/** Color of the lines over bars: the first line in the accent color, the rest gray (the card legend follows the same rule) */
export const lineToken = (i: number) => (i ? "neutralStrong" : "accent");
