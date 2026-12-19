"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseAvatar, storedAvatar, subscribeAvatar } from "@/lib/avatar";

export function useAvatar() {
  const raw = useSyncExternalStore(subscribeAvatar, storedAvatar, () => null);
  return useMemo(() => parseAvatar(raw), [raw]);
}
