/**
 * Far more than Telegram sends: it allows 16 levels, 500 blocks, 20 table columns and 32,768 characters. A level takes up to
 * two steps here, a format and the list of its parts, and an emoji counts as two in a JavaScript string.
 */
const MAX_DEPTH = 64;
const MAX_PARTS = 100_000;
const MAX_LENGTH = 131_072;

const lines = (parts: string[], between = "\n") => parts.map(part => part.trim()).filter(Boolean).join(between);

/**
 * The plain text of a message from Telegram's rich text editor, which has nested blocks instead of `text`. It adds nothing to
 * the author's words but line breaks, the labels of lists that Telegram sends, and " | " between the cells of a table. Blocks
 * it does not know are left out. Over the limits above it gives no text at all: a check of a part would look like a check of
 * the whole.
 *
 * The shape: `RichMessage` in https://core.telegram.org/bots/api, and `JsonRichBlock` and `JsonRichText` in Client.cpp of
 * https://github.com/tdlib/telegram-bot-api.
 */
export function richMessageText(message: unknown): string {
  let parts = 0, length = 0, tooMuch = false;

  function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  function list(value: unknown): unknown[] {
    if (!Array.isArray(value)) return [];
    parts += value.length;
    if (parts > MAX_PARTS) tooMuch = true;
    return tooMuch ? [] : value;
  }

  function words(value: unknown) {
    if (typeof value !== "string") return "";
    length += value.length;
    if (length > MAX_LENGTH) tooMuch = true;
    return tooMuch ? "" : value;
  }

  /** Every format has its words in `text`. One that is not known yet is read too, or a word would be missing in a sentence. */
  function formatted(value: unknown, depth: number): string {
    if (depth > MAX_DEPTH) tooMuch = true;
    if (tooMuch) return "";
    if (!value || typeof value !== "object") return words(value);
    if (Array.isArray(value)) return list(value).map(part => formatted(part, depth + 1)).join("");
    const { type, text, alternative_text, expression, button } = record(value);
    if (type === "custom_emoji") return words(alternative_text);
    if (type === "mathematical_expression") return words(expression);
    return formatted(type === "button" ? record(button).text : text, depth + 1);
  }

  function blocks(value: unknown, depth: number) {
    return lines(list(value).map(part => block(part, depth)));
  }

  function caption(value: unknown, depth: number) {
    const { text, credit } = record(value);
    return lines([formatted(text, depth), formatted(credit, depth)]);
  }

  /** A row stays one line. An empty cell keeps its place, so that the others stay under their headings. */
  function row(value: unknown, depth: number) {
    const cells = list(value).map(cell => lines(formatted(record(cell).text, depth).split("\n"), " "));
    return cells.some(Boolean) ? cells.join(" | ") : "";
  }

  function block(value: unknown, depth: number): string {
    if (depth > MAX_DEPTH) tooMuch = true;
    if (tooMuch) return "";
    const part = record(value), next = depth + 1;
    switch (part.type) {
      case "paragraph": case "heading": case "pre": case "footer":
        return formatted(part.text, next);
      case "mathematical_expression":
        return words(part.expression);
      case "list":
        // Telegram writes the label itself: "•", or a number with a full stop.
        return lines(list(part.items).map(record).map(item => {
          const text = blocks(item.blocks, next);
          return text && lines([words(item.label), text], " ");
        }));
      // The expandable one repeats its words in `text`.
      case "blockquote": case "expandable_blockquote":
        return lines([blocks(part.blocks, next), formatted(part.credit, next)]);
      case "pullquote":
        return caption(part, next);
      case "details":
        return lines([formatted(part.summary, next), blocks(part.blocks, next)]);
      case "table":
        return lines([formatted(part.caption, next), ...list(part.cells).map(cells => row(cells, next))]);
      case "collage": case "slideshow":
        return lines([blocks(part.blocks, next), caption(part.caption, next)]);
      case "map": case "animation": case "audio": case "document": case "photo": case "video": case "voice_note":
        return caption(part.caption, next);
      // Nothing to check in a divider, an anchor or a row of buttons, and nothing known about any other.
      default:
        return "";
    }
  }

  const text = blocks(record(message).blocks, 0);
  return tooMuch ? "" : text;
}
