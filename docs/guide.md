# ztd charts guide

Everything past the quick start: props, cards, theme tokens, motion, accessibility, data, the JSON spec, the CLI and the MCP server. Back to the [README](../README.md) · [한국어](guide.ko.md)

## Common props

The common props are the same for every chart.

| Prop | Description |
|---|---|
| `data` | An array of objects |
| `label`, `value`, `x`, `y`, `series`, `size`, `group`, `source`, `target`, `date` … | A field name (dot paths work) or `(d, i) => value` |
| `highlight` | The item to highlight. An index, a name, an array, `"max"`, `"min"`, `"first"`, `"last"`, `"none"` or a predicate function |
| `format`, `unit`, `locale` | `"number"`, `"integer"`, `"percent"`, `"ratio"`, `"compact"`, `"currency"`, `"decimal"` or Intl options. Default locale en-US; `"ko-KR"` switches to Korean formats and text |
| `height`, `width` | Width follows the parent (ResizeObserver) |
| `animate`, `duration`, `easing`, `stagger`, `replayKey`, `reducedMotion`, `animateOnView` | Animation |
| `onHover`, `onClick`, `tooltip`, `showLabels` | Interaction |
| `ariaLabel`, `description`, `theme`, `className`, `style` | Accessibility, styling |

Large data is handled for you. Line, area and sparkline reduce points with LTTB (stacked areas and the stream graph average each bucket instead, because their layers share one x), while scatter (1,500 or more), heatmap (2,500 cells or more), beeswarm (2,000 or more), parallel coordinates (1,500 lines or more) and calendar (4,000 days or more) draw on canvas. Axes and labels stay SVG.

## Cards and grid

```tsx
import { ChartCard, ChartGrid, FunnelChart } from "ztd-charts";

const rows = [{ stage: "Visit", users: 10000 }, { stage: "Purchase", users: 760 }];

<ChartGrid columns={2}>  {/* 1 | 2 | 3, folds to 1 column when narrow */}
  <ChartCard number="03" title="Funnel chart" subtitle="Users by stage" takeaway="Drop-off by stage" level="basic" replay sample>
    <FunnelChart data={rows} label="stage" value="users" />
  </ChartCard>
</ChartGrid>
```

- `ChartCard`: `number`, `title`, `subtitle`, `legend` (an array or a node), `legendPosition` (`"below"`, the default, puts the legend under the subtitle from the left; `"beside"` puts it at the right of the subtitle), `replay` (a replay button; the chart inside replays on its own), `takeaway`, `level`, `sample` ("Sample data"), `actions`.
- `ChartGrid`: `columns` (default 2), `gap`, `minColumnWidth` (default 320). Folds with CSS alone, no media queries. `sync` links the line, area, bar and candlestick charts inside it: hover one and the others mark the same x (matched by key, or by axis label when the keys differ). Charts outside a grid link with the same `syncId` prop.
- `ChartState`: `loading`, `error`, `empty`, `onRetry`. Shows a skeleton, an error with retry, or an empty state at the chart's height.
- `StatCard`: a KPI card with a big number, a change badge and a sparkline. It takes `label`, `data`, `x`, `y`, `format`, `unit` and `note`. Without `value` and `delta` it shows the last value and the change from the first. Use `better="down"` for metrics that should fall, such as churn. Point at the sparkline, or Tab into it and move with the arrows, and the number and the note switch to that point.

```tsx
<StatCard label="MRR" data={daily} x="day" y="mrr" format={{ prefix: "$" }} unit="K" note="Last 30 days" />
```

## Theme

```tsx
import { ThemeProvider } from "ztd-charts";

<ThemeProvider theme="dark" paint>…</ThemeProvider>                 // default
<ThemeProvider theme="light">…</ThemeProvider>                       // white cards, sky-blue accent
<ThemeProvider locale="ko-KR">…</ThemeProvider>                      // Korean formats and chart text
<ThemeProvider theme={{ accent: "#F7465C", accentText: "#C42B40" }}>…</ThemeProvider>
<BarChart theme={{ accent: "#18A058" }} … />                         // one chart only
```

Every color is a `--ztd-*` CSS variable, so CSS alone can change it without React re-rendering.

