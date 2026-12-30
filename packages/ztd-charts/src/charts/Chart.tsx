import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { ChartCard, ChartState, Legend, type LegendItem } from "../components/ChartCard";
import { ChartFacets, type ChartFacetsProps } from "../components/ChartFacets";
import type { FacetType } from "../core/facet";
import { HATCH_AUTO, HATCH_FORECAST, HATCH_LAST, autoKeyText, hatchPick, planKeyText, saysNotFinal, saysPlanned } from "../core/hatch";
import { resolveHighlight } from "../core/highlight";
import { langOf } from "../core/i18n";
import { categorical, categoricalDots, legendColors } from "../core/palette";
import { prepSeries, type Aggregate, type XType } from "../core/series";
import type { ChartEvent, Highlight } from "../core/types";
import { strGetter, uniq, numGetter } from "../data/accessor";
import { useChartData } from "../data/useChartData";
import { DownloadButtons } from "../components/download";
import { templateTooltip } from "./tooltipTemplate";
import { barLineFields, downloadFields, FACET_TYPES, hexBinned, legendToggles, nameIn, resolveMeta, specLocale, specTemplate, TOGGLES, usesHeatScale, type ChartMeta } from "../spec/meta";
import type { ChartSpec, SpecFacet } from "../spec/types";
import { inlineRows } from "../spec/validate";
import { ThemeOverride, ThemeProvider, resolveThemeInput, useChartLocale, useThemeContext, type Painter, type ThemeInput } from "../theme/context";
import { lookTheme, withHeatAccent, withSurface, type Look } from "../theme/look";
import { AreaChart, LineChart, lineSwatches } from "./line";
import { BarChart, lineToken } from "./bar";
import { BarRace } from "./barRace";
import { divergingLead } from "../layout/stack";
import { BeeswarmChart } from "./beeswarm";
import { BoxPlot } from "./box";
import { BubbleChart, ScatterChart } from "./bubble";
import { seriesHighlight } from "./scatter-kit";
import { BulletChart } from "./bullet";
import { BumpChart } from "./bump";
import { CalendarHeatmap } from "./calendar";
import { CANDLE_TEXT, CandlestickChart, MA_TOKENS, maPeriods } from "./candlestick";
import { ChordChart } from "./chord";
import { Choropleth } from "./choropleth";
import { CohortChart } from "./cohort";
import { FlowMap } from "./flowMap";
import { DumbbellChart } from "./dumbbell";
import { FunnelChart } from "./funnel";
import { Heatmap } from "./heatmap";
import { HistogramChart } from "./histogram";
import { HorizonChart } from "./horizon";
import { LollipopChart } from "./lollipop";
import { MarimekkoChart } from "./marimekko";
import { ParallelCoordinates } from "./parallel";
import { ParetoChart } from "./pareto";
import { DonutChart, groupOther, otherLabel, PieChart, sliceSwatches, sliceValue } from "./pie";
import { GaugeChart, RadialBarChart } from "./radial";
import { RadarChart } from "./radar";
import { RidgelineChart } from "./ridgeline";
import { SankeyChart } from "./sankey";
import { SegmentedBar } from "./segmented";
import { SkylineChart } from "./skyline";
import { SlopeChart } from "./slope";
import { Sparkline } from "./sparkline";
import { SparkTable } from "./sparkTable";
import { StreamGraph, streamHighlight, streamOrder, streamSwatches } from "./stream";
import { SunburstChart } from "./sunburst";
import { SymbolMap } from "./symbolMap";
import { TileMap } from "./tileMap";
import { NetworkChart } from "./network";
import { groupNames, networkSwatches } from "../layout/network";
import { Timeline, timelineGroupHighlight } from "./timeline";
import { timelineGroups } from "../layout/timeline";
import { Tree } from "./tree";
import { Treemap } from "./treemap";
import { WaffleChart } from "./waffle";
import { WaterfallChart } from "./waterfall";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const CHART_COMPONENTS: Record<string, ComponentType<any>> = {
  pie: PieChart,
  donut: DonutChart,
  funnel: FunnelChart,
  waffle: WaffleChart,
  treemap: Treemap,
  sunburst: SunburstChart,
  waterfall: WaterfallChart,
  pareto: ParetoChart,
  marimekko: MarimekkoChart,
  heatmap: Heatmap,
  radar: RadarChart,
  bubble: BubbleChart,
  line: LineChart,
  area: AreaChart,
  stream: StreamGraph,
  bar: BarChart,
  radialBar: RadialBarChart,
  gauge: GaugeChart,
  bullet: BulletChart,
  sparkline: Sparkline,
  slope: SlopeChart,
  dumbbell: DumbbellChart,
  lollipop: LollipopChart,
  beeswarm: BeeswarmChart,
  ridgeline: RidgelineChart,
  sankey: SankeyChart,
  chord: ChordChart,
  calendar: CalendarHeatmap,
  bump: BumpChart,
  box: BoxPlot,
  parallel: ParallelCoordinates,
  candlestick: CandlestickChart,
  segmented: SegmentedBar,
  skyline: SkylineChart,
  histogram: HistogramChart,
  scatter: ScatterChart,
  tileMap: TileMap,
  barRace: BarRace,
  network: NetworkChart,
  timeline: Timeline,
  tree: Tree,
  choropleth: Choropleth,
  symbolMap: SymbolMap,
  flowMap: FlowMap,
  sparkTable: SparkTable,
  cohort: CohortChart,
  horizon: HorizonChart,
};

