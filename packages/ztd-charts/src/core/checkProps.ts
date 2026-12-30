import { columnsOf } from "../components/download";
import { missingField } from "../data/accessor";
import { CHARTS, getChartDef } from "../spec/registry";
import { validateSpec } from "../spec/validate";
import { closest } from "./closest";

/** Props every chart takes that have no counterpart in a JSON spec, so the option registry does not list them: functions, styling, replay */
export const COMPONENT_PROPS = ["data", "onHover", "onClick", "theme", "className", "style", "replayKey"];

/** The same for single charts. A test compares both lists with the prop types, so a new prop goes into the registry or in here */
export const OWN_PROPS: Record<string, readonly string[]> = {
  donut: ["colorMode", "startAngle", "labelMode"],
  treemap: ["children"],
  sunburst: ["children"],
  tree: ["children"],
  waterfall: ["increaseLabel", "decreaseLabel"],
  bubble: ["xDomain", "yDomain", "showXAxis", "showYAxis"],
  line: ["xDomain", "showXAxis", "showYAxis", "xTicks", "onBrush"],
  area: ["xDomain", "showXAxis", "showYAxis", "xTicks", "onBrush", "colorMode", "referenceLines", "yLabel"],
  bar: ["yDomain", "showXAxis", "showYAxis"],
  gauge: ["value", "target"],
  parallel: ["formats"],
  candlestick: ["onBrush"],
  timeline: ["onBrush"],
  scatter: ["showXAxis", "showYAxis", "binDomain", "binLegend"],
};

/** The option checks that hold whatever the rows are. The rest compare an option with the data, which is not read for them here */
const CODES = ["unknown_option", "bad_option_type", "bad_option_items", "bad_option_color", "bad_enum", "bad_format", "bad_annotation", "bad_reference_line", "bad_locale", "bad_sweep", "out_of_range", "annotations_ignored"];

/** Props objects already checked: a chart that draws itself again (every animation frame, every pointer move) passes the same one */
const seen = new WeakSet<object>();
/** Option names and values already checked, so new props with the same options are not checked again */
const checked = new Set<string>();
const warned = new Set<string>();

const warn = (text: string) => {
  if (warned.has(text)) return;
  warned.add(text);
  console.warn(`ztd-charts: ${text}`);
};

const fieldsOf = (def: { encoding: { name: string; prop?: string }[] }) => def.encoding.map((c) => c.prop ?? c.name);

/**
 * Development builds only. A mistake in the props draws an empty or a wrong chart and no error where nothing checks types (JavaScript, any), so the console names each one once:
 * data that is not an array, a field that is not in the data, an option the chart does not have, a value it cannot use
 */
export function checkProps(type: string, props: object): void {
  if (seen.has(props)) return;
  seen.add(props);
  const def = getChartDef(type);
  // LiveLineChart is not in the registry
  const fields = def ? fieldsOf(def) : ["x", "y"];
  checkData(def?.component ?? "LiveLineChart", props as Record<string, unknown>, fields);
  if (!def) return;

  const names = [...fields, ...COMPONENT_PROPS, ...(OWN_PROPS[type] ?? [])];
  const options: Record<string, unknown> = {};
  let key = type;
  for (const [k, v] of Object.entries(props)) {
    // Functions and React nodes have no counterpart in a spec, and data-* and aria-* are not options
    if (v === undefined || v === null || typeof v === "function" || (typeof v === "object" && "$$typeof" in v) || k.includes("-") || names.includes(k)) continue;
    options[k] = v;
    key += `|${k}=${typeof v === "string" || typeof v === "boolean" ? v : Array.isArray(v) ? "[]" : typeof v}`;
  }
  if (checked.has(key)) return;
  checked.add(key);
  const { errors, warnings } = validateSpec({ type: def.type, data: [], options });
  for (const w of [...errors, ...warnings]) {
    if (!CODES.includes(w.code)) continue;
    let hint = "";
    const name = w.path.slice("options.".length);
    if (w.code === "unknown_option" && w.message.endsWith(`"${name}"`)) {
      // The validator found no option with a near name. Here the fields are props too ("serie" for series), and another chart's field is a common mix-up (value on a bar chart)
      const near = closest(name, names);
      if (near) hint = `. Did you mean "${near}"?`;
      else if (CHARTS.some((d) => fieldsOf(d).includes(name))) hint = `. It reads its fields from ${fields.join(", ")}`;
    }
    warn(`${w.message.replace(/^options\./, `${def.component}: `)}${hint}`);
  }
}

/** Reads the first 200 rows, as validateSpec does: a field counts as present when one of them has it. Nested data (rows with children) keeps its values in the children, so its fields are not checked */
function checkData(component: string, props: Record<string, unknown>, fields: string[]): void {
  const { data } = props;
  if (!Array.isArray(data)) {
    if (!data) return;
    // Most often a whole response with the rows in one of its fields
    const inside = typeof data === "object" ? Object.entries(data).find(([, v]) => Array.isArray(v))?.[0] : undefined;
    return warn(`${component}: data must be an array of rows, not ${typeof data === "object" ? "an object" : `a ${typeof data}`}${inside ? `. Its "${inside}" is an array: pass that` : ""}`);
  }
  const first = data.find((d) => !!d && typeof d === "object");
  if (!first || Array.isArray(first[typeof props.children === "string" ? props.children : "children"])) return;
  const keys = columnsOf(data);
  for (const name of fields)
    for (const f of [props[name]].flat()) {
      if (typeof f !== "string" || !missingField(f, f, data)) continue;
      const near = closest(f, keys);
      warn(`the ${name} field "${f}" is not in the data.${near ? ` Did you mean "${near}"?` : ""} Fields: ${keys.join(", ")}`);
    }
}
