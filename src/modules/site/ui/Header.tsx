"use client";

import { Menu, MessageSquareText, MessagesSquare, Settings, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { LanguageSwitcher } from "#src/shared/ui/LanguageSwitcher.tsx";
import { Brand } from "./Brand.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { useFeedback } from "#src/modules/feedback/ui/FeedbackProvider.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { ProfileIcon, SignInButton } from "#src/modules/account/ui/SignInButton.tsx";
import { ProfileWindow } from "#src/modules/profile/ui/ProfileWindow.tsx";
import { chatCopy } from "#src/modules/chat/copy/chat-copy.ts";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";

const profileLabels = { uz: "Sozlamalar", ru: "Настройки", en: "Settings" };
const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

interface ChatNavigationLinkProps {
  label: string;
  accessibleLabel: string;
  active: boolean;
  compact?: boolean;
  onClick?: () => void;
}

function ChatNavigationLink({
  label,
  accessibleLabel,
  active,
  compact = false,
  onClick,
}: ChatNavigationLinkProps) {
  return (
    <Link
      href="/chat"
      prefetch={false}
      aria-label={accessibleLabel}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={`header-chat focus-ring${compact ? " header-chat--compact" : ""}`}
    >
      {compact ? <MessagesSquare size={17} aria-hidden="true" /> : null}
      <span>{label}</span>
    </Link>
  );
}

export function Header() {
  const profileReady = useSyncExternalStore(subscribeHydration, clientReady, serverReady);
  const [isOpen, setIsOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    function closeOutside(event: PointerEvent | FocusEvent) {
      if (event.target instanceof Element && !event.target.closest("#mobile-navigation, .header-menu")) {
        setIsOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [isOpen]);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const { openFeedback } = useFeedback();
  const { copy, locale } = useLanguage();
  const pathname = usePathname();
  const profileReturnFocus = useRef<HTMLElement | null>(null);
  function closeProfile() {
    // Remove the modal dialog now, so the trigger is no longer inert, and return focus in the
    // same task as the closing key press or click. A requestAnimationFrame callback ran up to
    // ~120 ms later and pulled focus back from wherever the user had already moved it.
    flushSync(() => setIsProfileOpen(false));
    profileReturnFocus.current?.focus({ preventScroll: true });
  }
  function openProfile(event: { currentTarget: HTMLButtonElement }) {
    setIsOpen(false);
    if (pathname === "/profile") {
      const heading = document.getElementById("profile-heading");
      // Without its heading the settings page broke, and the window would break the same way.
      if (heading) heading.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      else window.location.reload();
      return;
    }
    profileReturnFocus.current = event.currentTarget;
    setIsProfileOpen(true);
  }
  const navigation = [
    { label: copy.navigation.model, href: "/model" },
    { label: plansCopy[locale].nav, href: "/plans" },
    { label: copy.support.nav, href: "/support" },
  ];

  return (
    <header
      id="top"
      className="site-header content-gutter relative z-50"
      onKeyDown={event => {
        if (isOpen && event.key === "Escape" && !event.defaultPrevented) {
          setIsOpen(false);
          menuButton.current?.focus();
        }
      }}
    >
      <div className="masthead">
        <Brand />

        <nav aria-label={copy.navigation.main} className="hidden xl:block">
          <ul className="text-[0.9375rem]">
            <li>
              <Link className="focus-ring" href="/" aria-current={pathname === "/" ? "page" : undefined}>
                {{ uz: "Tekshirish", en: "Fact check", ru: "Проверка" }[locale]}
              </Link>
            </li>
            <li>
              <ChatNavigationLink
                label={chatCopy[locale].nav}
                accessibleLabel={chatCopy[locale].open}
                active={pathname === "/chat"}
              />
            </li>
            {navigation.map((item) => (
              <li key={item.href}>
                <Link
                  className="focus-ring"
                  href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden items-center gap-1 xl:flex">
          <button type="button" aria-label={copy.navigation.feedback} title={copy.navigation.feedback}
            onClick={() => openFeedback({ source: "header" })}
            className="header-feedback focus-ring">
            <MessageSquareText size={18} aria-hidden="true" />
          </button>
          <LanguageSwitcher />
          <ThemeToggle />
          <button type="button" data-profile-trigger disabled={!profileReady} aria-label={profileLabels[locale]}
            title={profileLabels[locale]} aria-haspopup={pathname === "/profile" ? undefined : "dialog"}
            aria-current={pathname === "/profile" ? "page" : undefined} onClick={openProfile}
            className="profile-link focus-ring">
            <Settings size={19} aria-hidden="true" />
          </button>
          <SignInButton compact className="header-signin ml-2" />
        </div>

        <div className="ml-auto flex items-center gap-1 xl:hidden">
          <LanguageSwitcher />
          {pathname !== "/chat" ? (
            <ChatNavigationLink
              label={chatCopy[locale].nav}
              accessibleLabel={chatCopy[locale].open}
              active={false}
              compact
            />
          ) : null}
          <button type="button" data-profile-trigger disabled={!profileReady} aria-label={profileLabels[locale]} aria-haspopup={pathname === "/profile" ? undefined : "dialog"} aria-current={pathname === "/profile" ? "page" : undefined} onClick={openProfile}
            className="focus-ring">
            <ProfileIcon />
          </button>
          <button
            type="button"
            ref={menuButton}
            className="header-menu focus-ring xl:hidden"
            aria-expanded={isOpen}
            aria-controls="mobile-navigation"
            aria-label={isOpen ? copy.navigation.closeMenu : copy.navigation.openMenu}
            onClick={() => setIsOpen((value) => !value)}
          >
            {isOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {isOpen ? (
        <nav
          id="mobile-navigation"
          aria-label={copy.navigation.mobile}
          className="absolute left-[14px] right-[14px] top-full max-h-[75dvh] overflow-y-auto rounded-[14px] border border-line bg-surface p-2.5 text-ink shadow-[var(--shadow-raised)] xl:hidden"
        >
          <ul className="grid gap-1 text-[0.875rem] font-semibold">
            <li>
              <ChatNavigationLink
                label={chatCopy[locale].nav}
                accessibleLabel={chatCopy[locale].open}
                active={pathname === "/chat"}
                onClick={() => setIsOpen(false)}
              />
            </li>
            {navigation.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setIsOpen(false)}
                  aria-current={pathname === item.href ? "page" : undefined}
                  className="focus-ring"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <SignInButton long className="header-signin w-full" />
            </li>
            <li>
              <ThemeToggle variant="row" />
            </li>
          </ul>
          <div className="mt-2 border-t border-line px-3 pt-3">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openFeedback({ source: "header" });
              }}
              className="focus-ring min-h-9 rounded-lg text-xs font-bold text-brand"
            >
              {copy.navigation.feedback}
            </button>
          </div>
        </nav>
      ) : null}
      {isProfileOpen ? <ProfileWindow onClose={closeProfile} /> : null}
    </header>
  );
}
