// When a chart whose entrance has finished gets new data, useMotion switches to engine.update, and removed items stay as exiting, still holding the old data.
// Reading the new data's arrays with those old indexes made the render throw, and the whole page went white
// (the docs gallery's language switch, a tile map going from 51 US cells to 16 Korean cells).
// There is no jsdom, so the chart mounts on a small DOM that imitates only what react-dom/client uses.
// window must exist for isBrowser to be true and for animation to turn on
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const HTML = "http://www.w3.org/1999/xhtml";

class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
  attrs = new Map<string, string>();
  style: Record<string, unknown> = { setProperty(k: string, v: string) { this[k] = v; }, removeProperty(k: string) { delete this[k]; } };
  constructor(
    public nodeType: number,
    public nodeName: string,
    public ownerDocument: FakeNode | null,
    public namespaceURI: string | null = HTML,
  ) {}
  get tagName() { return this.nodeName.toUpperCase(); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling() { const s = this.parentNode?.childNodes ?? []; return s[s.indexOf(this) + 1] ?? null; }
  get parentElement(): FakeNode | null { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get id() { return this.attrs.get("id") ?? ""; }
  set id(v: string) { this.attrs.set("id", v); }
  get textContent(): string { return this.nodeType === 3 ? this.nodeValue ?? "" : this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v: string) {
    if (this.nodeType === 3) this.nodeValue = v;
    else {
      for (const c of this.childNodes) c.parentNode = null;
      this.childNodes = [];
      if (v) this.appendChild(Object.assign(new FakeNode(3, "#text", this.ownerDocument), { nodeValue: v }));
    }
  }
  set innerHTML(v: string) { this.textContent = v; }
  appendChild(c: FakeNode) { return this.insertBefore(c, null); }
  insertBefore(c: FakeNode, ref: FakeNode | null) {
    c.parentNode?.removeChild(c);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c);
    else this.childNodes.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  removeChild(c: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(c), 1);
    c.parentNode = null;
    return c;
  }
  contains(n: FakeNode | null) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  setAttribute(k: string, v: unknown) { this.attrs.set(k, String(v)); }
  setAttributeNS(_: string | null, k: string, v: unknown) { this.attrs.set(k, String(v)); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  removeAttributeNS(_: string | null, k: string) { this.attrs.delete(k); }
  addEventListener() {}
  removeEventListener() {}
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  getContext() { return null; }
  focus() {}
  blur() {}
}

/** Collected in place of requestAnimationFrame, then run at a chosen time */
const frames: ((t: number) => void)[] = [];
/** Window event listeners and print media query listeners, kept so a test can fire them (charts add the print listeners once, with the first chart) */
const winEvents: Record<string, ((e: { type: string }) => void)[]> = {};
const printMedia: ((e: { matches: boolean }) => void)[] = [];

function installDom() {
  const doc = new FakeNode(9, "#document", null) as FakeNode & Record<string, unknown>;
  const el = (name: string, ns = HTML) => new FakeNode(1, name, doc, ns);
  const win: Record<string, unknown> = {
    document: doc,
    addEventListener: (type: string, fn: (e: { type: string }) => void) => void (winEvents[type] ??= []).push(fn),
    removeEventListener() {},
    matchMedia: (q: string) => ({ matches: false, addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => q === "print" && printMedia.push(fn), removeEventListener() {} }),
    HTMLIFrameElement: class {},
    innerHeight: 900,
    devicePixelRatio: 1,
  };
  const root = doc.appendChild(el("html"));
  Object.assign(doc, {
    defaultView: win,
    documentElement: root,
    head: root.appendChild(el("head")),
    body: root.appendChild(el("body")),
    activeElement: null,
    createElement: (t: string) => el(t),
    createElementNS: (ns: string, t: string) => el(t, ns),
    createTextNode: (s: string) => Object.assign(new FakeNode(3, "#text", doc), { nodeValue: s }),
    getElementById: (id: string) => {
      const walk = (n: FakeNode): FakeNode | null => (n.attrs.get("id") === id ? n : n.childNodes.reduce<FakeNode | null>((f, c) => f ?? walk(c), null));
      return walk(doc);
    },
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("requestAnimationFrame", (fn: (t: number) => void) => frames.push(fn));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return doc;
}

type Mods = {
  act: typeof import("react").act;
  createRoot: typeof import("react-dom/client").createRoot;
  Chart: typeof import("../src/charts/Chart").Chart;
  CHART_COMPONENTS: typeof import("../src/charts/Chart").CHART_COMPONENTS;
  encodingToProps: typeof import("../src/charts/Chart").encodingToProps;
  spec: typeof import("../src/spec");
};
let mods: Mods;
let doc: FakeNode & Record<string, unknown>;

beforeAll(async () => {
  doc = installDom();
  // Importing after window exists makes isBrowser in env.ts true. The freshly loaded map registry gets the built-in maps again too (as in setup-maps.ts)
  vi.resetModules();
  const [react, client, chart, spec, geo, world, us, kr] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("../src/charts/Chart"),
    import("../src/spec"),
    import("../src/geo/registry"),
    import("../src/geo/world"),
    import("../src/geo/us-states"),
    import("../src/geo/kr-sido"),
  ]);
  geo.registerMap(world.world, us.usStates, kr.krSido);
  mods = { act: react.act, createRoot: client.createRoot, Chart: chart.Chart, CHART_COMPONENTS: chart.CHART_COMPONENTS, encodingToProps: chart.encodingToProps, spec };
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Runs the collected frames at time now + ms. Only a few rounds, so a chart that keeps moving (the live line) does not loop forever */
function flush(ms: number) {
  const t = performance.now() + ms;
  for (let k = 0; k < 4 && frames.length; k++) for (const fn of frames.splice(0)) fn(t);
}

describe("items leaving when data changes (useMotion exiting)", () => {
  it("no chart throws when, after its entrance ends, it gets another language's example, half, one row, empty data and the original data in turn", async () => {
    const { act, createRoot, Chart, spec } = mods;
    const failures: string[] = [];
    let entered = 0;
    for (const def of spec.CHARTS) {
      const en = def.example;
      const ko = spec.localizeDef(def, "ko").example;
      const rows = spec.inlineRows(en.data);
      const steps: [string, typeof en][] = [];
      if (ko !== en) steps.push(["ko example", ko]);
      if (rows) {
        steps.push(["first half", { ...en, data: rows.slice(0, Math.ceil(rows.length / 2)) }], ["one row", { ...en, data: rows.slice(0, 1) }], ["no rows", { ...en, data: [] }]);
      }
      steps.push(["full data", en]);
      const errors: unknown[] = [];
      const onError = (e: unknown) => void errors.push(e);
      const container = (doc.body as FakeNode).appendChild(new FakeNode(1, "div", doc));
      const root = createRoot(container as unknown as HTMLElement, { onUncaughtError: onError, onCaughtError: onError, onRecoverableError: onError });
      const draw = (s: typeof en): ReactNode => <Chart spec={s} width={480} />;
      const run = async (label: string, fn: () => void) => {
        try {
          await act(async () => fn());
        } catch (e) {
          errors.push(e);
        }
        if (errors.length) failures.push(`${def.type} / ${label}: ${String((errors[0] as Error)?.message ?? errors[0])}`);
        return errors.length === 0;
      };
      // Mount and run the entrance to the end. Also count whether the entrance started (requested a frame)
      let ok = await run("mount", () => root.render(draw(en)));
      if (frames.length) entered++;
      if (ok) ok = await run("entrance", () => flush(60_000));
      for (const [label, s] of ok ? steps : []) {
        // Right after the change (removed items still hold the old data), mid-transition, end of the transition
        if (!(await run(label, () => root.render(draw(s))))) break;
        if (!(await run(`${label} (mid)`, () => flush(150)))) break;
        if (!(await run(`${label} (end)`, () => flush(60_000)))) break;
      }
      await act(async () => root.unmount());
      frames.length = 0;
    }
    expect(failures).toEqual([]);
    // Whether animation was really on: every chart must request an entrance frame (when it is off, the update path is never taken)
    expect(entered).toBe(spec.CHARTS.length);
  }, 60_000);
});

describe("turning motion on after a first drawing without it (interactive HTML taking over a server drawing)", () => {
  it("the cohort chart, whose entrance clock is its own, counts as entered: no entrance frame and no hidden cell", async () => {
    const { act, createRoot, Chart, spec } = mods;
    const example = spec.CHARTS.find((d) => d.type === "cohort")!.example;
    const container = (doc.body as FakeNode).appendChild(new FakeNode(1, "div", doc));
    const root = createRoot(container as unknown as HTMLElement);
    await act(async () => root.render(<Chart spec={example} width={480} animate={false} />));
    frames.length = 0;
    await act(async () => root.render(<Chart spec={example} width={480} />));
    const hidden = (n: FakeNode): number => (n.style.opacity === "0" || n.style.animation ? 1 : 0) + n.childNodes.reduce((s, c) => s + hidden(c), 0);
    expect([frames.length, hidden(container)]).toEqual([0, 0]);
    await act(async () => root.unmount());
  });
});

/** Shape geometry and inline entrance styles of the whole tree (generated ids differ between roots, so they are left out) */
const GEOMETRY = ["d", "x", "y", "width", "height", "r", "cx", "cy", "points", "transform", "opacity"];
const drawing = (n: FakeNode): string => [...GEOMETRY.map((k) => n.attrs.get(k) ?? ""), String(n.style.opacity ?? ""), String(n.style.animation ?? ""), ...n.childNodes.map(drawing)].join("|");

/** A drawing without its CSS entrance styles */
const still = (d: string) => d.replace(/ztd-[a-z]+ \d+ms [^|]*backwards/g, "");

describe("entrance", () => {
  const mount = async (node: ReactNode) => {
    const el = (doc.body as FakeNode).appendChild(new FakeNode(1, "div", doc));
    const root = mods.createRoot(el as unknown as HTMLElement);
    await mods.act(async () => root.render(node));
    return { el, root };
  };

  // Run out what is left. Dropping a requested frame would stop the clock all charts share
  afterEach(() => play());

  /** Frames up to 1 second from now. A few are enough: the engine computes each position from the time alone */
  const play = async () => {
    const t0 = performance.now();
    for (const t of [250, 500, 750, 1000]) await mods.act(async () => frames.splice(0).forEach((fn) => fn(t0 + t)));
  };

  it("every chart is fully drawn within 1 second", async () => {
    const { act, Chart, spec } = mods;
    // When the CSS entrances end (ms): the longest delay plus duration in the tree
    const cssEnd = (n: FakeNode): number => {
      const m = /^\S+ (\d+)ms .* (\d+)ms backwards$/.exec(String(n.style.animation ?? ""));
      return Math.max(m ? Number(m[1]) + Number(m[2]) : 0, ...n.childNodes.map(cssEnd));
    };
    const slow: string[] = [];
    // Every example, and the charts whose entrance runs in CSS with many more items
    const waffle = spec.CHARTS.find((d) => d.type === "waffle")!;
    const long = [{ cells: 400 }, { shape: "arc", cells: 400 }].map((o) => ({ type: "waffle", example: { ...waffle.example, options: { ...waffle.example.options, ...o } } }));
    for (const def of [...spec.CHARTS, ...long]) {
      const s = { ...def.example, options: { ...def.example.options, autoplay: undefined } };
      const final = await mount(<Chart spec={s as typeof def.example} width={560} animate={false} />);
      const { el, root } = await mount(<Chart spec={s} width={560} />);
      if (drawing(el) === drawing(final.el)) slow.push(`${def.type}: no entrance`);
      await play();
      if (still(drawing(el)) !== drawing(final.el)) slow.push(`${def.type}: still moving`);
      if (cssEnd(el) > 900) slow.push(`${def.type}: CSS until ${cssEnd(el)}ms`);
      await act(async () => [root, final.root].forEach((r) => r.unmount()));
    }
    expect(slow).toEqual([]);
  }, 60_000);

  /** A drawing whatever the order of its shapes: marks that were there before keep their place in the document */
  const sorted = (n: FakeNode) => still(drawing(n)).split("|").sort().join("|");
  it("rows that arrive after mounting, in place of undefined or [], are fully drawn within 1 second too", async () => {
    const { act, spec } = mods;
    const slow: string[] = [];
    for (const [k, def] of spec.CHARTS.entries()) {
      const Comp = mods.CHART_COMPONENTS[def.type];
      const { data: _, ...props } = { ...mods.encodingToProps(def, def.example.encoding), ...def.example.options, autoplay: undefined, width: 560 } as Record<string, unknown>;
      const rows = spec.inlineRows(def.example.data)!;
      const final = await mount(<Comp {...props} data={rows} animate={false} />);
      const { el, root } = await mount(<Comp {...props} data={k % 2 ? undefined : []} />);
      await play();
      await act(async () => root.render(<Comp {...props} data={rows} />));
      await play();
      if (sorted(el) !== sorted(final.el)) slow.push(def.type);
      await act(async () => [root, final.root].forEach((r) => r.unmount()));
    }
    expect(slow).toEqual([]);
  }, 60_000);

  it("a chart that mounts off screen is drawn at once; with animateOnView it waits for its turn", async () => {
    const { act, Chart, spec } = mods;
    // Below the window (900px high), and the observer never reports
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    const rect = vi.spyOn(FakeNode.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 1200, top: 1200, left: 0, right: 480, bottom: 1500, width: 480, height: 300 });
    // The bar moves through the motion engine, the waffle through CSS, the cohort chart has its own clock
    for (const type of ["bar", "waffle", "cohort"]) {
      const s = spec.CHARTS.find((d) => d.type === type)!.example;
      const final = await mount(<Chart spec={s} width={480} animate={false} />);
      const off = await mount(<Chart spec={s} width={480} />);
      const waits = await mount(<Chart spec={{ ...s, options: { ...s.options, animateOnView: true } }} width={480} />);
      expect([drawing(off.el) === drawing(final.el), drawing(waits.el) === drawing(final.el)], type).toEqual([true, false]);
      await act(async () => [final, off, waits].forEach((x) => x.root.unmount()));
    }
    rect.mockRestore();
    vi.stubGlobal("IntersectionObserver", undefined);
  });

  it("a replay that reaches a chart far off screen plays when the reader gets near it", async () => {
    const { act, Chart, spec } = mods;
    const observers: { near: boolean; report: (e: unknown[]) => void }[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(report: (e: unknown[]) => void, o: { rootMargin: string }) { observers.push({ report, near: o.rootMargin.startsWith("240px") }); }
      observe() {}
      disconnect() {}
    });
    const s = spec.CHARTS.find((d) => d.type === "bar")!.example;
    const final = await mount(<Chart spec={s} width={480} animate={false} />);
    const { el, root } = await mount(<Chart spec={s} width={480} replayKey={0} />);
    await play();
    await act(async () => root.render(<Chart spec={s} width={480} replayKey={1} />));
    expect(drawing(el)).toBe(drawing(final.el));
    await act(async () => observers.filter((o) => o.near).forEach((o) => o.report([{ isIntersecting: true }])));
    expect(drawing(el)).not.toBe(drawing(final.el));
    await play();
    expect(drawing(el)).toBe(drawing(final.el));
    await act(async () => [root, final.root].forEach((r) => r.unmount()));
    vi.stubGlobal("IntersectionObserver", undefined);
  });
});

describe("printing", () => {
  it("charts still waiting off screen draw their final state on beforeprint or the print media query, and do not replay after", async () => {
    const { act, createRoot, Chart, spec } = mods;
    // Off screen: the observer never reports
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    // The bar moves through the motion engine, the waffle through CSS animation
    const charts = ["bar", "waffle"].map((t) => spec.CHARTS.find((d) => d.type === t)!.example).map((s) => ({ ...s, options: { ...s.options, animateOnView: true } }));
    const mount = async (animate?: boolean) => {
      const el = (doc.body as FakeNode).appendChild(new FakeNode(1, "div", doc));
      const root = createRoot(el as unknown as HTMLElement);
      await act(async () => root.render(<>{charts.map((s) => <Chart key={s.type} spec={s} width={480} animate={animate} />)}</>));
      return { el, root };
    };
    const final = await mount(false);
    const fire = (type: string) => winEvents[type]?.forEach((fn) => fn({ type }));
    const triggers: [() => void, () => void][] = [
      [() => fire("beforeprint"), () => fire("afterprint")],
      [() => printMedia.forEach((fn) => fn({ matches: true })), () => printMedia.forEach((fn) => fn({ matches: false }))],
    ];
    for (const [start, end] of triggers) {
      frames.length = 0;
      const { el, root } = await mount();
      const waiting = drawing(el);
      await act(async () => start());
      const printed = drawing(el);
      await act(async () => end());
      expect([waiting === drawing(final.el), printed === drawing(final.el), drawing(el) === drawing(final.el), frames.length]).toEqual([false, true, true, 0]);
      await act(async () => root.unmount());
    }
    await act(async () => final.root.unmount());
  });
});
