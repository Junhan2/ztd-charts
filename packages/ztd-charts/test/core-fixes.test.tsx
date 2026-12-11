import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import type { KeyboardEvent, ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { autoLegend, Chart } from "../src/charts/Chart";
import { BarChart } from "../src/charts/bar";
import { LineChart } from "../src/charts/line";
import { PieChart } from "../src/charts/pie";
import { GaugeChart } from "../src/charts/radial";
import { SlopeChart } from "../src/charts/slope";
import { ChartCard, Legend } from "../src/components/ChartCard";
import { StatCard } from "../src/components/StatCard";
import { AxisPill, GridY, tickLabels, yAxisWidth } from "../src/core/axis";
import { ChartFrame, type ChartFrameProps } from "../src/core/ChartFrame";
import { makeFormatter, makeTickFormatter } from "../src/core/format";
import { CHART_VIEW, isShown } from "../src/core/hooks";
import { MotionEngine } from "../src/core/motion";
import { fitDomain, fitLogDomain, logTicks, niceStep, scaleLinear, scaleLog, timeTicks } from "../src/core/scale";
import { prepSeries } from "../src/core/series";
import { truncate } from "../src/core/text";
import { FIELD_PROPS, type ChartCtx } from "../src/core/useChart";
import type { ChartEvent } from "../src/core/types";
import { CHARTS } from "../src/spec";
import { makePainter } from "../src/theme/context";
import { darkTheme } from "../src/theme/tokens";

const darkPainter = makePainter(darkTheme, false);

afterEach(() => {
  vi.doUnmock("react");
  vi.doUnmock("../src/core/env");
  vi.doUnmock("../src/core/hooks");
  vi.doUnmock("../src/charts/sparkline");
  vi.resetModules();
  vi.unstubAllGlobals();
});

type Row = { x: string; y: number };
const ev = (i: number): ChartEvent<Row> => ({ datum: null, index: i, key: `k${i}`, label: `L${i}`, value: i, formatted: String(i) });

/** Minimal ctx to pass to ChartFrame. setActive and click record their calls */
function fakeCtx(active: number | null) {
  const calls = { setActive: [] as unknown[][], click: [] as number[] };
  const c = {
    p: darkPainter,
    width: 400,
    height: 200,
    measured: true,
    responsive: false,
    pending: false,
    node: null,
    hydrated: true,
    ref: () => {},
    motion: {} as ChartCtx<Row>["motion"],
    fv: String,
    fmt: String,
    pct: String,
    locale: "en-US",
    lang: "en",
    t: { chart: "chart", table: (l: string) => l, more: String, value: "Value", empty: "No data." },
    active,
    via: null,
    setActive: (...a: unknown[]) => void calls.setActive.push(a),
    click: (i: number) => void calls.click.push(i),
    events: { current: [] },
    showTooltip: true,
    showLabels: true,
    dim: () => 1,
    sig: "",
  } as unknown as ChartCtx<Row>;
  return { c, calls };
}

/** Renders ChartFrame on the server and returns the rendered root div element (its props, such as onKeyDown) */
function frameRoot(Frame: typeof ChartFrame, props: Partial<ChartFrameProps<Row>> & { c: ChartCtx<Row> }) {
  let root: ReactElement<Record<string, unknown>> | null = null;
  function Probe() {
    root = Frame({ kind: "Test chart", description: "desc", events: [ev(0), ev(1), ev(2)], tip: null, ...props }) as ReactElement<Record<string, unknown>>;
    return root;
  }
  const html = renderToStaticMarkup(<Probe />);
  return { root: root as unknown as ReactElement<{ onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void }>, html };
}

function key(k: string, onChild = false) {
  const self = {};
  const e = { key: k, target: onChild ? {} : self, currentTarget: self, prevented: false, preventDefault() {
    e.prevented = true;
  } };
  return e as typeof e & KeyboardEvent<HTMLDivElement>;
}

describe("ChartFrame keyboard (a11y)", () => {
  it("Enter pressed on an inner button neither calls the chart onClick nor blocks it", () => {
    const { c, calls } = fakeCtx(1);
    const { root } = frameRoot(ChartFrame, { c });
    const fromButton = key("Enter", true);
    root.props.onKeyDown(fromButton);
    expect(calls.click).toEqual([]);
    expect(fromButton.prevented).toBe(false);
    const onFrame = key("Enter");
    root.props.onKeyDown(onFrame);
    expect(calls.click).toEqual([1]);
    expect(onFrame.prevented).toBe(true);
  });

  it("does not swallow Escape when nothing is selected", () => {
    const idle = fakeCtx(null);
    const esc = key("Escape");
    frameRoot(ChartFrame, { c: idle.c }).root.props.onKeyDown(esc);
    expect(esc.prevented).toBe(false);
    expect(idle.calls.setActive).toEqual([]);

    const busy = fakeCtx(2);
    const esc2 = key("Escape");
    frameRoot(ChartFrame, { c: busy.c }).root.props.onKeyDown(esc2);
    expect(esc2.prevented).toBe(true);
    expect(busy.calls.setActive).toEqual([[null, "keyboard"]]);
  });
});

describe("ChartFrame hidden text and description", () => {
  it("the screen reader table and live region hide with inline styles even without CSS (SSR, no JS)", () => {
    const html = renderToStaticMarkup(<BarChart data={[{ x: "A", y: 1 }, { x: "B", y: 2 }]} x="x" y="y" width={400} animate={false} />);
    const hidden = html.match(/<(span|div) class="ztd-sr"[^>]*>/g) ?? [];
    expect(hidden).toHaveLength(2);
    for (const tag of hidden) {
      expect(tag).toContain("position:absolute");
      expect(tag).toContain("width:1px");
      expect(tag).toContain("height:1px");
      expect(tag).toContain("overflow:hidden");
      expect(tag).toContain("clip:rect(0 0 0 0)");
      expect(tag).toContain("white-space:nowrap");
      expect(tag).toContain("margin:-1px");
    }
  });

  it("with no data, reads 'No data.' instead of the extent default (every chart with no items)", () => {
    const leaks: string[] = [];
    for (const ch of CHARTS) {
      for (const [locale, text] of [["en-US", "No data."], ["ko", "데이터가 없어요."]] as const) {
        const html = renderToStaticMarkup(<Chart spec={{ ...ch.example, data: [] }} width={400} animate={false} locale={locale} />);
        const desc = /<desc id="[^"]+">([^<]*)<\/desc>/.exec(html)?.[1];
        if (desc !== text) leaks.push(`${ch.type} ${locale}: ${desc}`);
      }
    }
    // The gauge makes one item with value 0 even without data (radial.tsx), so ChartFrame cannot tell it is an empty chart
    expect(leaks.filter((l) => !l.startsWith("gauge "))).toEqual([]);
  });

  it("a description given directly is still used with no data", () => {
    const html = renderToStaticMarkup(<BarChart data={[]} x="x" y="y" width={400} animate={false} description="Quarterly revenue" />);
    expect(html).toMatch(/<desc id="[^"]+">Quarterly revenue<\/desc>/);
  });
});

