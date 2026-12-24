/** What the bot remembers about one person: the language, the last turns of a chat, whether the chat is open, and the agreement. */
export const conversationKeys = (identifier: string) => ({ language: `language:${identifier}`, history: `chat:${identifier}`, mode: `mode:${identifier}`, agreed: `agreed:${identifier}` });
