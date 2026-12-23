"use client";

import { useState, useSyncExternalStore } from "react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { decorationsWanted, setDecorationsWanted, subscribeDecorationsWanted } from "../client/holiday-switch.ts";
import { holidayNow, noHoliday, subscribeHoliday } from "../client/schedule.ts";
import { holidayCopy } from "../copy/holiday-copy.ts";

/**
 * In the settings, only while there is something to switch: during a holiday, or after switching decorations off. Once it
 * has been used it stays until the visitor leaves the settings, so that a slip can be taken back.
 */
export function HolidaySwitch() {
  const { locale } = useLanguage();
  const copy = holidayCopy[locale];
  const holiday = useSyncExternalStore(subscribeHoliday, holidayNow, noHoliday);
  const wanted = useSyncExternalStore(subscribeDecorationsWanted, decorationsWanted, () => true);
  const [used, setUsed] = useState(false);
  if (!holiday && wanted && !used) return null;
  return (
    <div className="setting-row" data-testid="profile-holidays">
      <label className="profile-toggle">
        {copy.switchTitle}
        <input type="checkbox" role="switch" checked={wanted} onChange={event => { setUsed(true); setDecorationsWanted(event.target.checked); }} />
      </label>
      <p>{holiday ? copy.now(holiday.names[locale]) : copy.note}</p>
    </div>
  );
}
