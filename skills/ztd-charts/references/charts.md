# Reference for all 47 charts

`ztd-charts info <type>` or the MCP tool `get_chart_schema` gives the same content as JSON. `?` marks an optional channel, `[]` a channel that takes several fields (wide tables).

## pie · Pie chart (`<PieChart>`, Basic, Proportion)

- What: Each item's share of the whole
- Use when: 2 to 4 items that add up to 100%
- Avoid when: More than 4 items, or values close to each other (bars are more accurate)
- encoding: label, value
- Chart options: colorMode: categorical|emphasis, sort, startAngle, labelMode: auto|percent|value|label|none, other, hatch, hatchLabel
- Default highlight: the largest value

```json
{"type":"pie","data":[{"device":"Mobile","sales":72},{"device":"Desktop","sales":23},{"device":"Tablet","sales":5}],"encoding":{"label":"device","value":"sales"},"options":{"highlight":"Mobile"},"card":{"number":"01","title":"Pie chart","subtitle":"Sales share by device","takeaway":"Mobile makes 72% of sales","level":"basic","legend":"auto"}}
```

## donut · Donut chart (`<DonutChart>`, Basic, Proportion)

- What: A share chart with the total in the center
- Use when: The total matters as much as the shares
- Avoid when: More than 6 items
- encoding: label, value
- Chart options: innerRadius, sweep, centerValue, centerLabel, legend: auto|right|bottom|none, sort, other, hatch, hatchLabel
- Default highlight: the largest value

```json
{"type":"donut","data":[{"type":"Purchase","count":719},{"type":"Sign-up","count":260},{"type":"Inquiry","count":161}],"encoding":{"label":"type","value":"count"},"options":{"centerLabel":"Conversions"},"card":{"number":"02","title":"Donut chart","subtitle":"Share by conversion type","takeaway":"Purchases are over half","level":"basic"}}
```

## funnel · Funnel chart (`<FunnelChart>`, Basic, Flow)

- What: How much drops at each stage, with conversion rates
- Use when: Ordered steps such as a sign-up or purchase flow
- Avoid when: The steps have no order, or values grow from step to step
- encoding: label, value
- Chart options: showRates, rateBase: previous|first, rateLabel, flow: down|right
- Default highlight: the stage with the lowest conversion

```json
{"type":"funnel","data":[{"stage":"Visit","users":10000},{"stage":"Product view","users":6200},{"stage":"Cart","users":1900}],"encoding":{"label":"stage","value":"users"},"card":{"number":"03","title":"Funnel chart","subtitle":"Users by stage","takeaway":"Most drop between product view and cart","level":"basic"}}
```

## waffle · Waffle chart (`<WaffleChart>`, Intermediate, Proportion)

- What: Proportion on a 100-cell grid, or one dot per unit in a half circle (seat chart)
- Use when: A share reads better as a count, like '38 out of 100', or seats out of a fixed total
- Avoid when: More than 4 items, or differences under 1% matter
- encoding: label, value
- Chart options: shape: grid|arc, cells, columns, total, referenceLines, summary, summaryLabel, summaryNote
- Default highlight: the first series or item

```json
{"type":"waffle","data":[{"segment":"New","customers":38},{"segment":"Returning","customers":62}],"encoding":{"label":"segment","value":"customers"},"options":{"summaryLabel":"New customers","summaryNote":"62 returning"},"card":{"number":"04","title":"Waffle chart","subtitle":"Out of 100 customers","takeaway":"38 in 100 customers are new","level":"intermediate","legend":"auto"}}
```

## treemap · Treemap (`<Treemap>`, Intermediate, Hierarchy)

- What: Shares of a hierarchy shown as area
- Use when: Two levels of share at once, such as products within categories
- Avoid when: Exact size comparison matters
- encoding: label, value, group?
- Chart options: path, labelMode: both|name|value|none, sort
- Default highlight: the largest value

```json
{"type":"treemap","data":[{"category":"Running shoes","product":"Cushion Run","share":22},{"category":"Running shoes","product":"Race X","share":14},{"category":"Running shoes","product":"Daily Run","share":10}],"encoding":{"group":"category","label":"product","value":"share"},"card":{"number":"05","title":"Treemap","subtitle":"Product sales share by category","takeaway":"Running shoes are 46% of sales","level":"intermediate"}}
```

## sunburst · Sunburst (`<SunburstChart>`, Intermediate, Hierarchy)

- What: A hierarchy drawn in rings
- Use when: A breakdown of 2 to 3 levels, such as channel > campaign
- Avoid when: 4 or more levels, or more than 20 leaves
- encoding: label, value, group?
- Chart options: path, sort, hole
- Default highlight: the largest value

```json
{"type":"sunburst","data":[{"channel":"Search","campaign":"Brand","spend":18},{"channel":"Search","campaign":"Generic","spend":30},{"channel":"PMax","campaign":"All products","spend":25}],"encoding":{"group":"channel","label":"campaign","value":"spend"},"options":{"highlight":"All products"},"card":{"number":"06","title":"Sunburst","subtitle":"Ad spend share by channel and campaign","takeaway":"All products campaign takes 25% of spend","level":"intermediate"}}
```

## waterfall · Waterfall chart (`<WaterfallChart>`, Intermediate, Comparison)

- What: Breaks the change from a start value to an end value into its drivers
- Use when: Explaining why last month's revenue became this month's
- Avoid when: More than 12 drivers
- encoding: label, value, type?
- Chart options: startTotal, endTotal, connectors
- Default highlight: the largest value

```json
{"type":"waterfall","data":[{"item":"Sep","amount":3200,"kind":"total"},{"item":"New","amount":1100},{"item":"Repeat","amount":450}],"encoding":{"label":"item","value":"amount","type":"kind"},"card":{"number":"07","title":"Waterfall chart","subtitle":"Revenue from Sep to Oct (10k KRW)","takeaway":"New customers drove the rise to Oct","level":"intermediate","legend":[{"label":"Increase","color":"neutral"},{"label":"Decrease","color":"neutralStrong"}]}}
```

