export class ReadingTimeoutError extends Error {
  constructor() {
    super("Reading the document took too long");
    this.name = "ReadingTimeoutError";
  }
}

/** Stops waiting after the given time. It does not stop the work itself. */
export async function withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new ReadingTimeoutError()), milliseconds);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}
