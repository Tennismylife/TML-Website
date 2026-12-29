"use client";

import React, { useState } from "react";
import Link from "next/link";
import TennisMascot, { type MascotState } from "./TennisMascot";

type Tour = "ATP" | "WTA";

interface ChatRow {
  rank: number;
  label: string;
  slug?: string | null;
  value: string;
  extra?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  rows?: ChatRow[];
  recordUrl?: string;
  recordLabel?: string;
  mode?: "gemini" | "local";
  error?: boolean;
}

const SUGGESTIONS: Record<Tour, string[]> = {
  ATP: [
    "Most Grand Slam titles",
    "Most wins on Clay",
    "Highest win % on Grass",
    "Most Masters 1000 titles",
    "Most finals at Grand Slams",
  ],
  WTA: [
    "Most Grand Slam titles",
    "Most wins on Clay",
    "Highest win % on Hard",
    "Most WTA 1000 titles",
    "Sabalenka career stats",
  ],
};

export default function RecordsChatBox({ tour }: { tour: Tour }) {
  const isWta = tour === "WTA";
  const headerGradient = isWta
    ? "linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)"
    : "linear-gradient(90deg, #0284c7 0%, #0369a1 50%, #0284c7 100%)";
  const accentBorder = isWta ? "border-pink-400/35" : "border-sky-400/35";
  const accentChip = isWta
    ? "border-pink-400/30 bg-pink-500/10 text-pink-200 hover:bg-pink-500/25"
    : "border-sky-400/30 bg-sky-500/10 text-sky-200 hover:bg-sky-500/25";

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  async function askQuestion(questionText: string) {
    const q = questionText.trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    setMascotState("working");

    try {
      const history = messages
        .filter((m) => !m.error && m.text.trim().length > 0)
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text.slice(0, 300) }));

      const res = await fetch("/api/records/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, tour, history }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMascotState("error");
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: data?.error || "Something went wrong querying the database.",
            error: true,
          },
        ]);
      } else {
        setMascotState("happy");
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: data.answer,
            rows: data.rows,
            recordUrl: data.recordUrl,
            recordLabel: data.recordLabel,
            mode: data.mode,
          },
        ]);
        window.setTimeout(() => setMascotState((prev) => (prev === "happy" ? "idle" : prev)), 2500);
      }
    } catch {
      setMascotState("error");
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: "Network error while querying the records database.",
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      aria-label={`Ask ${tour} records assistant`}
      className={`mx-auto max-w-4xl px-4 pt-6 pb-2`}
    >
      <div className={`overflow-hidden rounded-2xl border ${accentBorder} bg-gray-900/90 shadow-2xl backdrop-blur-sm`}>
        {/* Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-white/15"
          style={{ background: headerGradient }}
        >
          <div className="flex items-center gap-2.5">
            <span className="text-lg" aria-hidden="true">💬</span>
            <div>
              <h2
                className="text-sm font-extrabold uppercase tracking-[0.12em] leading-none"
                style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
              >
                Ask {tour} Records
              </h2>
              <p
                className="mt-0.5 text-[11px] font-medium opacity-90"
                style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
              >
                Query exact Open Era records directly from the database
              </p>
            </div>
          </div>
          <span
            className="rounded-full border border-white/30 bg-black/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
          >
            Live DB · Read-only
          </span>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Animated Tennis Mascot */}
          <TennisMascot state={mascotState} tour={tour} />

          {/* Quick suggestion chips */}
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS[tour].map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => askQuestion(s)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${accentChip}`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Conversation thread */}
          {messages.length > 0 && (
            <div className="max-h-96 space-y-3 overflow-y-auto rounded-xl border border-white/10 bg-black/30 p-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-2.5 text-sm ${
                      m.role === "user"
                        ? isWta
                          ? "bg-pink-600/80 text-white font-medium"
                          : "bg-sky-600/80 text-white font-medium"
                        : m.error
                        ? "border border-rose-500/40 bg-rose-950/40 text-rose-200"
                        : "border border-white/10 bg-gray-800/90 text-gray-100"
                    }`}
                  >
                    <p>{m.text}</p>

                    {m.rows && m.rows.length > 0 && (
                      <div className="mt-3 overflow-x-auto rounded-xl border border-white/10 bg-gray-950/70">
                        <table className="min-w-full text-xs border-collapse">
                          <tbody>
                            {m.rows.map((row) => (
                              <tr key={`${m.id}-${row.rank}-${row.label}`} className="border-b border-white/10 last:border-0">
                                <td className="px-2.5 py-1.5 text-center font-bold text-gray-400 w-8">
                                  #{row.rank}
                                </td>
                                <td className="px-2.5 py-1.5 font-semibold text-white">
                                  {row.slug && m.recordUrl?.startsWith("/records") || (row.slug && m.recordUrl?.startsWith("/wta/records")) ? (
                                    <Link
                                      href={`/players/${encodeURIComponent(row.slug)}`}
                                      className="hover:underline text-gray-100"
                                    >
                                      {row.label}
                                    </Link>
                                  ) : (
                                    row.label
                                  )}
                                </td>
                                {row.extra && (
                                  <td className="px-2.5 py-1.5 text-right text-gray-400 tabular-nums">
                                    {row.extra}
                                  </td>
                                )}
                                <td className="px-2.5 py-1.5 text-right font-extrabold text-white tabular-nums">
                                  {row.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {m.recordUrl && (
                      <div className="mt-2.5 flex items-center justify-between gap-3">
                        <Link
                          href={m.recordUrl}
                          className="text-xs font-bold underline hover:opacity-80"
                          style={{ color: isWta ? "#F4A7B9" : "#89CFF0" }}
                        >
                          {m.recordLabel || "Open full record →"}
                        </Link>
                        {m.mode && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                            {m.mode === "gemini" ? "Gemini AI" : "DB Router"}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex items-center gap-2 px-2 py-1 text-xs text-gray-400">
                  <span className="inline-block h-2 w-2 rounded-full bg-gray-400 animate-pulse" />
                  Querying {tour} database...
                </div>
              )}
            </div>
          )}

          {/* Input form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(input);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => {
                const val = e.target.value;
                setInput(val);
                if (!loading) setMascotState(val.trim() ? "typing" : "idle");
              }}
              placeholder={`Ask in English or Italian (e.g. "Most Grand Slam titles" or "Più vittorie sulla terra")...`}
              maxLength={300}
              disabled={loading}
              className="flex-1 rounded-xl border border-white/15 bg-gray-950/80 px-4 py-2.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-white/40 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              style={{
                backgroundColor: isWta ? "#db2777" : "#0284c7",
                color: "#FFFFFF",
                WebkitTextFillColor: "#FFFFFF",
              }}
              className="shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold shadow transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              Ask
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
