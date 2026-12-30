import { checkProps } from "./checkProps";

/** Rows that have not arrived. One shared array each, so hooks that depend on the data do not run again on every render */
export const PENDING_ROWS: readonly never[] = [];
const NO_ROWS: readonly never[] = [];

/** The rows in data. PENDING_ROWS for undefined or null; anything else that is not an array (an error object) counts as no rows */
export const rowsOf = <T>(data: readonly T[] | null | undefined): readonly T[] => (Array.isArray(data) ? data : data == null ? PENDING_ROWS : NO_ROWS);

/**
 * Every chart component runs its props through this first.
 * data becomes rowsOf(data): a chart whose rows have not arrived draws its loading state. Reading data that is not an array used to throw, which took the whole page down.
 * Development builds check the props here. Bundlers write NODE_ENV into the code and drop the check in production; a page with no bundler has no process, so reading it throws and there is no check
 */
export function readProps<P extends { data?: readonly unknown[] }>(type: string, props: P): P {
  try {
    if (process.env.NODE_ENV !== "production") checkProps(type, props);
  } catch {
    // No process
  }
  return Array.isArray(props.data) ? props : { ...props, data: rowsOf(props.data) };
}
