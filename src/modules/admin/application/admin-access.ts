import type { AdminSessions } from "./admin-session.ts";

/**
 * "none": not an admin, and must not learn that the panel exists. "confirm": the admin's ordinary sign-in, which is not
 * enough. "unavailable": the database did not answer, so nobody gets in. "open": the only state that shows anything.
 */
export type AdminAccess = { state: "none" } | { state: "confirm" | "unavailable" | "open"; id: number };

export async function adminAccess({ signedIn, token, admins, sessions }: {
  /** Telegram ID of the ordinary sign-in, already verified, or null. */
  signedIn: number | null;
  /** Value of the admin cookie, not verified yet. */
  token: string | null;
  admins: ReadonlySet<number>;
  sessions: AdminSessions | null;
}): Promise<AdminAccess> {
  if (signedIn === null || !admins.has(signedIn)) return { state: "none" };
  if (!sessions) return { state: "unavailable", id: signedIn };
  const ticket = sessions.read(token);
  if (ticket?.id !== signedIn) return { state: "confirm", id: signedIn };
  try {
    return { state: await sessions.isOpen(ticket) ? "open" : "confirm", id: signedIn };
  } catch {
    return { state: "unavailable", id: signedIn };
  }
}
