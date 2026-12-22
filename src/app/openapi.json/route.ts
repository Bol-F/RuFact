import { openApiDocument } from "#src/modules/api-docs/domain/api-docs.ts";

export const dynamic = "force-static";

export function GET() {
  return Response.json(openApiDocument());
}
