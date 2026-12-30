import { useMemo } from "react";
import { ChartFrame, Txt } from "../core/ChartFrame";
import { formatPercent } from "../core/format";
import { arcPath, polar, sum, TAU } from "../core/geometry";
import { HATCH_OPACITY, hatchedText, hatchPick } from "../core/hatch";
import { Hatch, HatchDefs, onDots } from "../core/hatchMark";
import { resolveHighlight } from "../core/highlight";
import type { Mark } from "../core/motion";
import { categorical, emphasis, hatchInk, type Swatch } from "../core/palette";
import { fillClass } from "../core/surface";
import { dodgeVertical, textWidth, truncate } from "../core/text";
import type { Accessor, BaseChartProps, ChartEvent, Row, TooltipData } from "../core/types";
import { useChart } from "../core/useChart";
import { useMotion } from "../core/useMotion";
import { numGetter, strGetter } from "../data/accessor";
import { langOf, plural, type ChartLang } from "../core/i18n";
import { readProps } from "../core/readProps";
import { useChartLocale, type Painter } from "../theme/context";

const en = {
  pie: "Pie chart",
  donut: "Donut chart",
  share: "Share",
  desc: (n: number, total: string, top: string) => `${plural(n, "item")}, total ${total}. ${top}.`,
  other: (n: number) => `Other (${n})`,
};
const MSG: Record<ChartLang, typeof en> = {
  en,
  ko: { pie: "파이 차트", donut: "도넛 차트", share: "비중", desc: (n, total, top) => `${n}개 항목, 합계 ${total}. ${top}.`, other: (n) => `기타 ${n}개` },
};

/** Name of the "Other" slice (the spec legend uses the same name) */
export const otherLabel = (lang: ChartLang, n: number) => MSG[lang].other(n);

/**
 * Keeps the n largest values (kept, in original order) and groups the rest into one "Other" slice (other). Other is drawn last and never highlighted.
 * Groups only when two or more slices would be grouped (otherwise other is null). make builds the Other slice from the grouped count and sum
 */
export function groupOther<R extends { value: number }>(rows: R[], n: number | undefined, make: (count: number, value: number) => R): { kept: R[]; other: R | null } {
  if (typeof n !== "number" || !(n >= 1) || rows.length <= n + 1) return { kept: rows, other: null };
  const keep = new Set(
    rows
      .map((r, i) => ({ v: r.value, i }))
      .sort((a, b) => b.v - a.v)
      .slice(0, Math.floor(n))
      .map((x) => x.i),
  );
  const rest = rows.filter((_, i) => !keep.has(i));
  return { kept: rows.filter((_, i) => keep.has(i)), other: make(rest.length, sum(rest.map((r) => r.value))) };
}

/** Slice value: only finite numbers above 0. Negative values, 0, NaN and Infinity become 0 (so an Infinity cannot turn the total into NaN) */
export const sliceValue = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

export interface PieChartProps<T = Row> extends BaseChartProps<T> {
  /** Item name. Default "label" */
  label?: Accessor<T, string>;
  /** Value. Default "value" */
  value?: Accessor<T, number>;
  /** "categorical" gives each item a different neutral gray; "emphasis" colors only the highlight. Default "categorical" */
  colorMode?: "categorical" | "emphasis";
  /** Sort largest first. Default false */
  sort?: boolean;
  /** Start angle (degrees). 0 is 12 o'clock. Default 0 */
  startAngle?: number;
  /**
   * Label on each slice: "auto" | "percent" | "value" | "label" | "none". "auto" writes the name and share ("Mobile 72%") when every slice's text fits;
   * otherwise it writes the shares and adds a legend (on the right from 300px wide, below when narrower). Default "auto" (the donut: "none", and "auto" writes shares there)
   */
  labelMode?: "auto" | "percent" | "value" | "label" | "none";
  /** Keeps the n largest slices and groups the rest into one "Other" slice. Other is never highlighted. Default: no grouping */
  other?: number;
  /** Names of slices to draw with diagonal stripes, to set them apart (an estimate, a share that is not final). "last" is the last slice, and "auto" the slices whose names mark an estimate ("2025E", "Other (est.)"). Names that match nothing are ignored */
  hatch?: readonly string[];
}