describe("empty state on screen", () => {
  const texts = (html: string) => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

  it("a chart with no items shows the empty text in place of its axes, so no tick labels", () => {
    for (const [locale, text] of [["en-US", "No data."], ["ko", "데이터가 없어요."]] as const) {
      expect(texts(renderToStaticMarkup(<Chart spec={{ type: "line", data: [], encoding: { x: "month", y: "v" } }} width={480} animate={false} locale={locale} />))).toEqual([text]);
      expect(texts(renderToStaticMarkup(<BarChart data={[]} x="k" y="v" width={480} animate={false} locale={locale} />))).toEqual([text]);
    }
  });

  it("a pie whose values are all 0 draws an empty ring with the empty text", () => {
    const html = renderToStaticMarkup(<PieChart data={[{ label: "A", value: 0 }, { label: "B", value: 0 }]} width={480} animate={false} />);
    expect(texts(html)).toEqual(["No data."]);
    expect(html).toMatch(/<circle [^>]*fill="none"/);
  });

  it("bars whose values are all 0 are still items: they keep their axis and show no empty text", () => {
    const t = texts(renderToStaticMarkup(<BarChart data={[{ k: "A", v: 0 }, { k: "B", v: 0 }]} x="k" y="v" width={480} animate={false} />));
    expect(t).toEqual(expect.arrayContaining(["A", "B"]));
    expect(t).not.toContain("No data.");
  });
});

describe("ChartFrame touch dismiss effect (perf)", () => {
  it("does not use the ctx object made on each render as an effect dependency (so listeners are not reattached every time)", async () => {
    const deps: unknown[][] = [];
    vi.resetModules();
    vi.doMock("react", async (orig) => {
      const R = await orig<typeof import("react")>();
      return { ...R, useEffect: (fn: () => void, d?: unknown[]) => (d && deps.push(d), R.useEffect(fn, d)) };
    });
    const { ChartFrame: Fresh } = await import("../src/core/ChartFrame");
    const a = fakeCtx(null).c;
    const b = { ...a } as ChartCtx<Row>;
    frameRoot(Fresh, { c: a });
    const first = deps.splice(0);
    frameRoot(Fresh, { c: b });
    expect(first.length).toBeGreaterThan(0);
    for (const d of [...first, ...deps]) expect(d.includes(a) || d.includes(b)).toBe(false);
  });
});

