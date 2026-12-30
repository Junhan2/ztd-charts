# Changelog

Changes to `ztd-charts`, `ztd-charts-cli` and `ztd-charts-mcp`, newest first. The three packages are released together under one version number, so each entry covers all three. Dates are npm publish dates (UTC).

## Unreleased

## 0.14.2 (2026-12-30)

### Fixed
- Suggestions no longer add up values whose sum means nothing, such as conversion rates, averages, unit prices and scores. A table of 61 or more conversion rates got an "Other" bar with the rates of all the remaining rows added together; it now shows the 8 largest and says so in the subtitle. Such columns also get no pie, donut, waffle, Pareto or treemap. Percentages that total about 100%, and columns named as a share, still count as parts of a whole.

## 0.14.1 (2026-12-30)

### Changed
- Charts below the fold are drawn as soon as the page loads, so full-page screenshots, PDFs and embeds have no blank charts. `animateOnView` is now `false` by default; set `animateOnView` (or `"animateOnView": true` in a spec) to keep a chart empty until the reader scrolls to it, as before.
- Every chart has finished drawing within 1 second of its entrance. In 0.14.0, 39 of the 47 took longer than that, up to 1.9 seconds. A `duration` or `stagger` you set is used as is.
- Suggestions keep every row you give them. A ranking of up to 60 items comes back as horizontal bars with all of them (it used to keep the 8 largest), and a longer one says how many it shows in the card's subtitle, such as "The 8 largest of 300", or adds the rest up as one "Other" bar. This covers `suggestCharts`, `ztd-charts suggest` and the MCP server.
- React code from the CLI and the MCP server holds every row of the data. It used to stop at 12 rows, or at 8 with no note in the spec version. The MCP server leaves a table of more than 100 rows out of the code, and a comment says how many rows go there.

### Added
- A chart whose `data` is `undefined` or `null` draws a loading state, and its entrance plays when the rows arrive. It used to throw and take the page down with it. Data of any other shape, such as an error object, draws "No data."
- In development builds, an option name a chart does not have, a value it cannot use, or `data` that is not an array logs one warning with the closest name, such as `ztd-charts: Bar chart has no option "orientaton". Did you mean "orientation"?`. Production builds leave the check out.

### Fixed
- The development warning for a field that is not in the data also appears in Vite apps, where it stayed silent.
- A table whose name column is called `source` or `from`, such as visits by traffic source, gets suggestions. Without a target column next to it, it got none.
- Suggestions no longer read a sorted number column as time when another column names every row. A table of 20 or more countries sorted by income came back as a line chart; it is now bars, with a scatter plot next.
- Printing or saving as PDF draws every chart in its final state, including charts below the fold and canvas layers, and charts no longer replay their entrance after printing.
- Printed chart cards no longer split between pages, where the chart moved to the next page and covered the card's text. A card taller than a page still splits.
- `ztd-charts/spec` no longer carries `"use client"`, so React Server Components can import `validateSpec` and the other spec tools as server code. The directive is only on the main entry, and the CommonJS build now carries it as a real directive (it used to come after helper code).

## 0.14.0 (2026-12-11)

