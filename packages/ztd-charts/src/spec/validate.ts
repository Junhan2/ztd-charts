import { parseCSV } from "../data/parse";
import { parseColor } from "../theme/color";
import { LOOK_VALUES } from "../theme/lookValues";
import { hasField, numGetter, strGetter, toNumber, uniq } from "../data/accessor";
import { markPercentile } from "../data/percentile";
import { HISTOGRAM_MAX_GROUPS, isPreBinned } from "../layout/stats";
import { ARC_MAX_DOTS } from "../layout/seats";
import { dimensionLinks, SANKEY_MAX_DIMENSIONS, SANKEY_MAX_VALUES, sankeyLoops } from "../layout/sankey";
import { r2 } from "../core/geometry";
import { gridName, mergedAway, resolveGrid, TILE_MAPS, tileMatcher, tileNames, type TileDef } from "../layout/tileGrid";
import { readTimeline, timelineDomain } from "../layout/timeline";
import { COHORT_MAX_CELLS, readCohort } from "../layout/cohort";
import { findNodes, preorder, stratify } from "../layout/tree";
import { nameMatcher } from "../layout/regions";
import { GEOJSON_LIMITS, geojsonShapes, geojsonSize } from "../geo/codec";
import { BUILTIN_MAPS, chooseMap, isFeatureCollection, isGeoMap, mapExportName, mapMatcher, regionKeys, registeredMaps, type MapChoice } from "../geo/registry";
import { MAX_FLOWS, MAX_POINTS, choosePlaceMap, flowPlace, placeDomain, placeEntry, placeIn, symbolPlace, validLonLat, type PlaceDomain } from "../geo/places";
import type { GeoJSONFeatureCollection, GeoMap } from "../geo/types";
import { HATCH_AUTO, HATCH_FORECAST, HATCH_LAST, saysNotFinal, saysPlanned } from "../core/hatch";
import { HIGHLIGHT_KEYWORDS } from "../core/highlight";
import { DMY_RE, ISO_DATE_RE, TEMPLATE_NAMES, TEMPLATE_SLOT, isDateText, isoDay, toDate } from "../core/format";
import { plural } from "../core/i18n";
import { closest, levenshtein } from "../core/closest";
import { FACET_MAX, FACET_TYPES, HORIZON_MAX_SERIES, META, TOGGLES, hexBinned, legendToggles, specTemplate } from "./meta";
import { ANNOTATION_TYPES, CHARTS, COMMON_OPTIONS, getChartDef, TYPE_ALIASES } from "./registry";
import type { ChartSpec, Lang, OptionDef, SpecIssue, ValidationResult } from "./types";

/** The spec's data as an array of rows (null for a URL) */
export function inlineRows(data: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.values)) return o.values as Record<string, unknown>[];
    if (typeof o.csv === "string") return parseCSV(o.csv);
  }
  return null;
}

/** Keys of card (title and the other text around the chart) */
const CARD_KEYS = ["number", "title", "subtitle", "takeaway", "level", "legend", "legendPosition", "sample", "replay", "source", "note", "accent", "download"];

/** Option and channel names that ask for colors (color, colors, palette, colorScheme, scheme) */
const COLOR_WORD = /^(colou?rs?|palette|colou?rScheme|scheme)$/i;
/** How this library colors, for those names: [English, Korean] */
const COLOR_HINT: [string, string] = [
  'Colors come from the theme: the highlighted item gets the accent color and the rest are gray. Choose it with options.highlight, and change the colors with theme, such as theme: { accent: "#0B8FD8" }',
  '색은 테마에서 와요. 강조한 항목은 강조색, 나머지는 회색이에요. 강조할 항목은 options.highlight로 고르고, 색은 theme: { accent: "#0B8FD8" }처럼 바꿔요',
];

/** Vega-Lite marks and the chart of the same shape here */
const VEGA_MARKS: Record<string, string> = { bar: "bar", line: "line", area: "area", point: "scatter", circle: "scatter", square: "scatter", arc: "pie", rect: "heatmap", boxplot: "box" };

/** The field name in a Vega-Lite channel ({ field: "month" } or "month"), "" when there is none */
function vegaField(v: unknown): string {
  const f = v && typeof v === "object" ? (v as { field?: unknown }).field : v;
  return typeof f === "string" ? f : "";
}

/**
 * A Vega-Lite spec ({ mark, encoding: { x: { field } } }) as [English, Korean] advice: the spec here with the same chart and fields,
 * or only that mark is type here when the mark has no chart of the same shape. null when there is no mark
 */
function vegaLiteHint(spec: Record<string, unknown>): [string, string] | null {
  const m = spec.mark;
  const mark = m && typeof m === "object" ? (m as { type?: unknown }).type : m;
  if (typeof mark !== "string") return null;
  const type = VEGA_MARKS[mark];
  if (!type) return ['This looks like Vega-Lite: "mark" is type here', 'Vega-Lite 꼴이에요. 여기서는 "mark" 대신 type을 써요'];
  const enc = spec.encoding && typeof spec.encoding === "object" ? (spec.encoding as Record<string, unknown>) : {};
  // Vega-Lite's color splits series (or names pie slices, or colors heatmap cells); a pie's size is theta
  const channels: [string, string][] = type === "pie" ? [["label", "color"], ["value", "theta"]] : type === "heatmap" ? [["x", "x"], ["y", "y"], ["value", "color"]] : type === "box" ? [["group", "x"], ["value", "y"]] : [["x", "x"], ["y", "y"], ["series", "color"]];
  const pairs = channels.map(([k, ch]) => [k, vegaField(enc[ch])]).filter(([, f]) => f);
  const shape = `{ type: "${type}"${pairs.length ? `, encoding: { ${pairs.map(([k, f]) => `${k}: "${f}"`).join(", ")} }` : ""} }`;
  return [`This looks like Vega-Lite. Write it as ${shape}`, `Vega-Lite 꼴이에요. ${shape}처럼 써 주세요`];
}

/** Characters allowed in theme values and legend colors. No ; { } < > \ : which could break out of a CSS declaration or SVG attribute */
const SAFE_VALUE = /^[\p{L}\p{N}_\s#%(),./+'"-]*$/u;
/** CSS functions allowed in values. Functions that load outside URLs, such as url() and image(), are blocked */
const CSS_FUNC = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|var|calc|min|max|clamp)$/i;

