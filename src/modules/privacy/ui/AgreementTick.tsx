"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { agree, type AgreementProblem } from "../client/agreement.ts";
import { useAgreed } from "../client/useAgreed.ts";
import { agreementCopy } from "../copy/agreement-copy.ts";
import { AGREEMENT_NEEDED } from "../domain/agreement.ts";
import "./agreement.css";

/**
 * The box that has to be ticked before the site does anything. Nothing once it is ticked in this browser.
 * `account`: the one that the page shows. `onTick`: before the answer, because the page may go on the moment the cookie is here.
 */
export function AgreementTick({ account, onTick, onAgreed }: { account?: number; onTick?: () => void; onAgreed?: () => void }) {
  const { locale } = useLanguage();
  const copy = agreementCopy[locale];
  const agreed = useAgreed();
  const [ticked, setTicked] = useState(false);
  const [problem, setProblem] = useState<AgreementProblem | "needed" | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const id = useId();

  async function tick() {
    setTicked(true);
    setProblem(null);
    onTick?.();
    const result = await agree(account);
    setTicked(false);
    setProblem(result);
    if (!result) onAgreed?.();
  }
  // The box may have been ticked before the page was running.
  const tickedEarly = useEffectEvent(() => { if (box.current?.checked) void tick(); });
  useEffect(() => {
    tickedEarly();
    const ask = () => setProblem("needed");
    window.addEventListener(AGREEMENT_NEEDED, ask);
    return () => window.removeEventListener(AGREEMENT_NEEDED, ask);
  }, []);

  if (agreed) return null;
  const [before, link, after] = copy.label;
  return (
    <div className="agreement" data-problem={problem ? "" : undefined}>
      <label>
        <input ref={box} type="checkbox" className="focus-ring" checked={ticked} aria-busy={ticked} aria-describedby={`${id}-what ${id}-problem`}
          aria-invalid={problem ? true : undefined} onChange={event => { if (event.currentTarget.checked && !ticked) void tick(); }} />
        <span>{before}<a className="focus-ring" href="/privacy" target="_blank">{link}<span className="sr-only"> {copy.newTab}</span></a>{after}</span>
      </label>
      <p id={`${id}-problem`} role="alert" className="agreement-problem">{problem === "needed" ? copy.needed : problem && copy.problems[problem]}</p>
      <p id={`${id}-what`}>{copy.what}</p>
    </div>
  );
}