## pareto · Pareto chart (`<ParetoChart>`, Intermediate, Comparison)

- What: Bars sorted largest first with a cumulative share line
- Use when: Seeing how few items make up 80% of the total
- Avoid when: The item order means something (time order, for example)
- encoding: label, value
- Chart options: threshold, sort, rankLabels
- Default highlight: the items before the cumulative line reaches the threshold

```json
{"type":"pareto","data":[{"keyword":"running shoes","spend":54},{"keyword":"marathon shoes","spend":25},{"keyword":"best sneakers","spend":7}],"encoding":{"label":"keyword","value":"spend"},"options":{"rankLabels":true},"card":{"number":"08","title":"Pareto chart","subtitle":"Ad spend share by keyword (%)","takeaway":"The top 2 keywords take 79%","level":"intermediate","legend":[{"label":"Share","color":"neutral"},{"label":"Cumulative","color":"ink","shape":"line"}]}}
```

## marimekko · Marimekko chart (`<MarimekkoChart>`, Advanced, Proportion)

- What: Two shares at once: width (column share) and height (share within the column)
- Use when: Revenue size by channel and device mix in one chart
- Avoid when: More than 6 columns or more than 4 series
- encoding: x, series, value
- Chart options: -
- Default highlight: the first series or item

```json
{"type":"marimekko","data":[{"channel":"Search","device":"Mobile","sales":26.1},{"channel":"Search","device":"Desktop","sales":16.2},{"channel":"Search","device":"Tablet","sales":2.7}],"encoding":{"x":"channel","series":"device","value":"sales"},"card":{"number":"09","title":"Marimekko chart","subtitle":"Channel sales and device mix (%)","takeaway":"Social sales are 88% mobile","level":"advanced","legend":"auto"}}
```

## heatmap · Heatmap (`<Heatmap>`, Intermediate, Relationship)

- What: Values where two categories meet, shown as color depth
- Use when: Finding patterns such as orders by weekday × hour
- Avoid when: Exact value comparison matters
- encoding: x, y, value
- Chart options: showValues, legend, legendLabels, canvasThreshold, colorReverse, colorCenter, colorSteps, colorScale: accent|heat
- Default highlight: the largest value

```json
{"type":"heatmap","data":[{"day":"Mon","hour":"12am","orders":2},{"day":"Mon","hour":"3am","orders":1},{"day":"Mon","hour":"6am","orders":3}],"encoding":{"x":"hour","y":"day","value":"orders"},"card":{"number":"10","title":"Heatmap","subtitle":"Orders by weekday × hour","takeaway":"Friday nights are the busiest","level":"intermediate"}}
```

## radar · Radar chart (`<RadarChart>`, Intermediate, Comparison)

- What: Compares several metrics at once
- Use when: Products or candidates scored on 5 to 8 metrics
- Avoid when: More than 3 series (they overlap and get hard to read)
- encoding: axis, value[], series?
- Chart options: max, levels, circular
- Default highlight: the first series or item

```json
{"type":"radar","data":[{"metric":"Speed","product":"Our app","score":86},{"metric":"Stability","product":"Our app","score":78},{"metric":"Design","product":"Our app","score":92}],"encoding":{"axis":"metric","series":"product","value":"score"},"card":{"number":"11","title":"Radar chart","subtitle":"Product ratings (out of 100)","takeaway":"Ahead on design, behind on price","level":"intermediate","legend":[{"label":"Our app","color":"accent"},{"label":"Industry average","color":"neutralStrong"}]}}
```

## bubble · Bubble chart (`<BubbleChart>`, Intermediate, Relationship)

- What: Three values at once: x, y and size. Without size it is a scatter plot
- Use when: How three metrics relate, such as CPC, ROAS and spend by campaign
- Avoid when: Dots overlap and sizes get hard to compare
- encoding: x, y, size?, label?
- Chart options: sizeRange, xLabel, yLabel, zero, maxLabels, canvasThreshold, xFormat, yScale: linear|log
- Default highlight: the largest value

```json
{"type":"bubble","data":[{"campaign":"Brand search","cpc":420,"roas":680,"spend":1800},{"campaign":"Generic search","cpc":780,"roas":310,"spend":4200},{"campaign":"PMax all","cpc":560,"roas":520,"spend":3600}],"encoding":{"x":"cpc","y":"roas","size":"spend","label":"campaign"},"options":{"xLabel":"CPC (KRW)","yLabel":"ROAS (%)"},"card":{"number":"12","title":"Bubble chart","subtitle":"CPC, ROAS and spend by campaign","takeaway":"The biggest spender has below-median ROAS","level":"intermediate"}}
```

## line · Line chart (`<LineChart>`, Basic, Trend)

- What: Change over time
- Use when: A metric over time, such as monthly users, alone or against other series
- Avoid when: x is a category with no order
- encoding: x, y[], series?, lower?[], upper?[]
- Chart options: curve: smooth|linear|step, xType: number|date|band, dayFirst, aggregate: sum|mean|last|count, dots, area, zero, endLabels, colorMode: highlight|categorical, yDomain, yScale: linear|log, maxPoints, referenceLines, yLabel, brush, annotations, signColors, baseline, downColor, bandFrom: start|forecast, outside, connectNulls, hidden
- Default highlight: the first series or item
- Small multiples: spec.facet { by, columns?, scale?: "shared" | "free" }

```json
{"type":"line","data":[{"month":"2025-01","app":"Our app","mau":42,"p5":39.4,"p95":44.6},{"month":"2025-01","app":"Rival A","mau":56.8},{"month":"2025-01","app":"Rival B","mau":38}],"encoding":{"x":"month","y":"mau","series":"app"},"options":{"area":true},"card":{"number":"13","title":"Line chart","subtitle":"Monthly active users (10k)","takeaway":"Only our app keeps climbing","level":"basic"}}
```

## area · Area chart (`<AreaChart>`, Basic, Trend)

