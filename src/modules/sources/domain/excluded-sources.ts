// Pages that never count as evidence: anyone can publish there, and an account or channel name does not show
// who is accountable for the text. Each entry also covers its subdomains. This drops official channels on these
// platforms too; the same statement has to be found on a site of its own.
export const EXCLUDED_SOURCE_DOMAINS = [
  // Social networks, video and messengers.
  "instagram.com",
  "facebook.com",
  "fb.com",
  "fb.watch",
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "twitter.com",
  "x.com",
  "threads.net",
  "threads.com",
  "t.me",
  "telegram.me",
  "vk.com",
  "ok.ru",
  "reddit.com",
  "pinterest.com",
  "linkedin.com",
  "quora.com",
  // Dataset hosting and stock photos: copied text and uploader captions.
  "huggingface.co",
  "kaggle.com",
  "dreamstime.com",
  "shutterstock.com",
] as const;

/** Takes an address that has already been checked by safeSourceHref. */
export function isExcludedSource(url: string) {
  const host = new URL(url).hostname.replace(/\.+$/u, "");
  return EXCLUDED_SOURCE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}
