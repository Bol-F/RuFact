/** Cut text at a sentence or word boundary near `max` UTF-16 units without splitting a surrogate pair. */
export function limitText(value: string, max: number, minBoundary = max - 500) {
  if (value.length <= max) return { text: value, truncated: false };

  const candidate = value.slice(0, max);
  const lastBoundary = Math.max(
    candidate.lastIndexOf("\n"),
    candidate.lastIndexOf(". "),
    candidate.lastIndexOf(" "),
  );
  let cutAt = lastBoundary >= minBoundary ? lastBoundary + 1 : candidate.length;
  const last = candidate.charCodeAt(cutAt - 1);
  if (cutAt === candidate.length && last >= 0xd800 && last <= 0xdbff) cutAt -= 1;
  return { text: candidate.slice(0, cutAt).trimEnd(), truncated: true };
}
