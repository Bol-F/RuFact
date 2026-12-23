import { holidaySchedule } from "#src/modules/holidays/server/holidays.ts";

// A file, not an API: built once and served from the CDN, so opening a page costs no server work and no database command.
// A save in the admin panel has it built again at once; otherwise that happens at most every five minutes.
export const runtime = "nodejs";
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  return Response.json({ holidays: await holidaySchedule() });
}
