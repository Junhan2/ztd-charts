import { useMemo, type ReactNode } from "react";
import { AXIS_FONT, AxisXBand, GridY, yAxisWidth } from "../core/axis";
import { ChartFrame, Txt } from "../core/ChartFrame";
import { makeTickFormatter } from "../core/format";
import { r2, roundRectPath } from "../core/geometry";
import { OnHatch } from "../core/hatchMark";
import { resolveHighlight } from "../core/highlight";
import { limitGuard, limitLine, limitSpot, limitTexts, type LimitSpot } from "../core/limit";
import type { Mark } from "../core/motion";
import { swatch } from "../core/palette";
import { extent, fitDomain, scaleBand, scaleLinear } from "../core/scale";
import { labelBox, overlaps, textWidth, type Box } from "../core/text";
import type { Accessor, BaseChartProps, ChartEvent, Row, TooltipData } from "../core/types";
import { useChart } from "../core/useChart";
import { useMotion } from "../core/useMotion";
import { numGetter, strGetter, uniq } from "../data/accessor";
import { boxStats, dotUnit, kde, type BoxStats } from "../layout/stats";
import { plural, type ChartLang } from "../core/i18n";
import { readProps } from "../core/readProps";

const en = {
  box: "Box plot",
  violin: "Violin plot",
  rain: "Raincloud plot",
  max: "Max (whisker)",
  q3: "Q3",
  med: "Median",
  q1: "Q1",
  min: "Min (whisker)",
  pct: (p: number) => `P${p} (whisker)`,
  n: "Sample size",
  count: (n: number, outliers: number) => `${n}${outliers ? ` · ${plural(outliers, "outlier")}` : ""}`,
  summary: (median: string, q1: string, q3: string) => `median ${median}, IQR ${q1} to ${q3}`,
  median: (name: string, v: string) => `${name} median ${v}`,
  dot: (n: number) => `1 dot = ${plural(n, "sample")}`,
};
const MSG: Record<ChartLang, typeof en> = {
  en,
  ko: {
    box: "박스 플롯",
    violin: "바이올린 플롯",
    rain: "빗방울 구름 그림",
    max: "최대(수염)",
    q3: "3사분위",
    med: "중앙값",
    q1: "1사분위",
    min: "최소(수염)",
    pct: (p) => `${p}백분위(수염)`,
    n: "표본",
    count: (n, outliers) => `${n}개${outliers ? ` · 이상값 ${outliers}` : ""}`,
    summary: (median, q1, q3) => `중앙값 ${median}, 사분위 ${q1}~${q3}`,
    median: (name, v) => `${name} 중앙값 ${v}`,
    dot: (n) => `점 하나 = ${n}건`,
  },
};

export interface BoxPlotProps<T = Row> extends BaseChartProps<T> {
  group?: Accessor<T, string>;
  value?: Accessor<T, number>;
  /** "box" | "violin" | "both" | "raincloud" (half density curve, thin box and every sample as a dot, side by side). Default "box" */
  variant?: "box" | "violin" | "both" | "raincloud";
  /** Outlier points. Default true. Raincloud ignores it, since its dots already show every sample */
  outliers?: boolean;
  /** Include 0 in the axis. Default false */
  zero?: boolean;
  /** Whisker end percentiles [low, high] (0~100). Example: [5, 95]. Without it, the farthest value within 1.5 times the interquartile range (Tukey) */
  whiskers?: readonly [number, number];
  /** Highlighted group. A predicate function receives the group name, not the row: (name, index) => boolean. Default: the group with the largest median */
  highlight?: BaseChartProps<T>["highlight"];
  /** A limit on the value axis: a dashed line at that value, the part of each group past it in the theme's secondary accent (accent2: box, whiskers, dots and density shape), and above each group its distance from the limit, measured from its upper whisker end ("+12 over", "40 left"). Values above the limit are past it */
  limit?: number;
  /** Word before the limit value on the line's label. Default "Limit" (the Korean word in Korean charts) */
  limitLabel?: string;
}

