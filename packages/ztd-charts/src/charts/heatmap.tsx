import { useCallback, useMemo } from "react";
import { AXIS_FONT, thinLabels } from "../core/axis";
import { CanvasLayer } from "../core/CanvasLayer";
import { ChartFrame, Txt } from "../core/ChartFrame";
import { roundRectPath } from "../core/geometry";
import { resolveHighlight } from "../core/highlight";
import { lazyArray } from "../core/lazy";
import type { Mark } from "../core/motion";
import { colorScaleOf, heatColor, scaleSwatch, scaleT } from "../core/palette";
import { ScaleLegend } from "../core/scaleLegend";
import { extent, robustMax } from "../core/scale";
import { textWidth, truncate } from "../core/text";
import type { Accessor, BaseChartProps, ChartEvent, Row, TooltipData } from "../core/types";
import { useChart } from "../core/useChart";
import { useMotion } from "../core/useMotion";
import { numGetter, strGetter, uniq } from "../data/accessor";
import { plural, type ChartLang } from "../core/i18n";
import { readProps } from "../core/readProps";

const en = {
  kind: "Heatmap",
  legend: ["Less", "More"] as [string, string],
  desc: (rows: number, cols: number, mn: string, mx: string) => `${plural(rows, "row")} × ${plural(cols, "column")}, values from ${mn} to ${mx}`,
};
const MSG: Record<ChartLang, typeof en> = {
  en,
  ko: { kind: "히트맵", legend: ["적음", "많음"], desc: (rows, cols, mn, mx) => `${rows}행 × ${cols}열, 값 ${mn}에서 ${mx}까지` },
};

export interface HeatmapProps<T = Row> extends BaseChartProps<T> {
  /** Column field. Default "x" */
  x?: Accessor<T, string>;
  /** Row field. Default "y" */
  y?: Accessor<T, string>;
  value?: Accessor<T, number>;
  /** Numbers inside cells. "auto" shows them only when cells have room. Default "auto" */
  showValues?: boolean | "auto";
  /** Color legend on top. Default true */
  legend?: boolean;
  /** Labels at both ends of the legend. Default ["Less", "More"] (["적음", "많음"] in the Korean locale) */
  legendLabels?: [string, string];
  /** Above this many cells, draw on canvas. Default 2500 */
  canvasThreshold?: number;
  /** Paints the smallest value darkest (for ranks, where rank 1 should be darkest). Default false */
  colorReverse?: boolean;
  /** The value that gets the lightest color. Above it the accent color, below it gray (such as 0 for profit and loss) */
  colorCenter?: number;
  /** Paints in this many discrete steps instead of a smooth scale (2~12). The legend shows each step too */
  colorSteps?: number;
  /** "heat" colours cells from pale yellow to dark red, for data that is literally warm or intense (temperature, load, risk). Default "accent" (the accent colour at different strengths) */
  colorScale?: "accent" | "heat";
}

interface CellInfo<T> {
  i: number;
  col: number;
  row: number;
  value: number;
  t: number;
  datum: T | null;
}