describe("useChart setActive (StrictMode)", () => {
  it("onHover fires once per change even when the setState updater runs twice", async () => {
    // A useState that calls the updater twice, like StrictMode
    vi.resetModules();
    vi.doMock("react", async (orig) => {
      const R = await orig<typeof import("react")>();
      return {
        ...R,
        useState: <S,>(init: S | (() => S)) => {
          const [v, set] = R.useState(init);
          return [v, (u: S | ((p: S) => S)) => (typeof u === "function" && ((u as (p: S) => S)(v), (u as (p: S) => S)(v)), set(u))];
        },
      };
    });
    const { useChart } = await import("../src/core/useChart");
    const hovered: (string | null)[] = [];
    let ctx: ChartCtx<Row> | null = null;
    function Probe() {
      ctx = useChart<Row>({ data: [], onHover: (e) => hovered.push(e ? e.label : null) }, { height: 100 });
      ctx.events.current = [ev(0), ev(1)];
      return null;
    }
    renderToStaticMarkup(<Probe />);
    const c = ctx as unknown as ChartCtx<Row>;
    c.setActive(1);
    c.setActive(1);
    c.setActive(null);
    await Promise.resolve();
    expect(hovered).toEqual(["L1", null]);
  });
});

describe("hover sync (syncId) and hover display", () => {
  it("sends the pointed x with the same syncId, and the receiver finds it by label when it has no key", async () => {
    const { joinSync, syncIndex, useSync } = await import("../src/core/sync");
    const { useChart } = await import("../src/core/useChart");
    const got: unknown[] = [];
    const leave = joinSync("g", (at) => got.push(at));
    let ctx: ChartCtx<Row> | null = null;
    function Probe() {
      ctx = useChart<Row>({ data: [] }, { height: 100 });
      ctx.events.current = [ev(0), ev(1)];
      useSync(ctx, "g", ["k0", "k1"], ["Jan", "Feb"]);
      return null;
    }
    renderToStaticMarkup(<Probe />);
    const c = ctx as unknown as ChartCtx<Row>;
    c.setActive(1);
    c.setActive(1);
    c.setActive(null);
    leave();
    expect(got).toEqual([{ key: "k1", label: "Feb" }, null]);
    // Keys of different forms, like a date x (timestamp key) and a text category, still match when the labels are equal. Long label lists are not scanned
    expect(syncIndex(["2025-01", "2025-02"], ["Jan", "Feb"], { key: "1738368000000", label: "Feb" })).toBe(1);
    const many = Array.from({ length: 1001 }, (_, i) => `L${i}`);
    expect(syncIndex(many.map((_, i) => `k${i}`), many, { key: "none", label: "L5" })).toBe(-1);
  });

  it("a position from a linked chart (sync) draws without a tooltip, and gets ztd-still under reduced motion", () => {
    const { c } = fakeCtx(0);
    const tip = { x: 100, y: 80, title: "L0", rows: [{ value: "1" }] };
    const m = c as unknown as { via: string; reduced: boolean };
    m.via = "sync";
    expect(frameRoot(ChartFrame, { c, tip }).html).not.toContain("ztd-tip");
    m.via = "pointer";
    expect(frameRoot(ChartFrame, { c, tip }).html).toContain("ztd-tip");
    m.reduced = true;
    expect(frameRoot(ChartFrame, { c, tip }).html).toContain('class="ztd-root ztd-still"');
  });

  it("x axis pill stays inside the chart width", () => {
    const html = renderToStaticMarkup(<svg>{AxisPill({ p: darkPainter, x: 2, y: 190, label: "Jan 2025", width: 400 })}</svg>);
    expect(Number(/translate\(([\d.]+)px/.exec(html)?.[1])).toBeGreaterThan(20);
    expect(html).toContain("Jan 2025");
  });
});

describe("SSR hydration: CSS entrance styles (waffle, calendar)", () => {
  async function renderInBrowser(hydrated: boolean) {
    vi.resetModules();
    vi.stubGlobal("window", {});
    vi.doMock("../src/core/env", async (orig) => ({ ...(await orig<typeof import("../src/core/env")>()), isBrowser: true }));
    vi.doMock("../src/core/hooks", async (orig) => ({ ...(await orig<typeof import("../src/core/hooks")>()), useHydrated: () => hydrated }));
    const { WaffleChart } = await import("../src/charts/waffle");
    const { CalendarHeatmap } = await import("../src/charts/calendar");
    const days = Array.from({ length: 40 }, (_, i) => ({ date: `2024-01-${String((i % 28) + 1).padStart(2, "0")}`, value: i }));
    return [
      renderToString(<WaffleChart data={[{ label: "A", value: 40 }, { label: "B", value: 60 }]} label="label" value="value" width={400} />),
      renderToString(<CalendarHeatmap data={days} date="date" value="value" width={600} />),
      renderToString(<WaffleChart data={[{ label: "A", value: 40 }, { label: "B", value: 60 }]} label="label" value="value" shape="arc" total={120} referenceLines={[{ value: 61, label: "Majority" }]} width={400} />),
    ];
  }

  it("semicircle waffle's first render before hydration matches the server render down to the text", async () => {
    const browser = (await renderInBrowser(false))[2];
    vi.resetModules();
    vi.doUnmock("../src/core/env");
    vi.doUnmock("../src/core/hooks");
    vi.unstubAllGlobals();
    const { WaffleChart } = await import("../src/charts/waffle");
    const server = renderToString(<WaffleChart data={[{ label: "A", value: 40 }, { label: "B", value: 60 }]} label="label" value="value" shape="arc" total={120} referenceLines={[{ value: 61, label: "Majority" }]} width={400} />);
    expect(browser).toBe(server);
    expect(server).toContain("<circle");
  });

  it("first render before hydration has no entrance styles, like the server", async () => {
    for (const html of await renderInBrowser(false)) {
      expect(html).not.toMatch(/style="(opacity:0|animation:ztd-)/);
    }
  });

  it("entrance styles are applied after hydration", async () => {
    const [waffle, calendar] = await renderInBrowser(true);
    expect(waffle).toMatch(/style="(opacity:0|animation:ztd-pop)/);
    expect(calendar).toMatch(/style="(opacity:0|animation:ztd-fade)/);
  });
});

describe("entrance start threshold (useViewport)", () => {
  // Observer result for a chart spanning h from top in a viewport of height vh.
  // The observed area shrinks by the bottom value of CHART_VIEW.rootMargin ("-8%" or "0px")
  const entryAt = (top: number, h: number, vh: number, rootMargin: string = CHART_VIEW.rootMargin) => {
    const bottom = rootMargin.trim().split(/\s+/)[2] ?? rootMargin;
    const inset = bottom.endsWith("%") ? (-parseFloat(bottom) / 100) * vh : -parseFloat(bottom);
    const rootH = vh - inset;
    const seen = Math.max(0, Math.min(rootH, top + h) - Math.max(0, top));
    return { isIntersecting: seen > 0, intersectionRatio: seen / h, intersectionRect: { height: seen } as DOMRectReadOnly, rootBounds: { height: rootH } as DOMRectReadOnly };
  };
  const shown = (top: number, h: number, vh: number) => isShown(entryAt(top, h, vh), CHART_VIEW.threshold, CHART_VIEW.enoughPx);

  it("tall charts with only the top of the docs card visible still start (tile map, bar race, timeline, tree at 1280x900)", () => {
    // Exactly the slots that stayed empty for 7 seconds on the live site: chart top, height
    const prod = [[769.19, 515.09], [791.66, 284], [769.19, 236], [763.61, 406.5]];
    for (const [top, h] of prod) expect(shown(top, h, 900), `${top} ${h}`).toBe(true);
    // Under the old rule (25%, with a bottom band of 8% excluded) all four waited (the timeline was 0.2px short of 25%)
    for (const [top, h] of prod) expect(isShown(entryAt(top, h, 900, "0px 0px -8% 0px"), 0.25), `${top} ${h}`).toBe(false);
  });

  it("charts much taller than the screen start with 96px visible, small charts need a quarter visible", () => {
    expect(shown(800, 3000, 900)).toBe(true);
    expect(shown(820, 3000, 900)).toBe(false);
    expect(shown(880, 120, 900)).toBe(false);
    expect(shown(870, 120, 900)).toBe(true);
    expect(shown(950, 300, 900)).toBe(false);
  });

  it("public useInView keeps its threshold (ratio, or half the screen)", () => {
    expect(isShown(entryAt(769, 515, 900, "0px"), 0.5)).toBe(false);
    expect(isShown(entryAt(400, 3000, 900, "0px"), 0.5)).toBe(true);
  });
});

describe("axis tick labels (axis)", () => {
  const fmt = makeFormatter({ maximumFractionDigits: 0 }, "de-DE");
  it("uses the given locale when overlapping labels switch to full numbers", () => {
    expect(tickLabels([0, 0.1, 0.2, 0.3], fmt, "de-DE")).toEqual(["0", "0,1", "0,2", "0,3"]);
    expect(yAxisWidth([0, 1000.5, 2000.5], makeFormatter({ maximumFractionDigits: 0, notation: "compact" }, "de-DE"), "de-DE")).toBeGreaterThan(18);
    const svg = renderToStaticMarkup(
      <svg>
        <GridY p={darkPainter} ticks={[0, 0.1, 0.2]} y={(v) => v * 100} x0={40} x1={200} fmt={fmt} locale="de-DE" />
      </svg>,
    );
    expect(svg).toContain(">0,1<");
  });
  it("falls back to en-US as before when no locale is given", () => {
    expect(tickLabels([0, 0.1], fmt)).toEqual(["0", "0.1"]);
  });
  it("keeps the format (percent, ratio, currency, prefix and suffix) when overlapping labels need more decimals", () => {
    expect(tickLabels([10.2, 10.4, 10.6, 10.8], makeTickFormatter("percent"))).toEqual(["10.2%", "10.4%", "10.6%", "10.8%"]);
    expect(tickLabels([0.102, 0.104, 0.106, 0.108], makeTickFormatter("ratio"))).toEqual(["10.2%", "10.4%", "10.6%", "10.8%"]);
    expect(tickLabels([1.081, 1.082, 1.083, 1.084], makeTickFormatter("currency"))).toEqual(["$1.081", "$1.082", "$1.083", "$1.084"]);
    expect(tickLabels([100.2, 100.4, 100.6, 100.8], makeTickFormatter({ suffix: "ms", maximumFractionDigits: 0 }))).toEqual(["100.2ms", "100.4ms", "100.6ms", "100.8ms"]);
    // An object format keeps its own locale; compact and a null format (from JSON) still switch to full numbers
    expect(tickLabels([0, 0.1], makeTickFormatter({ maximumFractionDigits: 0 }, "de-DE"))).toEqual(["0", "0,1"]);
    expect(tickLabels([1_200_000, 1_205_000, 1_210_000], makeTickFormatter("compact"))).toEqual(["1,200,000", "1,205,000", "1,210,000"]);
    expect(tickLabels([0.11, 0.12], makeTickFormatter(null as never))).toEqual(["0.11", "0.12"]);
    // roundingIncrement switches to full numbers as before instead of throwing (Intl wants equal minimum and maximum decimals with it)
    expect(tickLabels([0, 2, 4, 6], makeTickFormatter({ roundingIncrement: 5, maximumFractionDigits: 0 }))).toEqual(["0", "2", "4", "6"]);
  });
});

describe("numeric x labels (series)", () => {
  it("small decimals do not collapse into the same label", () => {
    const m = prepSeries([{ x: 0.001, y: 1 }, { x: 0.002, y: 2 }, { x: 0.25, y: 3 }], "x", "y", undefined);
    expect(m.labels).toEqual(["0.001", "0.002", "0.25"]);
  });
  it("four-digit integers alone are years and get no thousands separator", () => {
    expect(prepSeries([{ x: 2019, y: 1 }, { x: 2020, y: 2 }], "x", "y", undefined).labels).toEqual(["2019", "2020"]);
    expect(prepSeries([{ x: 2019, y: 1 }, { x: 12000, y: 2 }], "x", "y", undefined).labels).toEqual(["2,019", "12,000"]);
  });
});

describe("truncate (text)", () => {
  it("does not cut in the middle of a surrogate pair", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const s of ["Ab😀😀😀😀😀", "😀😀😀😀😀😀abc", "abc😀😀😀😀"]) {
      for (let w = 10; w <= 80; w += 1) expect(lone.test(truncate(s, w, 11)), `${s} @${w}`).toBe(false);
    }
  });
});

describe("fitDomain (scale)", () => {
  it("the domain step equals the tick step: fitDomain(0, 5.5)", () => {
    const d = fitDomain(0, 5.5);
    expect(d).toEqual([0, 6]);
    expect(scaleLinear(d, [0, 1]).ticks(4)).toEqual([0, 2, 4, 6]);
  });
  it("the top is a tick, or a value more than 30% of a tick step away plus padding (0~1000 sweep)", () => {
    for (let hi = 1; hi <= 1000; hi += 0.5) {
      const [a, b] = fitDomain(0, hi, 4);
      const s = niceStep(b - a, 4);
      const nHi = Math.ceil(hi / s - 1e-9) * s;
      expect(b === nHi || nHi - hi > s * 0.3, `hi=${hi} → [${a}, ${b}], step ${s}`).toBe(true);
    }
  });
});

describe("log axis domain and ticks (scale)", () => {
  /** Domain (5 significant digits) and the ticks for that domain */
  const row = (lo: number, hi: number, px: number) => {
    const d = fitLogDomain(lo, hi);
    return [d.map((v) => +v.toPrecision(5)), logTicks(d[0], d[1], px)];
  };
  it("a tick per 10x, every k decades when narrow, 1·2·5 when wide, 1~9 or linear ticks within one decade", () => {
    expect(row(120, 7907270, 248)).toEqual([[100, 1e7], [100, 1e3, 1e4, 1e5, 1e6, 1e7]]);
    expect(row(120, 7907270, 168)).toEqual([[100, 1e7], [100, 1e3, 1e4, 1e5, 1e6, 1e7]]);
    expect(row(0.001, 1e6, 248)).toEqual([[0.001, 1e6], [0.001, 0.01, 0.1, 1, 10, 100, 1e3, 1e4, 1e5, 1e6]]);
    expect(row(1e-3, 1e9, 248)).toEqual([[0.001, 1e9], [0.01, 1, 100, 1e4, 1e6, 1e8]]);
    expect(row(3, 90, 286)).toEqual([[2.3644, 100], [5, 10, 20, 50, 100]]);
    expect(row(900, 1100, 248)).toEqual([[887.45, 1115.6], [900, 1000]]);
    expect(row(1000, 1050, 248)).toEqual([[1000, 1053.6], [1000, 1020, 1040]]);
    expect(row(100, 100, 248)).toEqual([[31.623, 316.23], [50, 100, 200]]);
    expect(fitLogDomain(-5, 0)).toEqual([1, 10]);
  });
  it("log scale maps values at or below 0 to NaN (not drawn)", () => {
    const s = scaleLog([1, 100], [0, 200]);
    expect([s(0), s(-5)]).toEqual([NaN, NaN]);
    expect(s(10)).toBeCloseTo(100);
    expect(s.invert(100)).toBeCloseTo(10);
  });
});

describe("timeTicks (scale)", () => {
  it("month ticks across a year change write the year with four digits", () => {
    const labels = timeTicks(new Date(2023, 9, 1).getTime(), new Date(2024, 5, 1).getTime(), 6).map((t) => t.label);
    expect(labels).toContain("Jan 2024");
    expect(labels.some((l) => /\b\d{2}$/.test(l) && !/\d{4}$/.test(l))).toBe(false);
  });
});

describe("MotionEngine", () => {
  it("items() keeps first-seen order", () => {
    const e = new MotionEngine<null>();
    e.snap(["b", "a", "c"].map((key) => ({ key, to: [1], data: null })));
    e.update(["c", "a", "b", "d"].map((key) => ({ key, to: [2], data: null })), 0);
    expect(e.items().map((i) => i.key)).toEqual(["b", "a", "c", "d"]);
  });
  it("spring does not visibly jump at the end over long distances", () => {
    const e = new MotionEngine<null>();
    e.configure("spring", 900);
    e.snap([{ key: "a", to: [0], data: null }]);
    e.update([{ key: "a", to: [500], data: null }], 0);
    let prev = 0;
    let t = 0;
    for (; t <= 5000 && e.animating; t += 1000 / 60) {
      prev = e.get("a")![0];
      e.step(t);
    }
    expect(e.animating).toBe(false);
    expect(e.get("a")![0]).toBe(500);
    expect(500 - prev).toBeLessThan(0.2);
    expect(t).toBeLessThan(900 * 2);
  });
});

describe("Legend", () => {
  it("items with the same name get distinct keys", () => {
    let el: ReactElement<{ children: ReactElement[] }> | null = null;
    function Probe() {
      el = Legend({ items: [{ label: "A" }, { label: "A" }, { label: "B" }] }) as ReactElement<{ children: ReactElement[] }>;
      return el;
    }
    renderToStaticMarkup(<Probe />);
    const keys = (el as unknown as ReactElement<{ children: ReactElement[] }>).props.children.map((li) => li.key);
    expect(new Set(keys).size).toBe(3);
  });
  it("with onToggle, items are buttons: a click passes that name, and the last remaining series cannot be turned off", () => {
    const calls: string[] = [];
    let el: unknown = null;
    function Probe() {
      el = Legend({ items: [{ label: "A" }, { label: "B" }, { label: "C" }], hidden: ["A", "C"], onToggle: (s) => calls.push(s) });
      return el as ReactElement;
    }
    const html = renderToStaticMarkup(<Probe />);
    expect((html.match(/<button /g) ?? []).length).toBe(3);
    const kids = (e: unknown) => (e as ReactElement<{ children: unknown }>).props.children;
    const items = kids((kids(el) as unknown[])[0]) as unknown[];
    const button = (i: number) => kids(items[i]) as ReactElement<{ onClick: () => void; "aria-disabled"?: boolean }>;
    button(0).props.onClick();
    expect(calls).toEqual(["A"]);
    expect(button(1).props["aria-disabled"]).toBe(true);
    button(1).props.onClick();
    expect(calls).toEqual(["A"]);
  });
});

describe("StatCard", () => {
  const data = [452, 460, 455, 471, 480].map((v, i) => ({ day: `2025-06-0${i + 1}`, v }));

  /** Background color of the +6.2% badge */
  const badgeBg = (h: string) => /<span style="[^"]*background:([^;"]+)[^"]*">\+6\.2%<\/span>/.exec(h)?.[1];

  it("shows the last value, a change badge from first to last, and tints the badge only when the move is good", () => {
    const up = renderToStaticMarkup(<StatCard label="MRR" data={data} x="day" y="v" unit="K" note="Last 5 days" />);
    expect(up).toContain(">480K<");
    expect(up).toContain(">+6.2%<");
    expect(up).toContain(">Last 5 days<");
    const good = badgeBg(up);
    const down = badgeBg(renderToStaticMarkup(<StatCard label="Churn" data={data} x="day" y="v" better="down" />));
    expect(good).toBeTruthy();
    expect(down).toBeTruthy();
    expect(good).not.toBe(down);
  });

  it("swaps the number and the note to the point under the pointer or keyboard", async () => {
    const at = { datum: null, index: 2, key: "k", label: "Jun 3", value: 455, formatted: "455K" };
    let spark: Record<string, unknown> = {};
    vi.doMock("../src/charts/sparkline", () => ({ Sparkline: (p: Record<string, unknown>) => ((spark = p), null) }));
    vi.doMock("react", async (orig) => {
      const R = await orig<typeof import("react")>();
      return {
        ...R,
        useState: (init: unknown) => {
          const st = R.useState(init);
          return init === null ? [at, () => {}] : st;
        },
      };
    });
    const { StatCard } = await import("../src/components/StatCard");
    const h = renderToStaticMarkup(<StatCard label="MRR" data={data} x="day" y="v" unit="K" note="Last 5 days" />);
    expect(h).toContain(">455K<");
    expect(h).toContain(">Jun 3<");
    expect(h).not.toContain("Last 5 days");
    // The trend line reports which point is pointed at, and it reads out the value (its tooltip and the value label on the right are off)
    expect(typeof spark.onHover).toBe("function");
    expect(spark.tooltip).toBe(false);
    expect(spark.showValue).toBe(false);
    expect(spark.ariaLabel).toBe("MRR, trend");
  });
});

describe("pie other grouping and outside labels (pie)", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ k: `채널 ${i + 1}`, v: Math.round(1000 / Math.pow(i + 1, 1.6)) / 10 }));

  it("outside labels draw only as many as fit, so they do not overflow top or bottom", () => {
    const html = renderToStaticMarkup(<Chart spec={{ type: "pie", data: many, encoding: { label: "k", value: "v" } }} width={560} height={300} animate={false} />);
    const ys = [...html.matchAll(/<text[^>]*\sy="(-?[\d.]+)"[^>]*>[^<]*%<\/text>/g)].map((m) => +m[1]);
    expect(ys.length).toBeGreaterThan(5);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(300);
  });

  it("other keeps the n largest slices and groups the rest into Other, which is never highlighted (the card legend too)", () => {
    // labelMode "percent": a pie with the default ("auto") names its slices itself and gets no card legend
    const spec = { type: "pie", data: many, encoding: { label: "k", value: "v" }, options: { other: 6, labelMode: "percent" }, card: { legend: "auto" as const } };
    const legend = autoLegend(spec, many, "ko");
    expect(legend.map((l) => l.label)).toEqual(["채널 1", "채널 2", "채널 3", "채널 4", "채널 5", "채널 6", "기타 34개"]);
    expect(legend[0].color).toBe("accent");
    expect(legend[6].color).not.toBe("accent");
    expect(renderToStaticMarkup(<Chart spec={spec} width={560} animate={false} locale="ko" />)).toContain("기타 34개");
  });

  it("390px bar: a highlighted long name is shortened to fit in the card, and annotation labels avoid value labels", () => {
    const long = renderToStaticMarkup(<BarChart data={[{ x: "Very long category name that keeps going on and on", y: 42 }, { x: "B", y: 31 }, { x: "Short", y: 9 }]} x="x" y="y" width={390} animate={false} />);
    expect(long).not.toMatch(/<text[^>]*>Very long category name that keeps going on and on<\/text>/);
    expect(long).toMatch(/<text[^>]*>Very long[^<]*…<\/text>/);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const data = months.map((m, i) => ({ x: m, y: [62, 68, 71, 77, 80, 86, 90, 95, 99, 104, 113, 122][i] }));
    const svg = renderToStaticMarkup(<BarChart data={data} x="x" y="y" width={390} animate={false} annotations={[{ type: "line", y: 100, label: "Goal 100" }, { type: "forecast", from: "Nov" }]} />);
    const tags = [...svg.matchAll(/<rect[^>]*\sx="([\d.]+)"[^>]*\sy="([\d.]+)"[^>]*\swidth="([\d.]+)"[^>]*\sheight="16"[^>]*rx="5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: 16 }));
    const values = [...svg.matchAll(/<text[^>]*\sx="([\d.]+)"[^>]*\sy="([\d.]+)"[^>]*>(\d+)<\/text>/g)].filter((m) => +m[3] >= 60).map((m) => ({ x: +m[1] - m[3].length * 3.5, y: +m[2] - 6, w: m[3].length * 7, h: 12 }));
    expect(tags).toHaveLength(2);
    expect(values.length).toBeGreaterThanOrEqual(10);
    const hit = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    expect(tags.flatMap((t) => values.filter((v) => hit(t, v)))).toEqual([]);
  });

  it("the card title becomes the inner chart's accessible name, and ariaLabel wins when present", () => {
    const bar = <BarChart data={[{ x: "A", y: 1 }, { x: "B", y: 2 }]} x="x" y="y" width={400} animate={false} />;
    const html = renderToStaticMarkup(<ChartCard title="월 매출">{bar}</ChartCard>);
    expect(html).toContain('aria-label="월 매출"');
    expect(html).not.toContain('aria-label="Bar chart"');
    expect(renderToStaticMarkup(<ChartCard title="월 매출"><BarChart data={[{ x: "A", y: 1 }]} x="x" y="y" width={400} animate={false} ariaLabel="1분기 매출" /></ChartCard>)).toContain('aria-label="1분기 매출"');
    expect(renderToStaticMarkup(bar)).toContain('aria-label="Bar chart"');
  });

  it("all-empty sparkline (max and min dots) and parallel coordinates produce no NaN, and slope explains in the description why it could not draw", () => {
    const spark = CHARTS.find((c) => c.type === "sparkline")!.example;
    const empty = { ...spark, data: (spark.data as Record<string, unknown>[]).map((r) => ({ ...r, revenue: null })) };
    expect(renderToStaticMarkup(<Chart spec={empty} width={400} animate={false} />)).not.toContain("NaN");
    expect(renderToStaticMarkup(<Chart spec={{ type: "parallel", data: [{ a: null, b: null, c: null }, { a: null, b: null, c: null }], encoding: { dimensions: ["a", "b", "c"] } }} width={400} animate={false} />)).not.toContain("NaN");
    const slope = renderToStaticMarkup(<Chart spec={{ type: "slope", data: [{ k: "A", p: "2024", v: 1 }, { k: "B", p: "2025", v: 2 }], encoding: { label: "k", x: "p", value: "v" } }} width={400} animate={false} />);
    expect(slope).toContain("No item has a value in both the first period (2024) and the last period (2025)");
  });

  it("produces no NaN with an Infinity slice", () => {
    const html = renderToStaticMarkup(<Chart spec={{ type: "pie", data: [{ label: "a", value: 3 }, { label: "b", value: Infinity }, { label: "c", value: 2 }] }} width={400} animate={false} />);
    expect(html).not.toContain("NaN");
  });
});

