import type { Metadata } from "next";
import PageError from "./error.tsx";

export const metadata: Metadata = { title: "Sahifa topilmadi — Страница не найдена — Page not found" };

export default function NotFound() {
  return <PageError />;
}
