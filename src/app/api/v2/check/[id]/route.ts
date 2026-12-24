import { checkEndpoint } from "#src/modules/verification/server/v2/endpoint.ts";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return checkEndpoint(request, (await context.params).id);
}

export const DELETE = GET;
