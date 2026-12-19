"use client";

import { ArrowLeft, Check, ExternalLink, LoaderCircle, LogOut, Star } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { localeTags } from "@/lib/i18n";
import { plansCopy } from "@/lib/plans-copy";
import { useLanguage } from "./LanguageProvider";

type PlanId = "plus" | "pro" | "ultra";
interface PlanRow { id: PlanId; stars: number; dailyChecks: number; windowChecks: number }
interface PlanStatus {
  enabled: boolean;
  durationDays: number;
  free: { dailyChecks: number; windowChecks: number };
  plans: PlanRow[];
  signedIn: boolean;
  current: { plan: PlanId; expiresAt: number } | null;
}

const IDS: readonly string[] = ["plus", "pro", "ultra"];
const planName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

/** Defensive parse: the page trusts nothing it did not validate, even from its own API. */
function readStatus(value: unknown): PlanStatus | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0;
  const free = v.free as Record<string, unknown> | undefined;
  if (typeof v.enabled !== "boolean" || typeof v.signedIn !== "boolean" || !num(v.durationDays) || !free ||
      !num(free.dailyChecks) || !num(free.windowChecks) || !Array.isArray(v.plans)) return null;
  const plans: PlanRow[] = [];
  for (const row of v.plans) {
    const r = row as Record<string, unknown>;
    if (!r || typeof r.id !== "string" || !IDS.includes(r.id) || !num(r.stars) || !num(r.dailyChecks) || !num(r.windowChecks)) return null;
    plans.push({ id: r.id as PlanId, stars: r.stars as number, dailyChecks: r.dailyChecks as number, windowChecks: r.windowChecks as number });
  }
  const c = v.current as Record<string, unknown> | null;
  const current = c && typeof c.plan === "string" && IDS.includes(c.plan) && num(c.expiresAt)
    ? { plan: c.plan as PlanId, expiresAt: c.expiresAt as number } : null;
  return { enabled: v.enabled, durationDays: v.durationDays as number, free: { dailyChecks: free.dailyChecks as number, windowChecks: free.windowChecks as number }, plans, signedIn: v.signedIn, current };
}

