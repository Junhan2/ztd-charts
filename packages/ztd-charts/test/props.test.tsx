import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { BarChart, Chart, ChartCard, ChartFacets, DownloadButtons, GaugeChart, LineChart, LiveLineChart, PieChart, StatCard } from "../src";
import { CHART_COMPONENTS, encodingToProps } from "../src/charts/Chart";
import { COMPONENT_PROPS, OWN_PROPS } from "../src/core/checkProps";
import { CHARTS, COMMON_OPTIONS, VARIANTS, variantSpec } from "../src/spec";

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

describe("data that has not arrived", () => {
  it("every chart draws its loading state for undefined and null, and its empty state for [] and an error object", () => {
    for (const def of CHARTS) {
      const Comp = CHART_COMPONENTS[def.type];
      const props = { ...encodingToProps(def, def.example.encoding), ...def.example.options, width: 480 };
      for (const data of [undefined, null]) {
        const html = renderToStaticMarkup(<Comp {...props} data={data} />);
        expect(html, def.type).toContain('aria-busy="true"');
        expect(html, def.type).toContain(">Loading.</desc>");
        expect(html, def.type).toContain("ztd-skeleton");
      }
      const empty = renderToStaticMarkup(<Comp {...props} data={[]} />);
      expect(empty, def.type).not.toContain("ztd-skeleton");
      let failed = "";
      expect(warnings(() => void (failed = renderToStaticMarkup(<Comp {...props} data={{ message: "Not found" }} />)))).toEqual([`ztd-charts: ${def.component}: data must be an array of rows, not an object`]);
      expect(failed, def.type).toBe(empty);
      // A row that is not an object is an empty row
      expect(() => renderToStaticMarkup(<Comp {...props} data={[undefined, null]} />), def.type).not.toThrow();
    }
  });
  it("the parts around a chart do not throw either, and a gauge with a value needs no rows", () => {
    const none = undefined as unknown as Record<string, unknown>[];
    const parts = [
      <LiveLineChart key="live" data={none} x="t" y="v" width={480} />,
      <ChartFacets key="facets" chart={LineChart} type="line" data={none} by="region" chartProps={{ x: "month", y: "v" }} width={480} />,
      <StatCard key="stat" label="Visits" data={none} x="day" y="v" />,
      <ChartCard key="card" title="Sales" actions={<DownloadButtons data={none} />}>
        <BarChart data={none} x="month" y="sales" width={480} />
      </ChartCard>,
    ];
    for (const part of parts) expect(() => renderToStaticMarkup(part), String(part.key)).not.toThrow();
    expect(renderToStaticMarkup(<Chart spec={{ type: "bar", data: none, encoding: { x: "month", y: "sales" } }} width={480} />)).toContain("ztd-skeleton");
    const gauge = renderToStaticMarkup(<GaugeChart value={72} width={480} animate={false} />);
    expect(gauge).toContain(">72</text>");
    expect(gauge).not.toContain("ztd-skeleton");
  });
});

describe("option names and values (development builds)", () => {
  const rows = [{ m: "Jan", v: 3 }, { m: "Feb", v: 5 }];
  // What JavaScript code can pass
  const Bar = BarChart as unknown as (p: Record<string, unknown>) => React.ReactNode;
  const Line = LineChart as unknown as (p: Record<string, unknown>) => React.ReactNode;

  it("names a wrong option or value once, with the nearest name", () => {
    const scene = () => {
      renderToStaticMarkup(<Bar data={rows} x="m" y="v" orientaton="horizontal" width={480} />);
      renderToStaticMarkup(<Bar data={rows} x="m" y="v" orientation="horizonal" width={480} />);
      renderToStaticMarkup(<Bar data={rows} x="m" y="v" stacked width={480} />);
      renderToStaticMarkup(<Line data={rows} x="m" y="v" serie="k" width={480} />);
      renderToStaticMarkup(<Line data={{ total: 2, items: rows }} x="m" y="v" width={480} />);
      renderToStaticMarkup(<Bar data={rows} label="m" value="v" width={480} />);
    };
    expect(warnings(scene)).toEqual([
      'ztd-charts: Bar chart has no option "orientaton". Did you mean "orientation"?',
      'ztd-charts: BarChart: orientation must be one of "vertical" | "horizontal"',
      'ztd-charts: Bar chart has no option "stacked". To stack, set layout: "stacked"',
      'ztd-charts: Line chart has no option "serie". Did you mean "series"?',
      'ztd-charts: LineChart: data must be an array of rows, not an object. Its "items" is an array: pass that',
      'ztd-charts: Bar chart has no option "label". It reads its fields from x, y, series, line, lower, upper',
      'ztd-charts: Bar chart has no option "value". It reads its fields from x, y, series, line, lower, upper',
    ]);
    expect(warnings(scene)).toEqual([]);
  });
  it("stays quiet for what only components take, and in production builds", () => {
    const custom = () => {
      renderToStaticMarkup(<PieChart data={rows} label="m" value="v" format={(v) => `${v}`} highlight={(d) => d.m === "Jan"} tooltip={() => <b>x</b>} className="a" style={{ margin: 0 }} theme={{ accent: "#123456" }} onHover={() => {}} width={480} />);
      renderToStaticMarkup(<Bar data={rows} x="m" y="v" data-testid="bar" limit={null} width={480} />);
    };
    expect(warnings(custom)).toEqual([]);
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(warnings(() => renderToStaticMarkup(<Bar data={rows} x="m" y="v" layuot="stacked" width={480} />))).toEqual([]);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
  it("no example or variant in the registry warns", () => {
    const quiet = warnings(() => {
      for (const def of CHARTS) {
        const Comp = CHART_COMPONENTS[def.type];
        const specs = [def.example, ...(VARIANTS[def.type] ?? []).map((v) => variantSpec(def, v.id)!)];
        for (const s of specs) renderToStaticMarkup(<Comp {...encodingToProps(def, s.encoding)} {...s.options} data={s.data} width={480} />);
      }
    });
    expect(quiet).toEqual([]);
  });
  it("the registry, COMPONENT_PROPS and OWN_PROPS together list every prop of every chart, and every prop typed as a field accessor is a channel", () => {
    const entry = fileURLToPath(new URL("../src/charts/Chart.tsx", import.meta.url));
    const program = ts.createProgram([entry], { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, strict: true, noEmit: true });
    const checker = program.getTypeChecker();
    let charts = 0;
    for (const file of program.getSourceFiles().filter((f) => /\/src\/charts\//.test(f.fileName))) {
      for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(file)!)) {
        const def = CHARTS.find((c) => c.component === sym.name);
        const param = def && checker.getTypeOfSymbolAtLocation(sym, file).getCallSignatures()[0]?.parameters[0];
        if (!param) continue;
        charts++;
        const props = checker.getTypeOfSymbolAtLocation(param, file).getProperties();
        const fields = def.encoding.map((c) => c.prop ?? c.name);
        const options = [...COMMON_OPTIONS, ...def.options].map((o) => o.name);
        const extra = props.map((p) => p.name).filter((n) => !options.includes(n) && !fields.includes(n));
        expect(extra.sort(), def.type).toEqual([...COMPONENT_PROPS, ...(OWN_PROPS[def.type] ?? [])].sort());
        const accessors = props.filter((p) => /: (?:readonly )?\(?Accessor</.test(p.declarations?.[0].getText() ?? "")).map((p) => p.name);
        expect(accessors.filter((n) => !fields.includes(n) && !["children"].includes(n)), def.type).toEqual([]);
      }
    }
    expect(charts).toBe(CHARTS.length);
  }, 60_000);
});