- What: Running totals and a changing mix (stacked, 100% stacked)
- Use when: Seeing how each channel's traffic changes within the total
- Avoid when: The exact value of each series matters
- encoding: x, y[], series?, lower?[], upper?[]
- Chart options: stack: none|stacked|percent, curve: smooth|linear|step, xType: number|date|band, dayFirst, aggregate: sum|mean|last|count, zero, endLabels, yDomain, maxPoints, brush, annotations, signColors, baseline, downColor, bandFrom: start|forecast, outside, connectNulls, hidden, hatch, hatchLabel
- Default highlight: the first series or item
- Small multiples: spec.facet { by, columns?, scale?: "shared" | "free" }

```json
{"type":"area","data":[{"month":"Jan","channel":"Search","visits":120},{"month":"Jan","channel":"Social","visits":70},{"month":"Jan","channel":"Direct","visits":80}],"encoding":{"x":"month","y":"visits","series":"channel"},"options":{"highlight":"Social"},"card":{"number":"14","title":"Area chart","subtitle":"Monthly visits by channel (thousands)","takeaway":"Social's share grows the fastest","level":"basic","legend":"auto"}}
```

## stream · Streamgraph (`<StreamGraph>`, Advanced, Trend)

- What: Many series as flowing bands that show size and change
- Use when: 5 or more series where the rhythm of the flow matters, such as viewing by genre
- Avoid when: You need to read exact values
- encoding: x, y[], series?
- Chart options: offset: wiggle|silhouette, reorder, curve: smooth|linear|step, xType: number|date|band, dayFirst, aggregate: sum|mean|last|count
- Default highlight: the largest value

```json
{"type":"stream","data":[{"week":"W1","genre":"Drama","hours":21.6},{"week":"W1","genre":"Variety","hours":8.4},{"week":"W1","genre":"Docs","hours":6.3}],"encoding":{"x":"week","y":"hours","series":"genre"},"options":{"highlight":"Variety"},"card":{"number":"15","title":"Streamgraph","subtitle":"Weekly viewing hours by genre (10k hours)","takeaway":"Variety ruled the summer","level":"advanced"}}
```

## bar · Bar chart (`<BarChart>`, Basic, Comparison)

- What: Grouped, stacked, 100%, diverging and horizontal bars, with optional lines on the same axis
- Use when: Comparing sizes across categories precisely
- Avoid when: The flow over time is the point (a line works better)
- encoding: x, y[], series?, line?[], lower?[], upper?[]
- Chart options: layout: grouped|stacked|percent|diverging, orientation: vertical|horizontal, sort, negative, neutral, percent, centerLabels, aggregate: sum|mean|last|count, annotations, hidden, hatch, hatchLabel, hollow, hollowLabel, overlap: inside|line, limit, limitLabel
- Default highlight: the first series or item
- Small multiples: spec.facet { by, columns?, scale?: "shared" | "free" }

```json
{"type":"bar","data":[{"quarter":"Q1","team":"Domestic","revenue":42},{"quarter":"Q1","team":"Overseas","revenue":18},{"quarter":"Q2","team":"Domestic","revenue":48}],"encoding":{"x":"quarter","y":"revenue","series":"team"},"options":{"layout":"stacked","highlight":"Overseas"},"card":{"number":"16","title":"Bar chart","subtitle":"Revenue by quarter (100M KRW)","takeaway":"Overseas grows its share every quarter","level":"basic","legend":"auto"}}
```

## radialBar · Radial bar chart (`<RadialBarChart>`, Intermediate, KPI)

- What: Ratios such as progress toward goals, drawn as rings
- Use when: Showing progress on 3 to 6 goals in one view
- Avoid when: Comparing values precisely (outer rings look longer)
- encoding: label, value
- Chart options: max, sweep
- Default highlight: the largest value

```json
{"type":"radialBar","data":[{"goal":"Revenue","rate":82},{"goal":"Sign-ups","rate":64},{"goal":"Repeat buys","rate":91}],"encoding":{"label":"goal","value":"rate"},"options":{"unit":"%","format":"integer"},"card":{"number":"17","title":"Radial bar chart","subtitle":"Progress toward quarterly goals","takeaway":"Only repeat buys are near the goal","level":"intermediate"}}
```

## gauge · Gauge (`<GaugeChart>`, Basic, KPI)

- What: One KPI's current value against its target
- Use when: Showing one value against its target, large
- Avoid when: Comparing several values
- encoding: value, target?
- Chart options: min, max, label, variant: arc|semi|ring|ticks, bands, ticks
- Default highlight: the largest value

```json
{"type":"gauge","data":[{"label":"Goal reached","value":73,"target":85}],"encoding":{"value":"value","target":"target"},"options":{"label":"Goal reached","unit":"%"},"card":{"number":"18","title":"Gauge","subtitle":"Quarterly revenue goal (%)","takeaway":"12 points left to the goal","level":"basic"}}
```

## bullet · Bullet chart (`<BulletChart>`, Intermediate, KPI)

- What: Actual value against a target and bands (poor, fair, good)
- Use when: Several KPIs with their targets in a small space
- Avoid when: There is no target or band
- encoding: label, value, target?
- Chart options: ranges, independent
- Default highlight: the row furthest below its target

```json
{"type":"bullet","data":[{"kpi":"Revenue (100M)","actual":27.4,"target":30,"poor":18,"ok":25,"good":34},{"kpi":"Operating profit (100M)","actual":4.1,"target":3.6,"poor":2,"ok":3,"good":5},{"kpi":"New customers (k)","actual":12.8,"target":15,"poor":8,"ok":12,"good":18}],"encoding":{"label":"kpi","value":"actual","target":"target"},"options":{"ranges":["poor","ok","good"]},"card":{"number":"19","title":"Bullet chart","subtitle":"H1 KPIs (target: vertical tick)","takeaway":"New customers lag the most","level":"intermediate"}}
```

## sparkline · Sparkline (`<Sparkline>`, Basic, Trend)

- What: A small trend line next to a table cell or KPI
- Use when: The trend matters more than exact values
- Avoid when: You need to read axis values
- encoding: x?, y
- Chart options: variant: line|area|bar, showValue, showExtremes, mark: last|max|min|none, dayFirst
- Default highlight: the largest value

