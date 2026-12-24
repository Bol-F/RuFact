const THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The address of our own model server, from ML_API_URL, or null when there is none to use. The server gets the visitor's text
 * and a signed token, so in production they leave this computer only encrypted.
 */
export function mlServiceUrl(env: Readonly<Record<string, string | undefined>>): string | null {
  const value = env.ML_API_URL?.trim() ?? "";
  if (!URL.canParse(value)) return null;
  const { protocol, hostname } = new URL(value);
  const allowed = protocol === "https:" || (protocol === "http:" && (env.NODE_ENV !== "production" || THIS_COMPUTER.has(hostname)));
  return allowed ? value : null;
}
