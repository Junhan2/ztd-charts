import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { Chart, autoLegend, encodingToProps, facetPropsOf, legendKey, resolveDef, specFacet } from "../charts/Chart";
import { FACET_GAP, FACET_LEGEND_H, FACET_ROW_GAP, FACET_TITLE_H, FACET_TITLE_SIZE, planFacets, type FacetInput } from "../core/facet";
import { CARD_INSET, CARD_TEXT, HEADER_LEGEND_GAP, LEGEND_FONT, LEGEND_GAP, LEGEND_LINE, LEGEND_LINE_MARK, LEGEND_MARK, LEGEND_MARK_GAP, LEGEND_ROW_GAP } from "../components/ChartCard";
import { ThemeProvider, makePainter, resolveThemeInput } from "../theme/context";
import { baseCss } from "../core/css";
import { HATCH_OPACITY } from "../core/hatch";
import { hollowFace, legendFill, legendHatchInk, legendHollowEdge } from "../core/palette";
import { DEFAULT_LOCALE } from "../core/format";
import { langOf, type ChartLang } from "../core/i18n";
import { textWidth, truncate } from "../core/text";
import { fetchChartData, readResponse } from "../data/useChartData";
import { themeToCss, type ChartTheme } from "../theme/tokens";
import { lookTheme, withHeatAccent, withSurface } from "../theme/look";
import { levelBadge } from "../spec/labels";
import { capChartSize, nameIn, resolveMeta, specLocale, usesHeatScale, type ChartMeta } from "../spec/meta";
import { inlineRows, issueText, validateSpec } from "../spec/validate";
import type { ChartSpec, SpecFacet } from "../spec/types";
import { registerMap } from "../geo/registry";
import { krSido } from "../geo/kr-sido";
import { usStates } from "../geo/us-states";
import { world } from "../geo/world";

// On the server, every built-in map is registered up front: renderSpecToSVG, the CLI and MCP draw "map": "world" with no setup (not included in the browser bundle)
registerMap(world, usStates, krSido);

export interface RenderOptions {
  /** Total width (px). Default 720 */
  width?: number;
  /** Chart height (px). The chart's default when omitted */
  height?: number;
  /** "dark" (default) | "light" | a token object */
  theme?: "dark" | "light" | Partial<ChartTheme>;
  /** Also draws the card frame (number, title, legend, summary, badge). Default: true when spec.card is set */
  frame?: boolean;
  /** Outer margin (px). Default 24 */
  padding?: number;
  /** Paints the page background color. Default true */
  background?: boolean;
  /**
   * Locale for chart and card text, number format and error messages. "ko" or "ko-*" gives Korean; anything else English.
   * When omitted, the spec's options.locale; failing that, "en-US"
   */
  locale?: string;
}

/** Only { csv } data becomes pre-parsed rows (validation and rendering share the rows, so the CSV is parsed once). Validation reads other shapes directly */
function csvRows(data: unknown): Record<string, unknown>[] | undefined {
  return typeof (data as { csv?: unknown } | null)?.csv === "string" ? (inlineRows(data) ?? undefined) : undefined;
}

