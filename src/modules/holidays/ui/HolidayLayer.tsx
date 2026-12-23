"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Component, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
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
} satisfies Record<Decoration, ComponentType>;
const PreviewBar = dynamic(() => import("./PreviewBar.tsx").then(module => module.PreviewBar), { ssr: false });

/** Leaves out a drawing whose file was lost on the way. Without this, React would put an error in place of the whole page. */
class Optional extends Component<{ children: ReactNode }, { lost: boolean }> {
  state = { lost: false };
  static getDerivedStateFromError() { return { lost: true }; }
  render() { return this.state.lost ? null : this.props.children; }
}

/** Sits after the page, draws behind its text, and shows nothing on an ordinary day. */
export function HolidayLayer() {
  const pathname = usePathname();
  const holiday = useSyncExternalStore(subscribeHoliday, holidayNow, noHoliday);
  const wanted = useSyncExternalStore(subscribeDecorationsWanted, decorationsWanted, () => true);
  const preview = useSyncExternalStore(subscribePreview, previewed, nothingPreviewed);
  // The panel stays plain until the admin asks for a preview, so it is always clear which decoration is being tried.
  // The chat is a work screen without the navy band.
  const decoration = preview ?? (wanted && pathname !== "/admin" ? holiday?.decoration : null);
  const Scene = decoration && pathname !== "/chat" ? scenes[decoration] : null;
  return (
    <>
      {Scene ? <Optional key={decoration}><Scene /></Optional> : null}
      {preview ? <Optional><PreviewBar decoration={preview} /></Optional> : null}
    </>
  );
}
