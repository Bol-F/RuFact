"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useMascot } from "@/hooks/useMascot";

// The sprite code loads only for people who added the panda.
const MascotPanda = dynamic(() => import("./MascotPanda").then(module => module.MascotPanda), { ssr: false });

export function Mascot() {
  const pathname = usePathname();
  const settings = useMascot();
  // The chat page keeps its composer at the bottom edge: no mascot there.
  return settings.on && pathname !== "/chat" ? <MascotPanda settings={settings} /> : null;
}