/** Spec validation. Throws with the collected reasons when invalid */
function assertValid(spec: ChartSpec, lang: ChartLang, rows?: Record<string, unknown>[]) {
  const v = validateSpec(spec, { lang, rows });
  if (!v.valid) throw new Error(`${lang === "ko" ? "스펙 오류" : "Invalid spec"}: ${v.errors.map(issueText).join("; ")}`);
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Fetches { url } data and returns the spec with it turned into an array of rows. locale is the language of error messages.
 * When fetcher is given, it is used instead of fetch (the CLI passes a fetch with time and size limits)
 */
export async function resolveSpecData(spec: ChartSpec, init?: RequestInit, locale?: string, fetcher?: (url: string) => Promise<Response>): Promise<ChartSpec> {
  const inline = inlineRows(spec.data);
  if (inline) return { ...spec, data: inline };
  const d = spec.data as { url?: string; format?: "json" | "csv" | "auto"; select?: string };
  if (d && typeof d.url === "string") {
    const url = d.url;
    const parse = d.format ?? "auto";
    const rows = await fetchChartData(fetcher ? async () => readResponse(await fetcher(url), parse, url, locale) : url, { parse, select: d.select, init, locale });
    return { ...spec, data: rows as Record<string, unknown>[] };
  }
  return spec;
}

function chartMarkup(spec: ChartSpec, width: number, height: number | undefined, theme: ChartTheme, cssVars: boolean, withCard: boolean, locale: string | undefined): string {
  const s: ChartSpec = withCard ? spec : { ...spec, card: undefined };
  return renderToStaticMarkup(createElement(ThemeProvider, { theme, cssVars }, createElement(Chart, { spec: s, width, height, animate: false, locale })));
}

/** Wraps lines word by word to fit within max width (a longer word gets a line of its own). Kept separate because wrapLines truncates a long word (a source URL) with an ellipsis and drops the rest */
function wrapWords(s: string, max: number, size: number, weight?: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of s.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (line && textWidth(next, size, weight) > max) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/**
 * Like wrapWords, then narrows the width while the line count stays the same, so the lines come out even like the browser card's
 * text-wrap: balance (Chromium balances blocks of up to six lines, so longer text keeps the greedy lines)
 */
function wrapBalanced(s: string, max: number, size: number, weight?: number): string[] {
  const lines = wrapWords(s, max, size, weight);
  if (lines.length < 2 || lines.length > 6) return lines;
  let lo = 0;
  let hi = max;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    if (wrapWords(s, mid, size, weight).length > lines.length) lo = mid;
    else hi = mid;
  }
  return wrapWords(s, hi, size, weight);
}

/**
 * Like wrapWords (each line filled to the width), except that a last line holding a single word takes one more word from the line above,
 * as the browser card's text-wrap: pretty does for the subtitle
 */
function wrapPretty(s: string, max: number, size: number): string[] {
  const lines = wrapWords(s, max, size);
  const n = lines.length;
  if (n < 2 || lines[n - 1].includes(" ")) return lines;
  const above = lines[n - 2].split(" ");
  if (above.length < 3) return lines;
  const last = `${above.pop()} ${lines[n - 1]}`;
  return textWidth(last, size) > max ? lines : [...lines.slice(0, n - 2), above.join(" "), last];
}

/** Inner markup and viewBox size of each chart svg (class="ztd-svg") in the markup. Small multiples have one per panel. The closing tag is found by counting pairs, nested svgs included */
function extractPanels(markup: string): { inner: string; vw: number; vh: number; cls?: string }[] {
  const out: { inner: string; vw: number; vh: number; cls?: string }[] = [];
  const open = /<svg\b[^>]*class="ztd-svg( [^"]*)?"[^>]*>/g;
  const tag = /<svg\b|<\/svg>/g;
  for (let m = open.exec(markup); m; m = open.exec(markup)) {
    let depth = 1;
    let t: RegExpExecArray | null = null;
    tag.lastIndex = open.lastIndex;
    while (depth && (t = tag.exec(markup))) depth += t[0] === "</svg>" ? -1 : 1;
    if (!t) break;
    const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(m[0]);
    // A surface class (ztd-sf-*) travels to the svg that takes the panel's place, so its scoped style still applies
    out.push({ inner: markup.slice(open.lastIndex, t.index), vw: vb ? Number(vb[1]) : 0, vh: vb ? Number(vb[2]) : 0, ...(m[1] ? { cls: m[1].trim() } : {}) });
    open.lastIndex = tag.lastIndex;
  }
  return out;
}

/**
 * Small multiples (spec.facet) as an SVG fragment: places the panel title rows and panel charts with the same layout as the browser's <ChartFacets> (planFacets).
 * Panel charts are taken from markup rendered in one pass, so gradient and clip ids do not collide across panels. at(x, y) is the markup drawn at that position
 */
