import { AGREED_COOKIE, AGREEMENT_VERSION } from "../../../src/modules/privacy/domain/agreement.ts";

/** A browser in which somebody ticked the box under the privacy policy. */
export const AGREED = {
  cookies: [{ name: AGREED_COOKIE, value: AGREEMENT_VERSION, domain: "localhost", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const }],
  origins: [],
};

/** A browser that comes for the first time. */
export const NOBODY_ASKED = { cookies: [], origins: [] };
