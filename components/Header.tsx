"use client";

import { Menu, MessageSquareText, MessagesSquare, UserRound, X, ScanSearch, BookOpen, Heart, CircleHelp } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Brand } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";
import { useFeedback } from "./FeedbackProvider";
import { useLanguage } from "./LanguageProvider";
import { chatCopy } from "@/lib/chat-copy";

const ProfileDialog = dynamic(() => import("./ProfileDialog").then(module => module.ProfileDialog), { ssr: false });
const profileLabels = { uz: "Profil va sozlamalar", ru: "Профиль и настройки", en: "Profile and settings" };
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
      <MessagesSquare size={17} aria-hidden="true" />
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
      document.getElementById("profile-heading")?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    profileReturnFocus.current = event.currentTarget;
    setIsProfileOpen(true);
  }
  const navigation = [
    { label: copy.navigation.model, href: "/model", icon: BookOpen },
    { label: copy.support.nav, href: "/support", icon: Heart },
    { label: copy.navigation.faq, href: "/#questions", icon: CircleHelp },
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
          <ul className="flex items-center gap-1 text-[0.9375rem] font-medium text-ink">
            <li>
              <Link className="focus-ring rounded-md hover:text-brand" href="/" aria-current={pathname === "/" ? "page" : undefined}>
                <ScanSearch size={18} aria-hidden="true" />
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
                  className="focus-ring rounded-md transition-colors hover:text-brand"
                  href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                >
                  <item.icon size={17} aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden items-center gap-2 xl:flex">
          <button type="button" aria-label={copy.navigation.feedback} title={copy.navigation.feedback}
            onClick={() => openFeedback({ source: "header" })}
            className="header-feedback focus-ring grid size-11 place-items-center rounded-full hover:bg-brand-soft">
            <MessageSquareText size={18} aria-hidden="true" />
          </button>
          <LanguageSwitcher />
          <ThemeToggle />
          <button type="button" data-profile-trigger disabled={!profileReady} aria-label={profileLabels[locale]}
            title={profileLabels[locale]} aria-haspopup={pathname === "/profile" ? undefined : "dialog"}
            aria-current={pathname === "/profile" ? "page" : undefined} onClick={openProfile}
            className="profile-link focus-ring inline-flex items-center transition-colors">
            <UserRound size={19} aria-hidden="true" />
            {{ uz: "Profil", ru: "Профиль", en: "Profile" }[locale]}
          </button>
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
            className="focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-ink">
            <UserRound size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            ref={menuButton}
            className="header-menu focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-line bg-surface text-ink xl:hidden"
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
                  className="focus-ring block rounded-xl px-3 py-2.5 hover:bg-sunken"
                >
                  <item.icon size={17} aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            ))}
            <li className="md:hidden">
              <Link href="/#questions" onClick={() => setIsOpen(false)} className="focus-ring">
                <CircleHelp size={17} aria-hidden="true" />
                {copy.navigation.faq}
              </Link>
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
      {isProfileOpen ? <ProfileDialog onClose={closeProfile} /> : null}
    </header>
  );
}
