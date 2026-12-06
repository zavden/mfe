/* What a rectangle of selection does with what it touches, by the keys held when it is pressed:
 * one rule for every rectangle of the app — the Creator's list and the search of formulas, the
 * clips of the Preview and of the timeline, the glyph views, the pair editors. With no key, what
 * it touches becomes the selection; with Shift it is added; with Ctrl/⌘ it is inverted — added
 * when it was not selected, taken out when it was, as a Ctrl/⌘+click does to one thing —; with
 * both it is added, as Ctrl/⌘+Shift+click adds a range. The rectangle that picks glyphs with Alt
 * in the Preview is apart (`preview/glyphPick.ts`): there Alt already adds, and Shift alone says
 * so. Pure. */

export type RegionMode = 'replace' | 'add' | 'toggle';

/** The keys a rectangle is read by: a pointer event has them. */
export interface RegionKeys {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** What a rectangle pressed with `keys` held does. */
export function regionMode(keys: RegionKeys): RegionMode {
  if (keys.shiftKey) return 'add';
  return keys.ctrlKey || keys.metaKey ? 'toggle' : 'replace';
}

/** Whether a press or a click on empty space with `keys` held leaves the selection as it is.
 * With Shift or Ctrl/⌘ it does: the key says that what is touched joins the selection or leaves
 * it, and nothing was touched. With no key the empty space clears the selection. */
export function keepsSelection(keys: RegionKeys): boolean {
  return regionMode(keys) !== 'replace';
}

/** The selection while a rectangle that touches `touched` runs, from the selection it was pressed
 * on (`initial`), by `mode`: `touched` alone; `initial` with what `touched` brings; or `initial`
 * without what `touched` has of it, with what `touched` brings. In the order of `initial`, then
 * of `touched`, each thing once. It is worked out from `initial` at every move, so what the
 * rectangle lets go of as it shrinks is as it was at the press. */
export function regionMerge<T>(
  initial: readonly T[],
  touched: readonly T[],
  mode: RegionMode,
): T[] {
  if (mode === 'replace') return [...new Set(touched)];
  const had = new Set(initial);
  const hit = new Set(touched);
  const kept = mode === 'add' ? initial : initial.filter((item) => !hit.has(item));
  return [...new Set([...kept, ...touched.filter((item) => !had.has(item))])];
}
