/**
 * The values each key of a look takes (accent is free text, so it is not here). One list for lookTheme, the spec validator and the JSON schema.
 * Kept apart from look.ts, which carries the surface renderer, so the spec entry does not load it.
 * Moods and places are named on their own: reading them off LOOK_VALUES at module level would keep the whole list in every chart's bundle
 */
export const MOODS = ["print", "night"] as const;
export const PLACES = ["daily", "report", "story", "poster"] as const;

export const LOOK_VALUES = {
  mood: MOODS,
  step: [1, 2],
  place: PLACES,
  palette: ["tints"],
  surface: ["gradient", "grain", "dither"],
} as const;