export interface DonutChartProps<T = Row> extends PieChartProps<T> {
  /** Inner radius ratio (0 to 0.9). Default 0.62 */
  innerRadius?: number;
  /** Center number. "total" (default) | "highlight" | a number | null (hidden) */
  centerValue?: "total" | "highlight" | number | null;
  /** Caption under the center number. Example: "Conversions" */
  centerLabel?: string;
  /** Legend position: "right", "bottom" or "none". "auto" puts it on the right when the chart is at least 300px wide, below when narrower. Default "auto" */
  legend?: "auto" | "right" | "bottom" | "none";
  /** Ring length (degrees): 360 for a full ring (default), 180 for a half ring whose slices run from 9 o'clock over the top to 3 o'clock, with the center number above its flat base. startAngle does not apply to a half ring */
  sweep?: 180 | 360;
}

interface Slice<T> {
  i: number;
  label: string;
  value: number;
  pct: number;
  a0: number;
  a1: number;
  sw: Swatch;
  hi: boolean;
  datum: T;
}

/** Pie and donut slice colors: with colorMode "emphasis" only the highlight gets accent, otherwise categorical. Shared by the chart and the card legend (autoLegend) */
export function sliceSwatches(p: Painter, n: number, hi: ReadonlySet<number>, colorMode?: "categorical" | "emphasis"): Swatch[] {
  return colorMode === "emphasis" ? emphasis(p, n, hi) : categorical(p, n, hi);
}

function useSlices<T>(props: PieChartProps<T>) {
  const { data } = props;
  const locale = useChartLocale(props.locale);
  const lang = langOf(locale);
  const slices = useMemo(() => {
    const gl = strGetter(props.label, "label");
    const gv = numGetter(props.value, "value");
    let rows = data.map((d, i) => ({ d, i, label: gl(d, i), value: sliceValue(gv(d, i)) }));
    if (props.sort) rows = [...rows].sort((a, b) => b.value - a.value);
    const lk = typeof props.label === "string" ? props.label : "label";
    const vk = typeof props.value === "string" ? props.value : "value";
    const { kept, other } = groupOther(rows, props.other, (n, value) => {
      const label = otherLabel(lang, n);
      return { d: { [lk]: label, [vk]: value } as T, i: -1, label, value };
    });
    const grouped = other ? [...kept, other] : kept;
    const total = sum(grouped.map((r) => r.value));
    // Leave the Other slice out of the highlight candidates (so it never gets the accent color, even when it is the largest)
    const hi = resolveHighlight(props.highlight, kept.map((r) => r.d), kept.map((r) => r.label), kept.map((r) => r.value), "max");
    return { rows: grouped, total, hi };
  }, [data, props.label, props.value, props.sort, props.highlight, props.other, lang]);
  return { ...slices, locale };
}

/** Slice angles (from 0 over span, the ring's length; the start angle is added when drawing) and shares */
type Arc = Pick<Slice<unknown>, "i" | "value" | "pct" | "a0" | "a1">;

function arcsOf(rows: { value: number }[], total: number, span: number): Arc[] {
  let acc = 0;
  return rows.map((r, i) => {
    const a = total > 0 ? (r.value / total) * span : 0;
    const s = { i, value: r.value, pct: total > 0 ? (r.value / total) * 100 : 0, a0: acc, a1: acc + a };
    acc += a;
    return s;
  });
}

type Spot = { x: number; y: number; anchor: "start" | "end" | "middle" };

/**
 * Whether a slice's 13px bold label keeps its whole box 3px clear of the slice's color (4px from its outline, as the 2px line between slices covers 1px of each):
 * the box's far corner inside the circle, and neither straight edge of the slice crossing the box. Exact for a slice wider than a half circle too
 */
