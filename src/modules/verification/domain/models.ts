// The models that judge, and the version of the instructions they get. Both names appear in every answer.
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
/** Has its own free daily limit, as large as the main model's. */
export const BACKUP_GEMINI_MODEL = "gemini-3.1-flash-lite";
export const GEMINI_PROMPT_VERSION = "misinfo-tavily-v4" as const;