/**
 * Look up channels and name by type or alias (without pulling in the whole registry).
 * Up to 0.4, scatter was an alias of bubble. A scatter spec with a size channel is still drawn as bubble, as it was then. Hexbin density (bin "hex") uses no size, so it stays a scatter plot
 */
export function resolveDef(type: string, encoding?: ChartSpec["encoding"], options?: ChartSpec["options"]): ChartMeta | undefined {
  const def = resolveMeta(type);
  return def?.type === "scatter" && encoding?.size !== undefined && !hexBinned(options) ? resolveMeta("bubble") : def;
}

/** Turn encoding (channel -> field) into component props */
export function encodingToProps(def: Pick<ChartMeta, "encoding">, encoding: ChartSpec["encoding"] = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of def.encoding) {
    const v = encoding[c.name];
    if (v !== undefined) out[c.prop ?? c.name] = v;
  }
  return out;
}

/**
 * Build a legend from the spec (card.legend: "auto"): the series, then the lines for what the stripes and the hollow marks mean (legendKey). locale is the locale the chart is drawn in; the candlestick legend text uses it.
 * Series in options.hidden are left out. With withHidden, every series is listed, hidden ones included (the toggle legend)
 */
export function autoLegend(spec: ChartSpec, rows: Record<string, unknown>[], locale: string, withHidden = false): LegendItem[] {
  return [...seriesLegend(spec, rows, locale, withHidden), ...legendKey(spec, rows, locale)];
}

/** Pie, donut and waffle items in data order. Pie and donut group "Other" by the same rule as the chart */
function slices(enc: Record<string, unknown>, opt: Record<string, unknown>, rows: Record<string, unknown>[], locale: string, waffle = false) {
  const gl = strGetter(enc.label as string | undefined, "label");
  const gv = numGetter(enc.value as string | undefined, "value");
  const items = rows.map((r, i) => ({ r, label: gl(r, i), value: waffle ? gv(r, i) : sliceValue(gv(r, i)) }));
  const { kept, other } = waffle ? { kept: items, other: null } : groupOther(items, opt.other as number | undefined, (n, value) => ({ r: {}, label: otherLabel(langOf(locale), n), value }));
  return { kept, all: other ? [...kept, other] : kept };
}

/** Series of bars, lines and areas: the y columns of a wide table, or the values of the series column */
function seriesOf(enc: Record<string, unknown>, rows: Record<string, unknown>[]): string[] {
  if (Array.isArray(enc.y)) return enc.y as string[];
  if (typeof enc.series !== "string") return [];
  const g = strGetter(enc.series, "series");
  return uniq(rows.map((r, i) => g(r, i)));
}

