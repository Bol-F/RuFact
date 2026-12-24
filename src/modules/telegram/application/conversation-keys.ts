/** What the bot remembers about one person: the language, the last turns of a chat, and whether the chat is open. */
export const conversationKeys = (identifier: string) => ({ language: `language:${identifier}`, history: `chat:${identifier}`, mode: `mode:${identifier}` });
