"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Optional } from "#src/shared/ui/Optional.tsx";
import { useMascot } from "../client/useMascot.ts";

// The sprite code loads only for people who added the panda.
const MascotPanda = dynamic(() => import("./MascotPanda.tsx").then(module => module.MascotPanda), { ssr: false });

export function Mascot() {
  const pathname = usePathname();
  const settings = useMascot();
  // The chat page keeps its composer at the bottom edge: no mascot there.
  return settings.on && pathname !== "/chat" ? <Optional><MascotPanda settings={settings} /></Optional> : null;
}