/**
 * The legend lines for what the stripes and the hollow marks mean (options.hatchLabel, hollowLabel): a striped or a hollow neutral mark with that text, each when the chart draws it.
 * Without hatchLabel, a hatch of "auto" writes its own line when it picks a forecast range or categories (slices) by their names (autoKeyText); hatchLabel: "" leaves it out.
 * Without hollowLabel, a hollow of "auto" does the same for the categories it picks as plans (planKeyText); hollowLabel: "" leaves it out.
 * autoLegend puts them after the series; a card with no legend of its own shows them alone
 */
export function legendKey(spec: ChartSpec, rows: Record<string, unknown>[], locale: string): LegendItem[] {
  const def = resolveDef(spec.type, spec.encoding, spec.options);
  const opt = spec.options ?? {};
  const list = (k: string) => (Array.isArray(opt[k]) ? (opt[k] as unknown[]).map(String) : []);
  const names = list("hatch");
  const hollow = def?.type === "bar" ? list("hollow") : [];
  // A label counts with names to go with it
  const label = typeof opt.hatchLabel === "string" && names.length ? opt.hatchLabel : "";
  const auto = names.includes(HATCH_AUTO) && typeof opt.hatchLabel !== "string";
  const hollowLabel = typeof opt.hollowLabel === "string" && hollow.length ? opt.hollowLabel : "";
  const hollowAuto = hollow.includes(HATCH_AUTO) && typeof opt.hollowLabel !== "string";
  if (!def || !rows.length || !(label || auto || hollowLabel || hollowAuto) || !["bar", "area", "pie", "donut"].includes(def.type)) return [];
  const enc = spec.encoding ?? {};
  const bar = def.type === "bar";
  const area = def.type === "area";
  const gx = strGetter(typeof enc.x === "string" ? enc.x : undefined, "x");
  // What the chart marks by name: bar categories, or slices as the chart groups them, and the series of bars and areas
  const cats = area ? [] : bar ? uniq(rows.map((r, i) => gx(r, i))) : slices(enc, opt, rows, locale).all.map((x) => x.label);
  const series = bar || area ? seriesOf(enc, rows) : [];
  // The forecast range: on bars from the category the annotation starts at, on an area from the annotation on
  const from = (Array.isArray(opt.annotations) ? (opt.annotations.find((a) => (a as { type?: unknown } | null)?.type === "forecast") as { from?: unknown } | undefined) : undefined)?.from;
  const at = from === undefined ? -1 : bar ? cats.indexOf(String(from)) : 0;
  // What "auto" picked, in its own words: the forecast range, or categories and slices whose names say so. A series it picks whole has the stripes on its own legend mark
  const own = !auto ? "" : (bar || area) && at >= 0 ? autoKeyText(langOf(locale), true) : !area && hatchPick([HATCH_AUTO], cats, []) ? autoKeyText(langOf(locale), false) : "";
  const key = label || own;
  const striped = !!key && ((area && at >= 0 && (names.includes(HATCH_AUTO) || names.includes(HATCH_FORECAST))) || !!hatchPick(names, cats, series, at));
  // The same for the plans "auto" picks by their names, categories only: a series picked whole has the hollow on its own legend mark
  const planned = hollowAuto ? hatchPick([HATCH_AUTO], cats, [], -1, saysPlanned) : null;
  const hollowKey = hollowLabel || (planned ? planKeyText(langOf(locale), planned.names) : "");
  const empty = !!hollowKey && !!hatchPick(hollow, cats, series, -1, saysPlanned);
  return [...(striped ? [{ label: key, color: "neutral", hatch: true }] : []), ...(empty ? [{ label: hollowKey, color: "neutral", hollow: true }] : [])];
}

