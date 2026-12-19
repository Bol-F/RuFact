"use client";

import { useEffect, useState } from "react";
import { MASCOT_DEFAULTS, readMascot, subscribeMascot, type MascotSettings } from "@/lib/mascot";

export function useMascot(): MascotSettings {
  const [settings, setSettings] = useState<MascotSettings>(MASCOT_DEFAULTS);
  useEffect(() => {
    const unsubscribe = subscribeMascot(setSettings);
    // Read the stored choice after hydration, in a callback, so server and client markup agree.
    const frame = window.requestAnimationFrame(() => setSettings(readMascot()));
    return () => { window.cancelAnimationFrame(frame); unsubscribe(); };
  }, []);
  return settings;
}
