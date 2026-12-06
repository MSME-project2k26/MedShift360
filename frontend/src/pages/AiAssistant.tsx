import React, { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Bot, Send, Siren } from "lucide-react";
import { Link } from "react-router-dom";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/types/api";

const STARTERS = [
  "What should I eat to control my blood sugar?",
  "Can I take paracetamol with my medicines?",
  "What are the warning signs of a stroke?",
  "How do I book a hospital bed in this app?",
];

// Only the most recent turns are sent with each question
const HISTORY_LIMIT = 12;

/** AI health assistant (Claude), personalised with the patient's profile. Not stored on the server. */
const AiAssistant: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || sending) return;
    const next: ChatMessage[] = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");
    setSending(true);
    setError("");
    try {
      // The conversation sent must start with the patient's message
      let history = next.slice(-HISTORY_LIMIT);
      while (history.length && history[0].role !== "user") history = history.slice(1);
      const { reply } = await api.assistantChat(history);
      setMessages((m) => [...m, { role: "assistant", content: reply }]);
    } catch (err) {
      setError(errorMessage(err));
      // Let the patient edit and resend the failed message
      setMessages((m) => m.slice(0, -1));
      setInput(content);
    } finally {
      setSending(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  return (
    <div className="whole-container pb-44!">
      <h1 className="text-xl font-semibold flex items-center gap-2">
        <Bot className="text-brand" /> Health assistant
      </h1>
      <p className="text-sm text-muted-foreground">General health information, personalised with your profile. Not a doctor.</p>

      <Link
        to="/AmbulanceBooking"
        className="mt-4 rounded-xl p-3 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 text-sm text-foreground! flex items-center gap-2"
      >
        <Siren size={16} className="text-red-600 shrink-0" /> Emergency? Call 108 or tap here for SOS.
      </Link>

      {messages.length === 0 && (
        <div className="mt-6 flex flex-col gap-2">
          <p className="text-sm font-medium">Try asking</p>
          {STARTERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => send(s)}
              className="text-left rounded-xl bg-brand-soft text-brand px-4 py-3 text-sm cursor-pointer"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 flex flex-col gap-3">
        {messages.map((m, i) => (
          <div
            key={i}
            className={cn(
              "max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap",
              m.role === "user" ? "self-end bg-brand text-white rounded-br-md" : "self-start bg-card border border-border rounded-bl-md",
            )}
          >
            {m.content}
          </div>
        ))}
        {sending && (
          <div className="self-start rounded-2xl px-4 py-3 bg-card border border-border flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-4 text-brand" /> Thinking...
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={submit}
        className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] z-10 bg-background/95 backdrop-blur border-t border-border"
      >
        <div className="max-w-[480px] mx-auto px-4 py-3 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={4000}
            placeholder="Ask a health question..."
            className="flex-1 h-11 rounded-xl border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-brand"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={sending || !input.trim()}
            className="w-11 h-11 rounded-xl bg-brand text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <Send size={18} />
          </button>
        </div>
      </form>

      <BottomNav />
    </div>
  );
};

export default AiAssistant;
