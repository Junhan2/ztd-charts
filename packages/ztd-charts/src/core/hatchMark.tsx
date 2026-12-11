import type { Key, ReactNode } from "react";
import type { ChartTheme } from "../theme/tokens";
import { HATCH_OPACITY } from "./hatch";
import { surfaceOf } from "./surface";

/**
 * Diagonal stripes as a mask, shared by every hatched mark: 1.4px wide, 7px apart, in user space so they line up from mark to mark.
 * Diagonal, because lines along a bar's own edges compete with it; thin and sparse, because a dense texture shimmers and hides the mark's colour.
 * The mask region stays relative to the mark (a region the size of the page made frames about ten times slower). The markup is fixed text, so identical blocks may repeat on a page
 */
const HATCH_DEFS =
  '<pattern id="ztd-hatchp" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.4" height="7" fill="#fff"/></pattern><mask id="ztd-hatch" x="-.5" y="-.5" width="2" height="2"><rect x="-10000" y="-10000" width="20000" height="20000" fill="url(#ztd-hatchp)"/></mask>';

/** The defs a chart svg carries once when it hatches a mark */
export function HatchDefs() {
  return <defs dangerouslySetInnerHTML={{ __html: HATCH_DEFS }} />;
}

/**
 * The stripes of one hatched mark: its shape again in the colour of text on it (hatchInk), cut to stripes. Drawn right after the mark.
 * A look's surface fades both alike: inside a ztd-mark group its rule reaches the stripes by itself, elsewhere pass fillClass(theme) as className.
 * outline is the mark's own outline (the card-coloured line between stacked segments or slices): the stripes would cover its inner half and leave it looking dashed, so it is drawn again on them
 */
export function Hatch({ d, color, className, outline }: { d: string; color: string; className?: string; outline?: { stroke: string; strokeWidth: number; strokeLinejoin?: "round" } }) {
  return (
    <g mask="url(#ztd-hatch)">
      <path d={d} className={className} fill={color} fillOpacity={HATCH_OPACITY} {...outline} />
    </g>
  );
}

/** A label drawn on stripes, on the dither surface's dots (its holes show the card) or across a line: an edge in the colour beneath around the glyphs, so the text reads as on a plain mark */
export function OnHatch({ fill, children }: { fill: string; children: ReactNode }) {
  return (
    <g stroke={fill} strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
      {children}
    </g>
  );
}

/** `label`, drawn on a mark of colour `fill`: in OnHatch when the mark is striped or under the dither surface, as is otherwise. `key` is for a label returned straight from a list */
export function onDots(theme: ChartTheme, fill: string, label: ReactNode, key?: Key, striped = false): ReactNode {
  return striped || surfaceOf(theme) === "dither" ? (
    <OnHatch key={key} fill={fill}>
      {label}
    </OnHatch>
  ) : (
    label
  );
}