/** Whether the value is safe as a color, length or font name (#hex, rgb(), oklch(), named colors, var(--x), 18). Quotes only in font names */
function isSafeStyleValue(v: unknown, font = false): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "string" || !SAFE_VALUE.test(v) || (!font && /['"]/.test(v))) return false;
  for (const m of v.matchAll(/([\w-]+)\s*\(/g)) if (!CSS_FUNC.test(m[1])) return false;
  return true;
}

function typeOf(v: unknown): string {
  if (Array.isArray(v)) return "array";
  if (v === null) return "null";
  // NaN and Infinity have typeof "number", which would read like "must be a number (got number)", so write the value itself
  return typeof v === "number" && !Number.isFinite(v) ? String(v) : typeof v;
}

/** Whether there are o.length numbers, all within o.min~o.max. Same rule as the schema's minItems, maxItems, minimum and maximum */
function isNumberTuple(a: number[], o: OptionDef): boolean {
  return a.length === o.length && a.every((x) => Number.isFinite(x) && x >= (o.min ?? -Infinity) && x <= (o.max ?? Infinity));
}

/** The problem with one annotation entry as [English, Korean]. null when there is none */
function annotationIssue(a: unknown): [string, string] | null {
  if (typeof a !== "object" || a === null || Array.isArray(a)) return ['must be an object such as { type: "line", y: 100 }', '{ type: "line", y: 100 } 같은 객체여야 해요'];
  const { type, x, y, from, label } = a as Record<string, unknown>;
  const pair = (q: unknown): q is unknown[] => Array.isArray(q) && q.length === 2;
  const list = ANNOTATION_TYPES.map((n) => `"${n}"`).join(" | ");
  if (!ANNOTATION_TYPES.includes(type as never)) return [`type must be one of ${list}`, `type 값은 ${list} 중 하나여야 해요`];
  if (label !== undefined && typeof label !== "string") return ["label must be a string", "label은 문자열이어야 해요"];
  if (type === "line" && !(typeof y === "number" && Number.isFinite(y))) return ['"line" needs a number y', '"line"에는 숫자 y가 있어야 해요'];
  if (type === "band" && !(pair(y) && y.every((n) => typeof n === "number" && Number.isFinite(n))) && !pair(x)) return ['"band" needs y: [low, high] or x: [from, to]', '"band"에는 y: [아래, 위]나 x: [시작, 끝]이 있어야 해요'];
  if (type === "event" && (x === undefined || !label)) return ['"event" needs x and label', '"event"에는 x와 label이 있어야 해요'];
  if (type === "forecast" && from === undefined) return ['"forecast" needs from (the x where the forecast starts)', '"forecast"에는 from(예측이 시작하는 x)이 있어야 해요'];
  if (type === "note" && (x === undefined || !label)) return ['"note" needs x and label', '"note"에는 x와 label이 있어야 해요'];
  if (type === "note" && y !== undefined && !(typeof y === "number" && Number.isFinite(y))) return ['"note" y must be a number', '"note"의 y는 숫자여야 해요'];
  return null;
}

/** Skyline-only checks (negative values, number of periods, front without y, all values 0, number of front-row series, depth range). Reports each problem through report(is error, path, code, [English, Korean]) */
function skylineIssues(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, options: unknown, fields: string[], report: (isError: boolean, path: string, code: string, msg: [string, string]) => void): void {
  const list = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((f): f is string => typeof f === "string");
  const yFields = list(enc.y ?? (fields.includes("y") ? "y" : undefined));
  const frontFields = list(enc.front);
  // Reported only when the data fields are unknown (url data or empty data). When fields are known, the channel check above already reports missing_channel
  if (enc.front !== undefined && enc.y === undefined && !fields.length) report(true, "encoding.y", "skyline_front_without_y", ["y is required: front stands in front of the back row that y stacks", "y가 필요해요. front는 y로 쌓은 뒷줄 앞에 서요"]);
  if (frontFields.length >= 4) report(false, "encoding.front", "skyline_front_many", ["The front row reads best with 3 series or fewer", "앞줄은 3개까지 읽기 쉬워요"]);
  const opts = options && typeof options === "object" ? (options as Record<string, unknown>) : {};
  // The back-row depth range differs per view (same values as VIEWS in charts/skyline.tsx)
  const max = opts.view === "low" ? 0.32 : 0.45;
  if (typeof opts.depth === "number" && (opts.depth < 0.1 || opts.depth > max)) report(false, "options.depth", "skyline_depth_range", [`depth is from 0.1 to ${max} in the ${opts.view === "low" ? "low" : "high"} view, so it is pulled into that range`, `${opts.view === "low" ? "low" : "high"} 시점의 depth는 0.1~${max}예요. 범위 안으로 묶어서 그려요`]);
  if (!rows || !rows.length) return;
  const xField = typeof enc.x === "string" ? enc.x : "x";
  const periods = new Set(rows.map((r) => String(r[xField] ?? ""))).size;
  const many: [string, string] = ["There are many periods, so neighboring periods are summed when drawn. bar or area may read better", "기간이 많아서 이웃 기간을 합쳐 그려요. bar나 area가 나을 수 있어요"];
  if (periods > 120) report(true, "data", "skyline_too_many_periods", many);
  else if (periods > 40) report(false, "data", "skyline_many_periods", many);
  const valueFields = [...yFields, ...frontFields];
  let negative: string | null = null;
  let positive = false;
  for (const r of rows)
    for (const f of valueFields) {
      const v = toNumber(r[f]);
      if (v < 0) negative ??= f;
      else if (v > 0) positive = true;
    }
  if (negative !== null) report(true, yFields.includes(negative) ? "encoding.y" : "encoding.front", "skyline_negative", ["Skyline stacks from 0. Use bar when there are negative values", "스카이라인은 0부터 쌓아요. 음수가 있으면 bar를 쓰세요"]);
  else if (!positive && valueFields.length) report(false, "data", "skyline_all_zero", ["Every value is 0, so there is nothing to draw", "모든 값이 0이라 그릴 값이 없어요"]);
}

type Report = (path: string, code: string, message: string) => void;

/** List of a range band's bound fields (an array in the same order as y for a wide table, one for a long table) */
const fieldList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);

/** Rows where a lower field is above the upper field in the same position. Range bands and error bars draw them swapped */
function checkCrossed(lo: unknown[], hi: unknown[], rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  let crossed = 0;
  for (const r of rows ?? []) {
    for (let s = 0; s < lo.length; s++) {
      const fa = lo[s];
      const fb = hi[s];
      if (typeof fa === "string" && typeof fb === "string" && toNumber(r?.[fa]) > toNumber(r?.[fb])) crossed++;
    }
  }
  if (crossed) warn("encoding.lower", "band_crossed", t(`lower is above upper in ${crossed === 1 ? "1 row" : `${crossed} rows`}. They are swapped when drawn`, `${crossed}개 행에서 lower가 upper보다 커요. 바꿔서 그려요`));
}

/**
 * Range band checks (line, area). Only one bound, field count (with one y field, arrays pair up into nested bands), stacked area (error), rows where lower exceeds upper (drawn swapped), bandFrom without a forecast annotation
 */
function checkBand(type: string, enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, err: Report, warn: Report): void {
  const { lower, upper, y, series } = enc;
  if (lower === undefined && upper === undefined) return;
  if (lower === undefined || upper === undefined) {
    warn(`encoding.${lower === undefined ? "lower" : "upper"}`, "band_half", t("A range band needs both encoding.lower and encoding.upper, so nothing is drawn", "범위 띠에는 encoding.lower와 encoding.upper가 모두 있어야 해서 그리지 않아요"));
    return;
  }
  const lo = fieldList(lower);
  const hi = fieldList(upper);
  const wide = Array.isArray(y);
  const yCount = wide ? y.length : 1;
  const n = Math.min(lo.length, hi.length);
  if (wide ? lo.length !== yCount || hi.length !== yCount : lo.length !== hi.length)
    warn(
      "encoding.lower",
      "band_fields",
      wide
        ? t(`lower and upper need one field for each of the ${yCount} y fields. Series without one draw no band`, `lower와 upper에는 y 필드 ${yCount}개마다 필드가 하나씩 있어야 해요. 없는 계열은 띠를 그리지 않아요`)
        : t(`lower and upper pair up in order, one band per pair, but lower has ${plural(lo.length, "field")} and upper has ${hi.length}. ${n === 1 ? "Only the first pair is" : `Only the first ${n} pairs are`} drawn`, `lower와 upper는 순서대로 짝지어 띠를 하나씩 그리는데 lower 필드는 ${lo.length}개, upper 필드는 ${hi.length}개예요. 앞의 ${n}쌍만 그려요`),
    );
  if (type === "area") {
    const many = yCount > 1 || (typeof series === "string" && (!rows || new Set(rows.map((r) => String(r?.[series]))).size > 1));
    if (opts.stack === "stacked" || opts.stack === "percent" || (opts.stack === undefined && many))
      err("options.stack", "band_stacked", t('A range band cannot go on stacked areas. Set options.stack to "none"', '쌓은 영역에는 범위 띠를 그릴 수 없어요. options.stack을 "none"으로 두세요'));
  }
  checkCrossed(lo, hi, rows, t, warn);
  if (opts.bandFrom === "forecast" && !(Array.isArray(opts.annotations) && opts.annotations.some((a) => typeof a === "object" && a?.type === "forecast")))
    warn("options.bandFrom", "band_no_forecast", t('bandFrom "forecast" needs a forecast annotation. Without one no band is drawn', 'bandFrom "forecast"에는 forecast 주석이 있어야 해요. 없으면 띠를 그리지 않아요'));
}

/** Error bar checks (bar): drawn on single and grouped bars only, and rows where lower is above upper (drawn swapped) */
function checkErrorBars(enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  if (enc.lower === undefined || enc.upper === undefined) return;
  if (typeof opts.layout === "string" && opts.layout !== "grouped")
    warn("options.layout", "error_bars_ignored", t(`Error bars need single or grouped bars (layout "grouped"), so none are drawn with layout "${opts.layout}"`, `오차 막대는 단일 막대나 묶은 막대(layout "grouped")에만 그려요. layout "${opts.layout}"에서는 그리지 않아요`));
  checkCrossed(fieldList(enc.lower), fieldList(enc.upper), rows, t, warn);
}

/**
 * When several rows share an x (in a long table, the same x and series), the chart sums them. Reported because they may be values that must not be summed, such as ratios or averages.
 * Not raised when aggregate is set. For large tables, only the first 100,000 rows are checked
 */
function checkDuplicates(enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report, facetBy?: string, path = "encoding.x"): void {
  if (!rows || rows.length < 2 || opts.aggregate !== undefined) return;
  const xf = fieldOf(enc, "x");
  const sf = !Array.isArray(enc.y) && typeof enc.series === "string" ? enc.series : null;
  const seen = new Map<string, number>();
  let firstKey: string | null = null;
  let firstX = "";
  let places = 0;
  for (let i = 0; i < Math.min(rows.length, 100_000); i++) {
    const r = rows[i];
    const xv = r?.[xf];
    if (isBlank(xv)) continue;
    const x = String(xv);
    // With a series, join them with the x length as a prefix (so no pair collides with another wherever the boundary between x and the series name falls)
    // With facet, each panel is drawn separately, so the panel value also prefixes the key (the same week in different regions is not summed)
    const panel = facetBy ? String(r[facetBy] ?? "") : "";
    const key = `${facetBy ? `${panel.length}:${panel}` : ""}${sf ? `${x.length}:${x}${String(r[sf] ?? "")}` : x}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n !== 2) continue;
    places++;
    if (firstKey === null) {
      firstKey = key;
      firstX = x;
    }
  }
  if (firstKey === null) return;
  const times = seen.get(firstKey) ?? 2;
  const what = sf ? `${xf}, ${sf}` : xf;
  warn(
    path,
    "duplicate_x",
    t(
      `Rows with the same ${sf ? `${xf} and ${sf}` : xf} are added together (${plural(places, "place")}, first "${firstX}" ×${times}). If they should not add up, such as rates or averages, set options.aggregate to "mean", "last" or "count"`,
      `${what} 값이 같은 행은 더해서 그려요(${places}곳, 처음 "${firstX}" ${times}행). 비율, 평균처럼 더하면 안 되는 값이면 options.aggregate를 "mean", "last", "count" 중 하나로 정해 주세요`,
    ),
  );
}

/** With more slices than this, suggests grouping into Other (options.other) */
const MANY_SLICES = 8;

/** Rows whose value is 0 or less, which get no area in a pie, donut, treemap or sunburst: their count, and the first 3 as "label value" */
function nonPositive(enc: Record<string, unknown>, rows: Record<string, unknown>[], t: (en: string, ko: string) => string): { n: number; list: string } {
  const lf = fieldOf(enc, "label");
  const vf = fieldOf(enc, "value");
  const shown: string[] = [];
  let n = 0;
  for (const r of rows) {
    const v = toNumber(r?.[vf]);
    if (!Number.isFinite(v) || v > 0) continue;
    n++;
    if (shown.length < 3) shown.push(`${cellText(r?.[lf])} ${v}`);
  }
  return { n, list: listText(shown, n, t) };
}

/** Pie, donut: slices of 0 or less are dropped silently, and many slices are hard to tell apart */
function checkSlices(enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  if (!rows) return;
  const { n, list } = nonPositive(enc, rows, t);
  if (n) warn("encoding.value", "nonpositive_slice", t(`${plural(n, "slice is", "slices are")} 0 or less and left out (${list})`, `0 이하인 조각 ${n}개는 빼고 그려요(${list})`));
  if (rows.length > MANY_SLICES && opts.other === undefined)
    warn("options.other", "many_slices", t(`${rows.length} slices are hard to tell apart. options.other: 6 keeps the 6 largest and groups the rest as "Other"`, `조각이 ${rows.length}개라 구분하기 어려워요. options.other: 6이면 큰 조각 6개만 두고 나머지를 "기타"로 묶어요`));
}

/** Slope (long table, encoding.x): draws only the first and last periods and drops items missing either value. Both happen silently, so they are reported */
function checkSlope(enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  if (!rows || !rows.length || opts.start !== undefined || opts.end !== undefined) return;
  const xf = fieldOf(enc, "x");
  const lf = fieldOf(enc, "label");
  const vf = fieldOf(enc, "value");
  const xs = [...new Set(rows.map((r) => String(r?.[xf] ?? "")))];
  const first = xs[0];
  const last = xs[xs.length - 1];
  if (xs.length > 2) {
    const list = listText(xs.slice(0, 4), xs.length, t);
    warn("encoding.x", "slope_periods", t(`Only the first and last periods are drawn (${xs.length} periods: ${list})`, `처음과 마지막 기간만 그려요(기간 ${xs.length}개: ${list})`));
  }
  const has = new Map<string, [boolean, boolean]>();
  for (const r of rows) {
    const l = String(r?.[lf] ?? "");
    const x = String(r?.[xf] ?? "");
    const e = has.get(l) ?? [false, false];
    if (Number.isFinite(toNumber(r?.[vf]))) {
      if (x === first) e[0] = true;
      if (x === last) e[1] = true;
    }
    has.set(l, e);
  }
  const missing = [...has].filter(([, [a, b]]) => !a || !b).map(([l]) => l);
  if (!missing.length) return;
  const names = listText(missing.slice(0, 3).map((l) => cellText(l)), missing.length, t);
  const n = missing.length;
  warn("encoding.label", "slope_incomplete", t(`${plural(n, "item lacks", "items lack")} a value in the first (${first}) or last (${last}) period and ${n === 1 ? "is" : "are"} left out (${names})`, `처음(${first})이나 마지막(${last}) 기간 값이 없는 항목 ${n}개는 빼고 그려요(${names})`));
}

/**
 * Charts that read a date x (date for the calendar): reports, with row numbers, when text x in a newer date notation becomes a time axis (line, area, stream, without xType),
 * and when the day and month order is unknown, as in "05/03/2024". For large tables, only the first 100,000 rows are checked
 */
function checkDates(type: string, enc: Record<string, unknown>, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  if (!rows || !rows.length) return;
  // Channels read as dates: date for the calendar, start and end for the timeline (both columns together, as the chart does), x for the rest
  const channels = type === "calendar" ? ["date"] : type === "timeline" ? ["start", "end"] : ["x"];
  const channel = channels[0];
  const head = rows.slice(0, 100_000);
  const xs = channels.flatMap((ch) => {
    const field = typeof enc[ch] === "string" ? (enc[ch] as string) : type === "candlestick" ? "date" : ch;
    return head.map((r) => r?.[field]);
  });
  // One pass: whether all are date strings, and the first non-ISO value (odd)
  let allText = true;
  let odd: unknown;
  let any = false;
  for (const v of xs) {
    if (isBlank(v)) continue;
    any = true;
    const s = typeof v === "string" ? v.trim() : null;
    if (odd === undefined && !(s !== null && ISO_DATE_RE.test(s))) odd = v;
    if (allText && !(s !== null && isDateText(s))) allText = false;
    if (!allText && odd !== undefined) break;
  }
  if (!any || !(type === "calendar" || type === "candlestick" || opts.xType === "date" || (opts.xType === undefined && allText))) return;
  // Dates ending in the year ("05/03/2024"): evidence for day/month order (same rule as dayFirstOf) and the ambiguous rows in one pass. Nothing to check when all are ISO
  let evidence: boolean | undefined;
  const amb: number[] = [];
  for (let i = 0; odd !== undefined && i < xs.length && evidence !== true; i++) {
    const m = typeof xs[i] === "string" ? DMY_RE.exec((xs[i] as string).trim()) : null;
    if (!m) continue;
    if (+m[1] > 12) evidence = true;
    else if (+m[3] > 12) evidence = false;
    else if (+m[1] !== +m[3]) amb.push(i);
  }
  if ((type === "line" || type === "area" || type === "stream") && opts.xType === undefined && allText) {
    const d = odd === undefined ? null : toDate(odd, opts.dayFirst === true || (opts.dayFirst === undefined && evidence === true));
    if (d) {
      const ymd = isoDay(d.getTime());
      warn("encoding.x", "x_read_as_date", t(`x values such as ${cellText(odd)} are read as dates (${ymd}) and placed by time. Set options.xType to "date" to keep this without the warning, or to "band" to space them evenly as text`, `${cellText(odd)} 같은 x 값을 날짜(${ymd})로 읽어 시간 간격대로 놓아요. 이대로 두려면 options.xType을 "date"로, 글자로 고르게 놓으려면 "band"로 정해 주세요`));
    }
  }
  if (opts.dayFirst !== undefined || evidence !== undefined || !amb.length) return;
  // When two columns were joined, the row number is the remainder modulo the column length (so the same row does not appear twice)
  const ambRows = uniq(amb.map((i) => String((i % head.length) + 1)));
  const shown = ambRows.slice(0, 3);
  const more = ambRows.length > shown.length;
  const v = cellText(xs[amb[0]]);
  warn(
    `encoding.${channel}`,
    "date_order_ambiguous",
    t(
      `Dates such as ${v} (${shown.length === 1 ? "row" : "rows"} ${shown.join(", ")}${more ? ", …" : ""}) could be month first or day first, and are read month first. Set options.dayFirst to true if the day comes first`,
      `${v} 같은 날짜(${shown.join(", ")}행${more ? " 등" : ""})는 월이 앞인지 일이 앞인지 알 수 없어서 월을 앞으로 읽었어요. 일이 앞이면 options.dayFirst를 true로 정해 주세요`,
    ),
  );
}

/** A cell value for a warning message (shortened when long) */
function cellText(v: unknown): string {
  const s = typeof v === "string" ? JSON.stringify(v) : String(v);
  return s.length > 24 ? `${s.slice(0, 23)}…` : s;
}

/** A list in a warning message: joins the shown items with commas, and when there are more in total, appends ", …" in English or " 등" in Korean */
function listText(shown: string[], total: number, t: (en: string, ko: string) => string): string {
  return `${shown.join(", ")}${total > shown.length ? t(", …", " 등") : ""}`;
}

/**
 * Log scale (yScale "log"): y values of 0 or less are left out of the drawing, so reports their count and up to the first 3 rows (first 100,000 rows, per y field for a wide table).
 * A yDomain whose ends are not both above 0, and trend lines (fit), are not used
 */
function checkLogScale(enc: Record<string, unknown>, o: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  if (o.yScale !== "log") return;
  const yd = o.yDomain;
  if (Array.isArray(yd) && !((yd[0] as number) > 0 && (yd[1] as number) > 0)) warn("options.yDomain", "ignored_option", t('yDomain needs both ends above 0 with yScale "log", so it is not used', 'yScale이 "log"면 yDomain 양 끝이 0보다 커야 해서 쓰지 않아요'));
  if (o.fit !== undefined) warn("options.fit", "ignored_option", t('The trend line (fit) is not drawn with yScale "log"', 'yScale이 "log"면 추세선(fit)을 그리지 않아요'));
  if (!rows?.length) return;
  const ys = fieldList(enc.y ?? "y").filter((f): f is string => typeof f === "string");
  let n = 0;
  const shown: string[] = [];
  rows.slice(0, 100_000).forEach((r, i) => {
    for (const f of ys) {
      const v = toNumber(r?.[f]);
      if (!(v <= 0)) continue;
      n++;
      if (shown.length < 3) shown.push(t(`row ${i + 1} ${cellText(r[f])}`, `${i + 1}행 ${cellText(r[f])}`));
    }
  });
  if (n) warn("options.yScale", "nonpositive_log", t(`${plural(n, "value")} at or below 0 ${n === 1 ? "is" : "are"} left out, because a log scale cannot show them (${listText(shown, n, t)})`, `로그 눈금은 0 이하를 그릴 수 없어서 0 이하 값 ${n}개는 빼고 그려요(${listText(shown, n, t)})`));
}

/**
 * Checks the bar sort value and diverging bars (layout "diverging"). It is an error when negative or neutral names are not among the series (y fields for a wide table, series values for a long table).
 * Reports negative, neutral, percent and side sort used without diverging, centerLabels where it cannot take effect, annotations and lines that diverging does not draw, and a limit on stacked, 100% or diverging bars
 */
function checkDiverging(enc: Record<string, unknown>, o: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, err: Report, warn: Report): void {
  const side = o.sort === "positive" || o.sort === "negative";
  if (o.sort !== undefined && typeof o.sort !== "boolean" && !side) err("options.sort", "bad_option_type", t('options.sort must be true, false, "positive" or "negative"', 'options.sort 값은 true, false, "positive", "negative" 중 하나여야 해요'));
  if (o.limit !== undefined && o.layout !== undefined && o.layout !== "grouped")
    warn("options.limit", "limit_ignored", t(`options.limit needs single or grouped bars, so it is not drawn with layout "${o.layout}"`, `options.limit 한계선은 계열이 하나인 막대나 묶은 막대에만 그려요. layout "${o.layout}"에서는 그리지 않아요`));
  // The name column takes the zero line's place, where a neutral series would sit
  if (o.centerLabels === true && (o.layout !== "diverging" || o.orientation === "vertical" || o.neutral !== undefined))
    warn("options.centerLabels", "center_labels_ignored", t('options.centerLabels needs layout "diverging", horizontal bars and no neutral series, so the names stay on the axis', 'options.centerLabels 옵션은 layout "diverging"인 가로 막대에 neutral 계열이 없을 때만 써요. 이름은 축에 그대로 둬요'));
  if (o.layout !== "diverging") {
    for (const k of ["negative", "neutral", "percent"]) if (o[k] !== undefined) warn(`options.${k}`, "ignored_option", t(`options.${k} is used only with layout "diverging"`, `options.${k} 옵션은 layout "diverging"에서만 써요`));
    if (side) warn("options.sort", "ignored_option", t(`sort "${o.sort}" is used only with layout "diverging"`, `sort "${o.sort}" 값은 layout "diverging"에서만 써요`));
    return;
  }
  if (o.orientation !== "horizontal" && Array.isArray(o.annotations) && o.annotations.length) warn("options.annotations", "annotations_ignored", t('Annotations are not drawn with layout "diverging"', '주석은 layout "diverging"에서 그리지 않아요'));
  if (o.orientation !== "horizontal" && ([] as unknown[]).concat(enc.line ?? []).length) warn("encoding.line", "line_ignored", t('encoding.line is not drawn with layout "diverging"', 'encoding.line 선은 layout "diverging"에서 그리지 않아요'));
  const sf = typeof enc.series === "string" ? enc.series : null;
  if (!Array.isArray(enc.y) && !rows?.length) return;
  const series = Array.isArray(enc.y) ? enc.y.map(String) : sf ? uniq((rows ?? []).map((r) => String(r?.[sf] ?? ""))) : [];
  const names: [string, unknown][] = [...(Array.isArray(o.negative) ? o.negative.map((n, i): [string, unknown] => [`options.negative[${i}]`, n]) : []), ...(typeof o.neutral === "string" ? [["options.neutral", o.neutral] as [string, unknown]] : [])];
  for (const [path, raw] of names) {
    const name = String(raw);
    // The middle series sits half on each side of the 0 line, so also listing it in negative would shift the other series
    if (path !== "options.neutral" && name === o.neutral) {
      err(path, "neutral_in_negative", t(`"${name}" is the neutral series, so it cannot also be in options.negative. Remove it from one of them`, `"${name}" 계열은 neutral이라 options.negative에 함께 넣을 수 없어요. 한쪽에서 빼 주세요`));
      continue;
    }
    if (series.includes(name)) continue;
    const near = closest(name, series);
    const list = listText(series.slice(0, 8), series.length, t);
    err(
      path,
      "series_not_found",
      series.length
        ? t(`"${name}" is not a series.${near ? ` Did you mean "${near}"?` : ""} Series: ${list}`, `"${name}" 계열이 없어요.${near ? ` "${near}"인가요?` : ""} 있는 계열: ${list}`)
        : t(`"${name}" is not a series: this chart has one series. Set encoding.series, or y as an array of fields`, `"${name}" 계열이 없어요. 계열이 하나뿐이라 encoding.series나 y 필드 배열을 정해 주세요`),
    );
  }
}

/**
 * Waffle half-circle (shape "arc") checks. Reports that referenceLines on the grid, and cells and columns on the half circle, are not used.
 * Half circle: negative values become 0; a total of 0 or less, or less than the sum, is drawn as the sum; beyond ARC_MAX_DOTS units, one dot stands for several units; reference lines outside 0 and the total are not drawn
 */
function checkWaffle(enc: Record<string, unknown>, o: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report): void {
  if (o.shape !== "arc") {
    if (o.referenceLines !== undefined) warn("options.referenceLines", "ignored_option", t('options.referenceLines is used only with shape "arc"', 'options.referenceLines 옵션은 shape "arc"에서만 써요'));
    return;
  }
  for (const k of ["cells", "columns"]) if (o[k] !== undefined) warn(`options.${k}`, "ignored_option", t(`options.${k} is not used with shape "arc": each dot is one unit`, `shape "arc"에서는 점 하나가 한 단위라 options.${k} 옵션을 쓰지 않아요`));
  const tot = typeof o.total === "number" && Number.isFinite(o.total) ? o.total : undefined;
  if (tot !== undefined && tot <= 0) warn("options.total", "bad_total", t("options.total must be above 0, so the sum of the values is used", "options.total 값은 0보다 커야 해요. 값의 합으로 그려요"));
  if (!rows) return;
  const vf = fieldOf(enc, "value");
  let s = 0;
  let neg = 0;
  rows.forEach((r) => {
    const v = toNumber(r?.[vf]);
    if (v < 0) neg++;
    if (Number.isFinite(v) && v > 0) s += v;
  });
  if (neg) warn("encoding.value", "negative_value", t(`${plural(neg, "negative value")} ${neg === 1 ? "is" : "are"} drawn as 0`, `음수 ${neg}개는 0으로 그려요`));
  const shown = (v: number) => String(r2(v));
  if (tot !== undefined && tot > 0 && tot < s) warn("options.total", "total_below_sum", t(`options.total (${shown(tot)}) is less than the sum of the values (${shown(s)}), so the sum is used`, `options.total(${shown(tot)})이 값의 합(${shown(s)})보다 작아서 합으로 그려요`));
  const whole = tot !== undefined && tot >= s && tot > 0 ? tot : s;
  const units = Math.round(whole);
  if (units > ARC_MAX_DOTS) warn(tot === whole ? "options.total" : "data", "too_many_units", t(`${shown(units)} units are more than ${ARC_MAX_DOTS} dots, so each dot stands for about ${shown(units / ARC_MAX_DOTS)} units`, `단위 ${shown(units)}개는 점 ${ARC_MAX_DOTS}개보다 많아서 점 하나가 약 ${shown(units / ARC_MAX_DOTS)}이에요`));
  if (Array.isArray(o.referenceLines))
    o.referenceLines.forEach((r, i) => {
      const v = r && typeof r === "object" ? (r as Record<string, unknown>).value : undefined;
      if (typeof v === "number" && Number.isFinite(v) && (v < 0 || v > whole)) warn(`options.referenceLines[${i}]`, "reference_out_of_range", t(`A reference line at ${shown(v)} is outside 0 to ${shown(whole)}, so it is not drawn`, `${shown(v)} 기준선은 0~${shown(whole)} 밖이라 그리지 않아요`));
    });
}

/**
 * Scatter hexbin density (bin "hex") checks. A cell counts all points, so series, size, point names, jitter, hiding, point label count, highlight and group outlines are not used, and cells are SVG paths, so there is no switch to canvas.
 * Also reports binSize and colorSteps used without bin. Small multiples use highlight to pick panels, so highlight is reported only without facet
 */
function checkHexbin(enc: Record<string, unknown>, o: Record<string, unknown>, faceted: boolean, t: (en: string, ko: string) => string, warn: Report): void {
  if (!hexBinned(o)) {
    for (const k of ["binSize", "colorSteps"]) if (o[k] !== undefined) warn(`options.${k}`, "ignored_option", t(`options.${k} is used only with bin "hex"`, `options.${k} 옵션은 bin "hex"에서만 써요`));
    return;
  }
  const channels: [string, string, string][] = [
    ["series", 'Each hexagon counts every dot, so series are not colored. To compare series, split them with facet: { by }', "칸은 모든 점의 수라 계열을 색으로 나누지 않아요. 계열끼리 견주려면 facet: { by }로 나눠 주세요"],
    ["size", "Hexagons are shaded by count, so size is not used and the chart is not drawn as a bubble chart", "칸은 점 수로 칠해서 크기는 쓰지 않고 버블 차트로 그리지 않아요"],
    ["label", "Dots are not drawn one by one, so their names are not shown", "점을 하나씩 그리지 않아서 점 이름은 보이지 않아요"],
  ];
  for (const [k, en, ko] of channels) if (enc[k] !== undefined) warn(`encoding.${k}`, "ignored_option", t(`encoding.${k} is not used with bin "hex". ${en}`, `bin "hex"에서는 encoding.${k} 채널을 쓰지 않아요. ${ko}`));
  const ignored = ["jitter", "hidden", "maxLabels", ...(faceted ? [] : ["highlight"])];
  for (const k of ignored) if (o[k] !== undefined) warn(`options.${k}`, "ignored_option", t(`options.${k} is not used with bin "hex", which draws counts per hexagon instead of dots`, `bin "hex"는 점 대신 칸마다 점 수를 그려서 options.${k} 옵션을 쓰지 않아요`));
  if (o.hull !== undefined) warn("options.hull", "hull_ignored", t('options.hull is not drawn with bin "hex": hexagons count the dots instead of drawing each one, so there are no series outlines', 'bin "hex"는 점을 하나씩 그리지 않고 칸마다 세어서 options.hull 윤곽을 그리지 않아요'));
  if (o.canvasThreshold !== undefined) warn("options.canvasThreshold", "ignored_option", t('options.canvasThreshold is not used with bin "hex": hexagons are a few SVG paths at any dot count, so the chart never switches to canvas', 'bin "hex"에서는 options.canvasThreshold를 쓰지 않아요. 점이 아무리 많아도 칸은 SVG 경로 몇 개라 캔버스로 바꾸지 않아요'));
}

/**
 * Scatter fixed range (xDomain, yDomain) checks. It is an error unless both ends are finite numbers [min, max], and the chart then uses the data range instead.
 * Reports a yDomain reaching 0 or below on a log scale, and a range with no points inside (an empty plot)
 */
function checkPointRanges(enc: Record<string, unknown>, o: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, err: Report, warn: Report): void {
  const ok: Record<string, [number, number]> = {};
  for (const k of ["xDomain", "yDomain"]) {
    const v = o[k];
    if (v === undefined || !Array.isArray(v)) continue;
    if (v.length !== 2 || !v.every((x) => typeof x === "number" && Number.isFinite(x))) err(`options.${k}`, "bad_domain", t(`options.${k} must be two finite numbers [start, end], such as [0, 100]. The data range is used instead`, `options.${k} 값은 [0, 100]처럼 유한한 숫자 두 개 [처음, 끝]이어야 해요. 대신 데이터 범위를 써요`));
    else if (v[0] >= v[1]) err(`options.${k}`, "bad_domain", t(`options.${k} must have the smaller value first and two different ends (got [${v[0]}, ${v[1]}]). The data range is used instead`, `options.${k} 값은 작은 값이 먼저이고 두 끝이 달라야 해요(지금 [${v[0]}, ${v[1]}]). 대신 데이터 범위를 써요`));
    else ok[k] = v as [number, number];
  }
  if (o.yScale === "log" && ok.yDomain && ok.yDomain[0] <= 0) {
    warn("options.yDomain", "ignored_option", t("options.yDomain is not used on a log scale because it reaches 0 or below", "로그 눈금은 0 이하를 그릴 수 없어서 0 이하에 닿는 options.yDomain은 쓰지 않아요"));
    delete ok.yDomain;
  }
  if (!rows?.length || (!ok.xDomain && !ok.yDomain)) return;
  const gx = numGetter<Record<string, unknown>>(fieldOf(enc, "x"), "x");
  const gy = numGetter<Record<string, unknown>>(fieldOf(enc, "y"), "y");
  const inside = (v: number, d?: [number, number]) => !d || (v >= d[0] && v <= d[1]);
  let finite = 0;
  for (let i = 0; i < rows.length; i++) {
    const x = gx(rows[i], i);
    const y = gy(rows[i], i);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (inside(x, ok.xDomain) && inside(y, ok.yDomain)) return;
    finite++;
  }
  if (finite) warn(ok.xDomain ? "options.xDomain" : "options.yDomain", "domain_empty", t(`None of the ${plural(finite, "dot")} fall inside the fixed range, so the chart says "No points in this range."`, `점 ${finite}개 중 고정 범위 안에 드는 점이 없어서 차트에 "이 범위에는 점이 없어요."라고 적어요`));
}

/** The field name in the encoding. The default name (x, label, value and so on) when it is not a string */
function fieldOf(enc: Record<string, unknown>, k: string): string {
  return typeof enc[k] === "string" ? (enc[k] as string) : k;
}

/** Empty cell: undefined, null, empty string */
function isBlank(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

/**
 * Histogram-only option checks. With log, every value (bin starts and edges for pre-binned rows) must be above 0. Up to 2 groups overlap.
 * The channel check covers the required channels (value for raw rows; x0, x1, count for pre-binned rows)
 */
function checkHistogram(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, binned: boolean, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const log = o.log === true;
  if (log && rows?.length) {
    const k = binned ? "x0" : "value";
    const f = enc[k];
    const read = numGetter<Record<string, unknown>>(typeof f === "string" ? f : undefined, k);
    const bad = rows.filter((r, i) => read(r, i) <= 0).length;
    if (bad) err("options.log", "log_not_positive", t(`log needs every value above 0, and ${bad} ${binned ? "bins start" : "values are"} at or below 0`, `log를 쓰려면 모든 값이 0보다 커야 해요(0 이하 ${bad}개)`));
  }
  if (Array.isArray(o.edges)) {
    const e = o.edges.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
    if (!(e.length >= 2 && e.length === o.edges.length && e.every((x, i) => i === 0 || x > e[i - 1]))) err("options.edges", "bad_edges", t("options.edges must be 2 or more numbers, smallest first", "options.edges 값은 작은 것부터 늘어놓은 숫자 2개 이상이어야 해요"));
    else if (log && e[0] <= 0) err("options.edges", "log_not_positive", t("With log, every edge must be above 0", "log면 모든 경계가 0보다 커야 해요"));
  }
  if (typeof o.binWidth === "number" && !(o.binWidth > 0)) err("options.binWidth", "out_of_range", t("options.binWidth must be above 0", "options.binWidth 값은 0보다 커야 해요"));
  else if (o.binWidth !== undefined && log) warn("options.binWidth", "ignored_option", t("binWidth is not used with log: true. Use bins or edges", "log: true면 binWidth를 쓰지 않아요. bins나 edges를 써 주세요"));
  const th = o.threshold;
  if (th && typeof th === "object" && !Array.isArray(th)) {
    const { value, side, label } = th as Record<string, unknown>;
    if (!(typeof value === "number" && Number.isFinite(value)) || (side !== undefined && side !== "above" && side !== "below") || (label !== undefined && typeof label !== "string"))
      err("options.threshold", "bad_threshold", t('options.threshold must be { value: number, label?: string, side?: "above" | "below" }', 'options.threshold 값은 { value: 숫자, label?: 문자열, side?: "above" | "below" } 꼴이어야 해요'));
  }
  if (Array.isArray(o.marks)) {
    const bad = o.marks.filter((m) => !(typeof m === "string" && Number.isFinite(markPercentile(m))));
    if (bad.length) err("options.marks", "bad_marks", t(`options.marks takes percentiles from "p0" to "p100", such as "p95" (got ${bad.map(String).join(", ")})`, `options.marks 값은 "p95"처럼 "p0"~"p100" 사이 분위여야 해요(지금 ${bad.map(String).join(", ")})`));
  }
  if (rows?.length && typeof enc.group === "string") {
    const g = enc.group;
    const groups = new Set(rows.map((r) => (r && typeof r === "object" ? String(r[g] ?? "") : "")));
    const k = HISTOGRAM_MAX_GROUPS;
    if (groups.size > k) warn("encoding.group", "too_many_groups", t(`A histogram overlays up to ${k} groups, and the data has ${groups.size}, so only the first ${k} are drawn. Use ridgeline for more`, `히스토그램은 그룹을 ${k}개까지 겹쳐요. 데이터에 ${groups.size}개가 있어서 앞의 ${k}개만 그려요. 더 많으면 ridgeline을 써 주세요`));
  }
}

/**
 * Tree checks: duplicate ids in id/parent rows, missing parents, cycles (all drawn under the root), negative values (counted as 0),
 * and highlight and collapse names or paths that match no node. id/parent rows are built into a tree with the same stratify as the chart.
 * Other shapes (group, path, children) build the same name paths directly without calling buildTree (calling it would grow the treemap and sunburst bundles)
 */
function checkTree(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  if (!rows?.length) return;
  const str = (k: string) => (typeof enc[k] === "string" ? (enc[k] as string) : undefined);
  const path = Array.isArray(o.path) ? o.path.filter((x): x is string => typeof x === "string") : undefined;
  const parent = str("parent");
  const group = str("group");
  if (parent && (group || path?.length)) warn("encoding.parent", "tree_parent_wins", t("encoding.parent is set, so group and path are ignored: each row is one node under its parent", "encoding.parent가 있어서 group과 path는 쓰지 않아요. 행마다 노드 하나이고 부모 아래에 달려요"));
  const issues: Record<string, string[]> = { duplicate_id: [], missing_parent: [], cycle: [] };
  const lf = fieldOf(enc, "label");
  // The nodes' { id, label }: id/parent rows go through the same stratify as the chart; other shapes get the same name paths (id) as buildTree, built here
  // (calling buildTree would grow the treemap and sunburst bundles). Lookup uses the same findNodes as the chart
  let nodes: { id: string; label: string }[];
  if (parent) nodes = preorder(stratify(rows, { label: lf, id: str("id"), parent }, "", (x) => issues[x.code].push(x.id)));
  else {
    nodes = [];
    // A name of only spaces is an empty name (same as the chart's dropBlankNames)
    const text = (v: unknown) => (isBlank(v) || !String(v).trim() ? "" : String(v));
    const add = (id: string, label: string) => nodes.push({ id, label });
    const walk = (list: unknown[], at: string) =>
      list.forEach((r, i) => {
        const row = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
        const label = text(row[lf]) || `#${i + 1}`;
        const id = at ? `${at}/${label}` : label;
        add(id, label);
        if (Array.isArray(row.children)) walk(row.children, id);
      });
    if (rows.some((r) => r && typeof r === "object" && Array.isArray(r.children))) walk(rows, "");
    else
      rows.forEach((row, i) => {
        const steps = path?.length ? path.map((k) => text(row[k])).filter(Boolean) : group && text(row[group]) ? [text(row[group])] : [];
        steps.forEach((label, k) => add(steps.slice(0, k + 1).join("/"), label));
        const label = text(row[lf]) || `#${i + 1}`;
        add([...steps, label].join("/"), label);
      });
  }
  const n = (k: string) => issues[k].length;
  if (n("duplicate_id")) warn("encoding.id", "tree_duplicate_id", t(`${plural(n("duplicate_id"), "row repeats an id", "rows repeat an id")} (${quoted(issues.duplicate_id, t)}). Each is drawn as its own node, and children go under the first row with that id`, `id가 겹치는 행 ${n("duplicate_id")}개(${quoted(issues.duplicate_id, t)})는 따로 노드로 그리고, 자식은 그 id의 첫 행 아래에 달아요`));
  if (n("missing_parent")) warn("encoding.parent", "tree_missing_parent", t(`${plural(n("missing_parent"), "row names a parent", "rows name a parent")} that no row has (${quoted(issues.missing_parent, t)}), so ${n("missing_parent") === 1 ? "it hangs" : "they hang"} under the root`, `없는 부모를 가리키는 행 ${n("missing_parent")}개(${quoted(issues.missing_parent, t)})는 뿌리 아래에 달아요`));
  if (n("cycle")) warn("encoding.parent", "tree_cycle", t(`Parent links loop back (${quoted(issues.cycle, t)}). The loop is cut there and that row hangs under the root`, `부모를 따라가면 제자리로 돌아오는 행(${quoted(issues.cycle, t)})이 있어요. 그 자리에서 끊어 뿌리 아래에 달아요`));
  const vf = str("value");
  if (vf && rows.some((r) => r && typeof r === "object" && toNumber(r[vf]) < 0)) warn("encoding.value", "tree_negative_value", t(`Negative values in "${vf}" count as 0 (values add up from the leaves)`, `"${vf}"의 음수 값은 0으로 세요(값은 잎에서 위로 더해요)`));
  const names = [...new Set(nodes.map((nd) => nd.label))];
  // The added root is found by its label (rootLabel; otherwise "All" or "전체"). The chart does the same
  const rootNames = typeof o.rootLabel === "string" && o.rootLabel ? [o.rootLabel] : ["All", "전체"];
  const found = (x: string) => rootNames.includes(x) || findNodes(nodes, x).length > 0;
  const lookFor = (key: "highlight" | "collapsed", list: unknown[]) => {
    const missing = list.filter((x): x is string => typeof x === "string" && !(key === "highlight" && HIGHLIGHT_KEYWORDS.includes(x)) && !found(x));
    if (!missing.length) return;
    const near = closest(missing[0], names);
    warn(`options.${key}`, key === "highlight" ? "highlight_not_found" : "collapsed_not_found", t(`No node is named ${quoted(missing, t)}.${near ? ` Did you mean "${near}"?` : ""} Use a node name or a path such as "Parent/Child"`, `${quoted(missing, t)} 노드가 없어요.${near ? ` "${near}"인가요?` : ""} 노드 이름이나 "부모/자식" 같은 경로를 써 주세요`));
  };
  if (o.highlight !== undefined) lookFor("highlight", Array.isArray(o.highlight) ? o.highlight : [o.highlight]);
  if (Array.isArray(o.collapsed)) lookFor("collapsed", o.collapsed);
}

