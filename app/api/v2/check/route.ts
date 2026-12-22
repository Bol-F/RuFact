import { checkEndpoint } from "@/lib/server/verify";

export const maxDuration = 30;

export function POST(request: Request) {
  return checkEndpoint(request);
}
