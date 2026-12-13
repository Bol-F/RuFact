import { checkEndpoint } from "@/lib/server/verify";

export const maxDuration = 60;

export function POST(request: Request) {
  return checkEndpoint(request, maxDuration);
}