/** Script: Hangul, Latin, digits, other (region name suggestions never cross scripts) */
const scriptOf = (s: string) => (/[가-힣ㄱ-ㆎ]/.test(s) ? "hangul" : /[A-Za-z]/.test(s) ? "latin" : /\d/.test(s) ? "digit" : "other");

/**
 * Name to suggest for an unmatched region name: only names in the same script with a small edit distance for their length (1 for 3 characters; for longer names a third of the length, at least 2).
 * Never suggests "AK" for "서울". null when there is none
 */
function regionSuggestion(name: string, names: readonly string[]): string | null {
  const script = scriptOf(name);
  // Codes of two characters or fewer ("CA", "06") name a different region with a single changed character, so they get no suggestion. Two-character Korean names ("서을" → "서울") do.
  // Names longer than 64 characters are not region names (edit distance costs the product of the lengths, so no time is spent on very long names in someone else's spec)
  if ((name.trim().length <= 2 && script !== "hangul") || name.length > 64) return null;
  const near = closest(name, names.filter((n) => scriptOf(n) === script));
  if (near === null) return null;
  const limit = name.length <= 3 ? 1 : Math.max(2, Math.floor(name.length / 3));
  return levenshtein(name.toLowerCase(), near.toLowerCase()) <= limit ? near : null;
}

/** Quotes a list of strings, first 5 only (the rest as a count) */
function quoted(names: string[], t: (en: string, ko: string) => string): string {
  return listText(names.slice(0, 5).map(cellText), names.length, t);
}

/**
 * Tile grid map checks: options.map ("auto", a built-in name or a tile array), rows that match no tile (suggesting the closest name), Gwangju and Jeonnam in kr-sido data (merged 2026-07-01),
 * several rows matching the same tile, region names to highlight
 */
function checkTileMap(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const field = fieldOf(enc, "region");
  // "auto" (default) picks the built-in grid that matches the most region values, as the chart does
  const map = gridName(o.map, () => (rows ?? []).map((r) => (r && typeof r === "object" ? r[field] : undefined)));
  const builtins = TILE_MAPS.map((m) => `"${m}"`).join(", ");
  if (typeof map === "string") {
    if (!TILE_MAPS.includes(map)) {
      const near = closest(map, TILE_MAPS);
      err("options.map", "unknown_tile_map", t(`There is no tile grid "${map}".${near ? ` Did you mean "${near}"?` : ""} Built-in grids: ${builtins}, or pass your own tiles [{ id, label, row, col }]`, `"${map}" 타일 격자는 없어요.${near ? ` "${near}"인가요?` : ""} 내장 격자: ${builtins}. 직접 만든 타일 [{ id, label, row, col }]도 받아요`));
      return;
    }
  } else if (!Array.isArray(map) || !map.length) {
    err("options.map", "bad_tile_map", t(`options.map must be a built-in grid (${builtins}) or a non-empty array of tiles [{ id, label, row, col }]`, `options.map 값은 내장 격자(${builtins})나 타일 배열 [{ id, label, row, col }]이어야 해요`));
    return;
  }
  // Report tiles the chart drops from a custom grid as errors (the drop rules live only in resolveGrid)
  let dropped = false;
  const grid =
    resolveGrid(map, ({ index: i, reason, other }) => {
      dropped = true;
      const tile = (map as TileDef[])[i];
      if (reason === "shape") err(`options.map[${i}]`, "bad_tile", t("Each tile must be { id: string, row: integer from 0, col: integer from 0, label?: string, aliases?: string[] }", "타일마다 { id: 문자열, row: 0 이상 정수, col: 0 이상 정수, label?: 문자열, aliases?: 문자열 배열 } 꼴이어야 해요"));
      else if (reason === "id") err(`options.map[${i}].id`, "duplicate_tile_id", t(`Tile id "${tile.id}" is used twice`, `타일 id "${tile.id}"가 두 번 나와요`));
      else err(`options.map[${i}]`, "duplicate_tile_cell", t(`Tiles "${other}" and "${tile.id}" are both on row ${tile.row}, col ${tile.col}`, `"${other}" 타일과 "${tile.id}" 타일이 모두 ${tile.row}행 ${tile.col}열에 있어요`));
    }) ?? [];
  if (dropped) return;
  const match = tileMatcher(grid);
  const h = o.highlight;
  if (typeof h === "string" && !HIGHLIGHT_KEYWORDS.includes(h) && match(h) < 0) warn("options.highlight", "highlight_not_found", t(`Could not find a tile named "${h}" to highlight`, `강조할 "${h}" 타일을 찾지 못했어요`));
  if (!rows?.length) return;
  // Regions merged away in this grid (Gwangju and Jeonnam in kr-sido): report the merger instead of unmatched rows
  const merger = mergedAway(map);
  const counts = new Array<number>(grid.length).fill(0);
  const unmatched = new Set<string>();
  const merged = new Set<string>();
  for (const r of rows) {
    const name = r && typeof r === "object" ? r[field] : undefined;
    if (isBlank(name)) continue;
    const k = match(name);
    if (k >= 0) counts[k]++;
    else if (merger?.is(name)) merged.add(String(name));
    else unmatched.add(String(name));
  }
  if (merged.size)
    warn(
      "encoding.region",
      "tile_merged_region",
      t(
        `${quoted([...merged], t)} ${merged.size === 1 ? "is" : "are"} drawn as no data: Gwangju and Jeollanam-do merged into Jeonnam-Gwangju (전남광주통합특별시) on 2026-07-01, so "kr-sido" has one tile for both. For data from before the merger, use options.map "${merger!.before}"`,
        `${quoted([...merged], t)} 행은 빈 타일로 그려요. 광주와 전남은 2026-07-01에 전남광주통합특별시로 합쳐져서 "kr-sido"에는 타일이 하나예요. 통합 전 데이터면 options.map을 "${merger!.before}"로 정해 주세요`,
      ),
    );
  if (unmatched.size) {
    const names = grid.flatMap(tileNames);
    // Suggest names only for the first 5 shown, and only truly close names (regionSuggestion)
    const list = [...unmatched].slice(0, 5).map((name) => {
      const near = regionSuggestion(name, names);
      return near ? t(`${cellText(name)} (did you mean "${near}"?)`, `${cellText(name)}("${near}"인가요?)`) : cellText(name);
    });
    const n = unmatched.size;
    warn("encoding.region", "tile_unmatched", t(`${plural(n, "region matches", "regions match")} no tile and ${n === 1 ? "is" : "are"} left out: ${listText(list, n, t)}`, `타일에 맞지 않는 지역 ${n}개는 빼고 그려요: ${listText(list, n, t)}`));
  }
  const twice = grid.filter((_, i) => counts[i] > 1).map((tile) => tile.labelKo ?? tile.label ?? tile.id);
  if (twice.length) warn("encoding.region", "tile_duplicate", t(`More than one row matches ${quoted(twice, t)}. The last row is drawn`, `${quoted(twice, t)}에 맞는 행이 여럿이에요. 마지막 행으로 그려요`));
}

/**
 * Timeline checks: reads with the same rules as the chart (readTimeline) and reports what was fixed or dropped. End before start (drawn swapped), empty end (open item),
 * missing start or unreadable end (dropped), cells of a different kind than the axis (dropped), identical items, reference lines and now (error when x is unreadable, warning when out of range)
 */
