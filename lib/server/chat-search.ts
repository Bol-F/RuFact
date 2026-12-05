import { requestTavilyEvidence, type TavilyRequest } from "./tavily-search.ts";
import { prefersUzbekSources, UZBEK_PREFERRED_DOMAINS } from "./uzbek-sources.ts";

export function requestChatEvidence(request: Omit<TavilyRequest, "preferredDomains">) {
  return requestTavilyEvidence({
    ...request,
    // Chat locale is shared by the website and Telegram's /uz mode. Both
    // Latin and Cyrillic use the same policy; RU/EN keep the unrestricted
    // search. The analyzer applies the same list (see analysis-search.ts).
    preferredDomains: prefersUzbekSources(request.locale) ? UZBEK_PREFERRED_DOMAINS : undefined,
  });
}
