import type { ExtractedDocument } from "../domain/document.ts";
import { limitText } from "../domain/text-limit.ts";
import { DocxBusyError, DocxTooLargeError, readDocx } from "./read-docx.ts";
import { ReadingTimeoutError, withTimeout } from "./with-timeout.ts";

const MAX_EXTRACTED_CHARACTERS = 5_000;
const MAX_PDF_PAGES = 40;
const READ_TIMEOUT_MS = 10_000;

type DocumentFormat = ExtractedDocument["format"];

/** A problem with the file itself. The message is shown to the person, the status is the HTTP answer. */
export class ExtractionError extends Error {
  readonly status: 400 | 413 | 415 | 422 | 503;
  constructor(message: string, status: 400 | 413 | 415 | 422 | 503) {
    super(message);
    this.status = status;
  }
}

function extensionOf(fileName: string) {
  const match = /\.([a-z0-9]+)$/iu.exec(fileName.trim());
  return match?.[1]?.toLowerCase() ?? "";
}

function documentFormat(file: File): DocumentFormat {
  const extension = extensionOf(file.name);
  const mimeType = file.type.toLowerCase();

  if (extension === "pdf" && (!mimeType || mimeType === "application/pdf")) {
    return "pdf";
  }
  if (
    extension === "docx" &&
    (!mimeType ||
      mimeType ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
  ) {
    return "docx";
  }

  const textMimeTypes = new Set([
    "",
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
  ]);
  if (["txt", "md", "csv", "json"].includes(extension) && textMimeTypes.has(mimeType)) {
    return "text";
  }

  throw new ExtractionError(
    "Поддерживаются файлы TXT, MD, CSV, JSON, PDF и DOCX.",
    415,
  );
}

function hasPrefix(bytes: Uint8Array, prefix: readonly number[]) {
  return prefix.every((value, index) => bytes[index] === value);
}

function validateSignature(bytes: Uint8Array, format: DocumentFormat) {
  if (format === "pdf" && !hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    throw new ExtractionError("Файл не похож на корректный PDF.", 422);
  }
  if (format === "docx" && !hasPrefix(bytes, [0x50, 0x4b])) {
    throw new ExtractionError("Файл не похож на корректный DOCX.", 422);
  }
}

function normalizeText(value: string) {
  return value
    .replace(/\r\n?/gu, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "")
    // Without the look behind, a long run of spaces in the middle of a line is searched again from each of its spaces.
    .replace(/(?<![ \t])[ \t]+\n/gu, "\n")
    .replace(/\n{4,}/gu, "\n\n\n")
    .trim();
}

async function readPdf(bytes: Uint8Array) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes, { maxImageSize: 16_777_216 });
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new ExtractionError(
        `В PDF слишком много страниц. Максимум — ${MAX_PDF_PAGES}.`,
        413,
      );
    }
    const result = await withTimeout(
      extractText(pdf, { mergePages: true }),
      READ_TIMEOUT_MS,
    );
    return { text: String(result.text), pages: result.totalPages };
  } finally {
    const destroy = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
    if (destroy) await destroy.call(pdf);
  }
}

async function readFile(file: File, format: DocumentFormat) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  validateSignature(bytes, format);

  if (format === "pdf") return readPdf(bytes);
  if (format === "docx") return { text: await readDocx(bytes, { timeoutMs: READ_TIMEOUT_MS }) };

  return { text: new TextDecoder("utf-8").decode(bytes) };
}

/** Reads the text of one uploaded file in memory. Nothing is stored. */
export async function extractDocument(file: File): Promise<ExtractedDocument> {
  const format = documentFormat(file);
  const extracted = await readFile(file, format).catch((error: unknown) => {
    if (error instanceof ReadingTimeoutError) throw new ExtractionError(`${format.toUpperCase()} обрабатывался слишком долго.`, 422);
    if (error instanceof DocxTooLargeError) {
      throw new ExtractionError("Документ внутри архива DOCX слишком большой. Скопируйте нужную часть текста и вставьте её в поле.", 413);
    }
    if (error instanceof DocxBusyError) {
      throw new ExtractionError("Сейчас читаются другие документы DOCX. Попробуйте ещё раз через несколько секунд.", 503);
    }
    throw error;
  });
  const normalized = normalizeText(extracted.text);
  if (!normalized) {
    throw new ExtractionError("В файле не найден текст. Сканированные PDF пока не поддерживаются.", 422);
  }

  return {
    ...limitText(normalized, MAX_EXTRACTED_CHARACTERS, 4_500),
    fileName: file.name.slice(0, 180),
    format,
    originalCharacters: normalized.length,
    ...("pages" in extracted && extracted.pages ? { pages: extracted.pages } : {}),
  };
}