function facetBody(spec: ChartSpec, facet: SpecFacet, def: ChartMeta, rows: Record<string, unknown>[], width: number, height: number | undefined, theme: ChartTheme, locale: string | undefined, T: Record<keyof ChartTheme, string>): { height: number; at: (x: number, y: number) => string } {
  const type = def.type;
  const markup = chartMarkup({ ...spec, data: rows }, width, height, theme, false, false, locale);
  const panels = extractPanels(markup);
  // The legend shared by all panels (FacetPlan.legend) appears once at the top right of the grid, as in the browser
  const legend = /<svg class="ztd-facet-legend" width="([\d.]+)" height="([\d.]+)"[^>]*>([\s\S]*?)<\/svg>/.exec(markup);
  const top = legend ? FACET_LEGEND_H : 0;
  const loc = locale ?? DEFAULT_LOCALE;
  // Same order as the chart props <Chart> builds: channels, options, rows, width (height) props, locale
  const chartProps = { ...encodingToProps(def, spec.encoding), ...(spec.options ?? {}), data: rows, width, ...(height !== undefined ? { height } : {}), locale };
  const plan = planFacets({ ...facetPropsOf(type, facet, chartProps), width, locale: loc, lang: langOf(loc) } as FacetInput);
  const rowsN = Math.ceil(plan.panels.length / plan.cols);
  const at = (ox: number, oy: number) =>
    (legend ? `<svg x="${ox + width - Number(legend[1])}" y="${oy}" width="${legend[1]}" height="${legend[2]}" overflow="visible">${legend[3]}</svg>` : "") +
    plan.panels
      .map((pn, i) => {
        const x = ox + (i % plan.cols) * (plan.pw + FACET_GAP);
        const y = oy + top + Math.floor(i / plan.cols) * (FACET_TITLE_H + plan.ph + FACET_ROW_GAP);
        const fill = pn.isPicked ? T.accentText : plan.isPanelPick ? T.muted : T.ink;
        const lastW = pn.last !== undefined ? textWidth(pn.last, FACET_TITLE_SIZE, 700) + 8 : 0;
        const svg = panels[i];
        const text = (tx: number, s: string, end?: boolean) => `<text x="${tx}" y="${y + 16.5}"${end ? ' text-anchor="end"' : ""} font-size="${FACET_TITLE_SIZE}" font-weight="700" fill="${fill}">${esc(s)}</text>`;
        return (
          `<g data-facet="${esc(pn.value)}">` +
          text(x, truncate(pn.label, plan.pw - lastW, FACET_TITLE_SIZE, 700)) +
          (pn.last !== undefined ? text(x + plan.pw, pn.last, true) : "") +
          (svg ? `<svg x="${x}" y="${y + FACET_TITLE_H}" width="${plan.pw}" height="${plan.ph}" viewBox="0 0 ${svg.vw || plan.pw} ${svg.vh || plan.ph}" overflow="visible"${svg.cls ? ` class="${esc(svg.cls)}"` : ""}>${svg.inner}</svg>` : "") +
          `</g>`
        );
      })
      .join("");
  return { height: top + rowsN * (FACET_TITLE_H + plan.ph) + Math.max(0, rowsN - 1) * FACET_ROW_GAP, at };
}

/** One chart svg. The closing tag is found by counting pairs, so it does not run on into icon svgs inside HTML buttons outside the chart (the bar race's play button) */
function extractSvg(markup: string): { inner: string; vw: number; vh: number; cls?: string } | null {
  const panel = extractPanels(markup)[0];
  if (panel) return panel;
  const m = /<svg([^>]*)>([\s\S]*)<\/svg>/.exec(markup);
  if (!m) return null;
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(m[1]);
  return { inner: m[2], vw: vb ? Number(vb[1]) : 0, vh: vb ? Number(vb[2]) : 0 };
}

/** Upper limit of the padding render option (px) */
const MAX_PADDING = 200;

/**
 * Per-side limit of a standalone SVG document (px). One side of a chart is at most MAX_CHART_SIZE (10,000), but the document can be larger: small multiples with 24 cells, one per row (up to about 240,800px),
 * charts that grow with the data (a row per horizontal bar), long legends and note lines. Above 250,000px, which even the largest small multiples stay under,
 * the viewBox stays as is and only width and height shrink proportionally, so the whole drawing fits at a smaller size. Below that, the output is the same text as before
 */
export const MAX_DOCUMENT_SIZE = 250_000;

/** The start of the outer <svg> opening tag (size and viewBox). The caller appends the closing ">" and the other attributes */
function svgOpen(W: number, H: number): string {
  const k = Math.min(1, MAX_DOCUMENT_SIZE / Math.max(W, H));
  const fit = (v: number) => (k < 1 ? Math.max(1, Math.floor(v * k)) : v);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fit(W)}" height="${fit(H)}" viewBox="0 0 ${W} ${H}"`;
}