/** The series part of autoLegend */
function seriesLegend(spec: ChartSpec, rows: Record<string, unknown>[], locale: string, withHidden: boolean): LegendItem[] {
  const def = resolveDef(spec.type, spec.encoding, spec.options);
  if (!def || !rows.length) return [];
  const enc = spec.encoding ?? {};
  const opt = spec.options ?? {};
  const h = opt.highlight as Highlight | undefined;
  // Hidden series are left out of the legend only (colors are set from all series)
  const off = new Set(!withHidden && TOGGLES.includes(def.type) && Array.isArray(opt.hidden) ? opt.hidden.map(String) : []);
  const shown = (items: LegendItem[]) => items.filter((it) => !off.has(it.label));
  const perItem = ["pie", "donut", "waffle"];
  // A donut draws its own legend with shares (right or below). Adding the card legend would show the legend twice
  if (def.type === "donut" && opt.legend !== "none") return [];
  // A pie with the default labelMode ("auto") names its slices itself, on the slices or in its own legend (not with showLabels off)
  if (def.type === "pie" && (opt.labelMode ?? "auto") === "auto" && opt.showLabels !== false) return [];
  if (perItem.includes(def.type)) {
    const isWaffle = def.type === "waffle";
    // Pie and donut group "Other" by the same rule as the chart, and Other is never highlighted
    const { kept, all } = slices(enc, opt, rows, locale, isWaffle);
    const hi = resolveHighlight(h, kept.map((x) => x.r), kept.map((x) => x.label), kept.map((x) => x.value), isWaffle ? "first" : "max");
    // The same color function the chart paints with (categorical for waffle, by colorMode for pie and donut)
    const tokens = legendColors((p) => (isWaffle ? categorical(p, all.length, hi) : sliceSwatches(p, all.length, hi, opt.colorMode as "categorical" | "emphasis" | undefined)));
    // A half-circle waffle (parliament chart) is made of dots, so its legend uses circles too
    const dot = isWaffle && opt.shape === "arc";
    // Pie and donut slices named in options.hatch carry the stripes on their legend marks
    const hatch = isWaffle || !Array.isArray(opt.hatch) ? null : hatchPick(opt.hatch.map(String), all.map((x) => x.label), []);
    return all.map((x, i) => ({ label: x.label, color: tokens[i], ...(dot && { shape: "circle" as const }), ...(hatch?.has(i, 0) && { hatch: true }) }));
  }
  if (def.type === "candlestick") {
    // Only the moving averages the chart draws (periods longer than the row count are left out)
    const ma = maPeriods(Array.isArray(opt.ma) ? (opt.ma as number[]) : undefined, rows.length);
    const t = CANDLE_TEXT[langOf(locale)];
    return [{ label: t.up, color: (opt.upColor as string | undefined) ?? "accent" }, { label: t.down, color: (opt.downColor as string | undefined) ?? "neutralStrong" }, ...ma.map((d, i) => ({ label: t.maLegend(d), color: MA_TOKENS[i], shape: "line" as const }))];
  }
  if (def.type === "network") {
    // The same group color function the chart paints with (networkSwatches). Highlighted nodes use the accent color, so they stay out of the legend
    const groups = groupNames(opt.groups);
    if (groups.length < 2) return [];
    const tokens = legendColors((p) => networkSwatches(p, groups.length));
    return groups.map((g, i) => ({ label: g, color: tokens[i], shape: "circle" as const }));
  }
  if (def.type === "symbolMap") {
    // Group colors of the symbol map: in data order like the chart, categoricalDots without highlight
    if (typeof enc.group !== "string") return [];
    const g = strGetter(enc.group, "group");
    const groups = uniq(rows.map((r, i) => g(r, i)).filter(Boolean));
    if (groups.length < 2) return [];
    const tokens = legendColors((p) => categoricalDots(p, groups.length, new Set()));
    return groups.map((s, i) => ({ label: s, color: tokens[i], shape: "circle" as const }));
  }
  if (def.type === "scatter") {
    // Hexbin density uses no series. Its color legend is inside the chart
    if (typeof enc.series !== "string" || hexBinned(opt)) return [];
    const g = strGetter(enc.series, "series");
    const series = uniq(rows.map((r, i) => g(r, i)));
    if (series.length < 2) return [];
    // Same rule as the chart: colors are set from all series, hidden ones included, and hidden series are left out of the legend only
    const dotHi = seriesHighlight(h, rows, series, g);
    const tokens = legendColors((p) => categoricalDots(p, series.length, dotHi));
    return shown(series.map((s, i) => ({ label: s, color: tokens[i], shape: "circle" as const })));
  }
  if (def.type === "timeline") {
    // One item per group, or per status when there is no group (the bars or the status strip show those colors). Same values, color function (categorical) and highlight (by name) as the chart
    const byStatus = typeof enc.group !== "string";
    const field = byStatus ? enc.status : enc.group;
    if (typeof field !== "string") return [];
    const groups = timelineGroups(rows, field, byStatus);
    const tokens = legendColors((p) => categorical(p, groups.length, timelineGroupHighlight(h as Highlight<never>, groups)));
    return shown(groups.map((s, i) => ({ label: s, color: tokens[i], shape: "square" as const })));
  }
  if (["marimekko", "area", "bar", "line", "stream", "radar"].includes(def.type)) {
    const series = seriesOf(enc, rows);
    // A series named in options.hatch (bar, area) carries the stripes on its legend mark. A category or the forecast range named too keeps the stripes to part of the series, so the mark stays plain
    const names = (def.type === "bar" || def.type === "area") && Array.isArray(opt.hatch) ? opt.hatch.map(String) : [];
    const gx = strGetter(typeof enc.x === "string" ? enc.x : undefined, "x");
    // "auto" is the forecast range when the chart has one (on bars, a forecast annotation that starts at a category), otherwise the names that mark an estimate: categories (bar) before series
    const fromOf = names.includes(HATCH_AUTO) && Array.isArray(opt.annotations) ? (opt.annotations.find((a) => (a as { type?: unknown } | null)?.type === "forecast") as { from?: unknown } | undefined) : undefined;
    const fore = !!fromOf && (def.type !== "bar" || rows.some((r, i) => gx(r, i) === String(fromOf.from)));
    const said = (x: string) => names.includes(HATCH_AUTO) && !fore && saysNotFinal(x);
    const part = fore || names.includes(HATCH_FORECAST) || (def.type === "bar" && (names.includes(HATCH_LAST) || rows.some((r, i) => names.includes(gx(r, i)) || said(gx(r, i)))));
    const hatch = (s: string) => (!part && (names.includes(s) || said(s)) ? { hatch: true } : null);
    // A series named in options.hollow (bar), or one "auto" picks as a plan, gets a hollow legend mark, unless a category is picked too
    // Grouped bars with overlap and no hollow pick their plan as "auto" does
    const hol = def.type !== "bar" ? [] : Array.isArray(opt.hollow) ? opt.hollow.map(String) : typeof opt.overlap === "string" && (opt.layout ?? "grouped") === "grouped" ? [HATCH_AUTO] : [];
    const holds = (x: string) => hol.includes(x) || (hol.includes(HATCH_AUTO) && saysPlanned(x));
    const whole = !rows.some((r, i) => holds(gx(r, i)));
    const mark = (s: string) => ({ ...hatch(s), ...(whole && holds(s) && { hollow: true }) });
    // Lines over bars: list the bars (not highlighted when there is no highlight) together with the lines (first line in the accent color, the rest gray)
    const lines = barLineFields(def.type, enc, opt);
    if (lines.length) {
      const barHi = resolveHighlight(h as never, series as never[], series, series.map(() => 0), "none");
      const tokens = legendColors((p) => categorical(p, series.length, barHi));
      const bars = series.length < 2 ? [{ label: String((Array.isArray(enc.y) ? enc.y[0] : enc.y) ?? "y"), color: "neutral" }] : series.map((s, i) => ({ label: s, color: tokens[i], ...mark(s) }));
      return [...shown(bars), ...lines.map((label, i) => ({ label, color: lineToken(i), shape: "line" as const }))];
    }
    if (series.length < 2) return [];
    // Diverging bars use the same default highlight as the chart (the outermost positive series)
    const diverging = def.type === "bar" && opt.layout === "diverging";
    const lead = diverging && h === undefined ? divergingLead(series.length, Array.isArray(opt.negative) ? opt.negative.map((n) => series.indexOf(String(n))) : [], typeof opt.neutral === "string" ? series.indexOf(opt.neutral) : -1) : -1;
    const hi = lead >= 0 ? new Set([lead]) : resolveHighlight(h as never, series as never[], series, series.map(() => 0), "first");
    // Radar draws only the highlighted series as an accent fill, the rest as neutralStrong outlines
    if (def.type === "radar") return shown(series.map((s, i) => ({ label: s, color: hi.has(i) ? "accent" : "neutralStrong", shape: "square" as const })));
    // Legend colors come from the same color function the chart paints with (blended in-between steps included): lineSwatches for line and area, the same layer order and default highlight (the series with the largest total) for stream, categorical for bar and marimekko
    const cm = opt.colorMode as "highlight" | "categorical" | undefined;
    let draw = (p: Painter) => categorical(p, series.length, hi);
    if (def.type === "line" || def.type === "area") draw = (p) => lineSwatches(p, series.length, hi, def.type === "area", cm);
    if (def.type === "stream") {
      const m = prepSeries(rows, enc.x as string | undefined, enc.y as never, enc.series as string | undefined, { xType: opt.xType as XType | undefined, locale, aggregate: opt.aggregate as Aggregate | undefined, dayFirst: opt.dayFirst as boolean | undefined });
      const order = streamOrder(m.values, opt.reorder as boolean | undefined);
      const sh = streamHighlight(h, m.series, m.values);
      draw = (p) => streamSwatches(p, order, sh);
    }
    const tokens = legendColors(draw);
    return shown(series.map((s, i) => ({ label: s, color: tokens[i], ...(def.type === "line" && { shape: "line" as const }), ...mark(s) })));
  }
  return [];
}