```json
{"type":"sparkline","data":[{"day":"2025-06-01","revenue":1200},{"day":"2025-06-02","revenue":1304},{"day":"2025-06-03","revenue":1356}],"encoding":{"x":"day","y":"revenue"},"options":{"height":120,"showExtremes":true},"card":{"number":"20","title":"Sparkline","subtitle":"Daily revenue in June (10k KRW)","takeaway":"Spikes every weekend","level":"basic"}}
```

## slope · Slope chart (`<SlopeChart>`, Intermediate, Comparison)

- What: Change in size and rank between two points in time
- Use when: Comparing just two points in time, such as last year's and this year's share
- Avoid when: 3 or more points in time (use a line or bump chart)
- encoding: label, x?, value?
- Chart options: start, end, periodLabels
- Default highlight: the largest value

```json
{"type":"slope","data":[{"brand":"Our brand","period":"2024","share":18},{"brand":"Our brand","period":"2025","share":27},{"brand":"Brand A","period":"2024","share":31}],"encoding":{"label":"brand","x":"period","value":"share"},"options":{"unit":"%"},"card":{"number":"21","title":"Slope chart","subtitle":"Market share by brand (%)","takeaway":"Only we rose sharply","level":"intermediate"}}
```

## dumbbell · Dumbbell chart (`<DumbbellChart>`, Intermediate, Comparison)

- What: The gap between two values per item (before and after, target and actual)
- Use when: The gap is the story, such as before and after an improvement by region
- Avoid when: There is only one value
- encoding: label, start, end
- Chart options: labels, sort, zero, arrow
- Default highlight: the largest value

```json
{"type":"dumbbell","data":[{"region":"Seoul","before":3.2,"after":4.6},{"region":"Gyeonggi","before":2.8,"after":3.9},{"region":"Busan","before":2.1,"after":2.6}],"encoding":{"label":"region","start":"before","end":"after"},"options":{"labels":["2024","2025"],"unit":"%"},"card":{"number":"22","title":"Dumbbell chart","subtitle":"Purchase conversion rate by region (%)","takeaway":"Seoul rose the most","level":"intermediate"}}
```

## lollipop · Lollipop chart (`<LollipopChart>`, Basic, Comparison)

- What: A line and a dot instead of a bar. Stays light with many items
- Use when: Rankings of 7 to 20 items, such as usage by feature
- Avoid when: The differences between values are very small
- encoding: label, value
- Chart options: orientation: horizontal|vertical, sort
- Default highlight: the largest value

```json
{"type":"lollipop","data":[{"feature":"Search","usage":82},{"feature":"Cart","usage":74},{"feature":"Wishlist","usage":61}],"encoding":{"label":"feature","value":"usage"},"options":{"unit":"%"},"card":{"number":"23","title":"Lollipop chart","subtitle":"Weekly usage by feature (%)","takeaway":"Search dominates","level":"basic"}}
```

## beeswarm · Beeswarm (`<BeeswarmChart>`, Advanced, Distribution)

- What: A distribution with every dot laid out without overlap
- Use when: Seeing each user's value, group by group
- Avoid when: Thousands of dots that overlap (use violin or ridgeline)
- encoding: value, group?, label?
- Chart options: radius, showMedian, canvasThreshold, layout: swarm|strip
- Default highlight: the largest value

```json
{"type":"beeswarm","data":[{"id":"Free-1","plan":"Free","minutes":14.8},{"id":"Free-2","plan":"Free","minutes":12.6},{"id":"Free-3","plan":"Free","minutes":15.1}],"encoding":{"value":"minutes","group":"plan","label":"id"},"options":{"unit":" min"},"card":{"number":"24","title":"Beeswarm","subtitle":"Daily usage time by plan (min)","takeaway":"The Pro plan also spreads the widest","level":"advanced"}}
```

## ridgeline · Ridgeline (`<RidgelineChart>`, Advanced, Distribution)

- What: Group distributions as overlapping, stacked curves
- Use when: Comparing distributions across 5 to 12 groups, such as delivery time by region
- Avoid when: 3 or fewer groups (a box plot is simpler)
- encoding: group, value
- Chart options: overlap, bandwidth, sort: none|median
- Default highlight: the largest value

```json
{"type":"ridgeline","data":[{"region":"Seoul","hours":16.6},{"region":"Seoul","hours":24.4},{"region":"Seoul","hours":20.3}],"encoding":{"group":"region","value":"hours"},"options":{"unit":"h"},"card":{"number":"25","title":"Ridgeline","subtitle":"Delivery time by region","takeaway":"Only Jeju has a long tail","level":"advanced"}}
```

## sankey · Sankey diagram (`<SankeyChart>`, Advanced, Flow)

- What: How much flows between stages
- Use when: User flow from traffic source to purchase or drop-off
- Avoid when: The flow loops back, or there are more than 30 nodes
- encoding: source?, target?, dimensions?[], value?
- Chart options: nodeWidth, nodePadding, dimensionLabels
- Default highlight: the largest value

```json
{"type":"sankey","data":[{"source":"Search","target":"Product page","value":4200},{"source":"Social","target":"Product page","value":2600},{"source":"Social","target":"Promo page","value":1400}],"encoding":{"source":"source","target":"target","value":"value"},"options":{"highlight":"Purchase"},"card":{"number":"26","title":"Sankey diagram","subtitle":"From visit to purchase (users)","takeaway":"Half leave at the product page","level":"advanced"}}
```

## chord · Chord diagram (`<ChordChart>`, Advanced, Flow)

- What: How much groups send to and receive from each other
- Use when: Two-way relationships, such as requests between teams
- Avoid when: More than 10 groups
- encoding: source, target, value
- Chart options: padAngle
- Default highlight: the largest value

```json
{"type":"chord","data":[{"from":"Design","to":"Engineering","value":42},{"from":"Engineering","to":"Design","value":28},{"from":"Product","to":"Design","value":36}],"encoding":{"source":"from","target":"to","value":"value"},"options":{"highlight":"Product"},"card":{"number":"27","title":"Chord diagram","subtitle":"Requests between teams","takeaway":"Product is the hub","level":"advanced"}}
```

