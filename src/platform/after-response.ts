import { after } from "next/server";

/** Work that nobody has to wait for. It may fail without anybody noticing on the page, so the server's log says so, without any data. */
export function afterResponse(what: string, work: () => Promise<unknown>) {
  after(async () => {
    try { await work(); } catch { console.error(`${what} failed.`); }
  });
}
