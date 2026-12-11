import type { ChartTheme, Surface } from "../theme/tokens";

/** Opacity at the faded end of a gradient mark. Text on a mark keeps 4.5:1 there */
export const GRADIENT_FLOOR = 0.6;
/** Opacity at the faded end of a grain mark (its grain lightens it further, so the fade is gentler) */
export const GRAIN_FLOOR = 0.7;
/** Opacity at the faded end of a dither mark, under its dot screen */
const DITHER_FLOOR = 0.5;

/** The theme's surface, or null when it is flat (absent means flat) or the theme has no renderer for it (a bare name, see withSurface) */
export function surfaceOf(theme: ChartTheme): Exclude<Surface, "flat"> | null {
  const s = theme.surface;
  return theme.drawSurface && (s === "gradient" || s === "grain" || s === "dither") ? s : null;
}

/** Class for a filled data mark that carries no ztd-mark class (area fills, radar polygons, the gauge arc, beeswarm dots, candlestick bodies, sparkTable bars). Only when a surface is on */
export function fillClass(theme: ChartTheme): string | undefined {
  return surfaceOf(theme) ? "ztd-sfm" : undefined;
}

/** Class of a bar mark: ztd-mark, plus ztd-rev when its value end is below (or left of) its baseline and a surface is on, so its fade runs the other way */
export function markClass(theme: ChartTheme, reversed: boolean): string {
  return reversed && surfaceOf(theme) ? "ztd-mark ztd-rev" : "ztd-mark";
}

/** The surface's class on the chart svg, which is also the id of its mask or filter: ztd-sf-<surface>, with -x where the fade runs along x */
export function surfaceKey(surface: Exclude<Surface, "flat">, axis?: "x" | "y"): string {
  return `ztd-sf-${surface}${axis === "x" ? "-x" : ""}`;
}

/** A fade mask: opaque at the value end, `floor` at the base. The mask covers twice the mark's box (strokes reach past it), so the mark's own ends sit at 25% and 75% of the gradient */
const fade = (id: string, floor: number, x1: number, y1: number, x2: number, y2: number) =>
  `<linearGradient id="${id}g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset=".25" stop-color="#fff"/><stop offset=".75" stop-color="#fff" stop-opacity="${floor}"/></linearGradient><mask id="${id}" style="mask-type:alpha" x="-.5" y="-.5" width="2" height="2" maskContentUnits="objectBoundingBox"><rect x="-.5" y="-.5" width="2" height="2" fill="url(#${id}g)"/></mask>`;

/** One noise field (continuous across marks): where it is high the card shows through (up to 35%), where it is low a dark speck sits on the colour (up to 12%) */
const grain = (id: string, box: string) =>
  `<filter id="${id}" ${box} color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="2" seed="3" result="n"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2.1 0 0 0 -1.155" result="h"/><feComposite in="SourceGraphic" in2="h" operator="out" result="m"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -.72 0 0 0 .324"/><feComposite in2="m" operator="in"/><feMerge><feMergeNode in="m"/><feMergeNode/></feMerge></filter>`;

/**
 * A dither mark's fade as a filter: opaque at the value end, DITHER_FLOOR at the base, in 16 steps across the mark's box. A base layer covers the region at the floor, and layer j (15 down to 1)
 * runs from the value end to j/16 of the box at opacity 1/j, which lifts each step's stacked opacity to its target. Overlapping layers leave no seams at step edges (bands side by side did in Chrome).
 * The region reaches 1/8 past the box so strokes are not cut; every flood names x, y, width and height, because resvg sizes one that leaves any out to the box rather than the region.
 * Only alpha counts (operator "in"), so the floods keep their default colour
 */
const ditherFade = (id: string, x: boolean, rev: boolean) => {
  const flood = (opacity: number, at: number, size: number, n: number) =>
    `<feFlood flood-opacity="${opacity}" ${x ? `x="${at}" y="-0.125" width="${size}" height="1.25"` : `x="-0.125" y="${at}" width="1.25" height="${size}"`} result="l${n}"/>`;
  let layers = flood(DITHER_FLOOR, -0.125, 1.25, 0);
  let merge = '<feMergeNode in="l0"/>';
  for (let j = 15; j; j--) {
    layers += flood(+(1 / j).toFixed(4), x === rev ? -0.125 : 1 - j / 16, (j + 2) / 16, j);
    merge += `<feMergeNode in="l${j}"/>`;
  }
  return `<filter id="${id}" x="-.125" y="-.125" width="1.25" height="1.25" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">${layers}<feMerge result="r">${merge}</feMerge><feComposite in="SourceGraphic" in2="r" operator="in"/></filter>`;
};

