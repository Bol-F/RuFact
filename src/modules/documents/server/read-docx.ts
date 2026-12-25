import { Worker } from "node:worker_threads";

import { withTimeout } from "./with-timeout.ts";

/** What the thread in docx-worker.ts gets. It has to be a plain object: the built server adds values of its own to it. */
export interface DocxTask { file: Uint8Array }
/** What the thread answers. A file that cannot be read ends it with an error instead. */
export type DocxAnswer = { text: string } | { tooLarge: true };

/**
 * Only the second line of defence. Node usually ends just the thread that needs more, but one large request for memory can end
 * the whole server. So the limits in docx-worker.ts are chosen to stay below it: the worst files we could make at those
 * limits, with one part read in six roles, needed less (measured on 2026-12-25 with Node 24).
 */
const MEMORY_MB = 512;
/** Each document may need that much, and all of them share the memory of one server. */
const MAX_AT_ONCE = 2;
let reading = 0;

/** The file holds more than a document needs. */
export class DocxTooLargeError extends Error {
  constructor() {
    super("The document is too large when it is unpacked");
    this.name = "DocxTooLargeError";
  }
}

/** This server is reading as many documents as it may. */
export class DocxBusyError extends Error {
  constructor() {
    super("Other documents are being read");
    this.name = "DocxBusyError";
  }
}

/**
 * The text of a DOCX file. A DOCX is a ZIP archive of XML files, and a few kilobytes can keep the XML parser busy for minutes
 * without a pause in which a timer could fire. So the file is read in a thread of its own, which can be stopped at any
 * moment and does not see the server's settings.
 */
export async function readDocx(bytes: Uint8Array, { timeoutMs }: { timeoutMs: number }): Promise<string> {
  if (reading >= MAX_AT_ONCE) throw new DocxBusyError();
  reading += 1;
  try {
    const task: DocxTask = { file: bytes };
    const worker = new Worker(new URL("./docx-worker.ts", import.meta.url), {
      workerData: task, env: {}, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
    });
    try {
      const answer = await withTimeout(new Promise<DocxAnswer>((resolve, reject) => {
        worker.once("message", resolve);
        worker.on("error", reject);
        worker.once("exit", () => reject(new Error("The reader ended without an answer")));
      }), timeoutMs);
      if ("tooLarge" in answer) throw new DocxTooLargeError();
      return answer.text;
    } catch (error) {
      throw (error as NodeJS.ErrnoException)?.code === "ERR_WORKER_OUT_OF_MEMORY" ? new DocxTooLargeError() : error;
    } finally {
      await worker.terminate();
    }
  } finally {
    reading -= 1;
  }
}
