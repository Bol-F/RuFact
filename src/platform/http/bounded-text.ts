interface BodySource {
  body: ReadableStream<Uint8Array> | null;
  headers: Pick<Headers, "get">;
}

interface ReadOptions {
  maxBytes: number;
  signal?: AbortSignal;
}

export class BodyTooLargeError extends Error {
  constructor() {
    super("Body exceeds the byte limit");
    this.name = "BodyTooLargeError";
  }
}

function abortReason(signal: AbortSignal) {
  return signal.reason ?? new DOMException("Aborted", "AbortError");
}

/** Hands over a body piece by piece and stops at the limit, whatever length the sender stated. */
async function readChunks(
  source: BodySource,
  { maxBytes, signal }: ReadOptions,
  take: (chunk: Uint8Array) => void,
): Promise<void> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer");
  }

  const reader = source.body?.getReader();
  const cancel = (reason: unknown) => {
    // Cancellation must not delay rejection if an upstream cancel hook stalls.
    // Its rejection is intentionally handled, including already-errored streams.
    void reader?.cancel(reason).catch(() => undefined);
  };
  const onAbort = () => cancel(abortReason(signal!));

  try {
    if (signal?.aborted) throw abortReason(signal);

    const declaredLength = source.headers.get("content-length")?.trim();
    if (declaredLength && /^\d+$/u.test(declaredLength) && Number(declaredLength) > maxBytes) {
      throw new BodyTooLargeError();
    }
    if (!reader) return;

    signal?.addEventListener("abort", onAbort, { once: true });
    let bytes = 0;

    while (true) {
      if (signal?.aborted) throw abortReason(signal);
      const { done, value } = await reader.read();
      if (signal?.aborted) throw abortReason(signal);
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        throw new TypeError("Body stream must contain byte chunks");
      }
      if (value.byteLength > maxBytes - bytes) throw new BodyTooLargeError();
      bytes += value.byteLength;
      take(value);
    }
  } catch (error) {
    cancel(error);
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader?.releaseLock();
  }
}

/** Read a UTF-8 body without first buffering an unbounded request/response. */
export async function readBoundedText(source: BodySource, options: ReadOptions): Promise<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const parts: string[] = [];
  await readChunks(source, options, chunk => {
    // Decoder state retains incomplete multi-byte characters across chunks.
    const part = decoder.decode(chunk, { stream: true });
    if (part) parts.push(part);
  });
  parts.push(decoder.decode());
  return parts.join("");
}

/** The same for a body that is not text, such as an upload. */
export async function readBoundedBytes(source: BodySource, options: ReadOptions): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  await readChunks(source, options, chunk => { chunks.push(chunk); });
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