/** The spec's facet when it can be drawn (line, area, bar, scatter; diverging bars excluded). Otherwise undefined, and a single chart is drawn as before */
export function specFacet(spec: Pick<ChartSpec, "facet" | "options">, type: string): SpecFacet | undefined {
  const f = spec.facet;
  return f && typeof f === "object" && typeof f.by === "string" && FACET_TYPES.includes(type) && !(type === "bar" && spec.options?.layout === "diverging") ? f : undefined;
}

/** <ChartFacets> props from the spec facet and the chart props (built by Chart). Size, highlight, group, title and description are left out so each panel sets its own. Shared by <Chart> and the server SVG */
export function facetPropsOf(type: string, facet: SpecFacet, chartProps: Record<string, unknown>): Omit<ChartFacetsProps, "chart"> {
  const { data, width, height, highlight, syncId, ariaLabel, description, ...rest } = chartProps;
  return {
    type: type as FacetType,
    data: (data ?? []) as Record<string, unknown>[],
    by: facet.by,
    columns: facet.columns,
    scale: facet.scale,
    chartProps: rest,
    width: width as number | undefined,
    height: height as number | undefined,
    highlight: highlight as Highlight,
    syncId: syncId as string | undefined,
    title: ariaLabel as string | undefined,
    description: description as string | undefined,
  };
}