```css
.my-report { --ztd-accent: #00a3ff; --ztd-panel: #0b1220; }
```

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | #14171B | #FFFFFF | Page background |
| `panel` | #14171B | #FFFFFF | Card background |
| `ink` | #F1F3F5 | #14171B | Text, second emphasis |
| `muted` | #A3ABB5 | #5D6570 | Secondary text (AA) |
| `dim` | #5B636D | #B3B9C2 | Axes, guide lines |
| `accent` | #D6FD70 | #0B8FD8 | The one highlight |
| `accentText` | #D6FD70 | #006DA8 | Accent used as text |
| `accent2` / `accent3` | #FF8CC1 / #38C6F6 | #D8488C / #659815 | Second and third highlights: pink, and the other theme's accent (skyline front row) |
| `line` / `line2` | #2A2F36 / #22272D | #E6E9ED / #F0F2F5 | Borders, ticks |
| `neutral` / `neutralStrong` / `neutralSoft` | #3A414A / #5F6772 / #262B31 | #D5DAE0 / #9AA3AE / #EEF1F4 | Other fills, tracks |

On the card background `dim` is 2.95:1 in dark and 1.97:1 in light, below WCAG AA (4.5:1) for small text. So text uses `muted`, and `dim` is only for lines. The light `accent` (#0B8FD8) is tuned for shapes on white (3:1), so text uses the darker `accentText` (#006DA8). The dark lime is bright enough as text on ink, so the two values are the same. There are also separate colors for text on the accent (`onAccent`) and on ink shapes (`onInk`). Cards have an 18px radius and code blocks 14px, following the landing page's nested radii (28/18/14); small cells use 4px.

### Minimal preset

`minimalLightTheme` and `minimalDarkTheme` pair an indigo accent with cool slate grays. Gray shapes (`neutral`) and guide lines (`dim`) reach 3:1 on the card, the WCAG 1.4.11 level for shapes, where the default themes keep them softer. Corners stay as in the default themes.

```tsx
import { ThemeProvider, minimalLightTheme, minimalDarkTheme } from "ztd-charts";

<ThemeProvider theme={minimalLightTheme}>…</ThemeProvider>
<ThemeProvider theme={minimalDarkTheme}>…</ThemeProvider>
```

In a spec, pass the same object as `theme`, for example `renderSpecToSVG({ ...spec, theme: minimalLightTheme })`.

| Token | Minimal dark | Minimal light |
|---|---|---|
| `accent` / `accentText` | #818CF8 / #818CF8 | #4F46E5 / #4338CA |
| `onAccent` | #14171B | #FFFFFF |
| `accent2` / `accent3` | #38BDF8 / #34D399 | #0284C7 / #059669 |
| `dim` | #6B7480 | #87919E |
| `neutral` / `neutralStrong` / `neutralSoft` | #5F6772 / #7D8794 / #262B31 | #8B95A3 / #616B78 / #EEF1F4 |
| `onNeutralStrong` | #14171B | #FFFFFF |

The other tokens are those of the default dark and light themes.

## Animation and interaction

- A chart on screen plays its entrance as it mounts, and the whole entrance is over within 1 second unless you set `duration` or `stagger`. A chart that mounts off screen is drawn at once, so nothing is blank in a picture of the whole page. All charts share one requestAnimationFrame loop.
- `animateOnView` makes charts wait for their turn instead, for pages where they should appear one by one: each enters once a quarter of it or 96px, whichever is less, is on screen, and is blank until then.
- `easing`: `"spring"` (default, critically damped so it never overshoots), `"easeOut"`, `"easeInOut"`, `"linear"`.
- A new `replayKey` or the card's replay button starts over. When data changes, new items enter, removed items fold away, and the rest move on from where they are.
- Follows the OS reduced motion setting. `reducedMotion={true}` always turns motion off, `false` always keeps it on.
- Printing or saving as PDF draws every chart in its final state, including charts below the fold that have not entered yet, and nothing replays after. A card that fits on one page is not split between pages.
- On hover, a tooltip appears and the rest fades. On touch, a tap shows the value and keeps it until you tap outside.
- Range selection (`brush`): on line, area and candlestick, drag with the mouse to mark the change and the high and low in that range. `brush="zoom"` zooms into the range, and "Show all" at the top right (or Escape) goes back. On the keyboard, widen with Shift+arrows and confirm with Enter. Get the range with `onBrush({ from, to, fromLabel, toLabel })`.

```tsx
<LineChart data={rows} x="t" y="p95" series="api" brush="zoom" onBrush={(r) => r && setRange([r.fromKey, r.toKey])} />
<CandlestickChart data={daily} x="date" open="open" high="high" low="low" close="close" volume="volume" ma={[5, 20]} brush />
```

## Annotations

Mark what the reader should notice with `annotations` on line, area, vertical bar and candlestick charts. The screen reader description reads them too.

- `{ type: "band", y: [low, high], label }` shades a target range. `{ type: "band", x: [from, to], label }` shades a period.
- `{ type: "line", y, label }` draws a reference line.
- `{ type: "event", x, label }` marks a moment such as a launch. Labels that would overlap move down a row.
- `{ type: "forecast", from }` dashes the line from that x on. On bars, the later bars turn pale with a dashed outline.
- `{ type: "trend" }` draws a least-squares line through the highlighted series (on candlesticks, through the closes).
- `{ type: "weekends" }` shades Saturdays and Sundays on a date x axis, up to 400 days.
- `signColors` (line, area) colors the highlighted series differently above and below `baseline` (default 0). The color below is `downColor` (default `"neutralStrong"`).

```tsx
<LineChart data={daily} x="date" y="signups" annotations={[{ type: "band", y: [25, 32], label: "Target" }, { type: "event", x: "2025-03-12", label: "Launch" }, { type: "forecast", from: "2025-03-24" }, { type: "trend" }, { type: "weekends" }]} />
<LineChart data={monthly} x="month" y="profit" area signColors />
```

In a JSON spec they go in `options.annotations`, and `validate` points at the item that is wrong (`options.annotations[2]`).

## Live data

`LiveLineChart` draws a stream. Pass the rows you have (`x` is a time: a Date, ms or an ISO string) and append new rows as they arrive. It shows the last `window` (default one minute). Keep about twice that and drop older rows as you go: the chart sorts and scans every row you pass, and trimming to exactly the window leaves a gap at the left edge.
- Between points the line glides left on the chart's own clock, which follows your timestamps, so the end does not go blank before the next point arrives. If points arrive in a burst, it catches up a little faster.
- Point at it, or Tab in and move with the arrows, and it pauses so you can read a value. It resumes when you leave.
- With reduced motion it moves only when a point arrives.
- It is a component only: JSON specs and the CLI draw still pictures, so there is no `live` spec type.

```tsx
// rows: [{ t: 1717383600000, v: 1204 }, ...]. When a new row `next` arrives, append it and keep twice the window
setRows((rows) => [...rows.filter((r) => r.t > next.t - 120_000), next]);
<LiveLineChart data={rows} x="t" y="v" window={60_000} format="integer" />
```

## Accessibility

- The chart's outer element has `role="group"` and the SVG inside has `role="img"` with a title and a description built from the data (`<desc>`). A visually hidden data table is included too.
- Tab in, move between items with the arrows, Home and End, and click with Enter or Space. The selected item is announced through aria-live.
- Label text color is chosen by computing contrast against its background. In QA we measured more than 10,000 text labels in real screen pixels and confirmed all meet WCAG AA: 4.5:1, or 3:1 for large text such as the bar race period label.

## Connecting data

```tsx
import { ChartCard, ChartState, LineChart, useChartData } from "ztd-charts";

export function Revenue() {
  const r = useChartData("/api/revenue", { select: "data.items", refreshMs: 60_000 });
  return (
    <ChartCard title="Monthly revenue by channel" subtitle="(USD K)" takeaway="Social grows fast" level="basic" replay>
      <ChartState loading={r.loading && !r.data.length} error={r.error} empty={r.empty} onRetry={r.reload}>
        <LineChart data={r.data} x="month" y="revenue" series="channel" highlight="Social" unit="K" />
      </ChartState>
    </ChartCard>
  );
}
```

| Source | How |
|---|---|
| REST JSON | `useChartData(url, { select: "data.items", init: { headers } })` |
| CSV file | `useChartData("/data/sales.csv")`. Read with `parseCSV` based on `.csv`, `text/csv` or `format=csv` |
| Supabase | `useChartData(async () => (await supabase.from("t").select("day, revenue")).data)` or REST `${url}/rest/v1/t?select=...` + an `apikey` header |
| Postgres (node-postgres) | Send `rows` from your API as JSON. numeric values such as the string `"1234.50"` are read as numbers |
| Google Sheets | `https://docs.google.com/spreadsheets/d/<ID>/export?format=csv&gid=<tab>` |
| 2D arrays, SQL rows + fields | `fromRows(rows, columns)` |
| Key-value maps, column sets | `fromObjects({ Mobile: 72 })`, `fromObjects({ month: [...], revenue: [...] })` |
| Wide table → long table | `melt(rows, ["month"])` or `y={["Search", "Social"]}` |
| Raw samples → percentiles (p95) | `percentiles(rows, { by: "minute", value: "ms" })` gives `p50`, `p95`, `p99` per group, then `y={["p50", "p95", "p99"]}` |

`loading` is true while any fetch runs, including `refreshMs` and `reload()`. The previous rows stay in `data` meanwhile, so `loading={r.loading && !r.data.length}` (as above) shows the skeleton only on the first load and keeps the chart in place during a refresh.

A missing value is `null`, `NaN`, an empty CSV cell, or no row for a series at an x. From 0.5, line charts and non-stacked area charts break the line and its fill at a missing value, and a point left with no neighbours shows as a dot, so the chart draws only values that are in the data. `connectNulls` (`options.connectNulls` in a JSON spec) joins the neighbours as before. Stacked areas are unchanged: a missing value stacks as 0.

Example code is in [examples/data/](../examples/data) (REST, CSV, Supabase, Google Sheets, Postgres API). The docs site's ["Data" page](https://charts.ztd.app/data/) shows them working, and you can paste a Google Sheets address to try it.

## JSON spec

```json
{
  "$schema": "https://unpkg.com/ztd-charts/schema/chart-spec.schema.json",
  "type": "funnel",
  "data": [{ "stage": "Visit", "users": 10000 }, { "stage": "Purchase", "users": 760 }],
  "encoding": { "label": "stage", "value": "users" },
  "options": { "unit": " users" },
  "card": { "number": "03", "title": "Funnel chart", "takeaway": "Drop-off by stage", "level": "basic" }
}
```

- `data`: an array of rows, `{ "values": [...] }`, `{ "csv": "..." }`, or `{ "url": "...", "format": "csv", "select": "data.items" }`.
- `card.level`: `"basic"`, `"intermediate"` or `"advanced"`. The older Korean values (`"기본"`, `"중급"`, `"심화"`) still work.
- Public JSON Schema (draft 2020-12): `ztd-charts/schema.json` in the package, and `schema/charts/<type>.schema.json` per chart.
- Tools that work without React are in `ztd-charts/spec`: `validateSpec`, `specSchema`, `schemaFor`, `suggestCharts`, `CHARTS` (the registry) and sample data.
- The registry is in English. Korean names, descriptions and examples come from `chartsIn("ko")` or `localizeDef(def, "ko")`, Korean sample data from the `...SampleKo` exports (`barSampleKo` …), and Korean messages from `validateSpec(spec, { lang: "ko" })` and `suggestCharts(rows, { lang: "ko" })`. Group and level names in both languages: `GROUPS`, `LEVELS`.
- Server rendering is in `ztd-charts/server`: `renderSpecToSVG` (standalone SVG for PNG conversion, card frame included), `renderSpecToHTML`, `resolveSpecData`.
- `validateSpec` suggests a similar name for a wrong field: `Field "revenu" is not in the data. Did you mean "revenue"?`
- Components give the same hint in the browser console in development builds: `ztd-charts: the x field "mnth" is not in the data. Did you mean "month"?`. Production builds leave the check out.

### Small multiples (`facet`)

When one chart would hold too many series to read (eight regions on one line chart), add one field and the same chart is drawn once per group, in a grid:

```json
{
  "type": "line",
  "data": [{ "week": "W1", "region": "Seoul", "orders": 520 }, { "week": "W1", "region": "Busan", "orders": 330 }],
  "encoding": { "x": "week", "y": "orders" },
  "options": { "highlight": "Incheon" },
  "facet": { "by": "region" },
  "card": { "title": "Weekly orders by region" }
}
```

- `facet.by`: the field to split by. One panel per value, in first-appearance order. Up to 24 panels; with more values the first 24 are drawn and `validateSpec` warns how many were left out.
- `facet.columns`: the most panels per row. By default as many as fit at a panel width of 140px or more (two at a 390px phone width; 300px or more for horizontal bars, which need room for row names and labels), spread so no row is left with a single panel.
- `facet.scale`: `"shared"` (default) computes the value range once over all rows, and the x range too for date or number x, so heights compare across panels. Value-axis labels then appear on the first column only and x labels on the bottom row only. `"free"` fits each panel to its own data and labels every axis, so nobody compares across panels by mistake.
- Works on `line`, `area`, `bar` and `scatter`. For any other type `validateSpec` returns an error that names these four.
- `options.highlight` set to a facet value draws that panel in the accent color and the others in neutral. Any other highlight goes to every panel unchanged.
- Hover or keyboard focus on an x position shows the same position in every panel (one `syncId` for the group: `options.syncId`, or one derived from the spec). Scatter panels have no shared x position, so they do not sync.
- Each panel is a full chart (keyboard navigation, live region, hidden table) named "<card title>, <value>", and Tab moves through the panels in reading order. The group gets one description sentence built from all panels.
- `renderSpecToSVG` returns one standalone SVG with the card frame and every panel, so the CLI `render` command (PNG, SVG, HTML) and the MCP `render_chart` tool draw faceted specs too.
- In React without a spec, use `<ChartFacets>`:

```tsx
import { ChartCard, ChartFacets, LineChart } from "ztd-charts";

<ChartCard title="Weekly orders by region">
  <ChartFacets chart={LineChart} type="line" data={rows} by="region" highlight="Incheon" chartProps={{ x: "week", y: "orders" }} />
</ChartCard>
```

`<ChartFacets>` props: `chart` (the chart component to repeat: `LineChart`, `AreaChart`, `BarChart` or `ScatterChart`; passing it keeps unused charts out of your bundle), `type` (`"line" | "area" | "bar" | "scatter"`, used to measure the shared scale the way that chart does), `data`, `by`, `columns`, `scale`, `chartProps` (props for every panel such as `x`, `y`, `series`, `format`, `unit`), `highlight`, `syncId`, `width` (the whole grid; fits the parent when omitted), `height` (one panel; 120 to 180px from the panel width when omitted), `title` (the start of each panel's name; the card title when omitted), `description`, `locale`, `className`, `style`. The panels use three chart props that you can also set yourself: `yDomain` (and `xDomain` on line, area and scatter) fixes a range, and `showXAxis={false}` or `showYAxis={false}` hides that axis's labels.

## CLI

```bash
npx ztd-charts-cli list                         # full list (--json, --group, --level)
npx ztd-charts-cli info sankey                  # channels, options, example, React code
npx ztd-charts-cli schema line --out line.schema.json
npx ztd-charts-cli example donut --out donut.json
npx ztd-charts-cli example bar --variant horizontal   # a named variant (info lists them)
npx ztd-charts-cli validate donut.json          # exit 0 on success, 1 on failure
npx ztd-charts-cli render donut.json --out donut.png --theme light --scale 2
npx ztd-charts-cli render donut.json --out donut.svg
npx ztd-charts-cli render donut.json --out donut.html --interactive
npx ztd-charts-cli init my-app --type funnel    # spec, CSV, Dashboard.tsx
npx ztd-charts-cli suggest sales.csv --out-dir charts
```

Messages, chart text and number formats are English by default; add `--locale ko` anywhere on the command line for Korean.

Installed in a project (`npm i -D ztd-charts-cli`), the command is `ztd-charts`. Without installing, run it as `npx ztd-charts-cli`: `npx ztd-charts` alone fetches the chart library, which has no command. With pnpm or bun, run it as `pnpm dlx ztd-charts-cli` or `bunx ztd-charts-cli`, and install it with `pnpm add -D ztd-charts-cli` or `bun add -d ztd-charts-cli`. PNGs are drawn with [resvg](https://github.com/yisibl/resvg-js) in Pretendard, which ships with the package, so text renders even on a machine with no fonts installed. `--font path.otf` or `ZTD_CHARTS_FONT_DIR` uses your own fonts instead.

## MCP server

A stdio MCP server with five tools.

| Tool | What it does |
|---|---|
| `list_charts` | Full chart list (filter by group or level) |
| `get_chart_schema` | One chart's schema, example spec, named variants and React code |
| `validate_spec` | Errors and warnings with paths and suggestions |
| `render_chart` | PNG image + SVG + React code. `locale: "ko"` for Korean chart text and number formats |
| `suggest_chart` | Chart suggestions and ready-to-use specs from CSV, rows or a URL |

Data URLs on a private or local network (localhost, 10.x, 192.168.x, 169.254.169.254) are refused. To load from a local dev server, add `ZTD_CHARTS_ALLOW_PRIVATE_URLS=1` to the server's environment: `-e` in `claude mcp add`, or the `env` field in a JSON config.

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "ztd-charts": { "command": "npx", "args": ["-y", "ztd-charts-mcp"] }
  }
}
```

Claude Code:

```bash
claude mcp add ztd-charts -- npx -y ztd-charts-mcp
```

Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "ztd-charts": { "command": "npx", "args": ["-y", "ztd-charts-mcp"] }
  }
}
```

With pnpm or bun, put `pnpm dlx ztd-charts-mcp` or `bunx ztd-charts-mcp` after `--` in `claude mcp add`, and use `"command": "pnpm", "args": ["dlx", "ztd-charts-mcp"]` or `"command": "bunx", "args": ["ztd-charts-mcp"]` in the JSON.

To use it straight from the repository, run `pnpm build`, then use `"command": "node", "args": ["<repo>/packages/mcp/dist/index.js"]`.

## AI skill

[skills/ztd-charts/SKILL.md](../skills/ztd-charts/SKILL.md) teaches an agent to pick a chart, write a spec, connect real data, write card copy, then validate and preview, in that order. The reference table for every chart is [skills/ztd-charts/references/charts.md](../skills/ztd-charts/references/charts.md). Copy the folder to `.claude/skills/ztd-charts/` for Claude Code or `.cursor/skills/ztd-charts/` for Cursor. The summary [llms.txt](../llms.txt) is also served at the docs site root.

## Docs site

Live at [charts.ztd.app](https://charts.ztd.app/): the landing page, the [chart gallery](https://charts.ztd.app/charts/) and the [docs](https://charts.ztd.app/docs/).

Gallery (2 and 3 columns, dark, light, group filter, replay all), 5 example dashboards (SaaS dashboard, marketing funnel report, investment portfolio, product retention analysis, operations and infrastructure monitoring), chart pages (try it, change the data, props table, React, JSON and CLI code), data connection, docs, playground, and a 10k-point stress test (`/qa/stress/`).

## Development

```
packages/ztd-charts  ztd-charts      the library (src/charts, core, data, layout, spec, server)
packages/cli         ztd-charts-cli  ztd-charts
packages/mcp         ztd-charts-mcp  MCP server
examples/data        data connection examples (the docs show them as is)
skills/ztd-charts    agent skill
docs                 catalog.md (catalog.ko.md), QA-report.md, EVALUATION-2026-11.md, screens/
```

```bash
pnpm build        # library → CLI → MCP
pnpm test         # Vitest (run after build: the CLI and MCP end-to-end tests use dist)
pnpm typecheck
pnpm lint
pnpm size         # size-limit
```

## QA results

[docs/QA-report.md](QA-report.md) has all the numbers. We captured every chart and the 5 examples at 1440, 1280 and 390px × dark and light, and measured clipping, overlap, contrast (real pixels), animation frames, the 10k-point stress test and bundle size.

The November 2026 evaluation on five axes (aesthetics, performance, quality, speed and real-world function), with what was fixed and the before and after numbers, is in [docs/EVALUATION-2026-11.md](EVALUATION-2026-11.md).

## Migrating from @junhanlee/chart-kit

Renamed from `@junhanlee/chart-kit` in 0.2.0. Install `ztd-charts` (and `ztd-charts-cli`, `ztd-charts-mcp`), and change CSS names from `--ck-*`, `.ck-*` and `data-ck-theme` to `--ztd-*`, `.ztd-*` and `data-ztd-theme`.
