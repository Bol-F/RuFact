import type { Decoration } from "../domain/holiday.ts";

/** The decoration the admin is trying out. It lives in this page's memory only and is gone after a reload. */
let current: Decoration | null = null;
const listeners = new Set<() => void>();

export const previewed = () => current;
export const nothingPreviewed = () => null;

export function setPreview(decoration: Decoration | null) {
  current = decoration;
  for (const listener of listeners) listener();
}

export function subscribePreview(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