/** Heatmap: the size of each cell where two categories meet, shown as color intensity */
export function Heatmap<T = Row>(props: HeatmapProps<T>) {
  props = readProps("heatmap", props);
  const c = useChart(props, { height: (w) => Math.max(180, Math.min(300, w * 0.48)), duration: 600, stagger: 0 });
  const { p, width: W, height: H } = c;

  const model = useMemo(() => {
    const gx = strGetter(props.x, "x");
    const gy = strGetter(props.y, "y");
    const gv = numGetter(props.value, "value");
    const xs = uniq(props.data.map((d, i) => gx(d, i)));
    const ys = uniq(props.data.map((d, i) => gy(d, i)));
    const xi = new Map(xs.map((k, i) => [k, i]));
    const yi = new Map(ys.map((k, i) => [k, i]));
    const vals = new Float64Array(xs.length * ys.length).fill(NaN);
    const rows: (T | null)[] = new Array(xs.length * ys.length).fill(null);
    props.data.forEach((d, i) => {
      const cx = xi.get(gx(d, i));
      const cy = yi.get(gy(d, i));
      if (cx === undefined || cy === undefined) return;
      const idx = cy * xs.length + cx;
      const v = gv(d, i);
      // Add only numbers, so a duplicate row without a value does not erase the value before it
      if (Number.isFinite(v)) vals[idx] = Number.isFinite(vals[idx]) ? vals[idx] + v : v;
      rows[idx] = d;
    });
    const [mn, mx] = extent(vals);
    return { xs, ys, vals, rows, mn, mx };
  }, [props.data, props.x, props.y, props.value]);

  const nx = model.xs.length;
  const ny = model.ys.length;
  const nCells = nx * ny;
  const useCanvas = c.hydrated && nCells > (props.canvasThreshold ?? 2500);
  const legendH = props.legend === false ? 0 : 20;
  const leftW = Math.min(W * 0.3, Math.max(...model.ys.map((l) => textWidth(l, AXIS_FONT, 500)), 10) + 8);
  const bottom = 20;
  const x0 = leftW + 4;
  const y0 = legendH;
  const cw = (W - x0) / Math.max(1, nx);
  const ch = (H - y0 - bottom) / Math.max(1, ny);
  const gap = Math.min(cw, ch) > 14 ? 2.5 : Math.min(cw, ch) > 5 ? 1 : 0;
  const rad = Math.min(p.theme.radiusMark, Math.min(cw, ch) / 4);
  const top95 = useMemo(() => robustMax(model.vals), [model.vals]);
  const span = Math.max(1e-9, top95 - model.mn) || 1;
  // Color scale options. With a center value, t is -1~1 and the side farther from it (95th percentile) sets the end
  const scale = useMemo(() => colorScaleOf(props.colorReverse, props.colorCenter, props.colorSteps, props.colorScale), [props.colorReverse, props.colorCenter, props.colorSteps, props.colorScale]);
  const center = scale.center;
  const dev = useMemo(() => (center === undefined ? 0 : Math.max(1e-9, robustMax(Array.from(model.vals, (v) => Math.abs(v - center))))), [model.vals, center]);
  const swatch = (t: number) => scaleSwatch(p, t, 0.08, scale);

  const hiSet = useMemo(() => {
    const labels = Array.from({ length: nCells }, (_, i) => `${model.xs[i % nx]}|${model.ys[Math.floor(i / nx)]}`);
    // With reversed colors, the default highlight moves to the darkest cell (the smallest value) too
    return resolveHighlight(props.highlight as never, model.rows as never[], labels, Array.from(model.vals), props.colorReverse ? "min" : "max");
  }, [model, nCells, nx, props.highlight, props.colorReverse]);

  const cells = useMemo<CellInfo<T>[]>(() => {
    const out: CellInfo<T>[] = [];
    for (let i = 0; i < nCells; i++) {
      const v = model.vals[i];
      if (!Number.isFinite(v)) continue;
      out.push({ i, col: i % nx, row: Math.floor(i / nx), value: v, t: center === undefined ? Math.min(1, (v - model.mn) / span) : Math.max(-1, Math.min(1, (v - center) / dev)), datum: model.rows[i] });
    }
    return out;
  }, [model, nCells, nx, span, center, dev]);

  // Number of legend cells: one per step when steps are set
  const nLegend = scale.steps ?? 5;
  const D = c.motion.duration ?? 600;
  const marks = useMemo<Mark<CellInfo<T> | null>[]>(() => {
    if (useCanvas) return [{ key: "__p", to: [1], from: [0], data: null }];
    return cells.map((cl) => ({ key: `h${cl.i}`, to: [1], from: [0], delay: ((cl.col / Math.max(1, nx - 1)) * 0.6 + (cl.row / Math.max(1, ny - 1)) * 0.4) * D * 0.9, data: cl }));
  }, [cells, useCanvas, nx, ny, D]);
  const m = useMotion(marks, c.motion);

  const showValues = props.showValues ?? "auto";
  const sample = c.fmt(model.mx);
  const valuesOn = c.showLabels && (showValues === true || (showValues === "auto" && cw >= textWidth(sample, 10.5, 600) + 8 && ch >= 15));

  const fv = c.fv;
  const events: ChartEvent<T>[] = useMemo(
    () =>
      lazyArray(cells.length, (k) => {
        const cl = cells[k];
        return { datum: cl.datum, index: cl.i, key: `${model.xs[cl.col]}|${model.ys[cl.row]}`, label: `${model.ys[cl.row]} · ${model.xs[cl.col]}`, value: cl.value, formatted: fv(cl.value) };
      }),
    [cells, model, fv],
  );
  const evIndex = useMemo(() => new Map(cells.map((cl, k) => [cl.i, k])), [cells]);

  const pick = (px: number, py: number) => {
    const col = Math.floor((px - x0) / cw);
    const row = Math.floor((py - y0) / ch);
    if (col < 0 || row < 0 || col >= nx || row >= ny) return null;
    const k = evIndex.get(row * nx + col);
    return k === undefined ? null : k;
  };

  let tip: TooltipData | null = null;
  if (c.active !== null && cells[c.active]) {
    const cl = cells[c.active];
    tip = { x: x0 + cl.col * cw + cw / 2, y: y0 + cl.row * ch, title: `${model.ys[cl.row]} · ${model.xs[cl.col]}`, rows: [{ label: c.t.value, value: c.fv(cl.value), color: scale.heat ? swatch(cl.t).raw : p.paint("accent") }] };
  }

  const prog = useCanvas ? m.get("__p")?.[0] ?? 1 : 1;
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, t: number, color: (v: string, fb: string) => string) => {
      const acc = color("--ztd-accent", p.theme.accent);
      const neg = color("--ztd-neutral-strong", p.theme.neutralStrong);
      // The heat scale in 65 steps, looked up per cell instead of mixed per cell
      const heat = scale.heat ? Array.from({ length: 65 }, (_, i) => heatColor(p.theme.panel, i / 64)) : null;
      let fill = acc;
      ctx.fillStyle = acc;
      for (const cl of cells) {
        const wave = (cl.col / Math.max(1, nx - 1)) * 0.6 + (cl.row / Math.max(1, ny - 1)) * 0.4;
        const o = Math.max(0, Math.min(1, (t * 1.25 - wave) * 4));
        if (o <= 0) continue;
        // Gray below the center value. There can be thousands of cells, so colors are recomputed only when they change
        const k = scaleT(cl.t, scale);
        const col = k < 0 ? neg : heat ? heat[Math.round(Math.min(1, k) * 64)] : acc;
        if (col !== fill) ctx.fillStyle = fill = col;
        ctx.globalAlpha = (heat && k >= 0 ? 1 : 0.08 + 0.92 * Math.min(1, Math.abs(k))) * o;
        ctx.fillRect(x0 + cl.col * cw + gap / 2, y0 + cl.row * ch + gap / 2, Math.max(0.5, cw - gap), Math.max(0.5, ch - gap));
      }
      ctx.globalAlpha = 1;
    },
    [cells, nx, ny, x0, y0, cw, ch, gap, p.theme.accent, p.theme.neutralStrong, p.theme.panel, scale],
  );

  // Text widths are not remeasured on every hover redraw
  const xLabelIdx = useMemo(() => thinLabels(model.xs.map((_, i) => x0 + i * cw + cw / 2), model.xs, AXIS_FONT, 6), [model.xs, x0, cw]);
  const yLabelIdx = ch >= 11 ? model.ys.map((_, i) => i) : model.ys.map((_, i) => i).filter((i) => i % Math.ceil(12 / Math.max(1, ch)) === 0);
  const msg = MSG[c.lang];
  const desc = props.description ?? `${msg.kind}. ${msg.desc(ny, nx, c.fv(model.mn), c.fv(model.mx))}.`;
  const ll = props.legendLabels ?? msg.legend;

  return (
    <ChartFrame
      c={c}
      surface={false}
      kind={msg.kind}
      ariaLabel={props.ariaLabel}
      description={desc}
      events={events}
      tip={tip}
      renderTip={props.tooltip}
      className={props.className}
      style={props.style}
      theme={props.theme}
      onPointerMove={(px, py, e) => {
        const k = pick(px, py);
        if (k !== c.active) c.setActive(k, e.pointerType === "touch" ? "touch" : "pointer");
      }}
      onKey={(e) => {
        // Up and down arrows move to the row above or below in the same column (skipping empty cells and stopping at the ends)
        const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        const cl = c.active === null ? null : cells[c.active];
        if (!d || !cl) return false;
        for (let r = cl.row + d; r >= 0 && r < ny; r += d) {
          const k = evIndex.get(r * nx + cl.col);
          if (k !== undefined) {
            c.setActive(k, "keyboard");
            break;
          }
        }
        return true;
      }}
      underlay={useCanvas ? <CanvasLayer width={W} height={H} draw={draw} progress={prog} version={c.sig} /> : undefined}
    >
      {props.legend !== false ? <ScaleLegend p={p} right={W} steps={nLegend} scale={scale} labels={ll} min={0.08} /> : null}
      {!useCanvas
        ? m.items.map((it) => {
            const cl = it.data;
            if (!cl) return null;
            const s = swatch(cl.t);
            const x = x0 + cl.col * cw + gap / 2;
            const y = y0 + cl.row * ch + gap / 2;
            const w = Math.max(0.5, cw - gap);
            const h = Math.max(0.5, ch - gap);
            const k = evIndex.get(cl.i) ?? -1;
            const isHi = hiSet.has(cl.i);
            return (
              <g key={it.key} opacity={it.v[0]}>
                <path d={roundRectPath(x, y, w, h, rad)} fill={s.fill} opacity={s.opacity * (c.active === null || c.active === k ? 1 : 0.55)} className="ztd-mark" onPointerEnter={(e) => c.setActive(k, e.pointerType === "touch" ? "touch" : "pointer")} onClick={() => c.click(k)} />
                {isHi || c.active === k ? <path d={roundRectPath(x - 1, y - 1, w + 2, h + 2, rad + 1)} fill="none" stroke={p.paint("ink")} strokeWidth={isHi && c.active !== k ? 1.5 : 2} pointerEvents="none" /> : null}
                {valuesOn ? (
                  <Txt x={x + w / 2} y={y + h / 2} anchor="middle" size={10.5} weight={isHi ? 800 : 600} fill={s.text}>
                    {c.fmt(cl.value)}
                  </Txt>
                ) : null}
              </g>
            );
          })
        : c.active !== null && cells[c.active]
          ? (() => {
              const cl = cells[c.active];
              return <rect x={x0 + cl.col * cw} y={y0 + cl.row * ch} width={cw} height={ch} fill="none" stroke={p.paint("ink")} strokeWidth={1.5} pointerEvents="none" />;
            })()
          : null}
      <g aria-hidden="true">
        {yLabelIdx.map((i) => (
          <Txt key={i} x={leftW} y={y0 + i * ch + ch / 2} anchor="end" size={AXIS_FONT} weight={500} fill={p.paint("muted")}>
            {truncate(model.ys[i], leftW - 2, AXIS_FONT, 500)}
          </Txt>
        ))}
        {xLabelIdx.map((i) => (
          <Txt key={i} x={x0 + i * cw + cw / 2} y={H - bottom + 12} anchor="middle" size={AXIS_FONT} fill={p.paint("muted")}>
            {model.xs[i]}
          </Txt>
        ))}
      </g>
    </ChartFrame>
  );
}
