import { createHmac } from "node:crypto";
import { NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";

// The row of an account is the only place that says whether its owner agreed. Whatever records or saves something for an
// account asks the row in the same script, so nothing can arrive after the person has deleted it.

/** What the first part of a row says: agreed to the current policy, with or without the saved history. Anything else is not. */
export const AGREED = String(NOTICE_VERSION);
export const AGREED_WITHOUT_HISTORY = `${AGREED}-`;

export const accountRowsKey = (namespace: string) => `${namespace}:people:accounts`;

/** Names an account in the database and in the panel. A keyed hash, so it says nothing about the person. */
export const accountKey = (secret: string, id: number) => createHmac("sha256", secret).update(`activity-account:${id}`, "utf8").digest("base64url");