export interface ChartProps {
  spec: ChartSpec;
  /** Takes precedence over the spec options */
  width?: number;
  height?: number;
  animate?: boolean;
  replayKey?: string | number;
  theme?: ThemeInput;
  className?: string;
  onHover?: (e: ChartEvent<Record<string, unknown>> | null) => void;
  onClick?: (e: ChartEvent<Record<string, unknown>>) => void;
  /** fetch options used when loading data from a URL (auth headers, etc.) */
  fetchInit?: RequestInit;
  /** Locale of the chart and card. Takes precedence over the spec's options.locale; without it, ThemeProvider, then "en-US" */
  locale?: string;
}

/** Draws a chart (and its card) from a single JSON spec */
export function Chart(props: ChartProps) {
  return useSpecChart(props, CHART_COMPONENTS);
}

/**
 * The body of Chart. It takes a table of components to draw with; interactive HTML draws the same spec with a table that holds only one chart (hydrating the server render).
 * Call it as a function, not wrapped in a component: an extra wrapping layer changes the inner chart's useId values, so they no longer match the server render
 */
export function useSpecChart(props: ChartProps, components: typeof CHART_COMPONENTS) {
  const { spec } = props;
  const def = resolveDef(spec.type, spec.encoding, spec.options);
  // { csv } is not parsed again on every render
  const inline = useMemo(() => inlineRows(spec.data), [spec.data]);
  const remote = !inline && spec.data && typeof spec.data === "object" && "url" in spec.data ? (spec.data as { url: string; format?: "json" | "csv" | "auto"; select?: string }) : null;
  // Prop first, then the spec's options.locale. Without both, the card and chart follow ThemeProvider
  const explicit = specLocale(spec, props.locale);
  const locale = useChartLocale(explicit);
  const lang = langOf(locale);
  const st = useChartData(remote?.url ?? null, { parse: remote?.format ?? "auto", select: remote?.select, init: props.fetchInit, locale });
  // Spec tooltip template (options.tooltip.template): the tooltip can use the row's other columns too. It is a hook, so it sits before any early return
  const template = specTemplate(spec);
  const tooltip = useMemo(() => (template ? templateTooltip(template, locale) : undefined), [template, locale]);
  // Series the viewer hid in the toggle legend (card.legend "toggle"). It starts as options.hidden and resets to it only when the spec's hidden changes
  // (it stays put even when each render brings a new spec object). It is a hook, so it sits before any early return
  const optHidden = spec.options?.hidden;
  const specHidden = Array.isArray(optHidden) ? optHidden.map(String) : [];
  const hiddenKey = specHidden.join("\u0001");
  const [viewer, setViewer] = useState<{ base: string; hidden: string[] } | null>(null);
  if (!def) {
    return <ChartState error={lang === "ko" ? `알 수 없는 차트 종류: ${spec.type}` : `Unknown chart type: ${spec.type}`} height={props.height ?? 200} locale={explicit} />;
  }
  const rows = inline ?? st.data;
  const Comp = components[def.type];
  const options = { ...(spec.options ?? {}) };
  const chartProps: Record<string, unknown> = {
    ...encodingToProps(def, spec.encoding),
    ...options,
    ...(tooltip ? { tooltip } : {}),
    // No data in the spec: the chart draws its loading state, as the component does
    data: spec.data == null ? undefined : rows,
    ...(props.width !== undefined ? { width: props.width } : {}),
    ...(props.height !== undefined ? { height: props.height } : {}),
    ...(props.animate !== undefined ? { animate: props.animate } : {}),
    ...(props.replayKey !== undefined ? { replayKey: props.replayKey } : {}),
    ...(props.onHover ? { onHover: props.onHover } : {}),
    ...(props.onClick ? { onClick: props.onClick } : {}),
    // The normalized value ("ko_KR" → "ko-KR"), prop first, then options.locale. Without both, it follows ThemeProvider
    locale: explicit,
  };
  // The card legend lines for what the stripes and the hollow marks mean (a legend written as a list is used as written)
  const key = spec.card && !Array.isArray(spec.card.legend) ? legendKey(spec, rows, locale) : [];
  // Toggle only when every legend item is a series that can be hidden (with lines over bars, or one of those lines, it is a plain legend)
  const toggle = spec.card?.legend === "toggle" && legendToggles(def.type, spec.encoding ?? {}, options) && !key.length;
  const hidden = viewer && viewer.base === hiddenKey ? viewer.hidden : specHidden;
  if (toggle) chartProps.hidden = hidden;
  const onToggle = (label: string) =>
    setViewer((v) => {
      const cur = v && v.base === hiddenKey ? v.hidden : specHidden;
      return { base: hiddenKey, hidden: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label] };
    });
  const h = (chartProps.height as number | undefined) ?? 220;
  // While reloading with data already in hand (refreshMs), keep the chart as is. If a reload fails once, the chart still shows as long as there is earlier data
  // Small multiples (spec.facet): the same chart once per by value, one cell each. Without facet, a single chart as before
  const facet = specFacet(spec, def.type);
  let body =
    remote && !rows.length && (st.loading || st.error || st.empty) ? (
      <ChartState loading={st.loading} error={st.error} empty={st.empty} onRetry={st.reload} height={h} locale={explicit} />
    ) : facet ? (
      <ChartFacets chart={Comp} {...facetPropsOf(def.type, facet, chartProps)} />
    ) : (
      <Comp {...chartProps} />
    );
  if (spec.card) {
    const c = spec.card;
    // A card with no legend of its own still shows the lines for what the stripes and the hollow marks mean
    const items = c.legend === "auto" || c.legend === "toggle" ? [...seriesLegend(spec, rows, locale, toggle), ...key] : (c.legend ?? key);
    const legend = !items?.length ? undefined : toggle ? <Legend items={items} align={c.legendPosition === "beside" ? "end" : "start"} hidden={hidden} onToggle={onToggle} locale={explicit} /> : items;
    // The download CSV has only the columns the chart draws (other columns the page passed are left out)
    const download = c.download ? <DownloadButtons data={rows} columns={downloadFields(spec)} filename={c.title ?? def.type} formats={Array.isArray(c.download) ? c.download : undefined} locale={explicit} /> : undefined;
    body = (
      <ChartCard number={c.number} title={c.title ?? nameIn(def, lang)} subtitle={c.subtitle} legend={legend} legendPosition={c.legendPosition} actions={download} source={c.source || undefined} note={c.note || undefined} accent={c.accent} takeaway={c.takeaway} level={c.level} sample={c.sample} replay={c.replay !== false} className={props.className} locale={explicit}>
        {body}
      </ChartCard>
    );
  }
  // A brand colour named by the look stays; otherwise a heat-scaled chart's card follows the scale
  if (spec.card && spec.look?.accent === undefined && usesHeatScale(def.type, spec.options)) body = <HeatAccent>{body}</HeatAccent>;
  body = <SurfaceGate>{body}</SurfaceGate>;
  const theme = props.theme ?? (spec.theme as ThemeInput | undefined);
  if (spec.look) body = <LookProvider look={spec.look} theme={theme}>{body}</LookProvider>;
  else if (theme) body = <ThemeProvider theme={theme}>{body}</ThemeProvider>;
  return body;
}