/** The theme a spec draws with: opts.theme, else spec.theme (dark by default), with spec.look laid over it, and the heat scale's accent for a chart drawn on that scale */
function specTheme(spec: ChartSpec, opts: RenderOptions): ChartTheme {
  const base = resolveThemeInput((opts.theme ?? (spec.theme as never)) || "dark");
  // A surface named in JSON (spec.theme, opts.theme) has no renderer yet: withSurface gives it one
  const themed = spec.look ? lookTheme(spec.look, base) : withSurface(base);
  // A brand colour named by the look stays; otherwise the card of a heat-scaled chart follows the scale (number, title accent, level chip)
  return spec.look?.accent === undefined && usesHeatScale(resolveMeta(spec.type)?.type ?? spec.type, spec.options) ? withHeatAccent(themed) : themed;
}

/** A spec as a standalone SVG string. PNG conversion (resvg) uses it as is */
export function renderSpecToSVG(spec: ChartSpec, opts: RenderOptions = {}): string {
  const locale = specLocale(spec, opts.locale);
  const lang = langOf(locale);
  const csv = csvRows(spec.data);
  assertValid(spec, lang, csv);
  // { url } data is not fetched here (this is a synchronous function). Drawn as is, only the loading state would remain
  const rows = csv ?? inlineRows(spec.data);
  if (!rows) throw new Error(lang === "ko" ? "data.url 데이터는 먼저 가져와야 해요. renderSpecToSVG(await resolveSpecData(spec))처럼 resolveSpecData를 먼저 불러 주세요" : "data.url must be fetched first. Call resolveSpecData, as in renderSpecToSVG(await resolveSpecData(spec))");
  const theme = specTheme(spec, opts);
  // The look is already in the theme, so the chart below does not apply it a second time
  if (spec.look) spec = { ...spec, look: undefined };
  // Theme values inserted into the strings below are all escaped (even an unvalidated opts.theme cannot break out of an attribute)
  const T = Object.fromEntries(Object.entries(theme).map(([k, v]) => [k, esc(v)])) as Record<keyof ChartTheme, string>;
  // Render option sizes are taken unvalidated and reduced to MAX_CHART_SIZE per side (validateSpec guards the spec's options.width and height)
  const W = capChartSize(Math.max(160, Math.round(opts.width ?? 720)));
  const optH = capChartSize(opts.height);
  // Sizes that go into attributes are numbers only (so a string is never pasted in as is). Padding is also taken unvalidated and capped at MAX_PADDING
  const pad = Math.min(MAX_PADDING, Number(opts.padding ?? 24) || 0);
  const frame = opts.frame ?? !!spec.card;
  const card = spec.card ?? {};
  const def = resolveDef(spec.type, spec.encoding, spec.options);
  const inner = frame ? W - pad * 2 - 40 : W - pad * 2;
  // Small multiples (spec.facet) are a fragment with panels laid out in a grid. Without facet, the output is the same text as before
  const facet = def ? specFacet(spec, def.type) : undefined;
  const grid = facet && def ? facetBody(spec, facet, def, rows, inner, optH, theme, locale, T) : null;
  // Pass rows so { csv } is parsed only once
  const svg = grid ? { inner: "", vw: inner, vh: grid.height } : extractSvg(chartMarkup({ ...spec, data: rows }, inner, optH, theme, false, false, locale));
  if (!svg) throw new Error(lang === "ko" ? "차트 SVG를 만들지 못했어요" : "Couldn't build the chart SVG");
  const chartH = svg.vh || Number(optH) || 240;
  const font = theme.fontFamily.replace(/"/g, "'");
  const mono = theme.monoFamily.replace(/"/g, "'");
  const body = (x: number, y: number) => (grid ? grid.at(x, y) : `<svg x="${x}" y="${y}" width="${inner}" height="${chartH}" viewBox="0 0 ${svg.vw || inner} ${chartH}" overflow="visible"${svg.cls ? ` class="${esc(svg.cls)}"` : ""}>${svg.inner}</svg>`);

  if (!frame) {
    const H = Math.round(chartH + pad * 2);
    return `${svgOpen(W, H)} font-family="${esc(font)}" color="${T.ink}">${opts.background === false ? "" : `<rect width="${W}" height="${H}" fill="${T.panel}"/>`}${body(pad, pad)}</svg>`;
  }

  // Card frame
  const cx0 = pad;
  const cy0 = pad;
  const cw = W - pad * 2;
  const ip = 20;
  let y = cy0 + ip;
  const parts: string[] = [];
  const title = card.title ?? (def ? nameIn(def, lang) : spec.type);
  const num = card.number ? `${card.number}` : "";
  const numW = num ? textWidth(num, 17, 700) + 10 : 0;
  // A title wider than the browser card's title box wraps into even lines like the takeaway, 28px apart (whole pixels keep the chart below on the pixel grid). The number stays centered on the lines, as in the browser's row
  const titleMax = cw - CARD_INSET - numW;
  const titleLines = textWidth(title, 22, 800) <= titleMax ? [title] : wrapBalanced(title, titleMax, 22, 800);
  const titleExtra = 28 * (titleLines.length - 1);
  parts.push(`<text x="${cx0 + ip}" y="${y + 18 + titleExtra / 2}" font-family="${esc(mono)}" font-size="17" font-weight="700" fill="${T.accentText}">${esc(num)}</text>`);
  // The card.accent word in the title gets the accent color, on each line it runs across. Every piece goes in a tspan (emoji removal for PNG looks at each piece)
  const at = card.accent ? titleLines.join(" ").indexOf(card.accent) : -1;
  let from = 0;
  titleLines.forEach((line, i) => {
    const a = Math.max(0, at - from);
    const b = Math.min(line.length, at + (card.accent?.length ?? 0) - from);
    const body = at < 0 || a >= b ? esc(line) : `<tspan>${esc(line.slice(0, a))}</tspan><tspan fill="${T.accentText}">${esc(line.slice(a, b))}</tspan><tspan>${esc(line.slice(b))}</tspan>`;
    parts.push(`<text x="${cx0 + ip + numW}" y="${y + 19 + 28 * i}" font-size="22" font-weight="800" letter-spacing="-0.5" fill="${T.ink}">${body}</text>`);
    from += line.length + 1;
  });
  y += 30 + titleExtra;
  // A toggleable legend (toggle) is the same as "auto" in an image (hidden series drop out of the chart and the legend)
  const legend = card.legend === "auto" || card.legend === "toggle" ? autoLegend(spec, rows, locale ?? DEFAULT_LOCALE) : (card.legend ?? legendKey(spec, rows, locale ?? DEFAULT_LOCALE));
  if (card.subtitle || legend.length) {
    // "beside" keeps the legend to the right of the subtitle while both fit on one row (right-aligned lines otherwise); the default puts it on its own rows under the subtitle, from the left
    const beside = card.legendPosition === "beside";
    // A subtitle wider than the card wraps 18px apart. Under it the legend starts below its last line.
    // The default fills each line like the browser's text-wrap: pretty (no single word left on the last line); "beside" keeps the even lines of text-wrap: balance
    const subMax = cw - CARD_INSET;
    const subtitleLines = card.subtitle && textWidth(card.subtitle, 12.5) > subMax ? (beside ? wrapBalanced : wrapPretty)(card.subtitle, subMax, 12.5) : [card.subtitle ?? ""];
    subtitleLines.forEach((l, i) => parts.push(`<text x="${cx0 + ip}" y="${y + 12 + 18 * i}" font-size="12.5" fill="${T.muted}">${esc(l)}</text>`));
    // Same sizes as the browser legend (LEGEND_* in ChartCard): mark + gap + text per item, items LEGEND_GAP apart, lines LEGEND_ROW_GAP apart
    const lineMax = cw - ip * 2;
    const items = legend.map((it) => {
      const mw = it.shape === "line" || it.shape === "dash" ? LEGEND_LINE_MARK : LEGEND_MARK;
      const label = truncate(it.label, lineMax - mw - LEGEND_MARK_GAP, LEGEND_FONT);
      return { it, label, mw, w: mw + LEGEND_MARK_GAP + textWidth(label, LEGEND_FONT) };
    });
    const lineW = (line: typeof items) => line.reduce((s, x) => s + x.w, 0) + Math.max(0, line.length - 1) * LEGEND_GAP;
    const fill = (max: number) => {
      const out: (typeof items)[] = [];
      for (const item of items) {
        const last = out[out.length - 1];
        if (last && lineW(last) + LEGEND_GAP + item.w <= max) last.push(item);
        else out.push([item]);
      }
      return out;
    };
    let lines = fill(lineMax);
    // Evened out like the browser legend (text-wrap: balance): the narrowest width that keeps the line count, so the last line is not left with one item
    if (lines.length > 1) {
      let lo = 0;
      let hi = lineMax;
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        if (fill(mid).length > lines.length) lo = mid;
        else hi = mid;
      }
      lines = fill(hi);
    }
    const subW = card.subtitle ? textWidth(card.subtitle, 12.5) : 0;
    const besideSubtitle = beside && lines.length === 1 && (!card.subtitle || subW + 12 + lineW(lines[0]) <= lineMax);
    const paint = makePainter(theme, false);
    const step = LEGEND_LINE + LEGEND_ROW_GAP;
    // First legend line: on the subtitle's line when it fits beside it (2px up, so the 20px legend line and the 18px subtitle line share a center), otherwise below the subtitle's last line
    let ly = !card.subtitle ? y : besideSubtitle ? y - 2 : y + 18 * subtitleLines.length + (lines.length ? (beside ? LEGEND_ROW_GAP : HEADER_LEGEND_GAP) : 0);
    for (const line of lines) {
      // "beside" lines end at the right edge; the default starts each line at the left edge, in reading order
      let lx = beside ? cx0 + cw - ip - lineW(line) : cx0 + ip;
      for (const { it, label, mw, w } of line) {
        // Only token names ("accent") become theme colors (so a name like "constructor" cannot pull out an object property). Mixed colors ("mix:ratio") match the chart marks.
        // This painter uses no CSS variables, so legendFill returns the same theme color as raw
        const col = esc(legendFill(paint, it.color));
        const cy = ly + LEGEND_LINE / 2;
        if (it.shape === "line" || it.shape === "dash") parts.push(`<line x1="${lx + 1}" x2="${lx + mw - 1}" y1="${cy}" y2="${cy}" stroke="${col}" stroke-width="2" stroke-linecap="round"${it.shape === "dash" ? ' stroke-dasharray="4 2.5"' : ""}/>${it.shape === "line" ? `<circle cx="${lx + mw / 2}" cy="${cy}" r="3" fill="${col}"/>` : ""}`);
        // A circle rounds its corners up to the full radius, as in the browser card legend
        else {
          const box = `<rect x="${lx}" y="${cy - LEGEND_MARK / 2}" width="${LEGEND_MARK}" height="${LEGEND_MARK}" rx="${it.shape === "circle" ? LEGEND_MARK / 2 : 2}"`;
          // A hatched series: the chart's stripes on its mark too. The mask is the one the chart svg carries for its hatched marks.
          // A hollow one: its faint face (hollowFace), any stripes in its text colour, then the line along its top (hollowEdge), the box cut to a 2.5px band, as in the browser legend
          parts.push(
            `${box} fill="${it.hollow ? esc(hollowFace(paint, it.color === "accent")) : col}"${!it.hollow && (it.color === "neutral" || !it.color) ? ` stroke="${T.line2}"` : ""}/>${it.hatch ? `${box} fill="${esc(it.hollow ? T.ink : legendHatchInk(paint, it.color))}" fill-opacity="${HATCH_OPACITY}" mask="url(#ztd-hatch)"/>` : ""}${it.hollow ? `<svg x="${lx}" y="${cy - LEGEND_MARK / 2}" width="${LEGEND_MARK}" height="2.5" overflow="hidden"><rect width="${LEGEND_MARK}" height="${LEGEND_MARK}" rx="${it.shape === "circle" ? LEGEND_MARK / 2 : 2}" fill="${esc(legendHollowEdge(paint, it.color))}"/></svg>` : ""}`,
          );
        }
        parts.push(`<text x="${lx + mw + LEGEND_MARK_GAP}" y="${cy + 4.5}" font-size="${LEGEND_FONT}" fill="${T.muted}">${esc(label)}</text>`);
        lx += w + LEGEND_GAP;
      }
      ly += step;
    }
    // 8px below the last legend line (the subtitle line when there is no legend)
    y = ly + (lines.length ? 8 - LEGEND_ROW_GAP : 8);
  }
  y += 6;
  const chartY = y;
  y += chartH + 14;
  // Source line: "Source: <source> · <note>", wrapped word by word to the card width (17px between lines)
  const sourceLine = [card.source ? `${CARD_TEXT[lang].source}: ${card.source}` : "", card.note ?? ""].filter(Boolean).join(" · ");
  if (sourceLine) {
    const lines = wrapWords(sourceLine, cw - ip * 2, 12);
    lines.forEach((l, i) => parts.push(`<text x="${cx0 + ip}" y="${y + 12 + 17 * i}" font-size="12" fill="${T.muted}">${esc(l)}</text>`));
    y += 17 * lines.length + 10;
  }
  const hasFooter = !!(card.takeaway || card.level || card.sample);
  if (hasFooter) {
    const badge = card.level ? levelBadge(card.level, lang) : null;
    const bw = badge ? textWidth(badge.text, 12.5, 700) + 18 : 0;
    const sample = card.sample ? (typeof card.sample === "string" ? card.sample : CARD_TEXT[lang].sample) : "";
    const metaW = bw + (sample ? textWidth(sample, 11.5) + (bw ? 8 : 0) : 0);
    const text = card.takeaway ?? "";
    // The browser card's content width (padding and border), so both renderers decide and wrap on the same width
    const max = cw - CARD_INSET;
    const tw = textWidth(text, 17, 800);
    // Same rule as the browser card's flex-wrap: the badge and sample note stay beside the takeaway only when the whole takeaway fits next to them;
    // otherwise the takeaway takes the full width (22px lines) and they move to a right-aligned row 10px below it
    const stacked = !!metaW && !!text && tw + 10 + metaW > max;
    const lines = tw <= max ? [text] : wrapBalanced(text, max, 17, 800);
    lines.forEach((l, i) => parts.push(`<text x="${cx0 + ip}" y="${y + 17 + 22 * i}" font-size="17" font-weight="800" letter-spacing="-0.3" fill="${T.ink}">${esc(l)}</text>`));
    const my = stacked ? y + 22 * lines.length + 10 : y; // top of the badge row
    let bx = cx0 + cw - ip;
    if (badge) {
      bx -= bw;
      parts.push(`<rect x="${bx}" y="${my + 1}" width="${bw}" height="24" rx="8" fill="${T[badge.bg]}"/><text x="${bx + bw / 2}" y="${my + 17.5}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${T[badge.fg]}">${esc(badge.text)}</text>`);
      bx -= 8;
    }
    if (sample) parts.push(`<text x="${bx}" y="${my + 17}" text-anchor="end" font-size="11.5" fill="${T.muted}">${esc(sample)}</text>`);
    y += stacked ? 22 * lines.length + 40 : 30 + 22 * (lines.length - 1);
  }
  y += 12;
  const ch = y - cy0;
  const H = Math.round(ch + pad * 2);
  return (
    `${svgOpen(W, H)} font-family="${esc(font)}" color="${T.ink}">` +
    (opts.background === false ? "" : `<rect width="${W}" height="${H}" fill="${T.bg}"/>`) +
    `<rect x="${cx0 + 0.5}" y="${cy0 + 0.5}" width="${cw - 1}" height="${ch - 1}" rx="${T.radius}" fill="${T.panel}" stroke="${T.line}"/>` +
    parts.join("") +
    body(cx0 + ip, chartY) +
    `</svg>`
  );
}

export interface HTMLOptions extends RenderOptions {
  /** Document title */
  title?: string;
  /**
   * Makes the chart interactive in the browser. Static SSR only when omitted.
   * `{ script }`: code that hydrates the server-drawn chart in place (the CLI embeds React and that one chart). No flicker, and no network needed except for fonts.
   * `{ libraryUrl }`: the older way. Clears and redraws from the ztd-charts ESM bundle URL (or a data: URL).
   */
  interactive?: { script: string } | { libraryUrl: string; reactVersion?: string } | false;
}

const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** An HTML document holding the server-rendered card and chart */
export function renderSpecToHTML(spec: ChartSpec, opts: HTMLOptions = {}): string {
  const locale = specLocale(spec, opts.locale);
  const lang = langOf(locale);
  assertValid(spec, lang);
  const theme = specTheme(spec, opts);
  // The look is already in the theme, so the chart below does not apply it a second time
  if (spec.look) spec = { ...spec, look: undefined };
  const W = capChartSize(Math.max(240, Math.round(opts.width ?? 720)));
  const optH = capChartSize(opts.height);
  const withCard = opts.frame ?? true;
  // Static HTML has no script, so the replay and download buttons would do nothing when pressed. So the buttons are drawn only when interactive
  // A toggleable legend also needs the script, so static HTML draws it as "auto"
  const shown = withCard ? (opts.interactive || !spec.card ? spec : { ...spec, card: { ...spec.card, replay: false, download: undefined, ...(spec.card.legend === "toggle" ? { legend: "auto" as const } : {}) } }) : { ...spec, card: undefined };
  const hydrate = opts.interactive && "script" in opts.interactive ? opts.interactive.script : null;
  if (hydrate !== null && /<\/script|<!--/i.test(hydrate)) throw new Error(lang === "ko" ? "interactive.script에는 </script나 <!--가 들어갈 수 없어요" : "interactive.script must not contain </script or <!--");
  // A chart to be hydrated is drawn at .wrap's content width (W). The browser's first paint uses the same width, so the drawing does not shift (renderToStaticMarkup output cannot be hydrated).
  // Small multiples set their cell count from that width in static HTML too (without the script they cannot measure again)
  const def = resolveDef(spec.type, spec.encoding, spec.options);
  const isFacet = !!def && !!specFacet(spec, def.type);
  const width = (hydrate !== null || isFacet) && spec.options?.width === undefined ? W - (shown.card ? CARD_INSET : 0) : undefined;
  const tree = createElement(ThemeProvider, { theme, cssVars: true }, createElement(Chart, { spec: shown, width, height: optH, animate: false, locale }));
  const markup = hydrate !== null ? renderToString(tree) : renderToStaticMarkup(tree);
  const title = opts.title ?? spec.card?.title ?? (def ? nameIn(def, lang) : "Chart");
  const legacy = opts.interactive && "libraryUrl" in opts.interactive ? opts.interactive : null;
  const rv = legacy?.reactVersion ?? "19";
  const script = hydrate !== null
    ? `<script type="application/json" id="ztd-chart-config">${json({ spec: shown, theme, width, height: optH, locale })}</script>
<script type="module">${hydrate}</script>`
    : legacy
    ? `<script type="importmap">${JSON.stringify({ imports: { react: `https://esm.sh/react@${rv}`, "react/jsx-runtime": `https://esm.sh/react@${rv}/jsx-runtime`, "react-dom/client": `https://esm.sh/react-dom@${rv}/client?deps=react@${rv}`, "ztd-charts": legacy.libraryUrl } })}</script>
<script type="module">
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { Chart, ThemeProvider } from "ztd-charts";
const spec = ${json(withCard ? spec : { ...spec, card: undefined })};
const el = document.getElementById("chart");
el.innerHTML = "";
createRoot(el).render(h(ThemeProvider, { theme: ${json(theme)} }, h(Chart, { spec${optH ? `, height: ${optH}` : ""}${locale ? `, locale: ${json(locale)}` : ""} })));
</script>`
    : "";
  return `<!doctype html>
<html lang="${esc(locale ?? DEFAULT_LOCALE)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
<style>
${themeToCss(theme)}
html,body{margin:0;background:var(--ztd-bg);color:var(--ztd-ink);font-family:var(--ztd-font)}
.wrap{max-width:${W}px;margin:32px auto;padding:0 16px}
${baseCss}
</style>
</head>
<body>
<main class="wrap"><div id="chart">${markup}</div></main>
${script}
</body>
</html>
`;
}

export { registerMap, registeredMaps, mapExportName } from "../geo/registry";
export { specMapName } from "../geo/spec";
export { validateSpec } from "../spec/validate";
export { lookTheme, withSurface, type Look } from "../theme/look";
export { resolveDef } from "../charts/Chart";
export { langOf, plural, type ChartLang } from "../core/i18n";
export { DEFAULT_LOCALE } from "../core/format";
export { specSchema, schemaFor } from "../spec/schema";
export { MAX_CHART_SIZE } from "../spec/meta";
export { CHARTS, getChartDef } from "../spec/registry";
export { suggestCharts } from "../spec/suggest";
export type { ChartSpec } from "../spec/types";
