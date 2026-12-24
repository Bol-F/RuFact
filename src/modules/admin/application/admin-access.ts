import type { SignedIn } from "#src/modules/account/application/session-check.ts";
import type { SessionTicket } from "#src/modules/account/domain/session-ticket.ts";
import type { AdminSessions } from "./admin-session.ts";

/**
 * "none": not an admin, and must not learn that the panel exists. "confirm": the admin's ordinary sign-in, which is not
 * enough. "unavailable": the database did not answer, so nobody gets in. "open": the only state that shows anything.
 */
export type AdminAccess = { state: "none" } | { state: "confirm" | "unavailable" | "open"; id: number };

export async function adminAccess({ ticket, check, token, admins, sessions }: {
  /** The ordinary sign-in: its signature is verified, but it may have been ended. */
  ticket: SessionTicket | null;
  /** Asks the database whether the ordinary sign-in still counts. */
  check: (ticket: SessionTicket) => Promise<SignedIn>;
  /** Value of the admin cookie, not verified yet. */
  token: string | null;
  admins: ReadonlySet<number>;
  sessions: AdminSessions | null;
}): Promise<AdminAccess> {
  // The ID comes before any question to the database: a silent database must not tell a stranger that the panel exists.
  if (!ticket || !admins.has(ticket.id)) return { state: "none" };
  const { id } = ticket;
  const ordinary = await check(ticket);
  if (ordinary.state === "out") return { state: "none" };
  if (ordinary.state !== "in" || !sessions) return { state: "unavailable", id };
  const own = sessions.read(token);
  if (own?.id !== id) return { state: "confirm", id };
  try {
    return { state: await sessions.isOpen(own) ? "open" : "confirm", id };
  } catch {
    return { state: "unavailable", id };
  }
}
