import { handleSupportStarsRequest } from "#src/modules/billing/server/support-http.ts";
import { rateLimitSupportRequest } from "@/lib/server/rate-limit";
import { createStarsInvoice, getSupportAvailability } from "#src/modules/billing/server/support.ts";

export const maxDuration = 20;

export function POST(request: Request) {
  return handleSupportStarsRequest(request, {
    enabled: () => getSupportAvailability().starsEnabled,
    limit: rateLimitSupportRequest,
    createInvoice: createStarsInvoice,
  });
}