function boxInside(s: Arc, text: string, R: number, labelR: number, start: number): boolean {
  const [x, y] = polar(0, 0, labelR, start + (s.a0 + s.a1) / 2);
  const w = textWidth(text, 13, 700) / 2 + 4;
  // The font's line box is about 1.2em tall
  const h = 7.8 + 4;
  if (Math.hypot(Math.abs(x) + w, Math.abs(y) + h) > R) return false;
  // An edge is the points t * (dx, dy) for t from 0 (the center) to 1 (the circle). It crosses the box when the t ranges inside the box's x span and y span overlap
  return [s.a0, s.a1].every((a) => {
    const [dx, dy] = polar(0, 0, R, start + a);
    let lo = 0;
    let hi = 1;
    for (const [d, p, q] of [
      [dx, x - w, x + w],
      [dy, y - h, y + h],
    ]) {
      if (Math.abs(d) > 1e-9) {
        lo = Math.max(lo, Math.min(p / d, q / d));
        hi = Math.min(hi, Math.max(p / d, q / d));
      } else if (p > 0 || q < 0) return true;
    }
    return lo > hi;
  });
}

/**
 * Outside labels: a slice whose text does not fit inside gets its label outside the circle. null means there is no room, so no label is drawn.
 * strict (the pie's "auto": names, or shares beside its legend) asks for the whole label box inside its slice (boxInside); other modes keep the arc-length rule.
 * With hole (a half ring's inner radius), a label whose box would reach into the hole, where the center text is, goes outside too
 */
function placeOutside(arcs: Arc[], texts: string[], cx: number, cy: number, R: number, labelR: number, start: number, plotH: number, strict?: boolean, hole = 0): Map<number, Spot | null> {
  const out = new Map<number, Spot | null>();
  const list: { i: number; x: number; y: number; side: number }[] = [];
  arcs.forEach((s) => {
    const ang = s.a1 - s.a0;
    const mid = start + (s.a0 + s.a1) / 2;
    const [lx, ly] = polar(0, 0, labelR, mid);
    const fits = strict ? boxInside(s, texts[s.i], R, labelR, start) : ang * labelR >= textWidth(texts[s.i], 12.5, 700) + 10 && ang > 0.32 && Math.hypot(Math.max(0, Math.abs(lx) - textWidth(texts[s.i], 13, 700) / 2 - 2), Math.max(0, Math.abs(ly) - 10)) >= hole;
    if (!fits && s.value > 0) {
      const [x, y] = polar(cx, cy, R + 12, mid);
      list.push({ i: s.i, x, y, side: Math.sin(mid) >= 0 ? 1 : -1 });
    }
  });
  // Keep only as many labels per side as fit at 15px spacing, largest slices first. Overflowing labels stack upward, leave the card and cover the title
  const gap = 15;
  const pad = 8;
  const room = Math.max(0, Math.floor((plotH - 2 * pad) / gap) + 1);
  for (const side of [1, -1]) {
    let group = list.filter((l) => l.side === side);
    if (group.length > room) {
      const keep = new Set([...group].sort((a, b) => arcs[b.i].value - arcs[a.i].value).slice(0, room).map((g) => g.i));
      for (const g of group) if (!keep.has(g.i)) out.set(g.i, null);
      group = group.filter((g) => keep.has(g.i));
    }
    const ys = dodgeVertical(
      group.map((g) => g.y),
      gap,
      pad,
      plotH - pad,
    );
    group.forEach((g, k) => {
      const nearTop = Math.abs(g.x - cx) < 14;
      out.set(g.i, { x: g.x, y: ys[k], anchor: nearTop ? "middle" : side > 0 ? "start" : "end" });
    });
  }
  return out;
}

/** Width an outside label has before it is cut: up to the right edge (start), the left edge (end), or the whole width (middle) */
const roomOf = (o: Spot, W: number) => (o.anchor === "start" ? W - o.x - 4 : o.anchor === "end" ? o.x - 4 : W);

/** Default pie height for a width (a bottom legend is added to it) */
const pieHeight = (w: number) => Math.max(180, Math.min(260, w * 0.62));

/** Whether every slice with a value keeps its whole text on a pie drawn without a legend: inside its slice, or outside it without being cut or dropped */
function textsFit(arcs: Arc[], texts: string[], W: number, H: number, start: number): boolean {
  const R = Math.max(10, Math.min(W, H) / 2 - 20);
  const out = placeOutside(arcs, texts, W / 2, H / 2, R, R * 0.62, start, H, true);
  return arcs.every((s) => {
    const o = out.get(s.i);
    return o === undefined || (o !== null && truncate(texts[s.i], roomOf(o, W), 12, 700) === texts[s.i]);
  });
}