function checkTimeline(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const xType = o.xType === "number" || o.xType === "date" ? o.xType : undefined;
  // Same as the props the chart receives: group and status only when in encoding, dayFirst passed through for both true and false
  const opt = (k: string) => (typeof enc[k] === "string" ? (enc[k] as string) : undefined);
  const m = readTimeline(rows ?? [], { label: fieldOf(enc, "label"), start: fieldOf(enc, "start"), end: fieldOf(enc, "end"), group: opt("group"), status: opt("status") }, { xType, dayFirst: typeof o.dayFirst === "boolean" ? o.dayFirst : undefined, now: o.now });
  const s = m.issues;
  const its = (k: number) => (k === 1 ? "it" : "they");
  if (s.swapped) warn("encoding.end", "timeline_end_before_start", t(`${plural(s.swapped, "item ends", "items end")} before ${its(s.swapped)} start${s.swapped === 1 ? "s" : ""}, so start and end are swapped`, `끝이 시작보다 앞인 항목 ${s.swapped}개는 시작과 끝을 바꿔 그려요`));
  if (s.open) warn("encoding.end", "timeline_open_end", t(`${plural(s.open, "item has", "items have")} no end, so ${its(s.open)} run${s.open === 1 ? "s" : ""} to options.now (or the latest time in the data) and ${s.open === 1 ? "is" : "are"} drawn as still open`, `끝이 빈 항목 ${s.open}개는 options.now(없으면 데이터의 가장 늦은 시각)까지 이어지는 진행 중 항목으로 그려요`));
  if (s.noStart) warn("encoding.start", "timeline_missing_start", t(`${plural(s.noStart, "item has", "items have")} no start that reads as a time and ${s.noStart === 1 ? "is" : "are"} left out`, `시작이 없거나 시각으로 읽히지 않는 항목 ${s.noStart}개는 빼고 그려요`));
  if (s.badEnd) warn("encoding.end", "timeline_bad_end", t(`${plural(s.badEnd, "item has", "items have")} an end that does not read as a time and ${s.badEnd === 1 ? "is" : "are"} left out. Leave the end empty for an item that is still running`, `끝을 시각으로 읽을 수 없는 항목 ${s.badEnd}개는 빼고 그려요. 아직 이어지는 항목은 끝을 비워 두세요`));
  if (s.mixed) {
    const axis = m.kind === "date" ? t("dates", "날짜") : t("numbers", "숫자");
    warn("encoding.start", "timeline_mixed_kinds", t(`The time axis reads ${axis}, and ${plural(s.mixed, "item uses", "items use")} the other kind (a number on a date axis or a date on a number axis), so ${s.mixed === 1 ? "it is" : "they are"} left out. Set options.xType to choose`, `시간 축은 ${axis}로 읽는데 다른 종류(날짜 축의 숫자, 숫자 축의 날짜)를 쓴 항목 ${s.mixed}개는 빼고 그려요. options.xType으로 정할 수 있어요`));
  }
  if (o.statusStrip === true && !opt("status")) warn("options.statusStrip", "timeline_strip_needs_status", t("options.statusStrip draws encoding.status, which is not set, so no strip is drawn", "options.statusStrip은 encoding.status를 띠로 그려요. status가 없어서 띠를 그리지 않아요"));
  if (s.duplicate) warn("data", "timeline_duplicate", t(`${plural(s.duplicate, "item repeats", "items repeat")} another item exactly (same label, start, end and group). Both are drawn, in separate lanes`, `이름, 시작, 끝, 묶음이 모두 같은 항목이 ${s.duplicate}개 있어요. 둘 다 칸을 나눠 그려요`));
  const [lo, hi] = timelineDomain(m);
  /** true when it reads as a time (with a warning when out of range). Without data (URL) the axis kind is unknown, so only presence is checked */
  const readable = (path: string, v: unknown) => {
    if (!m.items.length) return !isBlank(v);
    const x = m.read(v);
    if (!Number.isFinite(x)) return false;
    if (x < lo || x > hi) warn(path, "reference_line_outside", t("This line is outside the time range of the data, so it is not drawn", "이 선은 데이터의 시간 범위 밖이라 그리지 않아요"));
    return true;
  };
  if (Array.isArray(o.referenceLines))
    o.referenceLines.forEach((r, i) => {
      const x = r && typeof r === "object" ? (r as { x?: unknown }).x : undefined;
      if (!readable(`options.referenceLines[${i}]`, x))
        err(`options.referenceLines[${i}]`, "bad_reference_line", t('A timeline reference line needs x on the time axis, such as { x: 30, label: "Target" } or { x: "2026-03-01" }, so this one is not drawn', '타임라인 기준선에는 { x: 30, label: "목표" }나 { x: "2026-03-01" }처럼 시간 축의 x가 있어야 해요. 이 기준선은 그리지 않아요'));
    });
  if (o.now !== undefined && !readable("options.now", o.now)) err("options.now", "bad_now", t("options.now must be a time in the same form as the data (a number or a date), so the now line is not drawn", "options.now 값은 데이터와 같은 꼴의 시각(숫자나 날짜)이어야 해요. 지금 선은 그리지 않아요"));
}

/**
 * Cohort checks: reads with the same rules as the chart (readCohort). Says what valueType "auto" read the values as (without a size channel),
 * show "count" when people counts are unknown, and the older cohorts left out above COHORT_MAX_CELLS cells
 */
function checkCohort(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  if (!rows) return;
  const m = readCohort(rows, { cohort: fieldOf(enc, "cohort"), period: fieldOf(enc, "period"), value: fieldOf(enc, "value"), size: typeof enc.size === "string" ? enc.size : undefined }, o.valueType);
  if (m.guessed) {
    const retry = t('If that is wrong, set options.valueType to "count", "percent" or "ratio"', '다르면 options.valueType을 "count", "percent", "ratio" 중 하나로 정해 주세요');
    const read =
      m.type === "ratio"
        ? t("Values are read as ratios from 0 to 1 because every value is at most 1", "모든 값이 1 이하라 0~1 비율로 읽었어요")
        : m.type === "percent"
          ? t("Values are read as percents because every value is at most 100", "모든 값이 100 이하라 퍼센트로 읽었어요")
          : t("Values are read as people counts, with each cohort's first period as its size, because some values are above 100", "100보다 큰 값이 있어 사람 수로 읽고 코호트마다 첫 기간 값을 크기로 썼어요");
    warn("options.valueType", "cohort_value_type_guessed", `${read}. ${retry}`);
  }
  if (o.show === "count" && !m.counted) warn("options.show", "cohort_count_unknown", t('options.show "count" needs people counts, but the values are shares and there is no size channel, so cells show shares', 'options.show "count"는 사람 수가 있어야 해요. 값이 비율이고 size 채널이 없어서 칸에 비율을 적어요'));
  if (m.trimmed) {
    const kept = m.cohorts.length;
    warn("data", "cohort_trimmed", t(`${m.total} cells are more than ${COHORT_MAX_CELLS}, so only the most recent ${plural(kept, "cohort")} ${kept === 1 ? "is" : "are"} drawn and ${m.trimmed} older ${m.trimmed === 1 ? "one is" : "ones are"} left out`, `칸이 ${m.total}개라 ${COHORT_MAX_CELLS}칸에 들어가는 최근 코호트 ${kept}개만 그리고 이전 코호트 ${m.trimmed}개는 빼요`));
  }
}

/**
 * Shared by map charts (choropleth, symbol map, flow map): resolves options.map to a map (choose) and reports map objects put in the spec, oversized GeoJSON, values that are not maps,
 * unregistered and missing maps, and empty features, out-of-range coordinates and duplicate ids in GeoJSON. null when there is no map to draw
 */
function checkMapSource(o: Record<string, unknown>, choose: () => MapChoice | null, err: Report, warn: Report, t: (en: string, ko: string) => string): { src: GeoMap | GeoJSONFeatureCollection; keys: (readonly string[])[]; ids: string[]; geoMap: GeoMap | null } | null {
  // Compressed map objects are accepted only in code (map prop, registerMap). A spec takes a registered map name or GeoJSON
  if (isGeoMap(o.map)) {
    err("options.map", "map_object_in_spec", t(`A JSON spec cannot carry a packed map object. Name a registered map (for example ${cellText(o.map.name)}) or pass a GeoJSON FeatureCollection; pass map objects from code through the map prop or registerMap`, `JSON 스펙에는 압축한 지도 객체를 넣을 수 없어요. 등록한 지도 이름(예: ${cellText(o.map.name)})이나 GeoJSON FeatureCollection을 넣어 주세요. 지도 객체는 코드에서 map 프롭이나 registerMap으로 넘겨요`));
    return null;
  }
  if (isFeatureCollection(o.map)) {
    const size = geojsonSize(o.map);
    const { features: maxF, points: maxP } = GEOJSON_LIMITS;
    if (size.features > maxF || size.points > maxP) {
      err("options.map", "map_too_large", t(`The GeoJSON is too large for a spec: ${size.features > maxF ? `${size.features} features (the limit is ${maxF})` : `more than ${maxP} coordinates`}. Simplify it first (for example with mapshaper), or pass it from code through the map prop`, `스펙에 넣기에는 GeoJSON이 너무 커요: ${size.features > maxF ? `지물 ${size.features}개(상한 ${maxF}개)` : `좌표 ${maxP}개 넘음`}. 먼저 단순화(예: mapshaper)하거나 코드에서 map 프롭으로 넘겨 주세요`));
      return null;
    }
  }
  const choice = choose();
  const known = [...new Set([...registeredMaps(), ...BUILTIN_MAPS])];
  const names = known.map((m) => `"${m}"`).join(", ");
  if (!choice) {
    err("options.map", "bad_map", t(`options.map must be "auto", a map name (${names}), a map from ztd-charts/geo or a GeoJSON FeatureCollection`, `options.map 값은 "auto", 지도 이름(${names}), ztd-charts/geo의 지도, GeoJSON FeatureCollection 중 하나여야 해요`));
    return null;
  }
  if ("missing" in choice) {
    const m = choice.missing;
    const how = (x: string) => `import { ${mapExportName(x)} } from "ztd-charts/geo/${x}"; registerMap(${mapExportName(x)})`;
    if (m === "auto") err("options.map", "map_not_loaded", t(`No map is registered, so "auto" has nothing to choose from. Register the map you draw first, for example ${how("world")}. ztd-charts/server, the CLI and the MCP server register every built-in map`, `등록한 지도가 없어서 "auto"가 고를 지도가 없어요. 그릴 지도를 먼저 등록해 주세요. 예: ${how("world")}. ztd-charts/server, CLI, MCP 서버는 내장 지도를 모두 등록해 둬요`));
    else if (BUILTIN_MAPS.includes(m)) err("options.map", "map_not_loaded", t(`The "${m}" map is not registered. Register it before drawing: ${how(m)}`, `"${m}" 지도를 등록하지 않았어요. 그리기 전에 등록해 주세요: ${how(m)}`));
    else {
      const near = closest(m, known);
      err("options.map", "unknown_map", t(`There is no map "${m}".${near ? ` Did you mean "${near}"?` : ""} Maps: ${names}, or pass a GeoJSON FeatureCollection`, `"${m}" 지도는 없어요.${near ? ` "${near}"인가요?` : ""} 지도: ${names}. GeoJSON FeatureCollection도 받아요`));
    }
    return null;
  }
  const src = choice.map;
  let keys: (readonly string[])[];
  let ids: string[];
  let geoMap: GeoMap | null = null;
  if (isFeatureCollection(src)) {
    const g = geojsonShapes(src, typeof o.featureId === "string" ? o.featureId : undefined, typeof o.featureName === "string" ? o.featureName : undefined);
    if (!g.shapes.length) {
      err("options.map", "map_empty", t("The GeoJSON has no Polygon or MultiPolygon feature with coordinates to draw", "GeoJSON에 그릴 좌표가 있는 Polygon, MultiPolygon 지물이 없어요"));
      return null;
    }
    const k = g.skipped.length;
    if (k) warn("options.map", "map_feature_skipped", t(`${plural(k, "feature has", "features have")} no Polygon or MultiPolygon to draw and ${k === 1 ? "is" : "are"} left out (${listText(g.skipped.slice(0, 5).map((i) => `features[${i}]`), k, t)})`, `그릴 Polygon, MultiPolygon이 없는 지물 ${k}개는 빼요(${listText(g.skipped.slice(0, 5).map((i) => `features[${i}]`), k, t)})`));
    if (g.outOfRange) warn("options.map", "map_out_of_range", t(`${plural(g.outOfRange, "coordinate is", "coordinates are")} outside longitude -180 to 180 or latitude -90 to 90. GeoJSON must be in longitude and latitude degrees (EPSG:4326), not projected meters. Latitudes are clamped and longitudes wrapped`, `좌표 ${g.outOfRange}개가 경도 -180~180, 위도 -90~90 밖이에요. GeoJSON은 투영한 미터가 아니라 경위도(도, EPSG:4326)여야 해요. 위도는 범위 안으로 묶고 경도는 감아서 그려요`));
    ids = g.shapes.map((s) => s.id);
    const seen = new Set<string>();
    const twice = [...new Set(ids.filter((id) => seen.size === seen.add(id).size))];
    if (twice.length) warn("options.map", "map_duplicate_id", t(`More than one feature has the id ${quoted(twice, t)}. Rows match the first one. Set options.featureId to a property that is unique`, `id가 ${quoted(twice, t)}인 지물이 여럿이에요. 행은 앞 지물에 맞춰요. 겹치지 않는 속성을 options.featureId로 정해 주세요`));
    keys = g.shapes.map((s) => s.keys);
  } else {
    geoMap = src;
    keys = regionKeys(src);
    ids = src.regions.map((r) => r[0]);
  }
  return { src, keys, ids, geoMap };
}

/**
 * Choropleth checks: options.map ("auto", a map name, a map object, GeoJSON) and unregistered maps, empty features and out-of-range coordinates in GeoJSON, focus,
 * rows that match no region (suggesting close names), rows outside the group and regions that are not drawn (Antarctica), Gwangju and Jeonnam in kr-sido, several rows matching the same region, region names to highlight.
 * Looks only at region labels without projecting the boundaries (so no projection code enters the validator bundle)
 */
function checkChoropleth(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const field = fieldOf(enc, "region");
  const m = checkMapSource(o, () => chooseMap(o.map, () => (rows ?? []).map((r) => (r && typeof r === "object" ? r[field] : undefined))), err, warn, t);
  if (!m) return;
  const { keys, ids, geoMap } = m;
  const focusName = pointFocus(o, geoMap, warn, t);
  const focus = focusName !== undefined ? geoMap?.focus?.[focusName] : undefined;
  const match = geoMap ? mapMatcher(geoMap) : nameMatcher(keys);
  const h = o.highlight;
  if (typeof h === "string" && !HIGHLIGHT_KEYWORDS.includes(h) && match(h) < 0) warn("options.highlight", "highlight_not_found", t(`Could not find a region named "${h}" to highlight`, `강조할 "${h}" 지역을 찾지 못했어요`));
  if (!rows?.length) return;
  const hidden = new Set(geoMap?.hidden ?? []);
  const members = focus ? new Set(focus.ids.split(" ")) : null;
  const merger = mergedAway(geoMap?.name);
  const counts = new Array<number>(ids.length).fill(0);
  const unmatched = new Set<string>();
  const merged = new Set<string>();
  const outside = new Set<string>();
  for (const r of rows) {
    const name = r && typeof r === "object" ? r[field] : undefined;
    if (isBlank(name)) continue;
    const k = match(name);
    if (k < 0) (merger?.is(name) ? merged : unmatched).add(String(name));
    else if (hidden.has(ids[k]) || (members && !members.has(ids[k]))) outside.add(String(name));
    else counts[k]++;
  }
  if (merged.size) warn("encoding.region", "region_merged", t(`${quoted([...merged], t)} ${merged.size === 1 ? "is" : "are"} left out: Gwangju and Jeollanam-do merged into Jeonnam-Gwangju (전남광주통합특별시) on 2026-07-01, so "kr-sido" has one region for both. Combine the two into one row, or for data from before the merger use the tileMap chart with map "kr-sido-2025"`, `${quoted([...merged], t)} 행은 빼고 그려요. 광주와 전남은 2026-07-01에 전남광주통합특별시로 합쳐져서 "kr-sido"에는 지역이 하나예요. 두 값을 한 행으로 합치거나, 통합 전 데이터면 tileMap 차트의 "kr-sido-2025" 격자를 써 주세요`));
  if (outside.size) warn("encoding.region", "region_outside_map", t(`${quoted([...outside], t)} ${outside.size === 1 ? "is" : "are"} not drawn on this map${focus ? ` (outside options.focus "${o.focus}")` : " (Antarctica is left out of the world map)"}, so ${outside.size === 1 ? "it is" : "they are"} left out`, `${quoted([...outside], t)} 행은 이 지도에 그리지 않는 지역이라 빼요${focus ? `(options.focus "${o.focus}" 밖)` : "(세계 지도에서 남극은 빼요)"}`));
  if (unmatched.size) {
    const all = keys.flat();
    // Suggest names only for the first 5 shown (the distance calculation compares against every label, so it is costly)
    const list = [...unmatched].slice(0, 5).map((name) => {
      const near = regionSuggestion(name, all);
      return near ? t(`${cellText(name)} (did you mean "${near}"?)`, `${cellText(name)}("${near}"인가요?)`) : cellText(name);
    });
    const n = unmatched.size;
    warn("encoding.region", "region_unmatched", t(`${plural(n, "region matches", "regions match")} nothing on the map and ${n === 1 ? "is" : "are"} left out: ${listText(list, n, t)}`, `지도에 맞지 않는 지역 ${n}개는 빼고 그려요: ${listText(list, n, t)}`));
  }
  const twice = ids.flatMap((id, i) => (counts[i] > 1 ? [keys[i][1] ?? id] : []));
  if (twice.length) warn("encoding.region", "region_duplicate", t(`More than one row matches ${quoted(twice, t)}. The last row is drawn`, `${quoted(twice, t)}에 맞는 행이 여럿이에요. 마지막 행으로 그려요`));
}

/** focus check for map charts: reports a focus that is not a group of the world map. Returns the name when the focus is usable */
function pointFocus(o: Record<string, unknown>, geoMap: GeoMap | null, warn: Report, t: (en: string, ko: string) => string): string | undefined {
  const ok = typeof o.focus === "string" && geoMap?.focus && Object.hasOwn(geoMap.focus, o.focus);
  if (o.focus !== undefined && !ok) warn("options.focus", "focus_unsupported", t(`options.focus works on the world map only, so it is not used here`, `options.focus는 세계 지도에서만 써서 여기서는 쓰지 않아요`));
  return ok ? (o.focus as string) : undefined;
}

/** Warning for names that match nothing on the map (same form as the choropleth, plus a next step). Names are suggested only for the first 5 shown */
function unmatchedNames(names: Set<string>, d: PlaceDomain, path: string, tail: [string, string], warn: Report, t: (en: string, ko: string) => string) {
  if (!names.size) return;
  const all = d.shapes.flatMap((sh) => sh.keys);
  const list = [...names].slice(0, 5).map((name) => {
    const near = regionSuggestion(name, all);
    return near ? t(`${cellText(name)} (did you mean "${near}"?)`, `${cellText(name)}("${near}"인가요?)`) : cellText(name);
  });
  const n = names.size;
  warn(path, "region_unmatched", t(`${plural(n, "name matches", "names match")} nothing on the map and ${n === 1 ? "is" : "are"} left out: ${listText(list, n, t)}. ${tail[0]}`, `지도에 맞지 않는 이름 ${n}개는 빼고 그려요: ${listText(list, n, t)}. ${tail[1]}`));
}

