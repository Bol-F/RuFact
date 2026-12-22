"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseAvatar } from "../domain/avatar.ts";
import { signedInCode, subscribeSignedIn } from "./history-cloud.ts";

/** The signed-in person's picture, or null while this browser has not learned it yet. */
export function useAvatar() {
  const code = useSyncExternalStore(subscribeSignedIn, signedInCode, () => null);
  return useMemo(() => parseAvatar(code), [code]);
}
