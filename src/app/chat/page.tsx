import type { Metadata, Viewport } from "next";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { AiChat } from "#src/modules/chat/ui/AiChat.tsx";
import "./chat.css";

export const metadata: Metadata = { title: "RuFact · AI chat", description: "Ask how to use RuFact: checking a text, reading a result, settings, history and privacy." };
// Supporting Android browsers resize the layout when the software keyboard opens.
export const viewport: Viewport = { interactiveWidget: "resizes-content" };
export default function ChatPage() {
  return <div className="paper-shell chat-shell"><Header /><main className="flex min-h-0 flex-1 flex-col"><AiChat /></main></div>;
}