## calendar · Calendar heatmap (`<CalendarHeatmap>`, Intermediate, Trend)

- What: Daily amounts on a weekly grid
- Use when: The rhythm of daily activity, such as commits or orders
- Avoid when: The period is shorter than a month
- encoding: date, value
- Chart options: weekStart, gap, canvasThreshold, dayFirst, colorReverse, colorCenter, colorSteps, colorScale: accent|heat
- Default highlight: the largest value

```json
{"type":"calendar","data":[{"date":"2025-01-01","commits":4},{"date":"2025-01-02","commits":4},{"date":"2025-01-03","commits":5}],"encoding":{"date":"date","value":"commits"},"card":{"number":"28","title":"Calendar heatmap","subtitle":"Daily commits in 2025","takeaway":"Weekends are quiet","level":"intermediate"}}
```

## bump · Bump chart (`<BumpChart>`, Intermediate, Trend)

- What: Rank changes over time
- Use when: What matters is the rank, as in App Store rankings
- Avoid when: The value gaps between ranks matter
- encoding: x, series, rank?, value?
- Chart options: -
- Default highlight: the item whose rank rose the most

```json
{"type":"bump","data":[{"month":"Jan","app":"Our app","rank":5},{"month":"Feb","app":"Our app","rank":4},{"month":"Mar","app":"Our app","rank":4}],"encoding":{"x":"month","series":"app","rank":"rank"},"card":{"number":"29","title":"Bump chart","subtitle":"Monthly App Store rank","takeaway":"From 5th to 1st","level":"intermediate"}}
```

## box · Box / violin plot (`<BoxPlot>`, Advanced, Distribution)

- What: Distribution summary by group (quartiles, median, outliers)
- Use when: Distribution and outliers together, such as response time by API
- Avoid when: The audience is not used to quartiles (a beeswarm is easier)
- encoding: group, value
- Chart options: variant: box|violin|both|raincloud, outliers, zero, whiskers, limit, limitLabel
- Default highlight: the largest value

```json
{"type":"box","data":[{"api":"/login","ms":210},{"api":"/login","ms":150},{"api":"/login","ms":104}],"encoding":{"group":"api","value":"ms"},"options":{"unit":"ms","variant":"box"},"card":{"number":"30","title":"Box / violin plot","subtitle":"Response time by API (ms)","takeaway":"The payment API is the slowest","level":"advanced"}}
```

## parallel · Parallel coordinates (`<ParallelCoordinates>`, Advanced, Relationship)

- What: Several numeric metrics, each on its own axis, compared as one line per row
- Use when: Comparing 4 to 8 metrics at once, such as product specs
- Avoid when: The audience sees it for the first time (it needs explaining)
- encoding: label?
- Chart options: dimensions, dimensionLabels, invert, canvasThreshold
- Default highlight: the first series or item

```json
{"type":"parallel","data":[{"model":"Air 13","price":159,"weight":1.24,"battery":18,"perf":72,"screen":13.6},{"model":"Pro 14","price":299,"weight":1.55,"battery":17,"perf":91,"screen":14.2},{"model":"Ultra 16","price":389,"weight":2.14,"battery":14,"perf":97,"screen":16.2}],"encoding":{"label":"model"},"options":{"dimensions":["price","weight","battery","perf","screen"],"dimensionLabels":{"price":"Price (10k KRW)","weight":"Weight (kg)","battery":"Battery (h)","perf":"Performance","screen":"Screen (in)"},"invert":["price","weight"],"highlight":"Air 13"},"card":{"number":"31","title":"Parallel coordinates","subtitle":"Laptop models compared","takeaway":"The Air 13 is light and cheap","level":"advanced"}}
```

## candlestick · Candlestick chart (`<CandlestickChart>`, Advanced, Trend)

- What: Open, high, low and close for each period in one candle
- Use when: Stocks, exchange rates or coins, where the swing within each period matters
- Avoid when: A trend with only one value (a line chart is cleaner)
- encoding: x, open, high, low, close, volume?
- Chart options: ma, upColor, downColor, maxCandles, brush, yDomain, annotations, dayFirst
- Default highlight: the largest value

```json
{"type":"candlestick","data":[{"date":"2025-09-01","open":60800,"high":60900,"low":59500,"close":59700,"volume":1079936},{"date":"2025-09-02","open":59700,"high":60300,"low":59600,"close":60300,"volume":1326769},{"date":"2025-09-03","open":60900,"high":61100,"low":59200,"close":59500,"volume":1430849}],"encoding":{"x":"date","open":"open","high":"high","low":"low","close":"close","volume":"volume"},"options":{"ma":[5,20],"brush":true},"card":{"number":"32","title":"Candlestick chart","subtitle":"Daily candles of a sample stock (KRW)","takeaway":"Higher highs since mid-October","level":"advanced","legend":"auto"}}
```

## segmented · Segmented bar (`<SegmentedBar>`, Basic, Proportion)

- What: One whole split into a bar by share, with a list
- Use when: Showing the mix in one line inside a card (2 to 6 items)
- Avoid when: Comparing similar values, or many items (a bar chart is more accurate)
- encoding: label, value
- Chart options: variant: tall|thin, sort, list
- Default highlight: the largest value

```json
{"type":"segmented","data":[{"method":"Card","amount":412},{"method":"Mobile pay","amount":278},{"method":"Bank transfer","amount":134}],"encoding":{"label":"method","value":"amount"},"options":{"highlight":"Mobile pay"},"card":{"number":"33","title":"Segmented bar","subtitle":"Payment volume by method (100M KRW)","takeaway":"Mobile pay is one in three","level":"basic"}}
```

## skyline · Skyline (`<SkylineChart>`, Advanced, Trend)