interface BoxInfo {
  g: number;
  name: string;
  st: BoxStats;
  dens: number[];
  /** Finite values (raincloud dots) */
  v: number[];
  hi: boolean;
}

const VS = 48;
/** Narrowest band (px) that leaves room for raincloud dots. A narrower band draws "both" instead */
const RAIN_MIN = 44;
/** Raincloud dot spacing (px): the value axis is cut into rows this tall, and the dots in a row sit this far apart */
const PITCH = 5;

/** Box plot, violin and raincloud: distribution summary per group (quartiles, median, outliers) */
export function BoxPlot<T = Row>(props: BoxPlotProps<T>) {
  props = readProps("box", props);
  const c = useChart(props, { height: (w) => Math.max(200, Math.min(300, w * 0.55)), duration: 850, stagger: 90 });
  const { p, width: W, height: H } = c;
  const variant = props.variant ?? "box";
  // Unpack into two numbers so that a new array with the same values on each render does not trigger a recompute.
  // Percentile whiskers only for two numbers within 0~100 (given in reverse, the smaller one is still the low end); otherwise Tukey whiskers. Values that skipped spec validation never draw NaN either
  const [wa = NaN, wb = NaN] = props.whiskers ?? [];
  const isPct = wa >= 0 && wa <= 100 && wb >= 0 && wb <= 100;
  const wLo = isPct ? Math.min(wa, wb) : undefined;
  const wHi = isPct ? Math.max(wa, wb) : undefined;
  const lim = Number.isFinite(props.limit) ? (props.limit as number) : null;

  const model = useMemo(() => {
    const gg = strGetter(props.group, "group");
    const gv = numGetter(props.value, "value");
    const allNames = uniq(props.data.map((d, i) => gg(d, i)));
    const by = new Map<string, number[]>(allNames.map((n) => [n, []]));
    props.data.forEach((d, i) => {
      const v = gv(d, i);
      if (Number.isFinite(v)) by.get(gg(d, i))!.push(v);
    });
    // Drop groups with no values (their quartiles would be NaN and leave NaN in the SVG)
    const names = allNames.filter((n) => by.get(n)!.length > 0);
    const stats = names.map((n) => boxStats(by.get(n)!, wLo !== undefined && wHi !== undefined ? [wLo, wHi] : undefined));
    const all = [...by.values()].flat();
    const [mn, mx] = extent(lim === null ? all : [...all, lim]);
    const dom = fitDomain(mn, mx, 4, { zero: props.zero ?? false, pad: 0.06 });
    const ys = Array.from({ length: VS }, (_, k) => dom[0] + ((dom[1] - dom[0]) * k) / (VS - 1));
    const dens = variant === "box" ? names.map(() => [] as number[]) : names.map((n) => kde(by.get(n)!, ys));
    const hi = resolveHighlight(props.highlight as never, names as never[], names, stats.map((s) => s.median), "max");
    const boxes: BoxInfo[] = names.map((n, g) => ({ g, name: n, st: stats[g], dens: dens[g], v: by.get(n)!, hi: hi.has(g) }));
    const peak = Math.max(1e-9, ...dens.flat());
    return { boxes, dom, ys, peak };
  }, [props.data, props.group, props.value, props.highlight, props.zero, variant, wLo, wHi, lim]);

  const tickFmt = makeTickFormatter(props.format, c.locale, Math.max(Math.abs(model.dom[0]), Math.abs(model.dom[1])));
  const ticks = scaleLinear(model.dom, [0, 1]).ticks(Math.max(2, Math.round(H / 70)));
  const left = yAxisWidth(ticks, tickFmt, c.locale);
  const msg = MSG[c.lang];
  // The limit line's texts: its label ("Limit 250ms", the name shortened to fit), a group's distance from the limit from its upper whisker end ("+12ms over",
  // "40ms left") and the description's sentence
  const lt = limitTexts(c.lang, lim, props.limitLabel, c.fv, W * 0.3);
  const gaps = lim !== null && c.showLabels;
  const bottom = 22;
  const base = H - bottom;
  // The plot with room kept right of it: the bands; whether a raincloud has room for its dots (raincloud: dots left of each band's center line and the half curve
  // right of it, each up to 42% of the band; a band too narrow for dots draws "both"); the rows kept above it (16px for a raincloud's "1 dot = N", 14px more for the
  // distances from a limit); the value scale; and the widest half of a density shape
  const plot = (room: number) => {
    const band = scaleBand(model.boxes.map((b) => b.name), [left + 4, W - 4 - room], 0.35, 0.15);
    const rain = variant === "raincloud" && band.bandwidth >= RAIN_MIN;
    const top = (rain ? 26 : 10) + (gaps ? 14 : 0);
    return { band, rain, top, y: scaleLinear(model.dom, [base, top]), wmax: rain ? Math.min(band.bandwidth * 0.42, 40) : Math.min(band.bandwidth / 2, 40) };
  };
  /** Whether a density value draws a shape wider than 0.5px, at wmax for the widest half */
  const thick = (d: number, wmax: number) => (d / model.peak) * wmax >= 0.5;
  /** The lowest and highest values a group's marks reach: whiskers, outliers or raincloud dots, and its density shape where it is thick */
  const reach = (b: BoxInfo, rain: boolean, wmax: number) => {
    const pts = [b.st.lo, b.st.hi, ...(rain ? [b.st.min, b.st.max] : props.outliers !== false ? b.st.outliers : []), ...model.ys.filter((_, k) => thick(b.dens[k], wmax))];
    return [Math.min(...pts), Math.max(...pts)];
  };
  // The limit label sits inside the plot just above the line, at the plot's right end, else at its left end (limEnd): the first spot clear of every group's marks
  // (box, whiskers, outliers, dots, density shape) in the full-width plot, trying the value alone at both ends when the whole label fits at neither. Distances give
  // way to it. With every spot taken the whole label goes right of the plot, which keeps room for it
  let limEnd: LimitSpot | null = null;
  if (lim !== null) {
    const p0 = plot(0);
    const taken: Box[] = model.boxes.map((b) => {
      const [lo, hi] = reach(b, p0.rain, p0.wmax).map(p0.y);
      return { x: p0.band(b.name), y: hi, w: p0.band.bandwidth, h: lo - hi };
    });
    // A raincloud's "1 dot = N" at the top right
    if (p0.rain) taken.push({ x: W / 2, y: 0, w: W / 2, h: 21 });
    limEnd = limitSpot(lt.shown, c.fv(lim), p0.y(lim), left + 4, W - 4, taken);
  }
  const limRoom = lim === null || limEnd ? 0 : textWidth(lt.shown, AXIS_FONT, 600) + 8;
  const { band, rain, top, y, wmax } = plot(limRoom);
  const bw = Math.min(band.bandwidth, 64);
  const shape = variant === "raincloud" && !rain ? "both" : variant;
  const room = Math.max(1, Math.floor(Math.min(band.bandwidth * 0.42, 44) / PITCH));
  // Pixel row of the limit (NaN without one). Marks above it are past the limit
  const yl = lim === null ? NaN : Math.round(y(lim));
  // The limit label: at limEnd, else the whole label right of the plot
  const limTxt = lim === null ? null : (limEnd ?? { text: lt.shown, x: W - limRoom + 6, y: yl, anchor: "start" as const });
  const pink = p.paint("accent2");

  // Samples per 5px row of the value axis, by group name (an exiting group holds old data, so it must not read the new groups by index).
  // One dot stands for unit samples, the smallest of 1, 2, 5, 10 … at which the fullest row fits its room
  const dots = useMemo(() => {
    const n = Math.max(1, Math.floor((base - top) / PITCH));
    const counts = new Map<string, number[]>();
    if (rain)
      for (const b of model.boxes) {
        const out = new Array<number>(n).fill(0);
        for (const v of b.v) out[Math.min(n - 1, Math.max(0, Math.floor((base - y(v)) / PITCH)))]++;
        counts.set(b.name, out);
      }
    return { counts, unit: dotUnit(Math.max(0, ...[...counts.values()].flat()), room) };
    // y is determined by model, H and top
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, H, rain, room, top]);

  const stg = c.motion.stagger ?? 90;
  const marks = useMemo<Mark<BoxInfo>[]>(
    () =>
      model.boxes.map((b, k) => {
        const med = y(b.st.median);
        const to = [y(b.st.q1), y(b.st.q3), y(b.st.lo), y(b.st.hi), med, 1];
        return { key: `b:${b.name}`, to, from: [med, med, med, med, med, 0], enter: [med, med, med, med, med, 0], delay: k * stg, data: b };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, H, top, stg],
  );
  const m = useMotion(marks, c.motion);
  const accent = swatch(p, "accent");

  // Each group's distance from the limit, above its top-most mark (the upper whisker, the highest outlier or dot, or a density shape where it is 0.5px wide),
  // where it stays in the chart and touches no other group, the limit label or a distance placed before. Otherwise that group leaves it out
  const gapAt = new Map<number, number>();
  if (gaps && limTxt) {
    const tops = model.boxes.map((b) => y(reach(b, rain, wmax)[1]));
    const cols = model.boxes.map((b, k) => ({ x: band(b.name), y: tops[k], w: band.bandwidth, h: base - tops[k] }));
    const taken: Box[] = [limitGuard(limTxt)];
    model.boxes.forEach((b, k) => {
      // A distance that would sit on the limit line goes just above it
      const at = Math.abs(tops[k] - 9 - yl) < 7 ? yl - 8 : tops[k] - 9;
      const box = labelBox(lt.gap(b.st.hi), band(b.name) + band.bandwidth / 2, at, 10, "middle");
      if (box.x < left || box.x + box.w > W || box.y < 0 || taken.some((t) => overlaps(t, box)) || cols.some((col, j) => j !== k && overlaps(col, box))) return;
      gapAt.set(b.g, at);
      taken.push(box);
    });
  }
  const events: ChartEvent<T>[] = model.boxes.map((b) => ({ datum: null, index: b.g, key: b.name, label: b.name, value: b.st.median, formatted: msg.summary(c.fv(b.st.median), c.fv(b.st.q1), c.fv(b.st.q3)) }));
  let tip: TooltipData | null = null;
  if (c.active !== null && model.boxes[c.active]) {
    const b = model.boxes[c.active];
    tip = {
      x: band(b.name) + band.bandwidth / 2,
      y: y(b.st.hi),
      title: b.name,
      rows: [
        { label: wHi !== undefined ? msg.pct(wHi) : msg.max, value: c.fv(b.st.hi) },
        { label: msg.q3, value: c.fv(b.st.q3) },
        { label: msg.med, value: c.fv(b.st.median), color: b.hi ? accent.fill : p.paint("neutral"), strong: true },
        { label: msg.q1, value: c.fv(b.st.q1) },
        { label: wLo !== undefined ? msg.pct(wLo) : msg.min, value: c.fv(b.st.lo) },
        { label: msg.n, value: msg.count(b.st.n, b.st.outliers.length) },
        ...(lim === null ? [] : [{ label: lt.name, value: lt.gap(b.st.hi) }]),
      ],
    };
  }
  const kind = shape === "box" ? msg.box : rain ? msg.rain : msg.violin;
  const dotNote = rain && dots.unit > 1 ? msg.dot(dots.unit) : "";
  const said = `${kind}. ${model.boxes.map((b) => msg.median(b.name, c.fv(b.st.median))).join(", ")}.${dotNote ? ` ${dotNote}.` : ""}`;
  // A limit adds how many groups reach past it with their upper whisker
  const desc = props.description ?? (lim === null ? said : `${said} ${lt.past(model.boxes.filter((b) => b.st.hi > lim).length, model.boxes.length)}`);
  // Distances moved over the limit line (filled while the groups are drawn)
  const onTop: ReactNode[] = [];
  /** mark(past) drawn over rows y0 to y1: its part above the limit in accent2, as two pieces of the same mark cut at the limit line so no edge of one shows around the other */
  const cutAt = (y0: number, y1: number, mark: (past: boolean) => ReactNode) =>
    !(y0 < yl) ? (
      mark(false)
    ) : y1 <= yl ? (
      mark(true)
    ) : (
      <>
        <svg width={W} height={yl} overflow="hidden">
          {mark(true)}
        </svg>
        <svg y={yl} width={W} height={Math.max(0, H - yl)} overflow="hidden">
          <g transform={`translate(0 ${-yl})`}>{mark(false)}</g>
        </svg>
      </>
    );

  return (
    <ChartFrame c={c} kind={kind} ariaLabel={props.ariaLabel} description={desc} events={events} tip={tip} renderTip={props.tooltip} className={props.className} style={props.style} theme={props.theme}>
      <GridY p={p} ticks={ticks} y={y} x0={left} x1={W - limRoom} fmt={tickFmt} locale={c.locale} zero={false} />
      {m.items.map((it) => {
        const b = it.data;
        const [q1, q3, lo, hi, med, o] = it.v;
        const cx = band(b.name) + band.bandwidth / 2;
        const fill = b.hi ? accent.fill : p.paint("neutral");
        const stroke = b.hi ? accent.fill : p.paint("neutralStrong");
        const isA = c.active === b.g;
        const half = shape === "box" ? bw / 2 : rain ? 3.5 : bw * 0.18;
        // Raincloud: the curve starts and the dots end this far from the center line, beside the thin box
        const off = half + 2.5;
        let violin: string | null = null;
        if (shape !== "box") {
          const x0 = rain ? cx + off : cx;
          let pts = model.ys.map((v, k) => [x0 + (b.dens[k] / model.peak) * wmax * o, y(v)] as [number, number]);
          if (rain) {
            // Only where the curve is wider than 0.5px, plus one sample at each end
            const wide = b.dens.map((d) => thick(d, wmax));
            const a = wide.indexOf(true);
            pts = a < 0 ? [] : pts.slice(Math.max(0, a - 1), wide.lastIndexOf(true) + 2);
          }
          if (pts.length) {
            // The violin mirrors the right half to the left; the raincloud's half closes along its flat side
            const back: [number, number][] = rain ? [[x0, pts[pts.length - 1][1]], [x0, pts[0][1]]] : [...pts].reverse().map(([px, py]) => [cx - (px - cx), py]);
            violin = `M${pts.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join("L")}L${back.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join("L")}Z`;
          }
        }
        const whisker = p.paint(b.hi && (shape === "box" || rain) ? "accent" : "dim");
        const dotOpacity = b.hi ? 0.95 : 0.72;
        const op = it.exiting ? 0.4 : c.dim(b.g);
        const gy = gapAt.get(b.g);
        if (gy !== undefined)
          onTop.push(
            <g key={it.key} opacity={op}>
              <Txt x={cx} y={gy} anchor="middle" size={10} fill={p.paint("muted")} opacity={m.fade(b.g * stg + 450, 300)}>
                {lt.gap(b.st.hi)}
              </Txt>
            </g>,
          );
        const boxD = roundRectPath(cx - half, Math.min(q1, q3), half * 2, Math.abs(q1 - q3), Math.min(4, half / 2));
        const boxMark = (past: boolean) => <path d={boxD} fill={past ? pink : shape === "box" ? fill : rain ? stroke : p.paint(b.hi ? "onAccent" : "ink")} fillOpacity={shape === "box" || rain ? 1 : 0.9} stroke={isA && c.via === "keyboard" ? p.paint("ink") : "none"} strokeWidth={2} />;
        return (
          <g key={it.key} className="ztd-mark" opacity={op} onPointerEnter={(e) => c.setActive(b.g, e.pointerType === "touch" ? "touch" : "pointer")} onClick={() => c.click(b.g)}>
            <rect x={cx - band.step / 2} y={top} width={band.step} height={H - top - bottom} fill="transparent" />
            {/* The density shape's part past the limit is a fill alone: an outline would draw its thin tails as a line up the plot */}
            {violin ? cutAt(0, H, (past) => <path d={violin} fill={past ? pink : fill} fillOpacity={b.hi ? 0.85 : 0.9} stroke={past ? "none" : stroke} strokeWidth={1} />) : null}
            {cutAt(hi, q3, (past) => <line x1={cx} x2={cx} y1={hi} y2={q3} stroke={past ? pink : whisker} strokeWidth={1.4} />)}
            {cutAt(q1, lo, (past) => <line x1={cx} x2={cx} y1={q1} y2={lo} stroke={past ? pink : whisker} strokeWidth={1.4} />)}
            {shape === "box" ? (
              <>
                <line x1={cx - bw * 0.22} x2={cx + bw * 0.22} y1={hi} y2={hi} stroke={hi < yl ? pink : p.paint("dim")} strokeWidth={1.4} />
                <line x1={cx - bw * 0.22} x2={cx + bw * 0.22} y1={lo} y2={lo} stroke={lo < yl ? pink : p.paint("dim")} strokeWidth={1.4} />
              </>
            ) : null}
            {/* A thin box on a density shape keeps its colour, so it still shows on the shape's part past the limit */}
            {shape === "box" || rain ? cutAt(Math.min(q1, q3), Math.max(q1, q3), boxMark) : boxMark(false)}
            <line x1={cx - half} x2={cx + half} y1={med} y2={med} stroke={shape === "box" ? p.paint(b.hi ? "onAccent" : "ink") : p.paint(b.hi && !rain ? "accent" : "panel")} strokeWidth={2.2} />
            {props.outliers !== false && !rain
              ? b.st.outliers.map((v, k) => <circle key={k} cx={cx} cy={y(v)} r={2.6} fill="none" stroke={lim !== null && v > lim ? pink : p.paint(b.hi ? "accent" : "neutralStrong")} strokeWidth={1.3} opacity={o} />)
              : null}
            {/* Raincloud dots: each row stacks outward from the box as the chart enters, and a remainder under one dot's worth is a hollow ring */}
            {(dots.counts.get(b.name) ?? []).flatMap((cnt, k) => {
              const full = Math.floor(cnt / dots.unit);
              const cy = r2(base - PITCH * (k + 0.5));
              // A row above the limit line is past it
              const ink = cy < yl ? pink : stroke;
              return Array.from({ length: Math.round(o * Math.ceil(cnt / dots.unit)) }, (_, j) =>
                j < full ? (
                  <circle key={`${k}:${j}`} cx={r2(cx - off - 2 - j * PITCH)} cy={cy} r={2} fill={ink} fillOpacity={dotOpacity} />
                ) : (
                  <circle key={`${k}:${j}`} cx={r2(cx - off - 2 - j * PITCH)} cy={cy} r={1.35} fill="none" stroke={ink} strokeOpacity={dotOpacity} strokeWidth={1.3} />
                ),
              );
            })}
          </g>
        );
      })}
      {limTxt ? (
        // The limit line across every group, with its label. Both appear with the axis
        <g aria-hidden="true" pointerEvents="none" opacity={m.fade(0, 300)}>
          <line x1={left} x2={W - limRoom} y1={yl} y2={yl} {...limitLine(p.paint("ink"))} />
          <Txt x={limTxt.x} y={limTxt.y} anchor={limTxt.anchor} size={AXIS_FONT} weight={600} fill={p.paint("muted")}>
            {limTxt.text}
          </Txt>
        </g>
      ) : null}
      {/* Distances over the limit line, outlined in the card colour so the line passes behind them */}
      {onTop.length ? <OnHatch fill={p.paint("panel")}>{onTop}</OnHatch> : null}
      <AxisXBand p={p} width={W} labels={model.boxes.map((b) => b.name)} centers={model.boxes.map((b) => band(b.name) + band.bandwidth / 2)} y={H - bottom + 13} strong={new Set(model.boxes.filter((b) => b.hi).map((b) => b.g))} />
      {dotNote ? (
        <Txt x={W - 4} y={14} anchor="end" size={10.5} weight={600} fill={p.paint("muted")}>
          {dotNote}
        </Txt>
      ) : null}
    </ChartFrame>
  );
}