/**
 * The <defs> and <style> a chart svg carries for a surface. The rules are scoped by the svg's class (surfaceKey), so charts with different surfaces share a page,
 * and touch only filled shapes of data marks (ztd-mark, ztd-sfm), never text, axes, gridlines or series lines (every point of a line is a value). `line` elements are left out: a straight line has an empty bounding box, which would hide it.
 * axis "x" fades horizontal bars along their length; ztd-rev marks fade the other way. Strengths are fixed, so identical blocks may repeat on a page.
 * The markup is fixed text, so it is set as is
 */
const built = new Map<string, { defs: string; css: string }>();

/** A surface's defs and css text, built once per key: a chart re-renders on every hover and animation frame, and the text depends on nothing else */
function markup(surface: Exclude<Surface, "flat">, axis?: "x" | "y"): { defs: string; css: string } {
  const id = surfaceKey(surface, axis);
  const hit = built.get(id);
  if (hit) return hit;
  const scope = `.${id}`;
  // Dither leaves circles and ellipses solid (a 2 px screen breaks small dots apart), so its ztd-sfm rule names the shapes too
  const dither = surface === "dither";
  const shapes = dither ? ["path", "rect", "polygon"] : ["path", "rect", "circle", "ellipse", "polygon"];
  const sfm = dither ? shapes.map((s) => `${scope} ${s}.ztd-sfm`) : [`${scope} .ztd-sfm`];
  const marks = [...shapes.flatMap((s) => [`${scope} .ztd-mark ${s}`, `${scope} ${s}.ztd-mark`]), ...sfm].join(",");
  const rev = shapes.flatMap((s) => [`${scope} .ztd-rev ${s}`, `${scope} ${s}.ztd-rev`]).join(",");
  // Value end: top (y) or right (x); reversed marks keep it at the bottom or left
  const x = axis === "x";
  const masks = (floor: number) => fade(id, floor, x ? 1 : 0, 0, 0, x ? 0 : 1) + fade(`${id}-r`, floor, 0, x ? 0 : 1, x ? 1 : 0, 0);
  let defs: string;
  let css: string;
  if (surface === "gradient") {
    // mask-type alpha: Chromium would otherwise count the stop opacity twice through luminance
    defs = masks(GRADIENT_FLOOR);
    css = `${marks}{mask:url(#${id})}${rev}{mask:url(#${id}-r)}`;
  } else if (surface === "grain") {
    // Region x -.1 to 1.2 so strokes past the box are not cut
    defs = masks(GRAIN_FLOOR) + grain(`${id}n`, 'x="-.1" y="-.1" width="1.2" height="1.2"');
    css = `${marks}{filter:url(#${id}n);mask:url(#${id})}${rev}{mask:url(#${id}-r)}`;
  } else {
    // The screen: the cells of a 4 x 4 Bayer matrix (0 8 2 10 / 12 4 14 6 / 3 11 1 9 / 15 7 13 5) ranked below 12, 2 px each, which leaves rows 1 and 3 and columns 2 and 4 whole.
    // The mask's content lies in user space, so the dots of neighbouring marks line up. Its region stays around each mark, as the hatch mask's does
    // (a region the size of the page drew the same pixels but made frames 1.5 to 2 times slower in Chromium)
    defs = `<pattern id="${id}p" width="8" height="8" patternUnits="userSpaceOnUse"><path fill="#fff" d="M0 0h8v2H0zM0 4h8v2H0zM2 0h2v8H2zM6 0h2v8H6z"/></pattern><mask id="${id}s" x="-.5" y="-.5" width="2" height="2" style="mask-type:alpha"><rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#${id}p)"/></mask>${ditherFade(id, x, false)}${ditherFade(`${id}-r`, x, true)}`;
    css = `${marks}{mask:url(#${id}s);filter:url(#${id})}${rev}{filter:url(#${id}-r)}`;
  }
  // Transparent hit areas inside a mark need no surface (a filter on them only costs time)
  css += `${scope} .ztd-mark [fill=transparent]{mask:none;filter:none}`;
  const made = { defs, css };
  built.set(id, made);
  return made;
}

export function SurfaceBlock({ surface, axis }: { surface: Exclude<Surface, "flat">; axis?: "x" | "y" }) {
  const { defs, css } = markup(surface, axis);
  return (
    <>
      <defs dangerouslySetInnerHTML={{ __html: defs }} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
    </>
  );
}