export function PlansPageContent({ botUsername }: { botUsername: string | null }) {
  const { locale } = useLanguage();
  const copy = plansCopy[locale];
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);
  const widgetHost = useRef<HTMLDivElement>(null);

  const [reload, setReload] = useState(0);
  const load = useCallback(() => setReload(n => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/plan", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async response => {
        const parsed = response.ok ? readStatus(await response.json()) : null;
        if (!parsed) throw new Error("bad status");
        setStatus(parsed); setLoadFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [reload]);

  // Telegram Login Widget: its signed result goes to our server, which verifies it and sets the cookie.
  useEffect(() => {
    if (!status || status.signedIn || !botUsername || !widgetHost.current) return;
    const host = widgetHost.current;
    (window as unknown as { rufactTelegramAuth?: (user: unknown) => void }).rufactTelegramAuth = async user => {
      try {
        const response = await fetch("/api/auth/telegram", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(user),
        });
        if (response.ok) { setMessage(null); load(); } else setMessage(copy.errorGeneric);
      } catch { setMessage(copy.errorGeneric); }
    };
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-userpic", "false");
    script.setAttribute("data-request-access", "");
    script.setAttribute("data-onauth", "rufactTelegramAuth(user)");
    host.replaceChildren(script);
    return () => { host.replaceChildren(); };
  }, [status, botUsername, load, copy.errorGeneric]);

  async function buy(plan: PlanId) {
    if (busy) return;
    setBusy(plan); setMessage(null); setInvoiceUrl(null);
    try {
      const response = await fetch("/api/plan", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ plan, locale }),
      });
      if (!response.ok) {
        setMessage(response.status === 401 ? copy.errorSignIn : response.status === 409 ? copy.errorHigher : response.status === 429 ? copy.errorRate : copy.errorGeneric);
        return;
      }
      const body = await response.json() as { url?: unknown };
      // Only Telegram's one-time invoice links, never arbitrary redirects.
      if (typeof body.url !== "string" || !/^https:\/\/t\.me\/\$[A-Za-z0-9_-]{10,256}$/u.test(body.url)) throw new Error("bad invoice");
      setInvoiceUrl(body.url);
    } catch { setMessage(copy.errorGeneric); }
    finally { setBusy(null); }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    setInvoiceUrl(null); setMessage(null);
    load();
  }

  const date = status?.current ? new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "long" }).format(new Date(status.current.expiresAt)) : "";

  return (
    <div className="plans-page content-gutter">
      <Link className="plans-back focus-ring" href="/#analyzer"><ArrowLeft size={15} aria-hidden="true" />{copy.back}</Link>
      <section aria-labelledby="plans-heading" className="plans-intro">
        <h1 id="plans-heading">{copy.title}</h1>
        <p>{copy.intro}</p>
      </section>

      {loadFailed && <p className="plans-error" role="alert">{copy.loadError}</p>}
      {!status && !loadFailed && <p className="plans-muted" aria-live="polite"><LoaderCircle className="plans-spin" size={16} aria-hidden="true" /> {copy.loading}</p>}

      {status && (
        <>
          {!status.enabled && <p className="plans-notice" role="status">{copy.notEnabled}</p>}
          <ul className="plans-grid" data-testid="plans-grid">
            <li className="plan-card">
              <h2>{copy.free}</h2>
              <p className="plan-price">0 <Star size={16} aria-hidden="true" /></p>
              <p className="plan-limit"><strong>{status.free.dailyChecks}</strong> {copy.checks} {copy.perDay}</p>
              <p className="plan-sub">{status.free.windowChecks} {copy.checks} {copy.perWindow}</p>
              <p className="plan-sub">{copy.freeNote}</p>
            </li>
            {status.plans.map(plan => {
              const active = status.current?.plan === plan.id;
              return (
                <li className="plan-card" data-active={active} key={plan.id}>
                  <h2>{planName(plan.id)}</h2>
                  <p className="plan-price">{plan.stars} <Star size={16} fill="currentColor" aria-hidden="true" /></p>
                  <p className="plan-limit"><strong>{plan.dailyChecks}</strong> {copy.checks} {copy.perDay}</p>
                  <p className="plan-sub">{plan.windowChecks} {copy.checks} {copy.perWindow}</p>
                  <p className="plan-sub">{status.durationDays} {copy.days}</p>
                  {active && <p className="plan-active"><Check size={14} aria-hidden="true" />{copy.current.replace("{plan}", planName(plan.id)).replace("{date}", date)}</p>}
                  {status.enabled && status.signedIn && (
                    <button type="button" className="plans-buy focus-ring" disabled={busy !== null} onClick={() => void buy(plan.id)}>
                      {busy === plan.id ? copy.creating : copy.buy.replace("{plan}", planName(plan.id)).replace("{stars}", String(plan.stars))}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {status.enabled && (
            <section className="plans-account" aria-labelledby="plans-account-heading">
              {status.signedIn ? (
                <>
                  <h2 id="plans-account-heading">{copy.signedIn}</h2>
                  <p className="plans-muted">{status.current ? copy.current.replace("{plan}", planName(status.current.plan)).replace("{date}", date) : copy.noCurrent}</p>
                  <button type="button" className="plans-logout focus-ring" onClick={() => void logout()}><LogOut size={15} aria-hidden="true" />{copy.logout}</button>
                </>
              ) : (
                <>
                  <h2 id="plans-account-heading">{copy.signInTitle}</h2>
                  <p className="plans-muted">{copy.signInText}</p>
                  {botUsername ? <div ref={widgetHost} className="plans-widget" /> : <p className="plans-error">{copy.signInMissing}</p>}
                </>
              )}
            </section>
          )}

          <div aria-live="polite">
            {message && <p className="plans-error" role="alert">{message}</p>}
            {invoiceUrl && (
              <div className="plans-invoice">
                <p><Check size={16} aria-hidden="true" />{copy.invoiceReady}</p>
                <a className="plans-open focus-ring" href={invoiceUrl} target="_blank" rel="noopener noreferrer">{copy.invoiceOpen}<ExternalLink size={14} aria-hidden="true" /></a>
                <p className="plans-muted">{copy.invoiceNotPaid}</p>
              </div>
            )}
          </div>
          <p className="plans-terms">{copy.terms}</p>
        </>
      )}
    </div>
  );
}