- What: Stacked volume per period as blocks, with a smaller outcome in the same unit standing in front
- Use when: 7 to 40 periods of stacked volume and a smaller outcome in the same unit (failures, retries), as the lead card of a dashboard
- Avoid when: Negative values, precise value comparison (bars are more accurate), or two values in different units (split the chart and link it with syncId)
- encoding: x, y[], series?, front?[]
- Chart options: view: high|low, depth, wall, texture: front|all|none, frontRate, dayFirst
- Default highlight: the largest value

```json
{"type":"skyline","data":[{"day":"2026-10-30","Input":509048,"Cached":387050,"Output":230518,"Reasoning":99954,"Failed":16653,"Retried":11318},{"day":"2026-10-31","Input":545022,"Cached":413595,"Output":248950,"Reasoning":108123,"Failed":90000,"Retried":126000},{"day":"2026-11-01","Input":566932,"Cached":440538,"Output":264628,"Reasoning":111944,"Failed":17316,"Retried":5841}],"encoding":{"x":"day","y":["Input","Cached","Output","Reasoning"],"front":["Failed","Retried"]},"options":{"format":"compact"},"card":{"number":"34","title":"Skyline","subtitle":"Daily tokens, last 7 days","takeaway":"Nov 5 was the busiest day","level":"advanced"}}
```

## histogram · Histogram (`<HistogramChart>`, Intermediate, Distribution)

- What: Distribution of raw samples with its tail and the share past a limit
- Use when: 30 or more raw samples, such as request latency, where the tail and the share past a limit matter
- Avoid when: Comparing categories (use bars), or fewer than 10 samples (a beeswarm fits better)
- encoding: value?, group?, x0?, x1?, count?
- Chart options: variant: bars|dots|step, marks, threshold, edges, binWidth, bins, log, kde
- Default highlight: the largest value

```json
{"type":"histogram","data":[{"ms":844},{"ms":132},{"ms":147}],"encoding":{"value":"ms"},"options":{"unit":"ms","marks":["p50","p95"],"threshold":{"value":400,"label":"SLO","side":"above"}},"card":{"number":"35","title":"Histogram","subtitle":"API request latency (ms)","takeaway":"1 in 16 requests misses the SLO","level":"intermediate","legend":[{"label":"Over the SLO","color":"accent"},{"label":"Within","color":"neutral"}]}}
```

## scatter · Scatter plot (`<ScatterChart>`, Basic, Relationship)

- What: How two numbers relate, one dot per item, colored by series
- Use when: How two numeric values relate, such as cost and latency per request, with up to 4 series
- Avoid when: x is time (a line works better), or there are more than 50,000 dots without bin "hex"
- encoding: x, y, series?, label?
- Chart options: xLabel, yLabel, zero, maxLabels, canvasThreshold, xFormat, yScale: linear|log, hidden, fit: linear, refLines, quadrants, jitter, hull, xDomain, yDomain, bin: hex, binSize, colorSteps
- Default highlight: none, or the first series when a series channel is set
- Small multiples: spec.facet { by, columns?, scale?: "shared" | "free" }

```json
{"type":"scatter","data":[{"id":"Request 1","model":"Large","cost":7,"ms":2400},{"id":"Request 2","model":"Medium","cost":6,"ms":1500},{"id":"Request 3","model":"Small","cost":3,"ms":660}],"encoding":{"x":"cost","y":"ms","series":"model","label":"id"},"options":{"highlight":"Large","xLabel":"Cost (¢)","yLabel":"Latency (ms)","unit":"ms","refLines":{"y":2000},"quadrants":["Slow and cheap","Slow and costly","Fast and cheap","Fast and costly"]},"card":{"number":"36","title":"Scatter plot","subtitle":"Cost and latency per request by model","takeaway":"Only the large model goes over 2 s","level":"basic","legend":"auto"}}
```

## tileMap · Tile grid map (`<TileMap>`, Intermediate, Map)

- What: One equal tile per region, placed roughly where it is and shaded by its value
- Use when: Comparing one value across the regions of a country, such as a rate per state, where small regions matter as much as large ones
- Avoid when: Exact borders, distances or areas matter, or the regions are not in a built-in grid and you have no layout for them
- encoding: region, value
- Chart options: map, legend, legendLabels, colorReverse, colorSteps, colorScale: accent|heat, labels: auto|ko|en
- Default highlight: the largest value

```json
{"type":"tileMap","data":[{"state":"AL","rate":71},{"state":"AK","rate":38},{"state":"AZ","rate":82}],"encoding":{"region":"state","value":"rate"},"options":{"unit":"%"},"card":{"number":"37","title":"Tile grid map","subtitle":"Addresses with next-day delivery, by state (%)","takeaway":"DC leads at 97%","level":"intermediate"}}
```

## choropleth · Choropleth map (`<Choropleth>`, Intermediate, Map)

- What: Regions on a real map, shaded by their value in steps
- Use when: Where is it high and where is it low: a rate or average per country, state or province, where the geographic pattern is the message
- Avoid when: The values are totals that grow with area or population (large regions look heavier), or every region must be equally visible (use tileMap)
- encoding: region, value
- Chart options: map, focus: europe|asia|africa|americas|oceania, featureId, featureName, legend, legendLabels, colorReverse, colorCenter, colorSteps, colorScale: accent|heat, ranking, labels: auto|ko|en
- Default highlight: the largest value

```json
{"type":"choropleth","data":[{"country":"United States","rate":3.8},{"country":"Canada","rate":4.8},{"country":"Mexico","rate":2.1}],"encoding":{"region":"country","value":"rate"},"options":{"map":"world","unit":"%"},"card":{"number":"38","title":"Choropleth map","subtitle":"Checkout conversion (%)","takeaway":"Canada converts best","level":"intermediate"}}
```

## barRace · Bar race (`<BarRace>`, Intermediate, Comparison)

- What: Horizontal bars ranked at each time step that move to their new length and place as the steps play
- Use when: Telling how a ranking changed over time in a talk or a video, such as sales by brand per year
- Avoid when: Readers need to compare exact values or ranks across time (a bump chart or a line chart does that better), or there is only one time step
- encoding: label, value, frame
- Chart options: top, stepMs, autoplay, startFrame, aggregate: sum|mean|last|count
- Default highlight: the largest value

