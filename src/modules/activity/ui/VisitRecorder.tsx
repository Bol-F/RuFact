"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { pageOpened } from "../client/visits.ts";

/** Shows nothing. Does nothing either, unless somebody agreed to records in this browser. */
export function VisitRecorder() {
  const pathname = usePathname();
  useEffect(() => pageOpened(pathname), [pathname]);
  return null;
}