### Added
- New `validateSpec` warnings for inputs that drew a wrong chart without a word: `nonpositive_value` (treemap and sunburst items of 0 or less), `candle_range` (high below low, or open or close outside them), `radar_few_axes` (fewer than 3 axes), `funnel_growth` (a step larger than the step before), `gauge_out_of_range` (a value or target outside `min` to `max`) and `percent_looks_like_ratio` (`format: "percent"` while every value is between -1 and 1).
- Hints for names from other libraries, under the existing issue codes: `stacked` or `stack` points to `layout: "stacked"` (bar) or `stack: "stacked"` (area), color options point to `highlight`, theme colors and `series`, top-level card keys such as `title` point to `card`, a Vega-Lite spec (`mark`) gets the same chart written as a spec here, and `encoding.x: { field: "month" }` points to `"month"`.
- In development builds, a chart component whose field prop is not in the data logs one warning with the closest column name, such as `ztd-charts: the x field "mnth" is not in the data. Did you mean "month"?`. Production builds leave the check out.
- CLI: `-` in place of the spec file reads the spec from standard input (`cat spec.json | ztd-charts validate -`).
- A theme can set `surface` to `"gradient"` or `"grain"` to give data marks a finish, in React, `renderSpecToSVG` and PNG output alike: marks fade toward their base (bars below zero the other way) while the value end keeps its colour, series lines and radar outlines keep their flat colour, and grain lets the card show through with faint specks. In React, build such a theme with `withSurface(theme, "grain")` or `lookTheme` (a bare name stays flat, so charts without a surface load none of its code); specs and the server renderers take the name alone. The default `"flat"` draws exactly as before, and charts whose marks encode a value by colour (heatmap, calendar, cohort, choropleth, tile map, horizon, bullet, hexbin scatter) stay flat.
- Two mood themes, `printTheme` (off-white sheet, softer neutrals) and `nightTheme` (deeper ink, rounder marks), exported with `moods` and `MOOD_SURFACE`, the surface each mood takes at step 2 (print grain, night gradient). They keep the light and dark themes' data colours and pass the same contrast checks.
- `look` in a spec, and `lookTheme(look, base?)` in React: `{ mood?: "print" | "night", step?: 1 | 2, place?: "daily" | "report" | "story" | "poster", accent? }` picks a mood, turns its surface on at step 2 (for `"daily"` only when `surface` names one), and swaps in a brand colour with accent text, text on the accent and the tint derived to keep contrast. `renderSpecToSVG`, `renderSpecToHTML`, `<Chart>`, the CLI, `validateSpec` and the JSON Schema all take it.
- A `note` annotation on line, area and vertical bar charts: `{ "type": "note", "x": "Mar", "y"?: 40, "label": "Price change" }` ties a short remark to one point (without `y`, the highlighted series' value or the top of the bar), with a thin leader, up to two lines of text, and a spot that keeps clear of the series lines (the highlighted one first), value labels, other annotation labels and other notes. On bars it sits above the bar.
- `look.surface` picks the surface at step 2 in place of the mood's own: `"gradient"`, `"grain"` or `"dither"`.
- `colorScale: "heat"` on heatmap, calendar, cohort, choropleth and tile map colours cells from pale yellow to dark red (seven stops, with a matching set for dark cards) for data that is literally warm or intense. Legends, tooltips, text on cells, `colorSteps`, `colorReverse` and `colorCenter` follow, and a card drawn from the spec takes its number, the accent word of its title and its level chip from the scale too (orange-red on light cards, amber on dark ones) unless `look.accent` names a brand colour; a card built by hand takes the same colours through `withHeatAccent(theme)`. The default `"accent"` draws as before.
- `hatch` on bar charts draws chosen bars with diagonal stripes, to set a part apart from the rest: an estimate, a month still being counted, a plan. `options.hatch: ["Q4"]` hatches that bar (`["last"]` the last one, whatever its name), a series name such as `["Plan"]` hatches that series and its legend mark, and both together (`["Q4", "Overseas"]`) only the segment where they meet. The stripes take the colour of text on the mark, so they show on every fill in every theme, a value label on a hatched segment keeps a clear edge, and the chart's description names the hatched parts. `validateSpec` warns about names that match nothing (`hatch_not_found`). A hand-written `card.legend` item takes `hatch: true`. Pie and donut charts take the same option with slice names (`hatch: ["Other"]`), and their own legend rows show the stripes. Area charts take it with series names (`hatch: ["Plan"]`). On bar and area charts `"forecast"` among the names is the range of a forecast annotation: `hatch: ["forecast"]` hatches the bars, or the stretch of the area, from the forecast on. A forecast annotation without it draws as before. `hatch: ["auto"]` lets the chart choose the place: the forecast range when there is a forecast annotation, otherwise the names that mark an estimate themselves (`2025E`, `Q4 (est.)`, `Forecast`), categories before series. When such names are in the data and the chart has no `hatch` option, `validateSpec` suggests it (`hatch_suggested`); `hatch: []` ends the hint. `hatchLabel: "Estimate"` says what the stripes mean: the card legend gets one more line with a striped mark and that text, only when something is hatched, and a card with no legend set shows that line alone. Without `hatchLabel`, `"auto"` writes that line itself when it picks a forecast range ("Forecast") or categories and slices whose names mark an estimate ("Estimate"); `hatchLabel: ""` leaves it out.
- `hollow` on bar charts draws chosen bars hollow, the way plans and targets are marked next to filled actuals: a faint face with a line at the value end in the text colour (a highlighted bar keeps its accent). It reads names like `hatch` (`hollow: ["2026 plan"]` that bar, a series name that series and its legend mark, both together one segment) and `hollow: ["auto"]` picks the names that say they are a plan (a category or series named just plan, target or budget, or a period followed by one: "2026 plan", "FY26 budget", "Q4 target"), stripes can sit on a hollow bar, the description names the hollow parts, `validateSpec` warns about names that match nothing (`hollow_not_found`), and `hollowLabel: "Plan"` adds a legend line with a hollow mark. A hand-written `card.legend` item takes `hollow: true`.
- `look.palette: "tints"` turns the grey fills of the other items into lighter shades of the accent (or of the brand `accent`), so a chart reads as one hue in several strengths. Text on those fills keeps 4.5:1, and the secondary accents keep 3:1 on the lightest one.
- pnpm and bun commands next to npm in the READMEs, the guide and the docs site: `pnpm add` and `bun add` to install, `pnpm dlx` and `bunx` to run the CLI and the MCP server. The library, the CLI and the MCP server were tested with both.
- `minimalLightTheme` and `minimalDarkTheme`: opt-in theme presets with an indigo accent and cool slate grays. Gray shapes (`neutral`) and guide lines (`dim`) reach 3:1 on the card, where the default themes keep them softer. The default themes do not change.
- `arrow: true` on dumbbell charts draws each row as one arrow from the start value to the end value, in place of two dots, so the direction of each change reads at a glance. A row with no change gets a dot, the legend shows an arrow with "before → after", and a falling row's value sits clear of the row names.
- `layout: "strip"` on beeswarm charts puts every dot of a group on one line, see-through, so values that crowd together read darker. Each group needs less height than the swarm.
- Line and area charts with one `y` field take several `lower` and `upper` fields and draw nested range bands, outermost first, such as a 50% and an 80% range around a forecast (`lower: ["p10", "p25"], upper: ["p90", "p75"]`). Extra fields used to be ignored with a warning.
- Error bars on bar charts: `encoding.lower` and `encoding.upper` draw a whisker on each bar, for a confidence interval or a range of estimates, on single and grouped bars, vertical or horizontal. The value axis, value labels and tooltips make room for them, and the tooltip and the hidden data table give the range. `validateSpec` warns `error_bars_ignored` on stacked, 100% and diverging bars, and `band_crossed` where lower is above upper.
- `shape: "spike"` on symbol maps draws a thin upright spike for each place, its height proportional to the value, so crowded places overlap less. `sizeRange` then sets the spike heights, labels sit at the tips, and the size legend shows reference spikes.
- `sweep: 180` on donut charts draws a half ring, with the total inside the arc. `validateSpec` warns `bad_sweep` for values between 180 and 360, which draw a full ring.
- `limit` on bar and box charts draws a dashed limit line, such as an SLO or a budget. The part of each bar, box or whisker past it takes the second accent, and each item shows how far it is past the limit or short of it where there is room ("+7.5% over", "0.8% left"). `limitLabel` sets the word before the value on the line's label ("Limit" by default), the label sits inside the plot where it fits, and the description counts the items past the line. `validateSpec` warns `limit_ignored` on stacked, 100% and diverging bars.
- A third mark surface, `"dither"` (`look.surface: "dither"`, or `surface` in a theme): marks are filled with a fine screen of 2px dots in their own colour that thins toward the base while the value end keeps its full colour, drawn the same in browsers and PNG export. Text on dotted marks gets an edge in the mark's colour, so it keeps its contrast. Dots and bubbles stay solid, and the charts that stay flat with the other surfaces stay flat with this one.

### Changed
- Marks are square by default: `radiusMark` is 0 in the four built-in themes (was 4). Bars (bar, pareto, waterfall, bar race, marimekko, timeline) and cells (heatmap, cohort) lose their rounded corners, treemap cells keep 1px and map tiles 2px, and histogram bars now follow the same token. Set `radiusMark` in a theme to round them again.
- Card legend: marks are 14px (were 9px) with 12.5px labels, and the legend sits under the subtitle, from the left edge, in rows of even length. It used to hang at the right. `legendPosition: "beside"` on `ChartCard`, or `card.legendPosition` in a spec, keeps it at the right of the subtitle. A long subtitle fills the card's width without leaving a single word on its last line, where it used to break into even halves.
- Horizontal bars: the default height gives every row 28px (it used to stay between 180px and 320px for any number of rows), so each bar is thick enough for its value label and a chart with many rows grows instead of squeezing them. Row names start at the left edge in the text color at 12px, stacked segments carry their value at their left end, and 100% bars with value labels leave out the value axis and run to the right edge (`showXAxis: true` brings the axis back). Pass `height` to set the height yourself.
- Bar `sort: true` sorts bars with several series too: by the row total, or by the first series when every row is drawn to one length (100% bars, or totals within 3% of each other). It used to do nothing unless there was one series.
- Small multiples: panel titles are 13px in a 24px row, with wider gaps between panels. Horizontal bar panels are at least 300px wide (was 140px) and as tall as their rows need, sorted bars draw the row names in every panel, and `showXAxis` and `showYAxis` set on the chart now reach the panels.
- `SankeyChart` leaves out links that close a loop (A → B → C → A), which used to run backward across the columns over the other bands. A note above the nodes and the chart description name them, `validateSpec` warns `sankey_cycle` with the same flows, and `sankeyLayout` returns them as `loops` (type `SankeyLoop`).
- `Treemap` cells sit 4px apart (was 3px). In a grouped treemap, each group has a header bar with its name and share, and groups sit 6px apart. A long group name is shortened first; when no name fits beside the share, the header leaves the share out (the tooltip and the data table keep it).
- `PieChart` names its slices by default (`labelMode: "auto"`): each slice shows its name and share ("Mobile 72%") inside it when the text fits with room to spare, or outside it. When a name fits neither way, the slices show their shares and the pie draws its own legend, to the right from 300px wide and below under that. With names on the slices, `card.legend: "auto"` adds no second legend. `labelMode: "percent"` keeps the 0.13 look.
- Pie and donut legends below the chart use one column when two columns would cut a name short.
- The docs site has shorter addresses: the docs at `charts.ztd.app/docs/`, the chart gallery at `charts.ztd.app/charts/`, and the example dashboards, data page and playground at `/examples/`, `/data/` and `/playground/`. The READMEs and the `homepage` fields of the CLI and the MCP server point there, and old links such as `charts.ztd.app/docs/docs/cli/` move to the new address.

### Fixed
- Stacked horizontal bars no longer leave an empty strip at the right, where room was kept for end labels they do not draw.
- Server-rendered legends (`renderSpecToSVG`, the CLI and the MCP server) draw a dash mark without the dot of a line mark, as the browser card does.
- Half-circle gauges (`variant: "semi"`) with a `label` no longer draw the caption over the bottom of the number. The number now sits above the caption, as far from it as in the other gauge styles.
- Half-circle gauges keep the target label inside the chart: where the label would run past the edge, as on a phone-width card, the half circle gets smaller so the label fits beside its tick, and the gauge sits in the middle of the height it leaves. The min and max labels under the two ends no longer touch the round ends of the arc.
- Spec error messages no longer repeat the path: "Invalid spec: options.stack options.stack must be …" now reads "Invalid spec: options.stack must be …".
- A chart with no rows draws "No data." in the middle instead of empty axes or a blank frame, and a pie whose values add up to 0 draws an outlined ring with the same note. A gauge with no value no longer reads "0% Goal reached", and a map with no rows shows the note instead of a gray map.
- Dates without a time that span one or two days get one tick per day ("1/1 | 1/2") instead of hour ticks such as "12 AM", in line, area, candlestick and timeline charts.
- Currency axes drop the cents when every tick is a whole amount and go compact from 100,000 ("$0 | $5M | $10M" instead of "$0.00 | $5,000,000.00 | $10,000,000.00"). Tooltips, labels and descriptions keep the full amount.
- Server-rendered cards (`renderSpecToSVG`, the CLI and the MCP server) wrap a long title or subtitle onto more lines and grow the header, instead of running past the card edge.
- `SankeyChart` no longer drops a first- or last-column name that fits its column exactly.
- Dumbbell charts keep the value of a row that goes down clear of the row name: the plot leaves room for it left of the end dot, where it used to run into the name on narrow cards. Charts where every row goes up draw as before.

## 0.13.1 (2026-11-18)

### Fixed
- Card footer: in `ChartCard` and `renderSpecToSVG`, a takeaway that does not fit on one line beside the level badge and the sample note takes the full card width in balanced lines, and the badge row moves below it, right-aligned. Narrow cards no longer squeeze the takeaway into a thin column (browser) or draw it under the badges (server).
- When shortened tick labels collide, `percent`, `ratio`, `currency` and object formats such as `{ suffix: "ms" }` keep their format with more decimals instead of switching to plain numbers, so a ratio axis reads `10.2%` to `10.8%` rather than `0.102` to `0.108`.
- A short horizontal `Tree` leaves out a highlighted leaf name that would cover another name, and keeps its accent link and dot. `ParallelCoordinates` and `BumpChart` keep the highlighted end name whole on narrow cards.
- `suggestCharts`, `ztd-charts suggest` and the MCP `suggest_chart` tool no longer put the chart type's description in `card.takeaway`.
- Ten gallery examples, which the MCP `get_chart_schema` tool returns to agents as model specs, now state a conclusion from their own data (pie: "Mobile makes 72% of sales"). The schema describes `card.takeaway` as the card's conclusion in one short sentence, and the `syncId` and area `maxPoints` descriptions are corrected.

## 0.13.0 (2026-11-17)

### Added
- `SparkTable` (`type: "sparkTable"`), a KPI table: one metric per row with a trend line, the latest value, the change and the target, each row on its own scale. The change pill takes the accent only for a move in the good direction (`better: "down"` for churn or latency, or per row through `metrics`). In a small height the rows shrink down to 20px, and rows that still do not fit are left out.
- `CohortChart` (`type: "cohort"`), a retention table: one row per signup cohort, one column per period since it started, each cell colored by the share still active. The first period is gray and left out of the color scale, and the average row on top weighs each cohort by its size.
- `HorizonChart` (`type: "horizon"`) fits 13 to 60 time series on one card in thin rows, folding each value into one to three color bands. Values below the baseline mirror into the row in gray, and `scale: "free"` fits each row to its own values.
- Spec aliases: `kpiTable`, `metricTable` and `sparklineTable` (KPI table), `retention`, `cohortTable` and `retentionTable` (cohort chart), `horizonChart` and `horizonGraph` (horizon chart).
- `suggestCharts` offers the KPI table for named metrics or metrics in very different units, the cohort chart for a cohort and a period column, and the horizon chart for 13 to 60 series.

## 0.12.0 (2026-11-16)

### Added
- `variant: "raincloud"` on `BoxPlot` draws each group as a half density curve, a thin box and every sample as a dot.
- `hull` on `ScatterChart` outlines each series with a rounded shape in its color, under the dots. Hexagon binning (`bin: "hex"`) draws no outlines, and `validateSpec` says so (`hull_ignored`).
- `dimensions` on `SankeyChart` (`encoding.dimensions` in a spec) reads a wide table where each row is one path through 2 to 6 stage columns, so no link rows are needed.
- `flow: "right"` on `FunnelChart` runs the stages from left to right for low, wide cards, with each rate in a pill between the bars.
- `centerLabels` on `BarChart` puts the row names of diverging horizontal bars in a column at the zero line, as in a population pyramid. Where it cannot apply, `validateSpec` warns `center_labels_ignored`.
- Spec aliases: `raincloud` (box), `alluvial` and `parallelSets` (sankey), `butterfly`, `pyramid` and `populationPyramid` (bar). An alias picks the chart; the options above pick the shape.

### Fixed
- CLI: `ztd-charts <command> --help` prints that command's usage and stops. Before, the flag was ignored: `init --help` created the starter files and `render spec.json --help` saved an SVG. The global help now lists `snippet`. Thanks to IMGillusion, who found the problem and wrote the first fix.

## 0.11.3 (2026-11-12)

### Changed
- The JSDoc in the type definitions is in English, so editors show English hover text.

### Fixed
- `FlowMap`: on wide charts, flows that cross the map edge stop at the edge of the chart. They were clipped to the globe's outline, which lies outside the svg when the map is fitted to its places, so their ends and arrowheads drew into the card padding.

## 0.11.2 (2026-11-12)

### Fixed
- `BarRace`: the large period label behind the bars meets WCAG AA contrast (it was 1.55:1 in dark and 1.33:1 in light). It uses the theme's `ink` at the lowest opacity that reaches 3:1 for large text, or 4.5:1 when a narrow chart draws it below 18.66px. A custom theme gets its own opacity from its `ink` and `panel` colors.

## 0.11.1 (2026-11-12)

### Changed
- Breaking: the Timeline variant `status-strip` is now `status-bars` ("Status colors on bars": bars in the status colors, no strip), because the default example now shows the strip. `ztd-charts example timeline --variant status-strip` exits 1 and lists the ids it takes.
- The Timeline example shows the status strip and the status legend (`options.statusStrip: true`, `card.legend: "auto"`), and its sample drops the unused `run` field.
- The Skyline example shows the last 7 days instead of 14, so each day keeps its own block and date label in a gallery card.

## 0.11.0 (2026-11-12)

### Added
- `statusStrip` on `Timeline` (`options.statusStrip` in a spec) adds a status strip as the bottom row. Consecutive items with the same `status` join into one labelled segment in the legend's status colors, and pointing at the strip picks the item that set the state there. The bars then show durations, with the longest in the accent. It is off by default.

### Changed
- The Timeline variant "Status strip" (`status-strip`) shows the new strip instead of bars in the status colors.

## 0.10.0 (2026-11-12)

### Added
- Two theme colors: `accent2` (pink) and `accent3` (the other theme's accent: lime in light, sky in dark), each at least 3:1 against the card and `neutralSoft`.

### Changed
- `SkylineChart` paints its front row with the new colors in the high view and splits the top of each tile by series share, so failures and retries stay readable on days when they are only a pixel tall. Highlighting a front series and the low view keep the 0.9 colors.
- Breaking: a full `ChartTheme` written by hand needs the two new fields. A theme given as a partial object takes them from its base.

## 0.9.0 (2026-11-12)

### Added
- `view` on `SkylineChart`: `"high"` looks down on the floor, so the smaller outcome in front (failures, retries) reads as a row of tiles even on days when it is only a few pixels tall. `"low"` keeps the 0.8 look, which leaves more room for the value scale.

### Changed
- `SkylineChart` uses `view: "high"` by default. Periods stay on a level axis, so a taller block always means more. `depth` runs from 0.1 to 0.45 in the high view (default 0.42) and from 0.1 to 0.32 in the low view (default 0.32).
- Skyline front rows start their colors from ink, and their lids are a hatched neutral tile with an ink edge. A value under 1px still gets its tile, and an exact 0 gets a dashed empty footprint.
- Skyline is listed as an Advanced chart.

## 0.8.0 (2026-11-11)

### Added
- Maps on real boundaries: `Choropleth` (`choropleth`) shades regions by value, with a ranked list beside the map from 600px wide. `SymbolMap` (`symbolMap`) puts a circle sized by value at each place, from `lon` and `lat` or a country or state name. `FlowMap` (`flowMap`) draws curved arrows between places from the same `source`, `target` and `value` rows as the sankey.
- Map boundaries ship as their own entry points, `ztd-charts/geo/world`, `ztd-charts/geo/us-states` and `ztd-charts/geo/kr-sido`, so a page that draws no map loads none. In the browser, `registerMap` registers the maps you draw; `ztd-charts/server`, the CLI and the MCP server register all three. `map: "auto"` picks the registered map that matches the most regions in the data, and your own GeoJSON FeatureCollection works too. Sources and licences are in `NOTICE.md`.
- `focus: "europe"` crops the world map. `center: "pacific"` on the symbol and flow maps puts the Pacific in the middle, so Shanghai to Los Angeles draws as one line, and the default `"auto"` picks the view that leaves the fewest places or the least flow at the map edge.
- `Tree` (`tree`): a hierarchy as linked dots, horizontal or radial, from nested rows, `path` or `id` and `parent` columns. Branches fold on click.
- `Timeline` (`timeline`): one bar per item from `start` to `end`, for schedules, job runs and incidents, with open items, a `now` line and drag to zoom.
- `NetworkChart` (`network`): who connects to whom, as arcs over one line ordered to keep arcs short.
- `BarRace` (`barRace`): the top bars re-sorting at each time step, with play, pause and a frame slider. Reduced motion gives step buttons instead of autoplay.
- `stratify`, `networkGraph`, `readTimeline`, `timelineRows` and `formatDuration` expose the new layouts and the duration format.
- `shape: "arc"` on `WaffleChart` draws a seat chart in half-circle rows, one dot per seat, with `total` for empty seats and `referenceLines` for a majority.
- `bin: "hex"` on `ScatterChart` counts dense points into hexagons shaded by count, for 100,000 points and more.
- `TileMap` ships a US grid (`us-states`, 50 states and DC), and `"auto"` picks the grid from the data.

### Changed
- Chart size is capped at 10,000px per side (`MAX_CHART_SIZE` in `ztd-charts/spec`). `validateSpec` rejects a larger `width` or `height`, server rendering and the CLI clamp sizes that skip validation, and PNG export stays within 50 megapixels.
- Tall charts (tile map, bar race, timeline, tree) start their entrance once a quarter of the chart or 96px of it is on screen, instead of staying blank while only their top shows. The tile map entrance stagger is capped at 480ms in total.
- Interactive HTML from the CLI carries only the map the spec uses, and the CLI package includes the map licence notice.

### Fixed
- Changing the data of a `TileMap` or a `ScatterChart` after its entrance no longer throws and takes the whole React tree down.
- Server SVG no longer cuts a chart short when the markup contains a button icon after it.
- `validateSpec` names `NaN` and `Infinity` in type errors.

## 0.7.0 (2026-11-10)

### Added
- `layout: "diverging"` on `BarChart` stacks the `negative` series left of a zero line and the rest to the right, for Likert surveys, for-and-against splits and population pyramids. `neutral` splits one series across the line, `percent` shows each segment as a share of its row, and `sort: "positive"` or `"negative"` orders rows by that side's total.
- `TileMap` (`tileMap`): one equal tile per region, shaded by its value. It ships Korea's 16 regions from July 2026 (`kr-sido`) and the 17 before the merger (`kr-sido-2025`), or takes your own tiles. `resolveGrid`, `tileMatcher`, `tileNeighbor` and `TILE_MAPS` expose the grids and name matching.
- Small multiples: `facet: { by: "region" }` on a line, area, bar or scatter spec draws the same chart once per group, up to 24 panels, on a shared scale (or each on its own with `scale: "free"`), with hover synced across panels. `<ChartFacets>` does the same in React, and the CLI and the MCP server render faceted specs. `FACET_TYPES` and `FACET_MAX` in `ztd-charts/spec` say which charts take `facet` and how many panels it draws.
- `yDomain` on bar and scatter, `xDomain` on line, area and scatter, and `showXAxis` and `showYAxis` on all four.

### Fixed
- Auto legends (`card.legend: "auto"` or `"toggle"`) use the colors the chart draws with. With several series, the legends of bar, area, line, stream, pie, donut, waffle, marimekko and scatter showed a neighboring gray.

## 0.6.0 (2026-11-10)

### Added
- Dates in more forms become a time axis with true spacing: dotted (`2025.03.01`), written in Korean, two-digit years, quarters (`2024Q1`), English month names, year last (`05/03/2024`) and 10-digit Unix seconds. `dayFirst` on line, area, stream, sparkline, calendar, candlestick and skyline sets the day and month order, and `validateSpec` warns `x_read_as_date` and `date_order_ambiguous`.
- `colorReverse`, `colorCenter` and `colorSteps` on `Heatmap` and `CalendarHeatmap`.
- Card options: `card.source` and `card.note` draw a source line under the chart, `card.accent` colors one word of the title, and `card.download` adds CSV, SVG and PNG download buttons. `DownloadButtons` does the same for React cards.
- `options.tooltip.template` (for example `"{label} · {value} · {owner}"`) shows other columns of the row in the tooltip. `templateTooltip(template, locale)` does the same in React.
- `encoding.line` on a bar chart draws one or more lines, such as a target or last year, on the bar axis.
- `hidden` on line, area and bar hides series while the rest keep their colors, and `card.legend: "toggle"` turns legend items into buttons that show and hide series. `Legend` takes `hidden` and `onToggle`, and `LegendProps` is exported.
- `yScale: "log"` on line, scatter and bubble. Values at or below 0 are left out, and `validateSpec` warns `nonpositive_log`.

### Changed
- Interactive HTML (`ztd-charts render --interactive`) hydrates the server picture in place, so the chart never goes blank and works offline. `renderSpecToHTML(spec, { interactive: { script } })` builds such a page, and the CLI package ships one client script per chart for it.
- `suggestCharts` reads column roles: text marks such as "n/a" count as empty, mostly numeric columns as numbers, unique short text as a category, and a sorted unique number column as the x sequence. Long tails give a top-7 bar plus "Other".

### Fixed
- Compact tick labels no longer print 0.01 as "0" on axes that reach 1e5: values below 0.05 use two significant digits.
- `CalendarHeatmap` colors update when a color option changes at runtime.

## 0.5.1 (2026-11-09)

### Added
- `options.aggregate` (`sum`, `mean`, `last` or `count`) on line, area, stream and bar sets how rows with the same x combine. They are still summed by default, now with a `duplicate_x` warning.
- `options.other: n` on pie and donut keeps the n largest slices and groups the rest into one Other slice that is never highlighted.

### Changed
- A number column with a few text cells such as "n/a", "#N/A" or "-" draws gaps and warns with the row numbers, instead of rejecting the chart. A column that is more than half text is still rejected.
- A chart inside a `ChartCard` takes the card title as its accessible name.
- `LiveLineChart` keeps moving through a data gap: the line end slides left instead of freezing and then catching up at 2 to 3 times the speed.
- PNG output leaves emoji out of drawn text, with a note from the CLI and the MCP server (resvg drew the whole label as boxes). Over 1 MB, the MCP server returns a PNG and a note instead of SVG text.

### Fixed
- Values below 0.05 show two significant digits instead of "0" in the default and percent formats, and colliding tick labels take their decimals from the tick step.
- Band axis labels are cut to the room before the chart edge, so a long highlighted name no longer runs out of the card. Reference line, band and forecast tags avoid bar value labels and earlier tags.
- Pie and donut outside labels are capped to what fits, so 40 slices no longer stack over the title.
- Server-rendered card legends wrap right-aligned like the browser, and a donut that draws its own legend no longer gets a second card legend.
- `Infinity` in a number column draws as a gap in every chart, as `NaN` does. Empty sparklines and parallel coordinates no longer emit NaN.

## 0.5.0 (2026-11-09)

### Added
- `SkylineChart` (`skyline`): stacked blocks per period in a shallow oblique view on a level floor, with an optional front row on the same value scale (for example tokens by type at the back, failed and retried in front).
- `HistogramChart` (`histogram`): the distribution of one measure, with p50 and p95 lines by default, a `threshold` that colors the bins past it, pre-binned rows and a dots variant.
- `ScatterChart` (`scatter`) is its own chart type instead of an alias of bubble, with series colors, a linear trend line (`fit: "linear"`), reference lines with quadrant names, and seeded jitter. `suggestCharts` proposes it for two numeric columns. A `scatter` spec with a `size` channel still draws as a bubble chart.
- Range bands on line and area charts: `lower` and `upper` channels draw the range around a line (p5 to p95 latency, a forecast interval). `bandFrom: "forecast"` starts the band where the forecast starts, and `outside: true` marks points outside their band.

### Changed
- Breaking: line and non-stacked area charts break at missing values instead of joining their neighbors. `connectNulls: true` draws what 0.4 drew.
- The CLI ships the Pretendard font, so PNGs from the CLI and the MCP server have text on Linux machines without fonts. `--font` and `ZTD_CHARTS_FONT_DIR` still replace it. The packed CLI package grows from about 15 kB to 5.3 MB.

### Fixed
- Line, stream and bump tooltips keep 8 rows and add "and N more" instead of dropping the other series without a word.
- Stacked area and stream tooltips show the row's real values instead of bucket averages when a chart has more points than half its width.
- Canvas layers (bubble, beeswarm, heatmap, calendar and parallel coordinates with large data) redraw when the theme changes through CSS variables or the screen's pixel ratio changes.
- `useChartData` no longer aborts a slow request on every `refreshMs` tick, so a response slower than the interval still arrives.

## 0.4.1 (2026-11-08)

### Changed
- The packages no longer ship source maps, so `ztd-charts` installs at 3.4 MB instead of 8.7 MB. The code is the same.

## 0.4.0 (2026-11-07)

### Added
- Tooltips as cards that glide between points, with an x-axis pill and haloed dots. `syncId` or `<ChartGrid sync>` syncs hover across charts.
- `options.annotations` (band, line, event, forecast, trend, weekends) on line, area, vertical bar and candlestick charts, and `signColors` on line and area.
- `StatCard`: a big number with a change badge and a sparkline. The number follows the point under the pointer or the keyboard.
- `LiveLineChart`: a streaming line that glides between points and pauses while a point is read.
- Named variants, 66 across 30 charts: `ztd-charts example <type> --variant <id>`, and in the MCP `get_chart_schema` output.

## 0.3.0 (2026-11-07)

### Added
- `percentile(values, p)` and `percentiles(rows, { by, value, p })` turn raw samples into p50, p95 and p99 rows, also from `ztd-charts/spec`.
- `whiskers: [low, high]` on `BoxPlot` draws percentile whiskers. Values out of range fall back to Tukey whiskers.

### Changed
- Breaking: the MCP server refuses data URLs that resolve to private, loopback, link-local, CGNAT or multicast addresses, so an agent cannot reach internal services or cloud metadata through `render_chart` or `suggest_chart`. Set `ZTD_CHARTS_ALLOW_PRIVATE_URLS=1` to load from a local dev server. The CLI and the JS API fetch as before.

### Fixed
- A missing value no longer shows a unit (such as "-%") in the gauge center and in radial bar, beeswarm, slope, dumbbell and waterfall labels.
- `CalendarHeatmap` fits a year of days into charts narrower than about 270px, where it ran past the edge.

## 0.2.1 (2026-11-05)

### Changed
- The CLI and the MCP server fetch only http(s) URLs, with a 15 s and 20 MB limit, and validate the spec before fetching.
- Faster treemap layout, and faster pointer handling in bump charts and sparklines.

### Fixed
- Funnel, radial bar, lollipop, waterfall, pareto, bullet and dumbbell charts no longer put updated or repeated labels in the wrong slot.
- Chord arcs count flows sent and received, so a node that only receives no longer vanishes. In a sankey, a link that closes a cycle no longer throws off the column order. Waffle never hands out more cells than the total, and pie keeps legends and outside labels inside the chart.
- Missing values stay missing: the calendar shows "-" for a day with no value, an all-empty sparkline reads as empty, and an empty gauge says "No data." instead of 0.
- Axis tick fallbacks, 4-digit years and month ticks use the chart's locale, and `ko_KR` is read as Korean.
- A chart handles keys only when they are pressed on the chart itself, and Escape only when something is active. Calendar arrows move by week (left and right) and by day (up and down).
- Server HTML is escaped, theme values cannot break out of CSS, legend colors and `*Color` options pass a safe-value check, and `validateSpec` reports `bad_locale`. CSV quoting and duplicate headers are handled.

## 0.2.0 (2026-11-05)

### Changed
- Breaking: the packages are renamed from `@junhanlee/chart-kit`, `@junhanlee/chart-kit-cli` and `@junhanlee/chart-kit-mcp` (0.1.x) to `ztd-charts`, `ztd-charts-cli` and `ztd-charts-mcp`.
- Breaking: CSS names move from `--ck-*`, `.ck-*` and `data-ck-theme` to `--ztd-*`, `.ztd-*` and `data-ztd-theme`.
- Breaking: the CLI command is `ztd-charts` (was `chartkit`), and its font folder variable is `ZTD_CHARTS_FONT_DIR` (was `CHARTKIT_FONT_DIR`). The MCP server runs as `ztd-charts-mcp` (was `chartkit-mcp`), reports the name `ztd-charts` (was `chart-kit`) and serves its schema at `ztd-charts://schema/chart-spec.json` (was `chartkit://schema/chart-spec.json`).
