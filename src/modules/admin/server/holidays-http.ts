import type { HolidayChange, HolidayService } from "#src/modules/holidays/application/holiday-service.ts";
import { isHolidayId } from "#src/modules/holidays/domain/holiday.ts";
import { NO_STORE as headers, ownJson } from "#src/platform/http/json-body.ts";
import type { AdminAccess } from "../application/admin-access.ts";
import type { AdminAction, AdminLogEntry } from "../domain/admin-log.ts";

export interface AdminHolidayDependencies {
  access: (cookieHeader: string | null) => Promise<AdminAccess>;
  allow: (admin: number) => Promise<boolean>;
  holidays: () => HolidayService | null;
  log: (entry: AdminLogEntry) => Promise<void>;
  latest: () => Promise<AdminLogEntry[]>;
  /** Runs after every change, so that the public schedule is built again. */
  changed: () => void;
  now: () => number;
}

const MAX_BODY_BYTES = 4_000;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

/** Changes to the holidays. Whoever is not the admin gets the answer of an address that does not exist, for any method. */
export async function handleAdminHolidays(request: Request, deps: AdminHolidayDependencies): Promise<Response> {
  const access = await deps.access(request.headers.get("cookie"));
  if (access.state === "none") return new Response(null, { status: 404, headers });
  if (access.state === "confirm") return json({ error: "confirm" }, 401);
  if (access.state === "unavailable") return json({ error: "unavailable" }, 503);
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const body = await ownJson(request, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  const holidays = deps.holidays();
  if (!holidays) return json({ error: "unavailable" }, 503);

  const admin = access.id;
  /** The change is stored by now. Trouble with the log must not look like a failed save, or the admin would save twice. */
  async function done(action: AdminAction, { holiday, holidays: list }: HolidayChange) {
    deps.changed();
    const log = await deps.log({ at: deps.now(), admin, action, names: holiday.names }).then(deps.latest).catch(() => {
      console.error("The admin log could not be written.");
      return undefined;
    });
    return json({ holidays: list, log });
  }

  try {
    if (!await deps.allow(admin)) return json({ error: "limited" }, 429);
    const { action, id } = body;
    if (id !== undefined && !isHolidayId(id)) return json({ error: "invalid" }, 400);
    if (action === "save") {
      const saved = await holidays.save(body.holiday, id);
      if (saved.status === "invalid") return json({ error: "invalid", problems: saved.problems }, 400);
      if (saved.status === "full") return json({ error: "full" }, 409);
      if (saved.status === "missing") return json({ error: "missing" }, 410);
      return await done(saved.created ? "holiday-add" : "holiday-change", saved);
    }
    if (id === undefined) return json({ error: "invalid" }, 400);
    if (action === "switch" && typeof body.on === "boolean") {
      const change = await holidays.setOn(id, body.on);
      return change ? await done(body.on ? "holiday-on" : "holiday-off", change) : json({ error: "missing" }, 410);
    }
    if (action === "remove") {
      const change = await holidays.remove(id);
      return change ? await done("holiday-remove", change) : json({ error: "missing" }, 410);
    }
    return json({ error: "invalid" }, 400);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
