import type { Decoration, Holiday, HolidayNames } from "#src/modules/holidays/domain/holiday.ts";

export interface HolidayFields { decoration: Decoration | null; names: HolidayNames; from: string; to: string; on: boolean }

/**
 * What stands in the form and is not saved yet, with the holiday it belongs to. It lives in this page's memory, so a look
 * at the preview on another page loses nothing; a reload does.
 */
export interface Draft { holiday: Holiday | null; fields: HolidayFields }

let draft: Draft | null = null;
export const keptDraft = () => draft;
export const keepDraft = (next: Draft | null) => { draft = next; };