const domainOf = (src: GeoMap | GeoJSONFeatureCollection, o: Record<string, unknown>, focus: string | undefined) =>
  placeDomain(src, { focus, featureId: typeof o.featureId === "string" ? o.featureId : undefined, featureName: typeof o.featureName === "string" ? o.featureName : undefined });

/**
 * Symbol map checks: data with no position (coordinates or region names), options.map and focus (same checks as the choropleth), out-of-range or non-numeric coordinates (reports when longitude and latitude look swapped),
 * points outside the map, region names that match nothing on the map (there is no city list), values of 0 or less, the cap on individually drawn circles, names to highlight
 */
function checkSymbolMap(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const list = (rows ?? []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const has = (f: string) => list.slice(0, 200).some((r) => hasField(r, f));
  const lonF = fieldOf(enc, "lon");
  const latF = fieldOf(enc, "lat");
  const regF = fieldOf(enc, "region");
  if (list.length && !(has(lonF) && has(latF)) && !has(regF)) {
    err("encoding.lon", "no_location", t(`A symbol map needs a place for each row: longitude and latitude fields (encoding.lon and encoding.lat, "lon" and "lat" by default), or a region field (encoding.region) with names of the map such as countries or US states`, `기호 지도는 행마다 자리가 필요해요: 경도와 위도 필드(encoding.lon, encoding.lat, 기본 "lon", "lat")나 나라, 미국 주 같은 지도의 지역 이름 필드(encoding.region)`));
    return;
  }
  const places = list.map((r) => symbolPlace(toNumber(r[lonF]), toNumber(r[latF]), isBlank(r[regF]) ? "" : String(r[regF])));
  const m = checkMapSource(o, () => choosePlaceMap(o.map, () => places), err, warn, t);
  if (!m) return;
  const focus = pointFocus(o, m.geoMap, warn, t);
  const d = domainOf(m.src, o, focus);
  const sized = typeof enc.size === "string" || has("size");
  const sizeF = fieldOf(enc, "size");
  const labelF = typeof enc.label === "string" ? enc.label : has("label") ? "label" : "name";
  const nameOf = (r: Record<string, unknown>, i: number) => (isBlank(r[labelF]) ? t(`row ${i + 1}`, `${i + 1}행`) : cellText(r[labelF]));
  const invalid: string[] = [];
  let invalidN = 0;
  let swapped = 0;
  const outside: string[] = [];
  let outsideN = 0;
  const unmatched = new Set<string>();
  const outsideRegions = new Set<string>();
  let notPositive = 0;
  let drawn = 0;
  list.forEach((r, i) => {
    const pl = places[i];
    const at = placeIn(d, pl);
    if ("miss" in at) {
      if ("name" in pl) (at.miss === "unmatched" ? unmatched : outsideRegions).add(String(pl.name));
      else if (at.miss === "invalid") {
        if (invalidN++ < 5) invalid.push(nameOf(r, i));
        // If the latitude is out of range but swapping the two gives valid values, they look swapped
        if (validLonLat(pl.lat, pl.lon)) swapped++;
      } else if (outsideN++ < 5) outside.push(nameOf(r, i));
      return;
    }
    const v = sized ? toNumber(r[sizeF]) : 1;
    if (Number.isFinite(v) && v <= 0) notPositive++;
    else if (Number.isFinite(v)) drawn++;
  });
  if (invalidN) {
    const n = invalidN;
    const hint = swapped === n ? t(" Longitude and latitude look swapped: longitude (east-west, -180 to 180) goes in lon and latitude (-90 to 90) in lat", " 경도와 위도가 바뀐 것 같아요: 경도(동서, -180~180)는 lon, 위도(-90~90)는 lat에 넣어 주세요") : "";
    warn("encoding.lat", "point_invalid", t(`${plural(n, "row has", "rows have")} no valid longitude and latitude (longitude -180 to 180, latitude -90 to 90, as numbers) and ${n === 1 ? "is" : "are"} left out: ${listText(invalid, n, t)}.${hint}`, `올바른 경도와 위도(경도 -180~180, 위도 -90~90 숫자)가 없는 행 ${n}개는 빼요: ${listText(invalid, n, t)}.${hint}`));
  }
  if (outsideN) {
    const n = outsideN;
    warn("encoding.lon", "point_outside_map", t(`${plural(n, "point falls", "points fall")} outside the map${focus ? ` (outside options.focus "${focus}")` : ""} and ${n === 1 ? "is" : "are"} left out: ${listText(outside, n, t)}`, `지도 밖 지점 ${n}개는 빼요${focus ? `(options.focus "${focus}" 밖)` : ""}: ${listText(outside, n, t)}`));
  }
  unmatchedNames(unmatched, d, "encoding.region", ["No list of cities ships: give cities longitude and latitude (encoding.lon, encoding.lat)", "도시 목록은 없어요: 도시는 경도와 위도(encoding.lon, encoding.lat)를 넣어 주세요"], warn, t);
  if (outsideRegions.size) warn("encoding.region", "region_outside_map", t(`${quoted([...outsideRegions], t)} ${outsideRegions.size === 1 ? "is" : "are"} not drawn on this map${focus ? ` (outside options.focus "${focus}")` : ""}, so ${outsideRegions.size === 1 ? "it is" : "they are"} left out`, `${quoted([...outsideRegions], t)} 행은 이 지도에 그리지 않는 지역이라 빼요${focus ? `(options.focus "${focus}" 밖)` : ""}`));
  const spike = o.shape === "spike";
  if (notPositive) warn("encoding.size", "size_not_positive", t(`${plural(notPositive, "row has", "rows have")} a size of 0 or less and ${notPositive === 1 ? "is" : "are"} not drawn (${spike ? "spike height" : "circle area"} follows the value)`, `값이 0 이하인 행 ${notPositive}개는 그리지 않아요(${spike ? "스파이크 높이" : "원의 넓이"}가 값을 따라요)`));
  if (drawn > MAX_POINTS) warn("data", "too_many_points", t(`${drawn} places can be drawn, but only the ${MAX_POINTS} largest are, to keep the SVG small. The total, shares and ranks still count every place. Aggregate nearby places first`, `놓을 수 있는 지점이 ${drawn}곳인데 SVG를 작게 두려고 큰 ${MAX_POINTS}곳만 그려요. 합계, 비율, 순위는 모두로 세요. 가까운 지점은 먼저 묶어 주세요`));
  const sr = o.sizeRange;
  if (sr !== undefined && !(Array.isArray(sr) && sr.length === 2 && sr.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0.5 && x <= 200) && sr[0] <= sr[1]))
    warn(
      "options.sizeRange",
      "bad_size_range",
      spike
        ? t("options.sizeRange must be two spike heights in px, smallest first, each from 0.5 to 200, for example [2, 60]. The heights are clamped, and the tallest is at most half the chart height", "options.sizeRange는 작은 값부터 스파이크 높이 두 개(px, 각각 0.5~200)여야 해요. 예: [2, 60]. 범위 안으로 묶고, 가장 높은 스파이크는 차트 높이의 절반까지예요")
        : t("options.sizeRange must be two radii in px, smallest first, each from 0.5 to 200, for example [3, 24]. The radii are clamped, and the largest is at most an eighth of the chart's shorter side", "options.sizeRange는 작은 값부터 반지름 두 개(px, 각각 0.5~200)여야 해요. 예: [3, 24]. 범위 안으로 묶고, 가장 큰 반지름은 차트 짧은 변의 1/8까지예요"),
    );
  const h = o.highlight;
  if (typeof h === "string" && !HIGHLIGHT_KEYWORDS.includes(h) && list.length && !list.some((r) => !isBlank(r[labelF]) && String(r[labelF]) === h)) warn("options.highlight", "highlight_not_found", t(`Could not find a place named "${h}" to highlight`, `강조할 "${h}" 지점을 찾지 못했어요`));
}

/**
 * Flow map checks: options.places shape, options.map and focus, empty names, flows to the same place, values of 0 or less, names with no position (in neither places nor the map),
 * positions outside the map, the cap on individually drawn flows, places to highlight. The same pair in the same direction is summed (as in network and chord)
 */
function checkFlowMap(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const pl = o.places;
  if (pl !== undefined && (!pl || typeof pl !== "object" || Array.isArray(pl))) err("options.places", "bad_places", t(`options.places must be an object of { name: [longitude, latitude] }`, `options.places는 { 이름: [경도, 위도] } 객체여야 해요`));
  const placesObj = pl && typeof pl === "object" && !Array.isArray(pl) ? (pl as Record<string, unknown>) : undefined;
  const list = (rows ?? []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const has = (k: string) => list.slice(0, 200).some((r) => hasField(r, k));
  const sf = typeof enc.source === "string" ? enc.source : has("source") ? "source" : "from";
  const tf = typeof enc.target === "string" ? enc.target : has("target") ? "target" : "to";
  const vf = typeof enc.value === "string" ? enc.value : has("value") ? "value" : null;
  let blank = 0;
  let self = 0;
  let notPositive = 0;
  const pairs: [string, string][] = [];
  const seenPair = new Set<string>();
  const names = new Set<string>();
  for (const r of list) {
    const s = isBlank(r[sf]) ? "" : String(r[sf]).trim();
    const d = isBlank(r[tf]) ? "" : String(r[tf]).trim();
    if (!s || !d) {
      blank++;
      continue;
    }
    if (s === d) {
      self++;
      continue;
    }
    const v = vf ? toNumber(r[vf]) : 1;
    if (Number.isFinite(v) && v <= 0) notPositive++;
    if (!(v > 0) || !Number.isFinite(v)) continue;
    names.add(s).add(d);
    const key = JSON.stringify([s, d]);
    if (!seenPair.has(key)) {
      seenPair.add(key);
      pairs.push([s, d]);
    }
  }
  // Look only at names that appear in the data (unused places are not drawn)
  if (placesObj) {
    const bad = [...names].filter((k) => {
      const e = placeEntry(placesObj, k);
      return e !== null && !validLonLat(e.lon, e.lat);
    });
    if (bad.length) warn("options.places", "bad_place", t(`${quoted(bad, t)} ${bad.length === 1 ? "is" : "are"} not [longitude, latitude] in degrees (longitude -180 to 180, latitude -90 to 90), so ${bad.length === 1 ? "its flows are" : "their flows are"} left out`, `${quoted(bad, t)} 값이 [경도, 위도](경도 -180~180, 위도 -90~90)가 아니라서 그 흐름은 빼요`));
  }
  if (self) warn("encoding.target", "flow_self_link", t(`${plural(self, "row goes", "rows go")} from a place to itself and ${self === 1 ? "is" : "are"} not drawn`, `같은 곳으로 가는 행 ${self}개는 그리지 않아요`));
  if (blank) warn("encoding.source", "flow_blank_place", t(`${plural(blank, "row has", "rows have")} an empty source or target and ${blank === 1 ? "is" : "are"} left out`, `출발지나 도착지가 빈 행 ${blank}개는 빼고 그려요`));
  if (notPositive) warn("encoding.value", "flow_value_not_positive", t(`${plural(notPositive, "row has", "rows have")} a value of 0 or less and ${notPositive === 1 ? "is" : "are"} not drawn`, `값이 0 이하인 행 ${notPositive}개는 그리지 않아요`));
  const m = checkMapSource(o, () => choosePlaceMap(o.map, () => [...names].map((n) => flowPlace(placesObj, n))), err, warn, t);
  if (!m) return;
  const focus = pointFocus(o, m.geoMap, warn, t);
  const d = domainOf(m.src, o, focus);
  const unknown = new Set<string>();
  const outside = new Set<string>();
  const ok = new Set<string>();
  for (const n of names) {
    const at = placeIn(d, flowPlace(placesObj, n));
    if (!("miss" in at)) ok.add(n);
    else if (at.miss === "unmatched") unknown.add(n);
    else if (at.miss === "outside") outside.add(n);
  }
  unmatchedNames(unknown, d, "options.places", ["Add each to options.places as [longitude, latitude], or use region names of the map", "options.places에 [경도, 위도]로 넣거나 지도의 지역 이름을 써 주세요"], warn, t);
  if (outside.size) warn("options.places", "place_outside_map", t(`${quoted([...outside], t)} ${outside.size === 1 ? "is" : "are"} outside the map${focus ? ` (outside options.focus "${focus}")` : ""}, so ${outside.size === 1 ? "its flows are" : "their flows are"} left out`, `${quoted([...outside], t)} 자리는 지도 밖이라${focus ? `(options.focus "${focus}" 밖)` : ""} 그 흐름은 빼요`));
  const drawn = pairs.filter(([s, e]) => ok.has(s) && ok.has(e)).length;
  if (drawn > MAX_FLOWS) warn("data", "too_many_flows", t(`${drawn} flows can be drawn, but only the ${MAX_FLOWS} largest are, to keep the SVG small. The total and shares still count every flow. Combine small flows first`, `그릴 수 있는 흐름이 ${drawn}개인데 SVG를 작게 두려고 큰 ${MAX_FLOWS}개만 그려요. 합계와 비율은 모두로 세요. 작은 흐름은 먼저 묶어 주세요`));
  const h = o.highlight;
  if (typeof h === "string" && !HIGHLIGHT_KEYWORDS.includes(h) && names.size && !names.has(h) && !pairs.some(([s, e]) => `${s} → ${e}` === h)) warn("options.highlight", "highlight_not_found", t(`Could not find a place or flow named "${h}" to highlight`, `강조할 "${h}" 자리나 흐름을 찾지 못했어요`));
}

/**
 * spec.facet checks: object shape, supported charts (line, area, bar, scatter), whether the by field exists in the data (suggesting close names),
 * columns, scale, and how many are left out when there are more than 24 panels. Returns the usable by field name (the duplicate x check looks per panel)
 */
function checkFacet(facet: unknown, type: string, opts: Record<string, unknown>, rows: Record<string, unknown>[] | null, fields: string[], t: (en: string, ko: string) => string, err: Report, warn: Report): string | undefined {
  // Diverging bars fit each side to its own data extent, so no shared value axis can be set. No small multiples (<Chart> also draws a single chart)
  if (type === "bar" && opts.layout === "diverging") err("facet", "facet_unsupported", t('facet does not work with layout "diverging". Draw one diverging bar chart, or split by series', 'facet은 layout "diverging"과 함께 쓰지 않아요. 양쪽 막대 하나로 그리거나 계열로 나눠 주세요'));
  if (!facet || typeof facet !== "object" || Array.isArray(facet)) {
    err("facet", "bad_facet", t('facet must be an object such as { by: "region" }', 'facet은 { by: "region" } 같은 객체여야 해요'));
    return undefined;
  }
  const list = FACET_TYPES.join(", ");
  if (!FACET_TYPES.includes(type)) err("facet", "facet_unsupported", t(`facet works on ${list} charts, not on ${type}`, `facet은 ${list} 차트에서만 써요(지금 ${type})`));
  const { by, columns, scale, ...rest } = facet as Record<string, unknown>;
  for (const k of Object.keys(rest)) warn(`facet.${k}`, "unknown_facet_key", t(`facet has no key "${k}". Keys: by, columns, scale`, `facet에는 "${k}" 키가 없어요. 키: by, columns, scale`));
  if (columns !== undefined && !(Number.isInteger(columns) && (columns as number) >= 1)) err("facet.columns", "bad_facet", t("facet.columns must be a whole number of 1 or more", "facet.columns 값은 1 이상의 정수여야 해요"));
  if (scale !== undefined && scale !== "shared" && scale !== "free") err("facet.scale", "bad_enum", t('facet.scale must be "shared" or "free"', 'facet.scale 값은 "shared"나 "free"여야 해요'));
  if (typeof by !== "string" || !by) {
    err("facet.by", "bad_field", t("facet.by must be a field name (string)", "facet.by 값은 필드 이름(문자열)이어야 해요"));
    return undefined;
  }
  if (!rows?.length) return by;
  if (!rows.slice(0, 200).some((r) => r && typeof r === "object" && hasField(r, by))) {
    const near = closest(by, fields);
    err("facet.by", "field_not_found", t(`Field "${by}" is not in the data.${near ? ` Did you mean "${near}"?` : ""} Available fields: ${fields.join(", ")}`, `"${by}" 필드가 데이터에 없어요.${near ? ` "${near}"인가요?` : ""} 있는 필드: ${fields.join(", ")}`));
    return undefined;
  }
  // Count with the same reads as the drawing side (facetGroups) (dot paths, date values)
  // Missing values ("", null, no field) are grouped into one panel ("(blank)"). Rows are left out only when there are more than 24 panels, so the values and row count left out are reported then
  const read = strGetter<Record<string, unknown>>(by, by);
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    const v = read(r ?? {}, i);
    seen.set(v, (seen.get(v) ?? 0) + 1);
  });
  const n = seen.size;
  if (n > FACET_MAX) {
    const left = [...seen.values()].slice(FACET_MAX).reduce((s, c) => s + c, 0);
    warn("facet.by", "facet_many_panels", t(`"${by}" has ${n} values. Only the first ${FACET_MAX} panels are drawn, so ${plural(n - FACET_MAX, "value is", "values are")} (${plural(left, "row")}) left out`, `"${by}" 값이 ${n}개예요. 앞의 ${FACET_MAX}개 패널만 그려서 ${n - FACET_MAX}개 값(${left}행)은 빠져요`));
  }
  return by;
}

/** Bar race checks: with only one frame nothing moves; when startFrame is not one of the frames, the last frame is drawn */
function checkBarRace(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  if (!rows?.length) return;
  const field = fieldOf(enc, "frame");
  const frames = new Set<string>();
  const nums = new Set<number>();
  for (const r of rows.slice(0, 100_000)) {
    const v = r && typeof r === "object" ? r[field] : undefined;
    if (isBlank(v)) continue;
    // Match frames as text, and also as numbers or dates (the chart reads them in that order)
    frames.add(String(v));
    nums.add(toNumber(v));
    nums.add(toDate(v)?.getTime() ?? NaN);
  }
  if (frames.size === 1) warn("encoding.frame", "single_frame", t(`There is only one step (${cellText([...frames][0])}), so the bars do not move. A bar chart may fit better`, `시점이 하나뿐이라(${cellText([...frames][0])}) 막대가 움직이지 않아요. 막대 차트가 더 맞을 수 있어요`));
  const s = o.startFrame;
  if (s !== undefined && frames.size && !frames.has(String(s)) && !nums.has(toDate(s)?.getTime() ?? NaN) && !nums.has(toNumber(s)))
    warn("options.startFrame", "frame_not_found", t(`options.startFrame ${cellText(s)} is not a step in the data, so the last step is shown first`, `options.startFrame ${cellText(s)} 값이 데이터의 시점에 없어서 마지막 시점을 먼저 보여 줘요`));
}

/**
 * Network checks: rows the chart does not draw as links (rows pointing to themselves, rows with empty names, rows with values below 0) and
 * options.groups (whether group names are strings, names not among the nodes). The shared encoding check reports non-numeric values
 */
