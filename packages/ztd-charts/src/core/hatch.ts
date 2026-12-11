// The names and numbers of the hatch option, without React: the spec validator reads them too. The marks are in hatchMark.tsx
import type { ChartLang } from "./i18n";

/**
 * Strength of a hatch stripe: the colour of text on the mark (hatchInk in palette.ts), at this opacity, over the mark's own colour. That colour reads against the mark, so the stripes show on every fill, the pale neutral included.
 * The stripes are thin and far apart (hatchMark.tsx), so a firm strength keeps them crisp while four fifths of the mark stay in its own colour
 */
export const HATCH_OPACITY = 0.5;

/** The sentence a chart's description ends with when it hatches something (or, with hollow, draws it hollow), so the distinction is not only visual */
export const hatchedText = (lang: ChartLang, names: readonly string[], hollow?: boolean) => (lang === "ko" ? ` ${hollow ? "빈 막대" : "빗금 표시"}: ${names.join(", ")}.` : ` ${hollow ? "Hollow" : "Hatched"}: ${names.join(", ")}.`);

/** The card legend line "auto" writes for what it hatched when no hatchLabel is given: a forecast range as a forecast, names that say so as estimates */
export const autoKeyText = (lang: ChartLang, forecast: boolean) => (lang === "ko" ? (forecast ? "예측" : "예상치") : forecast ? "Forecast" : "Estimate");

/** In a hatch option, the last category: for data whose newest period is still open, and for specs that load their data */
export const HATCH_LAST = "last";

/** In a hatch option, the forecast range: the categories (or the stretch of an area) from the forecast annotation on */
export const HATCH_FORECAST = "forecast";

/**
 * In a hatch option, the chart's own choice of what is not final yet: the forecast range when the chart has a forecast annotation,
 * otherwise the names that say so themselves (saysNotFinal): categories first, series only when no category does. Names written next to it are read as usual
 */
export const HATCH_AUTO = "auto";

// A period that carries an estimate mark: a year ("2025E", "FY26F", "Q4 2025 (E)", "4Q25P") or a quarter or half on its own ("Q4E"). A bare number with a letter ("12F") is not one
const MARKED_PERIOD = /(?:(?:^|[\s'’/-]|FY|CY|[QH])(?:19|20)\d\d|(?:FY|CY|[1-4]Q|[12]H|['’])\s?\d\d|(?:^|\s)(?:Q[1-4]|H[12]|[1-4]Q|[12]H))\s?\(?[EFP]\)?$/i;
// A word for it at the end of the name: "Q4 (est.)", "Revenue forecast", "Projected", "예상". Plan, target and budget are left out, because they are ordinary names too
const NOT_FINAL_WORD = /(?:\((?:e|est|fcst|proj\.?|prelim\.?)\)|(?:^|[\s(])(?:est\.|estimate[ds]?|forecast(?:s|ed)?|projected|projections?|preliminary|provisional|(?:예상|전망|추정|예측|잠정)치?)\)?)$/i;

/** A name that says its value is not final yet: an estimate, a forecast, a provisional figure */
export const saysNotFinal = (name: string) => MARKED_PERIOD.test(name) || NOT_FINAL_WORD.test(name);

// Plan, target or budget as the whole name ("Plan", "목표"), or after a period: a year, a quarter or a half ("2026 plan", "FY26 budget", "Q4 target", "4분기 목표", "2026년 계획", "하반기 목표").
// Not after other words ("Pro plan", "Revenue target"), because those are ordinary names
const PLANNED = /^(?:(?:(?:FY|CY)\s?'?\d\d(?:\d\d)?|(?:19|20)\d\d|'\d\d|[QH][1-4]|[1-4][QH](?:\d\d)?|(?:19|20)?\d\d년|[1-4]분기|[상하]반기)[\s/-]?){0,2}\(?(?:plans?|targets?|budgets?|(?:계획|목표|예산)치?)\)?$/i;

/** A name that says its value is a plan, a target or a budget, the ones a hollow of "auto" draws */
export const saysPlanned = (name: string) => PLANNED.test(name);

// The word a plan's name ends with: a target and a budget by their own word (the plan is the rest)
const PLAN_WORDS: [RegExp, string, string][] = [
  [/(?:targets?|목표치?)\)?$/i, "Target", "목표"],
  [/(?:budgets?|예산치?)\)?$/i, "Budget", "예산"],
];

/** The card legend line a hollow of "auto" writes for the categories it picked when no hollowLabel is given: the word their names end with, in the chart's language, and a plan when they mix */
export const planKeyText = (lang: ChartLang, names: readonly string[]) => {
  const w = PLAN_WORDS.find(([re]) => names.every((n) => re.test(n)));
  return w ? w[lang === "ko" ? 2 : 1] : lang === "ko" ? "계획" : "Plan";
};

/**
 * Reads a hatch option (names) against a chart's category and series names. A category name hatches that category ("last" the last one, and
 * "forecast" those from forecastFrom on, the index where the forecast annotation starts), a series name that series,
 * and with both kinds named only where they meet (one segment). "auto" is that forecast range when there is one (forecastFrom at 0 or above),
 * otherwise the names that say they are not final. Returns the test for a mark and the names of what is hatched, or null when nothing matched.
 * With plan, the hollow option's reading (it passes no forecastFrom): "last" is only a name, and "auto" goes by the names plan picks (saysPlanned)
 */
export function hatchPick(names: readonly string[] | undefined, cats: readonly string[], series: readonly string[], forecastFrom = -1, plan?: (name: string) => boolean): { has: (cat: number, s: number) => boolean; names: string[] } | null {
  if (!names?.length) return null;
  const auto = names.includes(HATCH_AUTO);
  const last = !plan && names.includes(HATCH_LAST) ? cats.length - 1 : -1;
  const fore = forecastFrom >= 0 && (auto || names.includes(HATCH_FORECAST));
  const from = fore ? forecastFrom : Infinity;
  // "auto" without a forecast range goes by what the names say
  const said = auto && !fore;
  const says = plan ?? saysNotFinal;
  const pick = (list: readonly string[], also: (x: string, i: number) => boolean) => new Set(list.flatMap((x, i) => (names.includes(x) || also(x, i) ? [i] : [])));
  const c = pick(cats, (x, i) => i === last || i >= from || (said && says(x)));
  const s = pick(series, (x) => said && !c.size && says(x));
  if (!c.size && !s.size) return null;
  return { has: (ci, si) => (!c.size || c.has(ci)) && (!s.size || s.has(si)), names: [...[...c].map((i) => cats[i]), ...[...s].map((i) => series[i])] };
}
