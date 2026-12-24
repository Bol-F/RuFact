"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ComponentType } from "react";
import { Optional } from "#src/shared/ui/Optional.tsx";
import { decorationsWanted, subscribeDecorationsWanted } from "../client/holiday-switch.ts";
import { nothingPreviewed, previewed, subscribePreview } from "../client/preview.ts";
import { holidayNow, noHoliday, subscribeHoliday } from "../client/schedule.ts";
import type { Decoration } from "../domain/holiday.ts";

// Each drawing loads only on its own holiday, and the preview bar only for the admin.
const scenes = {
  snow: dynamic(() => import("./SnowScene.tsx").then(module => module.SnowScene), { ssr: false }),
  dragon: dynamic(() => import("./DragonScene.tsx").then(module => module.DragonScene), { ssr: false }),
  blossom: dynamic(() => import("./BlossomScene.tsx").then(module => module.BlossomScene), { ssr: false }),
  fireworks: dynamic(() => import("./FireworksScene.tsx").then(module => module.FireworksScene), { ssr: false }),
  crescent: dynamic(() => import("./CrescentScene.tsx").then(module => module.CrescentScene), { ssr: false }),
  ribbons: dynamic(() => import("./RibbonsScene.tsx").then(module => module.RibbonsScene), { ssr: false }),
  hearts: dynamic(() => import("./HeartsScene.tsx").then(module => module.HeartsScene), { ssr: false }),
  tulips: dynamic(() => import("./TulipsScene.tsx").then(module => module.TulipsScene), { ssr: false }),
  storks: dynamic(() => import("./StorksScene.tsx").then(module => module.StorksScene), { ssr: false }),
  leaves: dynamic(() => import("./LeavesScene.tsx").then(module => module.LeavesScene), { ssr: false }),
  pumpkins: dynamic(() => import("./PumpkinsScene.tsx").then(module => module.PumpkinsScene), { ssr: false }),
  lamps: dynamic(() => import("./LampsScene.tsx").then(module => module.LampsScene), { ssr: false }),
} satisfies Record<Decoration, ComponentType>;
const PreviewBar = dynamic(() => import("./PreviewBar.tsx").then(module => module.PreviewBar), { ssr: false });

/** Sits after the page, draws behind its text, and shows nothing on an ordinary day. */
export function HolidayLayer() {
  const pathname = usePathname();
  const holiday = useSyncExternalStore(subscribeHoliday, holidayNow, noHoliday);
  const wanted = useSyncExternalStore(subscribeDecorationsWanted, decorationsWanted, () => true);
  const preview = useSyncExternalStore(subscribePreview, previewed, nothingPreviewed);
  // The panel stays plain until the admin asks for a preview, so it is always clear which decoration is being tried.
  // The chat is a work screen without the navy band.
  const decoration = preview ?? (wanted && !pathname.startsWith("/admin") ? holiday?.decoration : null);
  const Scene = decoration && pathname !== "/chat" ? scenes[decoration] : null;
  return (
    <>
      {Scene ? <Optional key={decoration}><Scene /></Optional> : null}
      {preview ? <Optional><PreviewBar decoration={preview} /></Optional> : null}
    </>
  );
}
