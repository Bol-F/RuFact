import { checkEndpoint } from "@/lib/server/verify";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return checkEndpoint(request, 60, (await context.params).id);
}

export const DELETE = GET;
