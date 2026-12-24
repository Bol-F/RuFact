// Runs in a thread of its own, started by read-docx.ts. It gets the bytes of one file, answers once, and is then ended.
import { parentPort, workerData } from "node:worker_threads";

import JSZip from "jszip";
import mammoth from "mammoth";

import type { DocxAnswer, DocxTask } from "./read-docx.ts";

/** All XML parts together. */
const MAX_UNPACKED_BYTES = 16 * 1024 * 1024;
/**
 * What the parser needs memory for: tags and attributes, and to a smaller degree the spaces and quotation marks between
 * them, because an attribute can also be written without "=". Raise it only after measuring the memory again: read-docx.ts.
 */
const MAX_COST = 900_000;
const costOf = (byte: number) => byte === 0x3c || byte === 0x3d ? 3 : byte <= 0x20 || byte === 0x22 || byte === 0x27 || byte === 0x26 ? 1 : 0;

/** A document type, or anything else that starts with "<!" and is neither a comment nor CDATA. Word never writes one. */
const FOREIGN_DECLARATION = /<!(?!--|\[CDATA\[)/u;

/** The bytes of one part, or null when it has more than allowed. The size that the archive states may be false, so they are counted. */
function unpack(entry: JSZip.JSZipObject, most: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let left = most;
    const stream = entry.nodeStream();
    stream.on("data", (chunk: Uint8Array) => {
      left -= chunk.byteLength;
      if (left < 0) { stream.pause(); resolve(null); } else chunks.push(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

/** A new archive with the XML parts and nothing else, so Mammoth sees only what was counted here. Null: too large. */
async function countedParts(file: Uint8Array): Promise<Buffer | null> {
  const archive = await JSZip.loadAsync(file), counted = new JSZip();
  let bytes = MAX_UNPACKED_BYTES, cost = MAX_COST;
  for (const entry of Object.values(archive.files)) {
    if (entry.dir || !/\.(?:xml|rels)$/iu.test(entry.name)) continue;
    const part = await unpack(entry, bytes);
    if (!part) return null;
    bytes -= part.byteLength;
    for (const byte of part) cost -= costOf(byte);
    if (cost < 0) return null;
    if (FOREIGN_DECLARATION.test(part.toString("latin1"))) throw new Error("Not a part of a Word document");
    counted.file(entry.name, part);
  }
  return counted.generateAsync({ type: "nodebuffer" });
}

const parts = await countedParts((workerData as DocxTask).file);
const answer: DocxAnswer = parts ? { text: (await mammoth.extractRawText({ buffer: parts })).value } : { tooLarge: true };
parentPort?.postMessage(answer);
