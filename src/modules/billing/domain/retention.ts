/** How long payment records stay. The privacy page tells people the same numbers. */
export const PLAN_PENDING_RETENTION_SECONDS = 24 * 60 * 60;
export const PLAN_RECEIPT_RETENTION_SECONDS = 400 * 24 * 60 * 60;
/** The mark of a refund whose payment is not confirmed yet. Telegram keeps an update for at most 24 hours. */
export const PLAN_EARLY_REFUND_RETENTION_SECONDS = 2 * 24 * 60 * 60;
export const SUPPORT_RECEIPT_RETENTION_SECONDS = 90 * 24 * 60 * 60;