```json
{"type":"barRace","data":[{"brand":"Northwind","year":2015,"sales":420},{"brand":"Aurora","year":2015,"sales":380},{"brand":"Kestrel","year":2015,"sales":350}],"encoding":{"label":"brand","value":"sales","frame":"year"},"options":{"top":8},"card":{"number":"39","title":"Bar race","subtitle":"Yearly sales by brand (thousand units)","takeaway":"Lumen climbs to 1st","level":"intermediate"}}
```

## network · Network (`<NetworkChart>`, Advanced, Relationship)

- What: Who is connected to whom, and who sits at the center
- Use when: The structure of links matters more than their amount, such as calls between services, collaboration between teams or links between documents
- Avoid when: The amount moving between stages is the point (sankey, chord), the links form a tree (sunburst), or there are more than about 300 nodes
- encoding: source, target, value?
- Chart options: layout: arc, sort: auto|data|group|degree, groups, nodeSize: value|degree
- Default highlight: the largest value

```json
{"type":"network","data":[{"from":"Web","to":"Gateway","calls":42},{"from":"Mobile app","to":"Gateway","calls":36},{"from":"Gateway","to":"Auth","calls":30}],"encoding":{"source":"from","target":"to","value":"calls"},"options":{"highlight":"Payments","unit":"K"},"card":{"number":"40","title":"Network","subtitle":"Calls per minute between services","takeaway":"Payments talks to 7 services","level":"advanced","legend":"auto"}}
```

## timeline · Timeline (`<Timeline>`, Intermediate, Trend)

- What: When things started and ended, and what overlapped: one bar per item on a time axis
- Use when: Items with a start and an end, such as a project schedule, deployment and job runs, an agent run log or an incident timeline
- Avoid when: Each item has one value and no start or end (use bar), or the dependencies between tasks are the story
- encoding: label, start, end, group?, status?
- Chart options: xType: number|date, dayFirst, sort: none|start|duration, referenceLines, now, statusStrip, brush, hidden
- Default highlight: the largest value

```json
{"type":"timeline","data":[{"step":"Plan","start":0,"end":3,"state":"Working","startAt":"2026-11-10T09:00","endAt":"2026-11-10T09:03"},{"step":"Search code","start":3,"end":8,"state":"Working","startAt":"2026-11-10T09:03","endAt":"2026-11-10T09:08"},{"step":"Edit files","start":8,"end":15,"state":"Working","startAt":"2026-11-10T09:08","endAt":"2026-11-10T09:15"}],"encoding":{"label":"step","start":"start","end":"end","status":"state"},"options":{"unit":" min","statusStrip":true},"card":{"number":"41","title":"Timeline","subtitle":"One agent run from plan to merge, in minutes","takeaway":"18 of 43 minutes went to waiting for CI","level":"intermediate","legend":"auto"}}
```

## tree · Tree (`<Tree>`, Intermediate, Hierarchy)

- What: The parent and child links of a hierarchy, drawn as dots joined by curves
- Use when: The structure itself is the point: an org chart, a folder or dependency tree, what an outage reaches, a decision tree
- Avoid when: Each part's share of the total matters more than the links (treemap or sunburst), or the leaves are thousands of items to compare by size
- encoding: label, value?, group?, id?, parent?
- Chart options: layout: horizontal|radial, path, sort, rootLabel, collapsed
- Default highlight: none (options.highlight names nodes or paths)

```json
{"type":"tree","data":[{"service":"Orders","screen":"Checkout","users":42},{"service":"Orders","screen":"Cart checkout","users":31},{"service":"Orders","screen":"One-tap pay","users":18}],"encoding":{"group":"service","label":"screen"},"options":{"rootLabel":"Payments API","highlight":["Checkout","Cart checkout","One-tap pay","Order history","Start subscription","Renewal","Cancel and refund","Payment methods","Receipts"]},"card":{"number":"42","title":"Tree","subtitle":"Screens that call the payments API, by service","takeaway":"A payments outage stops 9 of 23 screens","level":"intermediate"}}
```

## symbolMap · Symbol map (`<SymbolMap>`, Intermediate, Map)

- What: One circle per place on a pale map, its area proportional to the value
- Use when: Amounts that sit at a point, such as users per city, revenue per store or traffic per data centre, where absolute sizes should compare directly
- Avoid when: The value is a rate across a whole region (use choropleth), or the places are so many and so close that circles cover each other (aggregate first, or draw thin spikes with shape "spike")
- encoding: lon?, lat?, size?, label?, region?, group?
- Chart options: map, focus: europe|asia|africa|americas|oceania, featureId, featureName, shape: circle|spike, sizeRange, center: auto|atlantic|pacific, legend
- Default highlight: the largest value

```json
{"type":"symbolMap","data":[{"city":"Tokyo","continent":"Asia","lon":139.69,"lat":35.69,"users":1180000},{"city":"São Paulo","continent":"Americas","lon":-46.63,"lat":-23.55,"users":820000},{"city":"Jakarta","continent":"Asia","lon":106.85,"lat":-6.21,"users":710000}],"encoding":{"size":"users","label":"city"},"options":{"format":"compact"},"card":{"number":"43","title":"Symbol map","subtitle":"Monthly active users by city","takeaway":"Tokyo leads with 15% of users","level":"intermediate"}}
```

## flowMap · Flow map (`<FlowMap>`, Advanced, Map)

- What: Curved links between places on a map, their width proportional to the amount
- Use when: From where to where and how much: shipments, migration, transfers or traffic between regions, where direction and distance matter
- Avoid when: Only the amounts matter and places have no meaningful position (use sankey or chord), or there are hundreds of crossing flows
- encoding: source, target, value?
- Chart options: places, map, focus: europe|asia|africa|americas|oceania, featureId, featureName, ranking, center: auto|atlantic|pacific
- Default highlight: the largest value