/** A theme that names a surface without its renderer (JSON, such as spec.theme or the interactive HTML's theme) gets the renderer here */
function SurfaceGate({ children }: { children: ReactNode }) {
  const theme = useThemeContext().theme;
  const drawn = useMemo(() => (theme.drawSurface ? theme : withSurface(theme)), [theme]);
  return drawn === theme ? children : <ThemeOverride theme={drawn}>{children}</ThemeOverride>;
}

/** The card and chart below take the heat scale's accent, so the card's number, the accent word of its title and its level chip match the cells. A theme that already has it (renderSpecToHTML sets it for the whole page) passes through with no wrapper */
function HeatAccent({ children }: { children: ReactNode }) {
  const theme = useThemeContext().theme;
  const heated = useMemo(() => withHeatAccent(theme), [theme]);
  return heated.accent === theme.accent && heated.accentText === theme.accentText && heated.tint === theme.tint ? children : <ThemeProvider theme={heated}>{children}</ThemeProvider>;
}

/** spec.look laid over the theme the chart would otherwise use (its theme, else the surrounding ThemeProvider's) */
function LookProvider({ look, theme, children }: { look: Look; theme?: ThemeInput; children: ReactNode }) {
  const parent = useThemeContext().theme;
  const looked = useMemo(() => lookTheme(look, resolveThemeInput(theme, parent)), [look, theme, parent]);
  return <ThemeProvider theme={looked}>{children}</ThemeProvider>;
}
