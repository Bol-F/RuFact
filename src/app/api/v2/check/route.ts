import { checkEndpoint } from "#src/modules/verification/server/v2/endpoint.ts";
import { readVerifyFlags } from "#src/modules/verification/domain/flags.ts";
import { currentSession } from "#src/modules/account/server/current-session.ts";
import { withoutSession } from "#src/modules/account/server/session.ts";

export const maxDuration = 30;

export async function POST(request: Request) {
  const { apiEnabled, production } = readVerifyFlags(process.env);
  // Where this address does not exist, nothing is asked. Elsewhere the check looks only at the signature of a sign-in, so
  // one that was ended is taken away first and counts as a visitor without an account.
  if (!apiEnabled || production) return checkEndpoint(request);
  const session = await currentSession(request.headers.get("cookie"));
  return checkEndpoint(session.state === "in" ? request : withoutSession(request));
}
