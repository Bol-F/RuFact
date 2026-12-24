import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import type { ChatPage } from "../domain/chat.ts";
import { getTranslations, type AppLocale } from "#src/shared/i18n/i18n.ts";
import { plansCopy } from "#src/modules/billing/copy/plans-copy.ts";
import { profileCopy } from "#src/modules/profile/copy/profile-copy.ts";

/** The same names the menu uses, so the helper and the site never call a page two things. */
export function chatPageLabel(page: ChatPage, locale: AppLocale): string {
  const copy = getTranslations(locale);
  return {
    check: copy.footer.check, how: copy.navigation.model, faq: copy.navigation.faq, plans: plansCopy[locale].nav,
    support: copy.support.nav, settings: profileCopy[locale].nav, account: accountCopy[locale].link, api: "API", privacy: copy.footer.privacy,
  }[page];
}