```json
{"type":"flowMap","data":[{"from":"Shanghai","to":"Los Angeles","teu":412000},{"from":"Shanghai","to":"Rotterdam","teu":268000},{"from":"Singapore","to":"Rotterdam","teu":231000}],"encoding":{"source":"from","target":"to","value":"teu"},"options":{"places":{"Shanghai":[121.47,31.23],"Singapore":[103.82,1.35],"Rotterdam":[4.48,51.92],"Los Angeles":[-118.24,34.05],"Busan":[129.08,35.18],"Dubai":[55.27,25.2],"New York":[-74.01,40.71],"Santos":[-46.33,-23.96],"Hamburg":[9.99,53.55]},"format":"compact"},"card":{"number":"44","title":"Flow map","subtitle":"Container shipments between ports (TEU)","takeaway":"Shanghai to LA is the top lane","level":"advanced"}}
```

## sparkTable · KPI table (`<SparkTable>`, Basic, KPI)

- What: One row per metric: its trend, latest value, change and target side by side
- Use when: The latest value and trend of several metrics in different units, in one table
- Avoid when: Readers need the exact changes of one metric over time (a line chart does that)
- encoding: label, x, value, target?
- Chart options: metrics, better: up|down, change: period|previous|none, changeLabel, sort: none|value|change, valueBar, rowHeight, header, aggregate: sum|mean|last|count, dayFirst
- Default highlight: none (options.highlight names rows)

```json
{"type":"sparkTable","data":[{"metric":"Revenue","week":"2026-07-06","value":171200,"target":190000},{"metric":"Revenue","week":"2026-07-13","value":174900,"target":190000},{"metric":"Revenue","week":"2026-07-20","value":173400,"target":190000}],"encoding":{"label":"metric","x":"week","value":"value","target":"target"},"options":{"metrics":{"Revenue":{"format":"currency"},"Churn rate":{"unit":"%","better":"down"},"p95 response time":{"unit":"ms","better":"down"}}},"card":{"number":"45","title":"KPI table","subtitle":"Last 12 weeks, dashed line is the target","takeaway":"Only p95 response time got worse","level":"basic"}}
```

## cohort · Cohort chart (`<CohortChart>`, Intermediate, Trend)

- What: Retention by signup cohort: one row per cohort, one column per period since it started
- Use when: Following groups that started together, such as users by signup month, to see how many are still active 1, 2, 3 ... periods later
- Avoid when: Comparing the exact shape of two cohorts' curves (use a line chart)
- encoding: cohort, period, value, size?
- Chart options: valueType: auto|count|percent|ratio, show: rate|count, average, colorSteps, colorScale: accent|heat, showValues, legend, legendLabels
- Default highlight: none (options.highlight names a cohort)

```json
{"type":"cohort","data":[{"cohort":"2026-01","month":0,"active":1240,"size":1240},{"cohort":"2026-01","month":1,"active":707,"size":1240},{"cohort":"2026-01","month":2,"active":558,"size":1240}],"encoding":{"cohort":"cohort","period":"month","value":"active","size":"size"},"card":{"number":"46","title":"Cohort chart","subtitle":"Share of each monthly signup cohort still active, by months since signup","takeaway":"A third are still active six months in","level":"intermediate"}}
```

## horizon · Horizon chart (`<HorizonChart>`, Advanced, Trend)

- What: Many time series in thin rows, each value folded into a few colored bands
- Use when: 13 to 60 time series in the same unit on one card
- Avoid when: 12 or fewer series (a line chart or small multiples read faster), or first-time readers have no time to read the legend
- encoding: x, y[], series?
- Chart options: bands, rowHeight, baseline, downColor, scale: shared|free, showValues, legend, xType: number|date|band, dayFirst, aggregate: sum|mean|last|count
- Default highlight: none (options.highlight names a series)

```json
{"type":"horizon","data":[{"week":"2026-05-04","service":"checkout","change":8},{"week":"2026-05-04","service":"search","change":10.9},{"week":"2026-05-04","service":"cart","change":5.5}],"encoding":{"x":"week","y":"change","series":"service"},"options":{"unit":"%"},"card":{"number":"47","title":"Horizon chart","subtitle":"Year-over-year change in weekly requests by service (%)","takeaway":"Checkout grew while coupons fell below 0","level":"advanced"}}
```

## Common options

- `height` (number): Height in px. Without it, each chart picks a default that fits its width
- `width` (number): Fixed width in px. Without it, the chart fits its parent
- `highlight` (highlight): Item to highlight. An index, a name, an array, or "max" | "min" | "first" | "last" | "none"
- `format` (format): Value format. "number" | "integer" | "percent" (values are already percents: 42 → "42%") | "ratio" (0.42 → "42%") | "compact" | "currency" (KRW for Korean locales, otherwise USD; for another currency pass Intl options with currency) | "decimal" or Intl.NumberFormat options
- `unit` (string): Unit appended to values. For example "%" or "ms"
- `locale` (string, default "en-US"): Locale for numbers, dates and the text a chart writes itself (tooltips, screen reader sentences). "ko" or "ko-*" switches to Korean. Falls back to the ThemeProvider locale
- `animate` (boolean, default true): Entry and update animation
- `duration` (number): Length of each item's motion (ms). Without duration and stagger, the whole entrance is over within 1 second
- `easing` (spring | easeOut | easeInOut | linear, default "spring"): Motion curve
- `stagger` (number): Delay between items as they enter (ms)
- `reducedMotion` (any, default "auto"): "auto" follows the OS setting. true always turns motion off
- `animateOnView` (boolean, default false): Wait until the chart scrolls into view to play its entrance. It is blank until then, also in a picture of the whole page
- `showLabels` (boolean, default true): Labels drawn on the chart (values and names)
- `tooltip` (tooltip, default true): Show tooltips. { template: "{label} · {value} · owner {owner}" } writes them: {label}, {value}, {series} or any other column of the row. \n starts a new line, and a line with an empty value is left out
- `syncId` (string): Charts with the same syncId show the hovered x together (line, area, bar, candlestick, skyline). <ChartGrid sync> sets one for every chart inside it
- `ariaLabel` (string): Name for screen readers
- `description` (string): Description for screen readers. Built from the data when omitted
