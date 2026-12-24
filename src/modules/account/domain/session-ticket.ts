/** As long as browsers allow a cookie to live. Each visit to the account page starts the count again. */
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
/** The data is used the moment the bot's button is pressed, so it is accepted only briefly. */
export const LOGIN_MAX_AGE_SECONDS = 10 * 60;

/** One sign-in in one browser. A renewed cookie keeps both the time and the number, so renewing never undoes an ending. */
export interface SessionTicket {
  id: number;
  /** When Telegram confirmed the sign-in, in milliseconds. */
  started: number;
  /** Names the sign-in, so that it can be listed and ended. Not a secret: without the signature it opens nothing. */
  number: string;
}

/** True while the person has only just confirmed through Telegram. A copied cookie gets old, so it cannot do what asks for this. */
export const isFreshSession = (ticket: SessionTicket, now: number) => now - ticket.started <= LOGIN_MAX_AGE_SECONDS * 1000;
