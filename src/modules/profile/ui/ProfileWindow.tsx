"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { useCloseBeside } from "#src/shared/ui/useCloseBeside.ts";
import type { ProfileDialog } from "./ProfileDialog.tsx";

const lostCopy = {
  uz: { title: "Sozlamalar ochilmadi", text: "Aloqa uzilgan yoki sayt yangilangan bo‘lishi mumkin. Bu sahifadagi hech narsa yo‘qolmadi.", open: "Sozlamalarni yangi varaqda ochish", close: "Yopish" },
  ru: { title: "Настройки не открылись", text: "Возможно, пропала связь или сайт обновился. На этой странице ничего не потерялось.", open: "Открыть настройки в новой вкладке", close: "Закрыть" },
  en: { title: "Settings did not open", text: "The connection may be down, or the site may have been updated. Nothing on this page was lost.", open: "Open settings in a new tab", close: "Close" },
};

/** Stands in for the settings when their file is lost. The full page opens in a new tab, so what was typed here stays. */
function ProfileLost({ onClose }: { onClose: () => void }) {
  const copy = lostCopy[useLanguage().locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const closeBeside = useCloseBeside(onClose);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} data-testid="profile-lost" aria-labelledby="profile-lost-title" aria-describedby="profile-lost-text"
      onCancel={event => { event.preventDefault(); onClose(); }}
      {...closeBeside}
      className="fixed inset-0 m-0 hidden h-[100dvh] max-h-none w-screen max-w-none items-center justify-center bg-transparent p-3 text-ink open:flex">
      <section className="max-h-full w-full max-w-[460px] overflow-y-auto rounded-[14px] border border-line bg-surface p-5 shadow-[var(--shadow-raised)] sm:p-7">
        <h2 id="profile-lost-title" className="text-xl font-bold leading-tight tracking-tight">{copy.title}</h2>
        <p id="profile-lost-text" className="mt-3 text-[0.9375rem] leading-relaxed text-muted">{copy.text}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <a href="/profile" target="_blank"
            className="focus-ring inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-primary px-4 text-center text-sm font-semibold text-primary-ink hover:bg-primary/90">{copy.open}</a>
          <button type="button" onClick={onClose}
            className="focus-ring min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-sunken">{copy.close}</button>
        </div>
      </section>
    </dialog>
  );
}

/**
 * The settings window. Its file loads when the window is opened. `dynamic()` would remember a failed try until the page
 * is reloaded; this asks again every time, so the gear works as soon as the connection is back.
 */
export function ProfileWindow({ onClose }: { onClose: () => void }) {
  const [Dialog, setDialog] = useState<typeof ProfileDialog | "lost" | null>(null);
  useEffect(() => {
    import("./ProfileDialog.tsx").then(module => setDialog(() => module.ProfileDialog), () => setDialog("lost"));
  }, []);
  if (Dialog === "lost") return <ProfileLost onClose={onClose} />;
  return Dialog ? <Dialog onClose={onClose} /> : null;
}
