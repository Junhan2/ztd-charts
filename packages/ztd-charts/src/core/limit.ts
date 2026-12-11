import { AXIS_FONT } from "./axis";
import type { ChartLang } from "./i18n";
import { labelBox, overlaps, truncateBeside, type Box } from "./text";

const en = {
  limit: "Limit",
  over: (d: string) => `+${d} over`,
  left: (d: string) => `${d} left`,
  past: (limit: string, n: number, all: number) => `${limit}: ${n} of ${all} past it.`,
};
const MSG: Record<ChartLang, typeof en> = {
  en,
  ko: {
    limit: "한계",
    over: (d) => `${d} 초과`,
    left: (d) => `${d} 남음`,
    past: (limit, n, all) => `${limit}: ${all}개 중 ${n}개가 넘어요.`,
  },
};

/** A limit line's label: its text and where it is anchored */
export type LimitSpot = { text: string; x: number; y: number; anchor: "start" | "middle" | "end" };

/**
 * A limit line's texts. name: the word before its value (the tooltip row's label); shown: the line's label ("Limit 250ms"), the name shortened to fit maxW but
 * never the value; gap: a value's distance from the limit ("+12ms over", "40ms left"); past: the description's sentence on how many of all are past it.
 * Without a limit, shown and gap are ""
 */
export function limitTexts(lang: ChartLang, lim: number | null, name: string | undefined, fv: (v: number) => string, maxW: number) {
  const msg = MSG[lang];
  const word = name ?? msg.limit;
  return {
    name: word,
    shown: lim === null ? "" : [truncateBeside(word, fv(lim), maxW, AXIS_FONT, 600), fv(lim)].filter(Boolean).join(" "),
    gap: (x: number) => (lim === null ? "" : x > lim ? msg.over(fv(x - lim)) : msg.left(fv(lim - x))),
    past: (n: number, all: number) => msg.past(`${word} ${fv(lim ?? NaN)}`, n, all),
  };
}

/**
 * Where a limit line's label sits inside the plot, just above the line at row y: at the plot's right end x1, else at its left end x0, the first spot in the chart
 * that touches none of taken (the chart's marks and labels). When the whole label fits at neither, its value alone is tried at both ends. null when every spot is taken
 */
export function limitSpot(label: string, value: string, y: number, x0: number, x1: number, taken: readonly Box[]): LimitSpot | null {
  const free = (text: string, x: number, anchor: "start" | "end") => {
    const at = { text, x, y: Math.round(y) - 8, anchor };
    const box = labelBox(text, x, at.y, AXIS_FONT, anchor, 600);
    return box.y >= 0 && !taken.some((t) => overlaps(t, box, 1)) ? at : null;
  };
  const ends = (text: string) => free(text, x1, "end") ?? free(text, x0, "start");
  return ends(label) ?? ends(value);
}

/** The box that distances from the limit keep off: the label's own with a margin, starting 8px early so a distance does not end right where the label starts */
export function limitGuard(t: LimitSpot): Box {
  const lb = labelBox(t.text, t.x, t.y, AXIS_FONT, t.anchor, 600);
  return { x: lb.x - 8, y: lb.y - 3, w: lb.w + 11, h: lb.h + 6 };
}

/** The limit line's stroke: dashed ink, faded */
export const limitLine = (ink: string) => ({ stroke: ink, strokeOpacity: 0.6, strokeWidth: 1.5, strokeDasharray: "4 2" });
