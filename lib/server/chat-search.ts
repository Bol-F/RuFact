import { requestTavilyEvidence, type TavilyRequest } from "./tavily-search.ts";
import { preferredSourceDomains } from "./uzbek-sources.ts";

export function requestChatEvidence(request: Omit<TavilyRequest, "preferredDomains">) {
  return requestTavilyEvidence({
    ...request,
    // Chat locale is shared by the website and Telegram. The analyzer ranks
    // the same sites higher (see analysis-search.ts).
    preferredDomains: preferredSourceDomains(request.locale),
  });
}
