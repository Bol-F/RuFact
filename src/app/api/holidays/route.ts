import { holidaySchedule } from "#src/modules/holidays/server/holidays.ts";

// Built once and served from the CDN, so visitors cost no database command. A save in the admin panel refreshes it at
// once; otherwise it is built again at most every five minutes.
export const runtime = "nodejs";
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  return Response.json({ holidays: await holidaySchedule() });
}
