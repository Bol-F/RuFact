"use client";

import { useRef, useState } from "react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { takeAgreementBack } from "../client/agreement.ts";
import { useAgreed } from "../client/useAgreed.ts";
import { agreementCopy } from "../copy/agreement-copy.ts";

const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/** Taking the agreement back, as easily as it was given. Nothing for a browser that has not agreed. */
export function TakeAgreementBack() {
  const { locale } = useLanguage();
  const copy = agreementCopy[locale].takeBack;
  const agreed = useAgreed();
  const [state, setState] = useState<"asking" | "busy" | "done" | "failed" | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  async function takeBack() {
    setState("busy");
    setState(await takeAgreementBack() ? "done" : "failed");
    title.current?.focus();
  }

  // The agreement is gone a moment before the answer is on the screen, and the heading must still be there for the focus.
  if (!agreed && state !== "busy" && state !== "done") return null;
  return (
    <div className="take-back">
      <h3 ref={title} tabIndex={-1}>{copy.title}</h3>
      <p role="status">{state === "done" ? copy.done : state === "failed" ? copy.failed : null}</p>
      {!agreed ? null : (
        <>
          <p>{copy.text}</p>
          {state === "asking" || state === "busy" ? (
            <div role="alert">
              <p>{copy.question}</p>
              <button type="button" className="account-action focus-ring" aria-disabled={state === "busy"} onClick={() => { if (state !== "busy") void takeBack(); }}>{copy.yes}</button>
              <button type="button" ref={focusOnArrival} className="account-action focus-ring" onClick={() => { setState(null); title.current?.focus(); }}>{copy.no}</button>
            </div>
          ) : <button type="button" className="account-action focus-ring" onClick={() => setState("asking")}>{copy.button}</button>}
        </>
      )}
    </div>
  );
}