function checkNetwork(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  const g = o.groups;
  const groups = g && typeof g === "object" && !Array.isArray(g) ? (g as Record<string, unknown>) : null;
  if (groups) {
    const bad = Object.keys(groups).filter((k) => typeof groups[k] !== "string");
    if (bad.length) warn("options.groups", "network_bad_group", t(`Group names must be strings, so ${quoted(bad, t)} ${bad.length === 1 ? "has" : "have"} no group`, `묶음 이름은 글자여야 해요. ${quoted(bad, t)}에는 묶음이 없어요`));
  }
  if (!rows?.length) return;
  const has = (k: string) => rows.slice(0, 200).some((r) => r && typeof r === "object" && hasField(r, k));
  const sf = typeof enc.source === "string" ? enc.source : has("source") ? "source" : "from";
  const tf = typeof enc.target === "string" ? enc.target : has("target") ? "target" : "to";
  const vf = typeof enc.value === "string" ? enc.value : has("value") ? "value" : null;
  let self = 0;
  let blank = 0;
  let negative = 0;
  const names = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    // Trim leading and trailing spaces, as the chart does
    const s = isBlank(r[sf]) ? "" : String(r[sf]).trim();
    const d = isBlank(r[tf]) ? "" : String(r[tf]).trim();
    if (!s || !d) {
      blank++;
      continue;
    }
    names.add(s).add(d);
    if (s === d) self++;
    else if (vf && toNumber(r[vf]) < 0) negative++;
  }
  if (self) warn("encoding.target", "network_self_link", t(`${plural(self, "row links", "rows link")} a node to itself and ${self === 1 ? "is" : "are"} not drawn`, `노드가 자기 자신으로 가는 행 ${self}개는 그리지 않아요`));
  if (blank) warn("encoding.source", "network_blank_node", t(`${plural(blank, "row has", "rows have")} an empty source or target and ${blank === 1 ? "is" : "are"} left out`, `출발이나 도착이 빈 행 ${blank}개는 빼고 그려요`));
  if (negative) warn("encoding.value", "network_negative_value", t(`${plural(negative, "link has", "links have")} a value below 0 and ${negative === 1 ? "is" : "are"} not drawn. The nodes stay`, `값이 0보다 작은 링크 ${negative}개는 그리지 않아요. 노드는 남아요`));
  if (groups) {
    const unknown = Object.keys(groups).filter((k) => !names.has(k));
    if (unknown.length) warn("options.groups", "network_group_not_found", t(`${quoted(unknown, t)} ${unknown.length === 1 ? "is" : "are"} not a node in the data`, `${quoted(unknown, t)} 노드가 데이터에 없어요`));
  }
}

/**
 * KPI table checks: more than 60 rows (the chart draws the first 60), options.metrics keys that are not rows,
 * and valueBar when rows use different formats or units (the chart draws no bars then)
 */
function checkSparkTable(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  if (!rows?.length) return;
  const lf = fieldOf(enc, "label");
  // Same names as the chart reads (prepSeries): the text of the label cell, "" when empty
  const names = uniq(rows.flatMap((r) => (r && typeof r === "object" ? [String(r[lf] ?? "")] : [])));
  const extra = names.length - 60;
  if (extra > 0) warn("encoding.label", "too_many_rows", t(`${names.length} rows: a KPI table draws the first 60, so ${plural(extra, "row is", "rows are")} left out`, `줄이 ${names.length}개예요. 지표 표는 앞의 60줄만 그려서 ${extra}줄은 빠져요`));
  const metrics = o.metrics && typeof o.metrics === "object" && !Array.isArray(o.metrics) ? (o.metrics as Record<string, unknown>) : {};
  const unknown = Object.keys(metrics).filter((k) => !names.includes(k));
  if (unknown.length) warn("options.metrics", "metric_not_found", t(`${quoted(unknown, t)} ${unknown.length === 1 ? "is" : "are"} not a row in the data`, `${quoted(unknown, t)} 줄이 데이터에 없어요`));
  const look = (name: string) => {
    const m = metrics[name] && typeof metrics[name] === "object" ? (metrics[name] as Record<string, unknown>) : {};
    return JSON.stringify([m.format ?? o.format, m.unit ?? o.unit]);
  };
  if (o.valueBar === true && new Set(names.slice(0, 60).map(look)).size > 1)
    warn("options.valueBar", "value_bar_ignored", t("Rows use different formats or units, so the value bars are not drawn", "줄마다 표기나 단위가 달라서 값 막대를 그리지 않아요"));
}

/**
 * Sankey stages from a wide table (encoding.dimensions): fewer than 2 columns is an error, past 6 only the first 6 are drawn, source and target are not used,
 * and columns with more than 12 values are grouped into "Other (n)". The grouping runs the same dimensionLinks as the chart, so the counts match what is drawn
 */
function checkSankeyDimensions(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  if (enc.dimensions === undefined) return;
  const list = fieldList(enc.dimensions);
  const max = SANKEY_MAX_DIMENSIONS;
  if (list.length < 2) err("encoding.dimensions", "bad_dimensions", t(`encoding.dimensions needs 2 or more fields, one per stage column (got ${list.length})`, `encoding.dimensions에는 단계 열마다 필드 하나씩 2개 이상이 필요해요(지금 ${list.length}개)`));
  if (list.length > max) warn("encoding.dimensions", "too_many_dimensions", t(`A Sankey diagram draws up to ${max} stage columns, so only the first ${max} of ${list.length} are used`, `생키 다이어그램은 단계 열을 ${max}개까지 그려요. ${list.length}개 중 앞의 ${max}개만 써요`));
  if (enc.source !== undefined || enc.target !== undefined)
    warn(enc.source !== undefined ? "encoding.source" : "encoding.target", "dimensions_with_links", t("encoding.dimensions is set, so source and target are not used: each row is one path through the dimensions", "encoding.dimensions가 있어서 source와 target은 쓰지 않아요. 행마다 dimensions 열을 지나는 경로 하나예요"));
  const fields = list.slice(0, max).filter((f): f is string => typeof f === "string" && f !== "");
  if (!rows?.length || fields.length < 2) return;
  // Without a value field, each row counts 1 (as the chart reads it)
  const vf = typeof enc.value === "string" ? enc.value : rows.some((r) => r && typeof r === "object" && hasField(r, "value")) ? "value" : null;
  const { grouped } = dimensionLinks(rows, fields.map((f) => strGetter<Record<string, unknown>>(f, f)), vf ? numGetter<Record<string, unknown>>(vf, vf) : () => 1, { blank: "", other: String });
  const keep = SANKEY_MAX_VALUES - 1;
  grouped.forEach((n, k) => {
    if (n) warn("encoding.dimensions", "dimension_grouped", t(`"${fields[k]}" has ${n + keep} values, so the ${keep} with the largest totals stay and the other ${n} are grouped into "Other (${n})"`, `"${fields[k]}" 값이 ${n + keep}개라 합계가 큰 ${keep}개만 두고 나머지 ${n}개는 "기타 ${n}개"로 묶어요`));
  });
}

/**
 * Sankey loops (link rows, not dimensions): a flow back to a node earlier on its path is left out of the drawing, and the chart notes it.
 * The loops come from the same sankeyLoops the chart's layout runs, so the warning names exactly the flows that are left out
 */
function checkSankeyLoops(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, warn: Report, t: (en: string, ko: string) => string) {
  if (enc.dimensions !== undefined || !rows?.length) return;
  const gs = strGetter<Record<string, unknown>>(fieldOf(enc, "source"), "source");
  const gt = strGetter<Record<string, unknown>>(fieldOf(enc, "target"), "target");
  const gv = numGetter<Record<string, unknown>>(fieldOf(enc, "value"), "value");
  const { loops } = sankeyLoops([], rows.map((r, i) => ({ source: gs(r, i), target: gt(r, i), value: gv(r, i) || 0 })));
  if (!loops.length) return;
  const n = loops.length;
  const list = listText(loops.slice(0, 3).map((q) => `${q.source} → ${q.target} ${q.value}`), n, t);
  warn("encoding.target", "sankey_cycle", t(`${plural(n, "flow goes", "flows go")} back to a node earlier on ${n === 1 ? "its" : "their"} path and ${n === 1 ? "is" : "are"} left out of the drawing (${list}). For flows in both directions, use network or chord`, `경로 앞쪽 노드로 되돌아가는 흐름 ${n}개는 빼고 그려요(${list}). 양방향 흐름은 network나 chord로 그려요`));
}

/** Treemap, sunburst: items of 0 or less get no area and are left out without a word (the same rule and wording as nonpositive_slice) */
function checkTreeValues(enc: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  if (!rows) return;
  const { n, list } = nonPositive(enc, rows, t);
  if (n) warn("encoding.value", "nonpositive_value", t(`${plural(n, "item is", "items are")} 0 or less and left out (${list})`, `0 이하인 항목 ${n}개는 빼고 그려요(${list})`));
}

/** Candle rules in the order they are reported, as [name, sign, name]: each one is broken when it holds */
const CANDLE_RULES = [["high", "<", "low"], ["open", ">", "high"], ["open", "<", "low"], ["close", ">", "high"], ["close", "<", "low"]] as const;

/** Candlestick: a row with high below low, or open or close outside high and low, is drawn with high and low stretched over open and close, so its own high and low are lost */
function checkCandles(enc: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  if (!rows) return;
  const f = { open: fieldOf(enc, "open"), high: fieldOf(enc, "high"), low: fieldOf(enc, "low"), close: fieldOf(enc, "close") };
  const ko = { open: "시가", high: "고가", low: "저가", close: "종가" };
  const shown: string[] = [];
  let n = 0;
  rows.forEach((r, i) => {
    const v = { open: toNumber(r?.[f.open]), high: toNumber(r?.[f.high]), low: toNumber(r?.[f.low]), close: toNumber(r?.[f.close]) };
    if (!Number.isFinite(v.high) || !Number.isFinite(v.low)) return;
    // The first broken rule of the row (comparisons with a missing open or close are false)
    const rule = CANDLE_RULES.find(([a, op, b]) => (op === "<" ? v[a] < v[b] : v[a] > v[b]));
    if (!rule) return;
    n++;
    const [a, op, b] = rule;
    if (shown.length < 3) shown.push(t(`row ${i + 1}: ${a} ${v[a]} ${op} ${b} ${v[b]}`, `${i + 1}행: ${ko[a]} ${v[a]} ${op} ${ko[b]} ${v[b]}`));
  });
  const list = listText(shown, n, t);
  if (n) warn("encoding.high", "candle_range", t(`${plural(n, "row has", "rows have")} high below low, or open or close outside high and low, so high and low are drawn stretched over open and close (${list})`, `고가가 저가보다 낮거나 시가·종가가 고가와 저가 밖인 행 ${n}개는 고가와 저가를 시가·종가까지 늘려 그려요(${list})`));
}

/** Radar: an area needs 3 axes or more. With 1 or 2 it is a line or a point, and a bar chart compares the values better. Axes are counted as the chart reads them (a blank cell is an axis too) */
function checkRadar(enc: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  if (!rows?.length) return;
  const af = fieldOf(enc, "axis");
  const n = new Set(rows.map((r) => String(r?.[af] ?? ""))).size;
  if (n < 3) warn("encoding.axis", "radar_few_axes", t(`A radar needs 3 or more axes to draw an area, and the data has ${n}. A bar chart compares ${n === 1 ? "one value" : "two values"} more clearly`, `레이더는 축이 3개 이상이어야 면이 생겨요. 데이터의 축은 ${n}개라 bar가 더 잘 비교돼요`));
}

/** Funnel: each step is usually a part of the one before. A larger step gets a rate above 100% (as the chart reads it: values below 0 count as 0), which often means rows out of order */
function checkFunnel(enc: Record<string, unknown>, rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  if (!rows || rows.length < 2) return;
  const lf = fieldOf(enc, "label");
  const vf = fieldOf(enc, "value");
  const shown: string[] = [];
  let n = 0;
  let prev = NaN;
  for (const r of rows) {
    const v = Math.max(0, toNumber(r?.[vf]) || 0);
    if (prev > 0 && v > prev) {
      n++;
      if (shown.length < 3) shown.push(`${cellText(r?.[lf])} ${Math.round((v / prev) * 100)}%`);
    }
    prev = v;
  }
  const list = listText(shown, n, t);
  if (n) warn("encoding.value", "funnel_growth", t(`${plural(n, "step is", "steps are")} larger than the step before, so the rate is above 100% (${list}). Funnel steps usually shrink: check the order of the rows`, `앞 단계보다 큰 단계가 ${n}개라 전환율이 100%를 넘어요(${list}). 퍼널은 단계마다 줄어드는 게 보통이에요. 행 순서를 확인해 주세요`));
}

/** Gauge: the first row's value and target outside options.min to options.max (unset, the registry defaults 0 and 100) are drawn at the nearer end, so the gauge reads full or empty */
function checkGauge(enc: Record<string, unknown>, o: Record<string, unknown>, defs: readonly OptionDef[], rows: Record<string, unknown>[] | null, t: (en: string, ko: string) => string, warn: Report) {
  const row = rows?.[0];
  if (!row) return;
  const [min, max] = ["min", "max"].map((k) => (typeof o[k] === "number" ? o[k] : defs.find((d) => d.name === k)?.default) as number);
  for (const k of ["value", "target"]) {
    const v = toNumber(row[fieldOf(enc, k)]);
    if (!Number.isFinite(v) || (v >= min && v <= max)) continue;
    const above = v > max;
    const [bound, limit] = above ? ["max", max] : ["min", min];
    warn(`encoding.${k}`, "gauge_out_of_range", t(`${k} ${v} is ${above ? "above" : "below"} ${bound} ${limit}, so it is drawn at the ${above ? "end" : "start"} of the gauge. Change options.${bound} to fit it`, `${k} 값(${v})이 ${bound} ${limit}보다 ${above ? "커서 게이지 끝" : "작아서 게이지 처음"}에 그려요. 범위 안에 넣으려면 options.${bound} 값을 바꿔 주세요`));
  }
}

/** Number channels that are not the measured values the format applies to (positions, sizes, coordinates, ranks, bin edges, counts) */
const NOT_MEASURES = new Set(["x", "size", "volume", "lat", "lon", "rank", "x0", "x1", "count"]);

/**
 * format "percent" shows a value as it is (42 → 42%). When every measured value is between -1 and 1 (not all 0), they are probably ratios (0.43 = 43%),
 * which format "ratio" shows. Fields default to the channel name, as the charts read them. For large tables, only the first 100,000 rows are checked
 */
function checkPercent(channels: { name: string; type?: string }[], enc: Record<string, unknown>, o: Record<string, unknown>, rows: Record<string, unknown>[] | null, fields: string[], t: (en: string, ko: string) => string, warn: Report) {
  if (o.format !== "percent" || !rows?.length) return;
  const cols = channels.filter((c) => c.type === "number" && !NOT_MEASURES.has(c.name)).flatMap((c) => (enc[c.name] === undefined ? (fields.includes(c.name) ? [c.name] : []) : fieldList(enc[c.name]).filter((f): f is string => typeof f === "string")));
  let ex = 0;
  for (let i = 0; i < Math.min(rows.length, 100_000); i++)
    for (const f of cols) {
      const v = toNumber(rows[i]?.[f]);
      if (!Number.isFinite(v)) continue;
      if (Math.abs(v) > 1) return;
      if (!ex) ex = v;
    }
  if (ex) warn("options.format", "percent_looks_like_ratio", t(`format "percent" shows a value as it is (42 → 42%), and every value of ${cols.join(", ")} is between -1 and 1, so ${ex} reads as ${ex}%. If they are ratios (${ex} = ${r2(ex * 100)}%), use format "ratio"`, `format "percent"는 값을 그대로 보여 줘요(42 → 42%). ${cols.join(", ")} 값이 모두 -1~1 사이라 그대로 두면 ${ex}%로 읽혀요. 비율(${ex} = ${r2(ex * 100)}%)이면 format을 "ratio"로 써 주세요`));
}

/**
 * Horizon checks: options.bands above 3 or not a whole number (the shared check reports below 1), and the series count
 * (over HORIZON_MAX_SERIES only the first are drawn; 7 or fewer read faster as a line chart). Series are counted as the chart reads them
 */
function checkHorizon(rows: Record<string, unknown>[] | null, enc: Record<string, unknown>, o: Record<string, unknown>, err: Report, warn: Report, t: (en: string, ko: string) => string) {
  const b = o.bands;
  if (typeof b === "number" && b >= 1 && (b > 3 || !Number.isInteger(b))) err("options.bands", "bad_bands", t(`options.bands must be 1, 2 or 3 (got ${b})`, `options.bands 값은 1, 2, 3 중 하나여야 해요(지금 ${b})`));
  if (!rows?.length) return;
  const wide = Array.isArray(enc.y);
  const sf = typeof enc.series === "string" ? enc.series : null;
  const n = wide ? (enc.y as unknown[]).length : sf ? new Set(rows.map((r) => String(r?.[sf] ?? ""))).size : 1;
  const path = wide || !sf ? "encoding.y" : "encoding.series";
  if (n > HORIZON_MAX_SERIES) warn(path, "too_many_series", t(`A horizon chart draws up to ${HORIZON_MAX_SERIES} series, and the data has ${n}, so only the first ${HORIZON_MAX_SERIES} are drawn`, `호라이즌 차트는 계열을 ${HORIZON_MAX_SERIES}개까지 그려요. 데이터에 ${n}개가 있어서 앞의 ${HORIZON_MAX_SERIES}개만 그려요`));
  else if (n <= 7) warn(path, "few_series", t(`Only ${n} series. With 7 or fewer, a line chart reads faster`, `계열이 ${n}개뿐이에요. 7개 이하면 라인 차트가 더 빨리 읽혀요`));
}

/**
 * Validates a spec. Returns errors (cannot render) and warnings (works but looks suspicious) separately.
 * Messages are English; Korean with { lang: "ko" }. code and path are the same in every language.
 * Korean messages use only the text in this file and META's nameKo, to keep the large Korean tables (locales/ko) out of the default bundle.
 */