describe("field names missing from the data (development builds)", () => {
  /** The console warnings while draw runs */
  const warnings = (draw: () => void) => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      draw();
      return spy.mock.calls.map((c) => String(c[0]));
    } finally {
      spy.mockRestore();
    }
  };

  it("names each typo once with the nearest field (the expert review's empty scene gives exactly 2)", () => {
    const rows = ["2025-01", "2025-02", "2025-03"].map((m, i) => ({ month: m, mau: 10 + i }));
    const scene = () => {
      renderToStaticMarkup(<LineChart data={[]} x="month" y="v" width={480} animate={false} />);
      renderToStaticMarkup(<BarChart data={[]} x="k" y="v" width={480} animate={false} />);
      renderToStaticMarkup(<PieChart data={[{ l: "A", v: 0 }, { l: "B", v: 0 }]} label="l" value="v" width={480} animate={false} />);
      renderToStaticMarkup(<LineChart data={rows} x="mnth" y="mau" width={480} animate={false} />);
      renderToStaticMarkup(<LineChart data={rows} x="month" y="maus" width={480} animate={false} />);
    };
    expect(warnings(scene)).toEqual(['ztd-charts: the x field "mnth" is not in the data. Did you mean "month"? Fields: month, mau', 'ztd-charts: the y field "maus" is not in the data. Did you mean "mau"? Fields: month, mau']);
    // Drawn again, the same typos stay quiet
    expect(warnings(scene)).toEqual([]);
  });

  it("stays quiet in production builds, and for the gauge label and slope periods, which are text", () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(warnings(() => renderToStaticMarkup(<LineChart data={[{ day: "a", n: 1 }]} x="dy" y="n" width={480} animate={false} />))).toEqual([]);
    } finally {
      process.env.NODE_ENV = prev;
    }
    const slope = [{ team: "a", year: "2024", score: 1 }, { team: "a", year: "2025", score: 2 }];
    expect(
      warnings(() => {
        renderToStaticMarkup(<GaugeChart data={[{ value: 72 }]} label="Revenue" width={480} animate={false} />);
        renderToStaticMarkup(<SlopeChart data={slope} label="team" x="year" value="score" start="2024" end="2025" width={480} animate={false} />);
      }),
    ).toEqual([]);
  });

  it("reads the first 200 rows like validateSpec, so a field that starts after row 20 is not reported", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ m: i, v: i, ...(i >= 24 ? { lo: i - 1, hi: i + 1 } : {}) }));
    expect(warnings(() => renderToStaticMarkup(<LineChart data={rows} x="m" y="v" lower="lo" upper="hi" width={480} animate={false} />))).toEqual([]);
  });

  it("covers every prop typed as a field accessor, and each chart lists its same-named text props in notFields", () => {
    const dir = new URL("../src/charts/", import.meta.url);
    const files = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), "utf8"));
    const accessors = new Set(files.flatMap((s) => [...s.matchAll(/\b(\w+)\??: (?:readonly )?\(?Accessor</g)].map((m) => m[1])));
    expect([...accessors].sort()).toEqual([...FIELD_PROPS].sort());
    for (const s of files) {
      const props = [...s.matchAll(/export interface \w+Props\b[^{]*\{([\s\S]*?)\n\}/g)].flatMap((m) => [...m[1].matchAll(/^\s+(\w+)\?: (?:string|ReactNode)\b/gm)].map((p) => p[1]));
      for (const p of props.filter((q) => accessors.has(q))) expect(s).toMatch(new RegExp(`notFields: \\[[^\\]]*"${p}"`));
    }
  });
});