function PieBase<T>(props: DonutChartProps<T> & { inner: number }) {
  const isDonut = props.inner > 0;
  // A half ring (donut only) runs from 9 o'clock over the top to 3 o'clock
  const half = isDonut && props.sweep === 180;
  const span = half ? Math.PI : TAU;
  const { rows, total, hi, locale } = useSlices(props);
  const arcs = useMemo(() => arcsOf(rows, total, span), [rows, total, span]);
  const labelMode = props.labelMode ?? (isDonut ? "none" : "auto");
  const start = half ? -Math.PI / 2 : ((props.startAngle ?? 0) * Math.PI) / 180;
  // "auto" (the pie default) writes "Mobile 72%" on each slice when every slice's text fits on the pie without a legend.
  // Otherwise it writes the shares and adds the donut's legend (none with showLabels off). Decided per width before the height is set, so a bottom legend gets its own room
  const names = useMemo(() => (labelMode === "auto" ? arcs.map((s) => [rows[s.i].label, formatPercent(s.pct, { locale })].filter(Boolean).join(" ")) : []), [labelMode, arcs, rows, locale]);
  const modeAt = (w: number) =>
    isDonut ? (props.legend === undefined || props.legend === "auto" ? (w >= 300 ? "right" : "bottom") : props.legend) : labelMode !== "auto" || props.showLabels === false || textsFit(arcs, names, w, props.height ?? pieHeight(w), start) ? "none" : w >= 300 ? "right" : "bottom";
  // The bottom legend takes two columns, or one when two would cut a name (each name keeps the room its share leaves).
  // A fixed height gives it one column only while that takes at most half the height, so the pie keeps its room
  const oneCol = (w: number) =>
    (props.height === undefined || rows.length * 20 + 8 <= props.height / 2) &&
    rows.some((r, k) => textWidth(r.label.trim(), 12, hi.has(k) ? 700 : 500) > (w - 36) / 2 - 24 - textWidth(formatPercent(arcs[k].pct, { locale }), 12, 700));
  const bottomH = (w: number) => (oneCol(w) ? rows.length : Math.ceil(rows.length / 2)) * 20 + 8;
  // The default height grows by the bottom legend, so many slices do not squeeze the donut.
  // A half ring is about half as tall, and taller only so a legend on its right keeps 18px rows
  const c = useChart(props, {
    height: (w) => (half ? Math.max(100, Math.min(150, w * 0.3), modeAt(w) === "right" ? rows.length * 18 + 8 : 0) : isDonut ? Math.max(170, Math.min(240, w * 0.5)) : pieHeight(w)) + (modeAt(w) === "bottom" ? bottomH(w) : 0),
    duration: 1000,
  });
  const { p, width: W, height: H } = c;
  const legendMode = modeAt(W);
  const cols = oneCol(W) ? 1 : 2;
  const legendH = legendMode === "bottom" ? bottomH(W) : 0;
  const plotH = H - legendH;
  // Right-hand legend rows shrink to fit, so a long legend is not cut at the top and bottom.
  const legendRowH = Math.min(26, (plotH - 8) / Math.max(1, rows.length));
  const legendW = legendMode === "right" ? Math.min(220, Math.max(140, W * 0.44)) : 0;
  const plotW = W - legendW;
  // "auto" writes names with shares when they fit (no legend), and shares next to its legend. On a donut, whose legend names the slices, it writes shares
  const textMode = labelMode === "auto" && (isDonut || legendMode !== "none") ? "percent" : labelMode;
  const outsidePad = isDonut ? 4 : 20;
  const slices = useMemo(() => {
    const colors = sliceSwatches(p, rows.length, hi, props.colorMode);
    return arcs.map((s, k): Slice<T> => ({ ...s, label: rows[k].label, sw: colors[k], hi: hi.has(k), datum: rows[k].d }));
  }, [arcs, rows, hi, p, props.colorMode]);
  // A half ring is 2R wide and R tall, its flat base at cy. With slice labels it keeps room beside it for the widest one, so a label moved outside stays clear of the legend
  const side = half && textMode !== "none" && c.showLabels ? 16 + Math.max(0, ...slices.map((s) => textWidth(sliceText(s, textMode, c.fv, c.pct), 12, 700))) : outsidePad;
  // A half ring is limited by width, so beside a right legend it takes 16px less of it: its end stays 22px from the legend marks instead of 6px
  const ringW = half && legendMode === "right" ? plotW - 16 : plotW;
  const R = Math.max(10, half ? Math.min(ringW / 2 - side, plotH - 2 * outsidePad) : Math.min(plotW, plotH) / 2 - outsidePad);
  const r0 = R * props.inner;
  // If the center caption is wider than the hole, shrink the text down to 9.5px first, and truncate only if it still overflows ("Conversions" instead of "Conversi…")
  const capSize = props.centerLabel ? Math.max(9.5, Math.min(11, (11 * r0 * 1.6) / textWidth(props.centerLabel, 11))) : 11;
  const cx = legendMode === "right" ? Math.max(R + outsidePad, ringW / 2 + 6) : W / 2;
  const cy = half ? (plotH + R) / 2 : plotH / 2;

  const hatchKey = props.hatch?.join("\u0001") ?? "";
  const hatch = useMemo(() => hatchPick(hatchKey ? hatchKey.split("\u0001") : undefined, slices.map((s) => s.label), []), [hatchKey, slices]);

  const centerVal = isDonut ? centerNumber(props, slices, total) : 0;
  const marks = useMemo(() => {
    const ms: Mark<Slice<T> | null>[] = slices.map((s) => {
      const mid = (s.a0 + s.a1) / 2;
      return { key: `s:${s.label}`, to: [s.a0, s.a1], enter: [s.a0, s.a0], exit: [mid, mid], data: s };
    });
    ms.push({ key: "__sweep", to: [span], from: [0], data: null });
    if (isDonut) ms.push({ key: "__center", to: [centerVal], from: [0], data: null });
    return ms;
  }, [slices, isDonut, centerVal, span]);

  const m = useMotion(marks, { ...c.motion, stagger: 0 });
  const sweep = m.get("__sweep")?.[0] ?? span;
  const D = c.motion.duration ?? 1000;

  const items = m.items.filter((it) => it.data) as { key: string; v: number[]; data: Slice<T>; exiting: boolean }[];
  const events: ChartEvent<T>[] = slices.map((s) => ({
    datum: s.datum,
    index: s.i,
    key: s.label,
    label: s.label,
    value: s.value,
    formatted: `${c.pct(s.pct)} · ${c.fv(s.value)}`,
  }));

  const labelR = isDonut ? (r0 + R) / 2 : R * 0.62;
  const texts = useMemo(() => (textMode === "auto" ? names : slices.map((s) => sliceText(s, textMode, c.fv, c.pct))), [textMode, names, slices, c.fv, c.pct]);
  const strict = !isDonut && labelMode === "auto";
  // On a half ring the center text sits low in the hole, so labels keep out of the hole
  const hole = half ? r0 : 0;
  const outside = useMemo(() => (textMode === "none" || !c.showLabels ? new Map<number, Spot | null>() : placeOutside(slices, texts, cx, cy, R, labelR, start, plotH, strict, hole)), [slices, texts, textMode, c.showLabels, labelR, start, cx, cy, R, plotH, strict, hole]);

  const msg = MSG[c.lang];
  let tip: TooltipData | null = null;
  if (c.active !== null && slices[c.active]) {
    const s = slices[c.active];
    const [tx, ty] = polar(cx, cy, R * 0.9, start + (s.a0 + s.a1) / 2);
    tip = {
      x: tx,
      y: ty,
      title: s.label,
      rows: [
        { label: c.t.value, value: c.fv(s.value), color: s.sw.fill },
        { label: msg.share, value: c.pct(s.pct) },
      ],
    };
  }

  const center = m.get("__center")?.[0] ?? 0;
  // Center text. On a half ring it stands on the flat base: the caption just above it and the number above the caption, spaced as on the full ring
  const numSize = Math.max(15, Math.min(26, r0 * 0.42));
  const capGap = Math.max(11, Math.min(17, r0 * 0.3));
  const capY = half ? cy - capSize * 0.8 : cy + capGap;
  const numY = half ? (props.centerLabel ? capY - 7 - capGap : cy - numSize * 0.5) : cy - (props.centerLabel ? 7 : 0);
  const top = [...slices].sort((a, b) => b.value - a.value);
  const kind = isDonut ? msg.donut : msg.pie;
  const desc =
    props.description ??
    `${kind}. ${msg.desc(
      slices.length,
      c.fv(total),
      top
        .slice(0, 4)
        .map((s) => `${s.label} ${c.pct(s.pct)}`)
        .join(", "),
    )}${hatch ? hatchedText(c.lang, hatch.names) : ""}`;

  return (
    <ChartFrame c={c} kind={kind} ariaLabel={props.ariaLabel} description={desc} events={events} tip={tip} renderTip={props.tooltip} className={props.className} style={props.style} theme={props.theme}>
      {hatch ? <HatchDefs /> : null}
      <g>
        {items.map((it) => {
          const s = it.data;
          const a0 = start + Math.min(it.v[0], sweep);
          const a1 = start + Math.min(it.v[1], sweep);
          const isActive = c.active === s.i;
          const mid = (a0 + a1) / 2;
          const off = isActive ? 5 : 0;
          const dx = Math.sin(mid) * off;
          const dy = -Math.cos(mid) * off;
          const d = arcPath(cx, cy, r0, R, a0, a1);
          if (!d) return null;
          const opacity = it.exiting ? 0.6 : c.dim(s.i);
          const move = { transform: `translate(${dx}px, ${dy}px)`, transition: "transform .2s ease, opacity .18s ease" };
          const slice = (
            <path
              key={it.key}
              className="ztd-mark"
              d={d}
              fill={s.sw.fill}
              stroke={p.paint("panel")}
              strokeWidth={slices.length > 1 ? 2 : 0}
              strokeLinejoin="round"
              opacity={opacity}
              style={{ ...move, cursor: props.onClick ? "pointer" : undefined }}
              onPointerEnter={(e) => c.setActive(s.i, e.pointerType === "touch" ? "touch" : "pointer")}
              onClick={() => c.click(s.i)}
            />
          );
          if (!hatch?.has(s.i, 0)) return slice;
          // The stripes lift and dim with their slice, and leave the pointer to it
          return [
            slice,
            <g key={`${it.key}:h`} opacity={opacity} style={move} pointerEvents="none">
              <Hatch d={d} color={hatchInk(p, s.sw)} className={fillClass(p.theme)} outline={{ stroke: p.paint("panel"), strokeWidth: slices.length > 1 ? 2 : 0, strokeLinejoin: "round" }} />
            </g>,
          ];
        })}
        {c.active !== null && c.via === "keyboard" && slices[c.active] ? (
          <path d={arcPath(cx, cy, Math.max(0, r0 - 2), R + 3, start + slices[c.active].a0, start + slices[c.active].a1)} fill="none" stroke={p.paint("ink")} strokeWidth={2} pointerEvents="none" />
        ) : null}
      </g>
      {!isDonut && !total ? (
        // Every value is 0: an empty ring with the empty-state text, instead of a blank card
        <g>
          <circle cx={cx} cy={cy} r={R} fill="none" stroke={p.paint("line")} strokeWidth={2} />
          <Txt x={cx} y={cy} anchor="middle" size={12} fill={p.paint("muted")}>
            {c.t.empty}
          </Txt>
        </g>
      ) : null}
      {textMode !== "none" && c.showLabels ? (
        <g>
          {slices.map((s) => {
            if (s.value <= 0) return null;
            const text = texts[s.i];
            const mid = start + (s.a0 + s.a1) / 2;
            const o = m.fade(D * 0.35 + (s.a0 / span) * D * 0.5, 260) * c.dim(s.i);
            const out = outside.get(s.i);
            if (out === null) return null;
            if (out) {
              return (
                <Txt key={s.i} x={out.x} y={out.y} anchor={out.anchor} size={12} weight={700} fill={p.paint("ink")} opacity={o}>
                  {truncate(text, roomOf(out, W), 12, 700)}
                </Txt>
              );
            }
            const [x, y] = polar(cx, cy, labelR, mid);
            const inside = (
              <Txt key={s.i} x={x} y={y} anchor="middle" size={13} weight={700} fill={s.sw.text} opacity={o}>
                {text}
              </Txt>
            );
            return onDots(p.theme, s.sw.fill, inside, s.i, hatch?.has(s.i, 0));
          })}
        </g>
      ) : null}
      {isDonut && props.centerValue !== null ? (
        <g opacity={m.fade(0, 200)}>
          <Txt x={cx} y={numY} anchor="middle" size={numSize} weight={800} fill={p.paint("ink")} letterSpacing={-0.4}>
            {c.fmt(Math.round(center))}
          </Txt>
          {props.centerLabel ? (
            <Txt x={cx} y={capY} anchor="middle" size={capSize} fill={p.paint("muted")}>
              {truncate(props.centerLabel, r0 * 1.6, capSize)}
            </Txt>
          ) : null}
        </g>
      ) : null}
      {legendMode === "right" || legendMode === "bottom" ? (
        <g>
          {slices.map((s, k) => {
            const right = legendMode === "right";
            // The bottom legend leaves 20px between its two columns. Without it, the left column's share touches the right column's swatch
            const colW = right ? legendW - 12 : cols > 1 ? (W - 36) / 2 : W - 16;
            const lx = right ? plotW + 8 : 8 + (k % cols) * (colW + 20);
            // The right legend is centered on the plot (a half ring's center sits on its base)
            const ly = right ? plotH / 2 - ((slices.length - 1) * legendRowH) / 2 + k * legendRowH : plotH + 12 + Math.floor(k / cols) * 20;
            const o = m.fade(D * 0.25 + k * 90, 260) * c.dim(s.i);
            const pct = c.pct(s.pct);
            const nameMax = colW - 14 - textWidth(pct, 12, 700) - 10;
            return (
              <g key={s.i} opacity={o} onPointerEnter={() => c.setActive(s.i)} style={{ cursor: "default" }}>
                <rect x={lx} y={ly - 5} width={10} height={10} rx={2.5} fill={s.sw.fill} stroke={s.sw.role === "soft" || s.sw.role === "neutral" ? p.paint("line2") : "none"} />
                {hatch?.has(s.i, 0) ? <rect x={lx} y={ly - 5} width={10} height={10} rx={2.5} fill={hatchInk(p, s.sw)} fillOpacity={HATCH_OPACITY} mask="url(#ztd-hatch)" /> : null}
                <Txt x={lx + 16} y={ly} size={12} weight={s.hi ? 700 : 500} fill={p.paint(s.hi ? "ink" : "muted")}>
                  {truncate(s.label, nameMax, 12, s.hi ? 700 : 500)}
                </Txt>
                <Txt x={lx + colW} y={ly} anchor="end" size={12} weight={s.hi ? 800 : 500} fill={p.paint(s.hi ? "ink" : "muted")}>
                  {pct}
                </Txt>
              </g>
            );
          })}
        </g>
      ) : null}
    </ChartFrame>
  );
}

function centerNumber<T>(props: DonutChartProps<T>, slices: Slice<T>[], total: number): number {
  const v = props.centerValue;
  if (typeof v === "number") return v;
  if (v === "highlight") return slices.find((s) => s.hi)?.value ?? total;
  return total;
}

function sliceText<T>(s: Slice<T>, mode: string, fv: (v: number) => string, pct: (v: number) => string): string {
  if (mode === "value") return fv(s.value);
  if (mode === "label") return s.label;
  return pct(s.pct);
}

/** Pie chart: shares of 2 to 4 items */
export function PieChart<T = Row>(props: PieChartProps<T>) {
  props = readProps("pie", props);
  return <PieBase {...props} inner={0} />;
}

/** Donut chart: a share chart with the total in the center */
export function DonutChart<T = Row>(props: DonutChartProps<T>) {
  props = readProps("donut", props);
  const inner = Math.max(0.2, Math.min(0.9, props.innerRadius ?? 0.62));
  return <PieBase {...props} inner={inner} />;
}
