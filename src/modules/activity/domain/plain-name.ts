/**
 * A short name from outside (a person, a city, a phone), made safe to show in a line of the panel: one line, no invisible
 * characters, none that turn the direction of the text around, and no longer than the limit. Undefined when nothing is left.
 */
export function plainName(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  // Control, format (direction marks, zero-width), private and unassigned characters, line and paragraph separators.
  const line = value.slice(0, max * 8).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/gu, " ").trim();
  // By characters, not by halves of them, so that an emoji at the end is never cut in two.
  return [...line].slice(0, max).join("").trim() || undefined;
}