export function validateSpec(input: unknown, opts: { rows?: Record<string, unknown>[]; lang?: Lang } = {}): ValidationResult {
  const errors: SpecIssue[] = [];
  const warnings: SpecIssue[] = [];
  const err = (path: string, code: string, message: string) => errors.push({ path, code, message });
  const warn = (path: string, code: string, message: string) => warnings.push({ path, code, message });
  const lang = opts.lang ?? "en";
  /** The English and Korean versions of the same message */
  const t = (en: string, ko: string) => (lang === "ko" ? ko : en);

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    err("", "not_object", t("The spec must be an object shaped like { type, data, encoding }", "스펙은 { type, data, encoding } 모양의 객체여야 해요"));
    return { valid: false, errors, warnings };
  }
  const spec = input as Partial<ChartSpec> & Record<string, unknown>;
  for (const k of Object.keys(spec)) {
    if (["$schema", "type", "data", "encoding", "options", "card", "theme", "look", "facet"].includes(k)) continue;
    // Habits from other libraries: card text at the top level, and Vega-Lite's mark in place of type
    const hint = CARD_KEYS.includes(k) ? t(`. Put it in card: { ${k}: … }`, `. card: { ${k}: … } 안에 넣어 주세요`) : k === "mark" ? t('. The chart is set by type, such as type: "bar"', '. 차트는 type: "bar"처럼 type으로 정해요') : "";
    warn(k, "unknown_key", t(`Unknown key "${k}" is ignored${hint}`, `"${k}" 키는 알 수 없어서 무시해요${hint}`));
  }

  const types = CHARTS.map((c) => c.type).join(", ");
  if (typeof spec.type !== "string" || !spec.type) {
    const vl = vegaLiteHint(spec);
    const tip = vl ? ` ${t(...vl)}.` : "";
    err("type", "missing_type", t(`type is required.${tip} Possible values: ${types}`, `type이 필요해요.${tip} 가능한 값: ${types}`));
    return { valid: false, errors, warnings };
  }
  let def = getChartDef(spec.type);
  if (!def && TYPE_ALIASES[spec.type]) {
    def = getChartDef(TYPE_ALIASES[spec.type]);
    warn("type", "alias", t(`"${spec.type}" is drawn as "${def?.type}"`, `"${spec.type}" 타입은 "${def?.type}" 차트로 그려요`));
  }
  // Up to 0.4, scatter was an alias of bubble, so with a size channel it is drawn as bubble as before (same rule as resolveDef). Hexbin density uses no size, so it stays a scatter (checkHexbin reports it)
  const hexBin = hexBinned(spec.options);
  if (def?.type === "scatter" && !hexBin && spec.encoding && typeof spec.encoding === "object" && (spec.encoding as Record<string, unknown>).size !== undefined) {
    def = getChartDef("bubble");
    warn("type", "alias", t('"scatter" with a size channel is drawn as "bubble"', 'size 채널이 있는 "scatter"는 "bubble" 차트로 그려요'));
  }
  if (!def) {
    const near = closest(spec.type, [...CHARTS.map((c) => c.type), ...Object.keys(TYPE_ALIASES)]);
    const guess = near ? (TYPE_ALIASES[near] ?? near) : null;
    err("type", "unknown_type", t(`Unknown chart "${spec.type}".${guess ? ` Did you mean "${guess}"?` : ""} Possible values: ${types}`, `"${spec.type}" 차트는 없어요.${guess ? ` "${guess}"인가요?` : ""} 가능한 값: ${types}`));
    return { valid: false, errors, warnings };
  }
  const chartName = lang === "ko" ? (META[def.type]?.nameKo ?? def.name) : def.name;

  // data
  /** Whether every row is an object. Otherwise reports the first bad row */
  const shaped = (list: unknown[], path: string) => {
    const bad = list.findIndex((r) => !r || typeof r !== "object" || Array.isArray(r));
    if (bad >= 0) err(`${path}[${bad}]`, "bad_row", t("Each row of data must be an object. Convert 2D arrays with fromRows() or use { csv }", "data의 각 행은 객체여야 해요. 2차원 배열은 fromRows()로 바꾸거나 { csv }를 써 주세요"));
    return list as Record<string, unknown>[];
  };
  let rows: Record<string, unknown>[] | null = opts.rows ?? null;
  if (spec.data === undefined) err("data", "missing_data", t("data is required: an array of objects, { values }, { csv } or { url }", "data가 필요해요: 객체 배열, { values }, { csv }, { url } 중 하나"));
  else if (!rows) {
    const d = spec.data as unknown;
    if (Array.isArray(d)) rows = shaped(d, "data");
    else if (d && typeof d === "object") {
      const o = d as Record<string, unknown>;
      if ("url" in o) {
        if (typeof o.url !== "string" || !/^(https?:|\/|\.\/|data:)/.test(o.url)) err("data.url", "bad_url", t("data.url must be an http(s) address or a path", "data.url은 http(s) 주소나 경로여야 해요"));
        if (o.format !== undefined && !["json", "csv", "auto"].includes(String(o.format))) err("data.format", "bad_format", t('data.format must be "json" | "csv" | "auto"', 'data.format은 "json" | "csv" | "auto" 중 하나여야 해요'));
      } else if ("csv" in o) {
        if (typeof o.csv !== "string") err("data.csv", "bad_csv", t("data.csv must be a string", "data.csv는 문자열이어야 해요"));
        else rows = parseCSV(o.csv);
      } else if ("values" in o) {
        if (!Array.isArray(o.values)) err("data.values", "bad_values", t("data.values must be an array", "data.values는 배열이어야 해요"));
        else rows = shaped(o.values, "data.values");
      } else err("data", "bad_data", t("data must be an array of objects, { values }, { csv } or { url }", "data는 객체 배열, { values }, { csv }, { url } 중 하나여야 해요"));
    } else err("data", "bad_data", t(`data has the wrong shape (${typeOf(d)})`, `data 형식이 맞지 않아요(${typeOf(d)})`));
  }
  if (rows && rows.length === 0) warn("data", "empty", t("data is empty. The chart draws its empty state", "data가 비어 있어요. 빈 상태로 그려요"));

  // encoding
  const enc = (spec.encoding ?? {}) as Record<string, unknown>;
  if (spec.encoding !== undefined && (typeof spec.encoding !== "object" || Array.isArray(spec.encoding))) err("encoding", "bad_encoding", t("encoding must be an object of { channel: field name }", "encoding은 { 채널: 필드 이름 } 객체여야 해요"));
  const fields = rows && rows.length ? Array.from(new Set(rows.slice(0, 200).flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))) : [];
  const names = def.encoding.map((c) => c.name);
  for (const k of Object.keys(enc)) {
    if (!names.includes(k) && !(hexBin && def.type === "scatter" && k === "size")) {
      const near = closest(k, names);
      // A color channel is how other libraries split series, so it gets how this library colors instead of a near name
      const hint = COLOR_WORD.test(k)
        ? `${names.includes("series") ? t(" Put the field that splits the data in series.", " 데이터를 나누는 필드는 series에 넣어요.") : ""} ${t(...COLOR_HINT)}.`
        : near
          ? t(` Did you mean "${near}"?`, ` "${near}"인가요?`)
          : "";
      warn(`encoding.${k}`, "unknown_channel", t(`${chartName} has no channel "${k}".${hint} Available channels: ${names.join(", ")}`, `${chartName}에는 "${k}" 채널이 없어요.${hint} 가능한 채널: ${names.join(", ")}`));
    }
  }
  // The histogram needs different channels depending on row shape: value for raw rows; x0, x1, count for pre-binned rows
  const binned = def.type === "histogram" && isPreBinned(rows?.find((r) => r && typeof r === "object"), enc.value, enc.count);
  // Sankey needs source, target and value only for link rows. With dimensions (a wide table), value is optional and each row counts 1 without it
  const needed = def.type === "sankey" ? (enc.dimensions === undefined ? ["source", "target", "value"] : []) : def.type !== "histogram" ? null : binned ? ["x0", "x1", "count"] : ["value"];
  for (const c of def.encoding) {
    const v = enc[c.name];
    if (v === undefined) {
      if (c.required || needed?.includes(c.name)) {
        // Can be omitted when the field has the default name (the channel name)
        if (fields.includes(c.name)) continue;
        if (!fields.length) warn(`encoding.${c.name}`, "missing_channel_default", t(`encoding.${c.name} is missing, so the "${c.name}" field is used`, `encoding.${c.name} 값이 없어서 "${c.name}" 필드를 써요`));
        else err(`encoding.${c.name}`, "missing_channel", t(`encoding.${c.name} (${c.description}) is required. Data fields: ${fields.join(", ")}`, `encoding.${c.name} 값이 필요해요. 데이터 필드: ${fields.join(", ")}`));
      }
      continue;
    }
    const list = Array.isArray(v) ? v : [v];
    if (Array.isArray(v) && !c.multi) err(`encoding.${c.name}`, "not_multi", t(`encoding.${c.name} takes a single field`, `encoding.${c.name}에는 필드 하나만 넣어요`));
    for (const f of list) {
      if (typeof f !== "string" || !f) {
        // Vega-Lite writes a channel as { field: "month" }; here it is the name itself
        const inner = vegaField(f);
        err(`encoding.${c.name}`, "bad_field", t(`encoding.${c.name} must be a field name (string)${inner ? `: write "${inner}", not { field: "${inner}" }` : ""}`, `encoding.${c.name} 값은 필드 이름(문자열)이어야 해요${inner ? `. { field: "${inner}" } 대신 "${inner}"로 써 주세요` : ""}`));
        continue;
      }
      if (!rows || !rows.length) continue;
      const sample = rows.slice(0, 200);
      const present = sample.filter((r) => r && typeof r === "object" && hasField(r, f));
      if (!present.length) {
        const near = closest(f, fields);
        err(`encoding.${c.name}`, "field_not_found", t(`Field "${f}" is not in the data.${near ? ` Did you mean "${near}"?` : ""} Available fields: ${fields.join(", ")}`, `"${f}" 필드가 데이터에 없어요.${near ? ` "${near}"인가요?` : ""} 있는 필드: ${fields.join(", ")}`));
        continue;
      }
      const vals = present.map((r) => r[f]).filter((x) => x !== null && x !== undefined && x !== "");
      if (c.type === "number" && vals.length) {
        // Cells that cannot be read as numbers ("n/a", "#N/A", "-") are drawn as empty. A column counts as non-numeric only when over half of it is text
        let bad = 0;
        const examples: string[] = [];
        sample.forEach((r, i) => {
          const x = r && typeof r === "object" ? r[f] : undefined;
          if (isBlank(x) || Number.isFinite(toNumber(x))) return;
          bad++;
          if (examples.length < 3) examples.push(t(`row ${i + 1} ${cellText(x)}`, `${i + 1}행 ${cellText(x)}`));
        });
        const ok = 1 - bad / vals.length;
        if (ok < 0.5) err(`encoding.${c.name}`, "not_numeric", t(`Field "${f}" must be numeric (${Math.round(ok * 100)}% of values read as numbers)`, `"${f}" 필드는 숫자여야 해요(숫자로 읽히는 값 ${Math.round(ok * 100)}%)`));
        else if (bad) {
          const list = listText(examples, bad, t);
          const part = rows.length > sample.length;
          warn(
            `encoding.${c.name}`,
            "some_not_numeric",
            t(
              `${plural(bad, "value")} in "${f}"${part ? ` (first ${sample.length} rows)` : ""} ${bad === 1 ? "is" : "are"} not a number and drawn as a gap (${list})`,
              `${part ? `앞 ${sample.length}행 중 ` : ""}"${f}" 값 ${bad}개는 숫자가 아니라 빈 칸으로 그려요(${list})`,
            ),
          );
        }
      }
      if (c.type === "date" && vals.length) {
        const ok = vals.filter((x) => toDate(x)).length / vals.length;
        if (ok < 0.8) err(`encoding.${c.name}`, "not_date", t(`Field "${f}" must be a date (for example "2025-03-15")`, `"${f}" 필드는 날짜여야 해요(예: "2025-03-15")`));
      }
    }
  }

  // The names that say what they are themselves, the ones "auto" goes by (an estimate for hatch, a plan for hollow): categories or slices, then series (an area chart hatches series only)
  const namesThat = (says: (name: string) => boolean): string[] => {
    const column = (f: unknown) => (typeof f === "string" ? (rows ?? []).slice(0, 2000).map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>)[f] : undefined)) : []);
    const named = [...(def.type === "area" ? [] : column(enc.x ?? enc.label)), ...column(enc.series), ...Object.values(enc).flatMap((v) => (Array.isArray(v) ? v : []))];
    return [...new Set(named.filter((x): x is string => typeof x === "string" && says(x)))];
  };
  // options
  const options = spec.options;
  if (options !== undefined && (typeof options !== "object" || options === null || Array.isArray(options))) err("options", "bad_options", t("options must be an object", "options는 객체여야 해요"));
  else if (options) {
    const defs = [...def.options, ...COMMON_OPTIONS];
    const optNames = defs.map((o) => o.name);
    // Option names from other libraries: stacking is layout "stacked" (bar) or stack "stacked" (area), and colors come from the theme
    const stackOpt = def.options.find((o) => (o.name === "layout" || o.name === "stack") && o.enum?.includes("stacked"));
    for (const [k, v] of Object.entries(options)) {
      const o = defs.find((d) => d.name === k);
      if (!o && k === "yScale" && (def.type === "area" || def.type === "bar")) {
        warn(`options.${k}`, "unknown_option", t(`${chartName} has no option "yScale": its length from 0 is the value, so it has no log scale. Use line, scatter or bubble with yScale "log"`, `${chartName}에는 "yScale" 옵션이 없어요. 0부터의 길이가 값이라 로그 눈금을 쓰지 않아요. 로그 눈금은 line, scatter, bubble에서 yScale "log"로 써요`));
        continue;
      }
      if (!o) {
        const near = closest(k, optNames);
        const hint = /^stack(ed|ing)?$/i.test(k) && stackOpt ? t(`. To stack, set ${stackOpt.name}: "stacked"`, `. 쌓으려면 ${stackOpt.name}: "stacked"로 써요`) : COLOR_WORD.test(k) ? `. ${t(...COLOR_HINT)}` : near ? t(`. Did you mean "${near}"?`, `. "${near}"인가요?`) : "";
        warn(`options.${k}`, "unknown_option", t(`${chartName} has no option "${k}"${hint}`, `${chartName}에는 "${k}" 옵션이 없어요${hint}`));
        continue;
      }
      const vt = typeOf(v);
      const bad = (en: string, ko: string) => err(`options.${k}`, "bad_option_type", t(`options.${k} must be ${en} (got ${vt})`, `options.${k} 값은 ${ko} 해요(지금 ${vt})`));
      if (o.type === "number") {
        if (vt !== "number" || !Number.isFinite(v as number)) bad("a number", "숫자여야");
        else {
          if (o.min !== undefined && (v as number) < o.min) err(`options.${k}`, "out_of_range", t(`options.${k} must be at least ${o.min}`, `options.${k} 값은 ${o.min} 이상이어야 해요`));
          if (o.max !== undefined && (v as number) > o.max) err(`options.${k}`, "out_of_range", t(`options.${k} must be at most ${o.max}`, `options.${k} 값은 ${o.max} 이하여야 해요`));
        }
      } else if (o.type === "string" && vt !== "string") bad("a string", "문자열이어야");
      // Color options such as upColor and downColor also go into the legend, so they get the same check as legend colors
      else if (o.type === "string" && /Color$/.test(k) && !isSafeStyleValue(v)) err(`options.${k}`, "bad_option_color", t(`options.${k} must be a theme token ("accent") or a CSS color`, `options.${k} 값은 테마 토큰("accent")이나 CSS 색이어야 해요`));
      else if (o.type === "boolean" && vt !== "boolean") bad("true or false", "true나 false여야");
      else if (o.type === "tooltip" && vt !== "boolean" && !(vt === "object" && Object.keys(v as object).length === 1 && typeof (v as { template?: unknown }).template === "string"))
        bad('true, false or { template: "…" }', 'true, false, { template: "…" } 중 하나여야');
      else if (o.type === "array" && vt !== "array") bad("an array", "배열이어야");
      // Number arrays with a fixed item count (box plot whiskers and the like) are checked for count and range. The consumer sorts out the order
      else if (o.type === "array" && o.length !== undefined && !isNumberTuple(v as number[], o))
        err(`options.${k}`, "bad_option_items", t(`options.${k} must be ${o.length} numbers from ${o.min} to ${o.max}`, `options.${k} 값은 ${o.min}~${o.max} 사이 숫자 ${o.length}개여야 해요`));
      else if (o.type === "object" && vt !== "object") bad("an object", "객체여야");
      else if (o.type === "annotations" && vt !== "array") bad("an array", "배열이어야");
      else if (o.type === "annotations")
        (v as unknown[]).forEach((a, i) => {
          const issue = annotationIssue(a);
          if (issue) err(`options.${k}[${i}]`, "bad_annotation", t(...issue));
        });
      else if (o.type === "enum" && !(o.enum ?? []).includes(String(v))) {
        const choices = (o.enum ?? []).map((e) => `"${e}"`).join(" | ");
        err(`options.${k}`, "bad_enum", t(`options.${k} must be one of ${choices}`, `options.${k} 값은 ${choices} 중 하나여야 해요`));
      } else if (o.type === "format" && !(vt === "object" || ["number", "integer", "percent", "ratio", "compact", "currency", "decimal"].includes(String(v)))) err(`options.${k}`, "bad_format", t('format must be "number" | "integer" | "percent" | "ratio" | "compact" | "currency" | "decimal" or an Intl options object', 'format 값은 "number" | "integer" | "percent" | "ratio" | "compact" | "currency" | "decimal" 중 하나이거나 Intl 옵션 객체여야 해요'));
      else if (o.type === "format" && vt === "object") {
        // Options Intl rejects (style: "currency" without a currency code and the like) are reported here, before they throw at render time
        const { prefix: _p, suffix: _s, ...nfo } = v as Record<string, unknown>;
        try {
          new Intl.NumberFormat("en-US", nfo as Intl.NumberFormatOptions);
        } catch (e) {
          err(`options.${k}`, "bad_format", t(`options.${k} is not valid Intl.NumberFormat options: ${(e as Error).message}`, `options.${k} 값을 Intl.NumberFormat 옵션으로 쓸 수 없어요: ${(e as Error).message}`));
        }
      } else if (o.type === "highlight" && !(vt === "number" || vt === "string" || (vt === "array" && (v as unknown[]).every((x) => typeof x === "number" || typeof x === "string")))) bad("an index, a name or an array of them", "인덱스나 이름, 또는 그 배열이어야");
    }
    // A reference line needs a numeric y (value, a unit count, for the waffle half circle) to be drawn (a wrong key such as { value: 30 } draws nothing)
    // Timeline reference lines are x values on the time axis (checkTimeline)
    if (Array.isArray(options.referenceLines) && def.type !== "timeline" && def.options.some((o) => o.name === "referenceLines")) {
      const key = def.type === "waffle" ? "value" : "y";
      options.referenceLines.forEach((r, i) => {
        const y = r && typeof r === "object" ? (r as Record<string, unknown>)[key] : undefined;
        if (!(typeof y === "number" && Number.isFinite(y))) err(`options.referenceLines[${i}]`, "bad_reference_line", t(`A reference line needs a number ${key}, such as { ${key}: 30, label: "Target" }, so this one is not drawn`, `기준선에는 { ${key}: 30, label: "목표" }처럼 숫자 ${key}가 있어야 해요. 이 기준선은 그리지 않아요`));
      });
    }
    if (def.type === "bar" && options.orientation === "horizontal" && Array.isArray(options.annotations) && options.annotations.length)
      warn("options.annotations", "annotations_ignored", t("Annotations are drawn on vertical bars only", "주석은 세로 막대에서만 그려요"));
    // When a {name} in the tooltip template is not a data column, that line is always dropped
    const template = specTemplate(spec);
    if (template && fields.length)
      for (const [, raw] of template.matchAll(TEMPLATE_SLOT)) {
        const n = raw.trim();
        if (TEMPLATE_NAMES.includes(n) || fields.includes(n)) continue;
        const near = closest(n, fields);
        warn("options.tooltip", "tooltip_field_not_found", t(`{${n}} is not a column of data, so lines with it are left out.${near ? ` Did you mean {${near}}?` : ""}`, `{${n}} 열이 데이터에 없어서 그 칸이 든 줄은 빼요.${near ? ` {${near}}인가요?` : ""}`));
      }
    if (def.type === "bar" && (enc.line as string[] | undefined)?.length && (options.orientation === "horizontal" || options.layout === "percent"))
      warn("encoding.line", "line_ignored", t('encoding.line is drawn on vertical bars only, not with layout "percent"', 'encoding.line 선은 세로 막대에만 그리고 layout "percent"에는 그리지 않아요'));
    if (typeof options.locale === "string") {
      try {
        Intl.getCanonicalLocales(options.locale.replace(/_/g, "-"));
      } catch {
        err("options.locale", "bad_locale", t(`options.locale "${options.locale}" is not a locale. Use a tag such as "en-US" or "ko-KR"`, `options.locale "${options.locale}" 값은 로캘이 아니에요. "en-US", "ko-KR" 같은 값을 써 주세요`));
      }
    }
    // Map charts find regions to highlight by region label (checkTileMap, checkChoropleth). Trees find them by node name and path (checkTree)
    if (rows && rows.length && def.group !== "map" && def.type !== "tree" && typeof options.highlight === "string" && !HIGHLIGHT_KEYWORDS.includes(options.highlight)) {
      const h = options.highlight;
      // In a wide table (y is an array of columns), column names are series names. They can be highlighted even though they are not data values
      const seriesColumn = Object.values(enc).some((v) => Array.isArray(v) && v.includes(h));
      const seen = seriesColumn || rows.slice(0, 2000).some((r) => r && typeof r === "object" && Object.values(r).some((x) => String(x) === h));
      if (!seen) warn("options.highlight", "highlight_not_found", t(`Could not find "${h}" to highlight among the data values`, `강조할 "${h}" 값을 데이터에서 찾지 못했어요`));
    }
    // Hatch and hollow names are found the same way: a data value (a category or a series) or a column name of a wide table. A name that matches nothing draws nothing
    for (const k of ["hatch", "hollow"]) {
      const list = options[k];
      if (!(rows && rows.length && Array.isArray(list) && def.options.some((o) => o.name === k))) continue;
      const hollow = k === "hollow";
      // An area chart hatches series only, so there the name must be in the series column
      const only = def.type === "area" ? [enc.series] : null;
      const cells = (r: unknown): unknown[] => (r && typeof r === "object" ? (only ? only.map((f) => (r as Record<string, unknown>)[f as string]) : Object.values(r)) : []);
      const inRow = (r: unknown, h: string) => cells(r).some((x) => String(x) === h);
      // "forecast" needs a forecast annotation to name a range. In hollow "last" and "forecast" are only names
      const fore = Array.isArray(options.annotations) && options.annotations.some((a) => (a as { type?: unknown } | null)?.type === "forecast");
      const missing = list.filter((h): h is string => typeof h === "string" && h !== HATCH_AUTO && (hollow || (h !== HATCH_LAST && !(fore && h === HATCH_FORECAST))) && !Object.values(enc).some((v) => Array.isArray(v) && v.includes(h)) && !rows.slice(0, 2000).some((r) => inRow(r, h)));
      if (missing.length)
        warn(
          `options.${k}`,
          `${k}_not_found`,
          hollow ? t(`Could not find ${quoted(missing, t)} to draw hollow among the data values`, `빈 막대로 그릴 ${quoted(missing, t)} 값을 데이터에서 찾지 못했어요`) : t(`Could not find ${quoted(missing, t)} to hatch among the ${only ? "series" : "data values"}`, `빗금으로 그릴 ${quoted(missing, t)} ${only ? "계열" : "값"}을 데이터에서 찾지 못했어요`),
        );
      // "auto" with nothing to choose from: for hollow no name that is a plan, for hatch no forecast annotation and no name that marks an estimate
      if (hollow && list.includes(HATCH_AUTO) && !namesThat(saysPlanned).length)
        warn("options.hollow", "hollow_not_found", t('"auto" found nothing to draw hollow: no name that is a plan, a target or a budget ("Plan", "2026 plan", "Q4 target")', '"auto"로 빈 막대를 그릴 곳을 찾지 못했어요. 계획, 목표, 예산을 뜻하는 이름("Plan", "2026 plan", "4분기 목표")이 없어요'));
      if (!hollow && list.includes(HATCH_AUTO) && !fore && !namesThat(saysNotFinal).length)
        warn("options.hatch", "hatch_not_found", t('"auto" found nothing to hatch: no forecast annotation, and no name that marks an estimate ("2025E", "Q4 (est.)", "Forecast")', '"auto"로 빗금을 그릴 곳을 찾지 못했어요. 예측 주석이 없고, 예상치임을 알리는 이름("2025E", "4분기(예상)", "Forecast")도 없어요'));
    }
  }

  if (def.type === "skyline")
    skylineIssues(rows, enc, options, fields, (isError, path, code, [en, ko]) => (isError ? err : warn)(path, code, t(en, ko)));

  const optsObj = options && typeof options === "object" && !Array.isArray(options) ? (options as Record<string, unknown>) : {};
  // No hatch option on a chart that takes one, and names that say they are estimates: the stripes are worth a hint. hatch: [] says no and ends it
  if (rows && rows.length && optsObj.hatch === undefined && def.options.some((o) => o.name === "hatch")) {
    const found = namesThat(saysNotFinal);
    const many = found.length > 1;
    if (found.length)
      warn("options.hatch", "hatch_suggested", t(`${quoted(found, t)} ${many ? "look like estimates" : "looks like an estimate"}. hatch: ["auto"] sets ${many ? "them" : "it"} apart with stripes (hatch: [] keeps ${many ? "them" : "it"} plain and ends this hint)`, `${quoted(found, t)} 이름이 예상치로 보여요. hatch: ["auto"]를 넣으면 빗금으로 구분해요(그대로 두려면 hatch: [])`));
  }
  // A legend line for the stripes or the hollow marks needs them, and a card whose legend is not written out by hand
  for (const [label, k, what, ko] of [
    ["hatchLabel", "hatch", "stripes", "빗금"],
    ["hollowLabel", "hollow", "hollow marks", "빈 막대"],
  ])
    if (typeof optsObj[label] === "string" && def.options.some((o) => o.name === label) && !(Array.isArray(optsObj[k]) && (optsObj[k] as unknown[]).length && spec.card && !Array.isArray(spec.card.legend)))
      warn(`options.${label}`, `${k}_label_unused`, t(`${label} adds a line for the ${what} to the card legend, so it needs a ${k} option and card (a card.legend written as a list is used as written)`, `${label}은 카드 범례에 ${ko} 뜻을 한 줄 넣어서 ${k} 옵션과 card가 있어야 해요(목록으로 적은 card.legend는 적은 그대로 써요)`));
  const facetBy = spec.facet === undefined ? undefined : checkFacet(spec.facet, def.type, optsObj, rows, fields, t, err, warn);
  if (def.type === "line" || def.type === "area") checkBand(def.type, enc, optsObj, rows, t, err, warn);
  if (def.type === "bar") checkErrorBars(enc, optsObj, rows, t, warn);
  // The charts that sum rows with the same x are the ones with an aggregate option
  // The bar race sums rows with the same frame and item (label), the KPI table rows with the same period and row name (label)
  if (def.type === "barRace") checkDuplicates({ x: fieldOf(enc, "frame"), series: fieldOf(enc, "label") }, optsObj, rows, t, warn, undefined, "encoding.frame");
  else if (def.type === "sparkTable") checkDuplicates({ x: fieldOf(enc, "x"), series: fieldOf(enc, "label") }, optsObj, rows, t, warn);
  else if (def.options.some((o) => o.name === "aggregate")) checkDuplicates(enc, optsObj, rows, t, warn, facetBy);
  if (def.type === "pie" || def.type === "donut") checkSlices(enc, optsObj, rows, t, warn);
  // The donut draws a full ring (360) or a half ring (180). The registry range lets 180 to 360 through, so the values between are named here
  const sweep = optsObj.sweep;
  if (def.type === "donut" && typeof sweep === "number" && sweep > 180 && sweep < 360)
    warn("options.sweep", "bad_sweep", t(`options.sweep is 360 (a full ring) or 180 (a half ring), so ${sweep} is drawn as 360`, `options.sweep 값은 360(원)이나 180(반원)이에요. 다른 값(지금 ${sweep})은 360으로 그려요`));
  if (def.type === "treemap" || def.type === "sunburst") checkTreeValues(enc, rows, t, warn);
  if (def.type === "candlestick") checkCandles(enc, rows, t, warn);
  if (def.type === "radar") checkRadar(enc, rows, t, warn);
  if (def.type === "funnel") checkFunnel(enc, rows, t, warn);
  if (def.type === "gauge") checkGauge(enc, optsObj, def.options, rows, t, warn);
  checkPercent(def.encoding, enc, optsObj, rows, fields, t, warn);
  if (def.type === "slope") checkSlope(enc, optsObj, rows, t, warn);
  // The charts that read dates are the ones with a dayFirst option
  if (def.options.some((o) => o.name === "dayFirst")) checkDates(def.type, enc, optsObj, rows, t, warn);
  if (def.type === "histogram") checkHistogram(rows, enc, optsObj, binned, err, warn, t);
  if (def.type === "tileMap") checkTileMap(rows, enc, optsObj, err, warn, t);
  if (def.type === "barRace") checkBarRace(rows, enc, optsObj, warn, t);
  if (def.type === "network") checkNetwork(rows, enc, optsObj, warn, t);
  if (def.type === "sparkTable") checkSparkTable(rows, enc, optsObj, warn, t);
  if (def.type === "sankey") {
    checkSankeyDimensions(rows, enc, err, warn, t);
    checkSankeyLoops(rows, enc, warn, t);
  }
  if (def.type === "timeline") checkTimeline(rows, enc, optsObj, err, warn, t);
  if (def.type === "tree") checkTree(rows, enc, optsObj, warn, t);
  if (def.type === "choropleth") checkChoropleth(rows, enc, optsObj, err, warn, t);
  if (def.type === "symbolMap") checkSymbolMap(rows, enc, optsObj, err, warn, t);
  if (def.type === "flowMap") checkFlowMap(rows, enc, optsObj, err, warn, t);
  if (def.type === "cohort") checkCohort(rows, enc, optsObj, warn, t);
  if (def.type === "horizon") checkHorizon(rows, enc, optsObj, err, warn, t);
  if (def.type === "bar") checkDiverging(enc, optsObj, rows, t, err, warn);
  if (def.type === "waffle") checkWaffle(enc, optsObj, rows, t, warn);
  if (def.type === "scatter") {
    checkHexbin(enc, optsObj, facetBy !== undefined, t, warn);
    checkPointRanges(enc, optsObj, rows, t, err, warn);
  }
  if (def.options.some((o) => o.name === "yScale")) checkLogScale(enc, optsObj, rows, t, warn);

  // The legend line a hatch of "auto" writes itself when no hatchLabel is given: for a forecast range, or bar categories whose names say they are estimates (legendKey in Chart.tsx)
  // Whether "auto" writes a legend line of its own, and which option does: hatch (a forecast range or estimate categories) or hollow (plan categories)
  const autoFor = (k: string, label: string) => Array.isArray(optsObj[k]) && (optsObj[k] as unknown[]).includes(HATCH_AUTO) && typeof optsObj[label] !== "string";
  const catSays = (says: (name: string) => boolean) => def.type === "bar" && typeof enc.x === "string" && (rows ?? []).slice(0, 2000).some((r) => !!r && typeof r === "object" && says(String((r as Record<string, unknown>)[enc.x as string])));
  const autoKeyLine = () =>
    (def.type === "bar" || def.type === "area") &&
    autoFor("hatch", "hatchLabel") &&
    ((Array.isArray(optsObj.annotations) && optsObj.annotations.some((a) => (a as { type?: unknown } | null)?.type === "forecast")) || catSays(saysNotFinal))
      ? 'hatch "auto"'
      : autoFor("hollow", "hollowLabel") && catSays(saysPlanned)
        ? 'hollow "auto"'
        : "";
  // overlap needs grouped bars with one plan series (hollow, or without it a series named as a plan) and another series to pair it with: say why it draws nothing
  if (def.type === "bar" && typeof optsObj.overlap === "string" && rows && rows.length) {
    const named = Array.isArray(optsObj.hollow) ? optsObj.hollow.map(String) : [HATCH_AUTO];
    const series = Array.isArray(enc.y) ? enc.y.map(String) : typeof enc.series === "string" ? [...new Set(rows.slice(0, 2000).map((r) => String(r && typeof r === "object" ? (r as Record<string, unknown>)[enc.series as string] : "")))] : [];
    const plans = series.filter((s) => named.includes(s) || (named.includes(HATCH_AUTO) && saysPlanned(s) && !catSays(saysPlanned)));
    const why =
      (optsObj.layout ?? "grouped") !== "grouped"
        ? ["it works on grouped bars", "묶은 막대에서만 겹쳐요"]
        : series.length < 2
          ? ["it needs a plan series and an actual series", "계획 계열과 실적 계열이 있어야 해요"]
          : plans.length !== 1
            ? ['it needs one plan series: name it in hollow (["Plan"]) or call the series Plan, Target or Budget', '계획 계열이 하나 있어야 해요. hollow에 이름을 적거나(["Plan"]) 계열 이름을 Plan, Target, Budget으로 지어 주세요']
            : null;
    if (why) warn("options.overlap", "overlap_unused", t(`overlap draws nothing here: ${why[0]}`, `overlap이 그려지지 않아요. ${why[1]}`));
  }

  // card
  if (spec.card !== undefined) {
    if (!spec.card || typeof spec.card !== "object" || Array.isArray(spec.card)) err("card", "bad_card", t("card must be an object", "card는 객체여야 해요"));
    else {
      for (const [k, v] of Object.entries(spec.card)) {
        if (!CARD_KEYS.includes(k)) warn(`card.${k}`, "unknown_card_key", t(`card has no key "${k}"`, `card에는 "${k}" 키가 없어요`));
        else if (["number", "title", "subtitle", "takeaway", "level", "source", "note", "accent"].includes(k) && typeof v !== "string") err(`card.${k}`, "bad_card_value", t(`card.${k} must be a string`, `card.${k} 값은 문자열이어야 해요`));
        else if (k === "download" && typeof v !== "boolean" && !(Array.isArray(v) && v.length && v.every((f) => f === "csv" || f === "svg" || f === "png")))
          err("card.download", "bad_card_value", t('card.download must be true or an array of "csv", "svg", "png"', 'card.download 값은 true 또는 "csv", "svg", "png" 배열이어야 해요'));
        else if (k === "legendPosition" && v !== "below" && v !== "beside") err("card.legendPosition", "bad_card_value", t('card.legendPosition must be "below" or "beside"', 'card.legendPosition 값은 "below" 또는 "beside"여야 해요'));
        else if (k === "legend" && v !== "auto" && v !== "toggle" && !Array.isArray(v)) err("card.legend", "bad_legend", t('card.legend must be "auto", "toggle" or an array of [{ label, color }]', 'card.legend는 "auto", "toggle" 또는 [{ label, color }] 배열이어야 해요'));
        // A toggleable legend works only in charts that can hide series (hidden). With lines over bars, or a legend line that is not a series, a plain legend is drawn
        else if (k === "legend" && v === "toggle" && (!legendToggles(def.type, enc, optsObj) || autoKeyLine())) {
          const why = optsObj.hatchLabel ? "hatchLabel" : optsObj.hollowLabel ? "hollowLabel" : autoKeyLine();
          warn(
            "card.legend",
            "legend_toggle_ignored",
            why && TOGGLES.includes(def.type)
              ? t(`With ${why} the legend has a line that is not a series, so card.legend "toggle" draws a plain legend`, `${why}${why.endsWith('"') ? "가" : "이"} 있으면 범례에 계열이 아닌 줄이 들어가서 card.legend "toggle"도 보통 범례로 그려요`)
              : t('card.legend "toggle" works on line, area, bar, scatter and timeline, so this chart draws a plain legend', 'card.legend "toggle"은 line, area, bar, scatter, timeline에서만 켜고 꺼요. 이 차트는 보통 범례로 그려요'),
          );
        }
        else if (k === "legend" && Array.isArray(v))
          v.forEach((it, i) => {
            const c = it && typeof it === "object" ? (it as { color?: unknown }).color : undefined;
            if (c !== undefined && (typeof c !== "string" || !isSafeStyleValue(c))) err(`card.legend[${i}].color`, "bad_legend_color", t('A legend color must be a theme token ("accent") or a CSS color', '범례 색은 테마 토큰("accent")이나 CSS 색이어야 해요'));
          });
      }
      const { accent, title } = spec.card as { accent?: unknown; title?: unknown };
      if (typeof accent === "string" && typeof title === "string" && !title.includes(accent))
        warn("card.accent", "accent_not_in_title", t(`card.accent "${accent}" is not in the title, so nothing is colored. Use a word from the title`, `card.accent의 "${accent}" 단어가 제목에 없어서 칠하지 않아요. 제목 속 단어를 넣어 주세요`));
    }
  }
  if (spec.theme && typeof spec.theme === "object" && !Array.isArray(spec.theme)) {
    for (const [k, v] of Object.entries(spec.theme)) {
      // name is a label, so there is no character limit (React escapes it, and it does not go into the server SVG)
      if (k === "name" ? typeof v !== "string" : !isSafeStyleValue(v, /family/i.test(k))) err(`theme.${k}`, "bad_theme_value", t(`theme.${k} must be a CSS color, length or font list such as "#0B8FD8", "oklch(…)", "var(--x)" or 18`, `theme.${k} 값은 "#0B8FD8", "oklch(…)", "var(--x)", 18 같은 CSS 색, 길이, 글꼴 목록이어야 해요`));
    }
  } else if (spec.theme !== undefined && spec.theme !== "dark" && spec.theme !== "light") err("theme", "bad_theme", t('theme must be "dark" | "light" or a token object', 'theme은 "dark" | "light" 또는 토큰 객체여야 해요'));

  // look: the same object lookTheme takes. Its accent must be an opaque colour lookTheme can read (and safe in an SVG attribute)
  if (spec.look !== undefined) {
    const look = spec.look as unknown as Record<string, unknown>;
    if (!look || typeof look !== "object" || Array.isArray(look)) err("look", "bad_look", t('look must be an object such as { "mood": "print", "step": 2, "place": "report" }', 'look은 { "mood": "print", "step": 2, "place": "report" } 같은 객체여야 해요'));
    else {
      for (const [k, values] of Object.entries(LOOK_VALUES) as [string, readonly unknown[]][]) {
        if (look[k] !== undefined && !values.includes(look[k])) err(`look.${k}`, "bad_look", t(`look.${k} must be one of ${values.join(", ")}`, `look.${k} 값은 ${values.join(", ")} 중 하나여야 해요`));
      }
      const a = look.accent;
      if (a !== undefined && (typeof a !== "string" || !isSafeStyleValue(a) || (parseColor(a)?.[3] ?? 0) < 1))
        err("look.accent", "bad_look", t('look.accent must be an opaque colour such as "#E4572E" or "rgb(228, 87, 46)"', 'look.accent 값은 "#E4572E", "rgb(228, 87, 46)" 같은 불투명한 색이어야 해요'));
      for (const k of Object.keys(look)) if (k !== "accent" && !Object.hasOwn(LOOK_VALUES, k)) warn(`look.${k}`, "unknown_key", t(`Unknown key "look.${k}" is ignored. look takes mood, step, place, accent, palette and surface`, `"look.${k}" 키는 알 수 없어서 무시해요. look에는 mood, step, place, accent, palette, surface만 써요`));
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/** One issue as text: the path, then the message. Many messages already start with their path ("options.stack must be …"), so the path is not written twice */
export function issueText(e: SpecIssue): string {
  return e.path && e.message.startsWith(e.path) ? e.message : `${e.path || "(spec)"}: ${e.message}`;
}

/** Errors as human-readable lines */
export function formatIssues(r: ValidationResult): string {
  const lines: string[] = [];
  for (const e of r.errors) lines.push(`✗ ${issueText(e)}`);
  for (const w of r.warnings) lines.push(`! ${issueText(w)}`);
  return lines.join("\n");
}
