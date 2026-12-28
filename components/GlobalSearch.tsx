"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import Flag from "@/components/Flag";
import { tourPath, type Tour } from "@/lib/tour-path";

type PlayerResult = { id: string; name: string; ioc: string | null; href: string };
type TournamentResult = { id: number; name: string; surfaces: string[]; href: string };
type RecordResult = { title: string; href: string };
type H2HResult = { title: string; subtitle: string; href: string; iocA: string | null; iocB: string | null };

type SearchResponse = {
  tour: Tour;
  query: string;
  players: PlayerResult[];
  tournaments: TournamentResult[];
  records: RecordResult[];
  h2h: H2HResult[];
};

type NavItem = {
  key: string;
  category: "H2H" | "Player" | "Tournament" | "Record" | "Quick";
  title: string;
  subtitle?: string;
  href: string;
  ioc?: string | null;
  iocA?: string | null;
  iocB?: string | null;
};

export default function GlobalSearch({ tour }: { tour: Tour }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMac, setIsMac] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setIsMac(typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/i.test(navigator.platform));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setLoading(false);
      setActiveIndex(0);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data: SearchResponse = await res.json();
        setResults(data);
        setActiveIndex(0);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setResults(null);
        }
      } finally {
        setLoading(false);
      }
    }, 170);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, tour]);

  const quickItems = useMemo<NavItem[]>(() => {
    const examples =
      tour === "WTA"
        ? [
            { title: "Evert vs Navratilova", subtitle: "Head-to-Head", href: tourPath("/h2h/chris-evert-vs-martina-navratilova", tour) },
            { title: "Wimbledon", subtitle: "Tournament", href: tourPath("/tournaments/wimbledon", tour) },
            { title: "Match Records", subtitle: "All WTA records", href: tourPath("/records", tour) },
            { title: "WTA Rankings", subtitle: "Week-by-week from 1975", href: tourPath("/ranking", tour) },
            { title: "Seasons", subtitle: "Season summaries", href: tourPath("/seasons", tour) },
          ]
        : [
            { title: "Djokovic vs Nadal", subtitle: "Head-to-Head", href: tourPath("/h2h/novak-djokovic-vs-rafael-nadal", tour) },
            { title: "Wimbledon", subtitle: "Tournament", href: tourPath("/tournaments/wimbledon", tour) },
            { title: "Match Records", subtitle: "All ATP records", href: tourPath("/records", tour) },
            { title: "ATP Rankings", subtitle: "Reconstructed rankings", href: tourPath("/ranking", tour) },
            { title: "Seasons", subtitle: "Season summaries", href: tourPath("/seasons", tour) },
          ];
    return examples.map((item, idx) => ({
      key: `quick-${idx}`,
      category: "Quick",
      ...item,
    }));
  }, [tour]);

  const flatItems = useMemo<NavItem[]>(() => {
    if (!results) return quickItems;
    const list: NavItem[] = [];
    for (const h of results.h2h) {
      list.push({
        key: `h2h-${h.href}`,
        category: "H2H",
        title: h.title,
        subtitle: h.subtitle,
        href: h.href,
        iocA: h.iocA,
        iocB: h.iocB,
      });
    }
    for (const p of results.players) {
      list.push({
        key: `player-${p.id}`,
        category: "Player",
        title: p.name,
        subtitle: p.ioc || `${tour} Player`,
        href: p.href,
        ioc: p.ioc,
      });
    }
    for (const t of results.tournaments) {
      list.push({
        key: `tourney-${t.id}`,
        category: "Tournament",
        title: t.name,
        subtitle: t.surfaces.length ? t.surfaces.join(" · ") : `${tour} Tournament`,
        href: t.href,
      });
    }
    for (const r of results.records) {
      list.push({
        key: `record-${r.href}`,
        category: "Record",
        title: r.title,
        subtitle: `${tour} Record`,
        href: r.href,
      });
    }
    return list;
  }, [results, quickItems, tour]);

  const goTo = (href: string) => {
    setOpen(false);
    setQuery("");
    setResults(null);
    router.push(href);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!flatItems.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[activeIndex];
      if (target) goTo(target.href);
    }
  };

  const badgeClass = (cat: NavItem["category"]) => {
    switch (cat) {
      case "H2H":
        return "bg-emerald-500/20 text-emerald-300 border-emerald-400/30";
      case "Player":
        return tour === "WTA"
          ? "bg-pink-500/20 text-pink-300 border-pink-400/30"
          : "bg-sky-500/20 text-sky-300 border-sky-400/30";
      case "Tournament":
        return "bg-amber-500/20 text-amber-300 border-amber-400/30";
      case "Record":
        return "bg-violet-500/20 text-violet-300 border-violet-400/30";
      default:
        return "bg-gray-700/70 text-gray-300 border-gray-600";
    }
  };

  const showEmpty = query.trim().length >= 2 && !loading && results && flatItems.length === 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Global search"
        className={clsx(
          "inline-flex items-center gap-2 rounded-lg border border-gray-600/90 bg-gray-900/75 px-2.5 py-1.5 text-sm text-gray-200 transition-colors hover:bg-gray-700/80",
          tour === "WTA" ? "hover:border-pink-400/70" : "hover:border-yellow-400/70"
        )}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 text-gray-300" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path strokeLinecap="round" d="m20 20-3.5-3.5" />
        </svg>
        <span className="hidden sm:inline text-gray-300">Search…</span>
        <kbd className="hidden md:inline-flex items-center rounded border border-gray-600 bg-gray-800 px-1.5 py-0.5 text-[10px] font-semibold text-gray-300">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-16 backdrop-blur-sm sm:pt-24"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-gray-700 bg-gray-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Input row */}
            <div className="flex items-center gap-3 border-b border-gray-700/80 px-4 py-3">
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-gray-400" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path strokeLinecap="round" d="m20 20-3.5-3.5" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={
                  tour === "WTA"
                    ? "Search WTA player, tournament, record or 'evert vs navratilova'…"
                    : "Search ATP player, tournament, record or 'sinner vs alcaraz'…"
                }
                className="w-full bg-transparent text-sm text-white placeholder-gray-400 focus:outline-none sm:text-base"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setResults(null);
                    inputRef.current?.focus();
                  }}
                  className="rounded px-1.5 py-0.5 text-xs text-gray-400 hover:bg-gray-800 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded border border-gray-700 bg-gray-800 px-1.5 py-0.5 text-[11px] font-medium text-gray-300 hover:text-white"
              >
                ESC
              </button>
            </div>

            {/* Results list */}
            <div className="max-h-[60vh] overflow-y-auto p-2">
              {loading && (
                <div className="px-3 py-6 text-center text-sm text-gray-400">Searching {tour}…</div>
              )}

              {!loading && showEmpty && (
                <div className="px-3 py-8 text-center text-sm text-gray-400">
                  No results for <span className="font-semibold text-white">&ldquo;{query.trim()}&rdquo;</span>.
                  <div className="mt-1 text-xs text-gray-500">
                    Tip: use <span className="text-gray-300">vs</span> to compare two players directly.
                  </div>
                </div>
              )}

              {!loading && flatItems.length > 0 && (
                <div>
                  <div className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    {results ? `${tour} Results` : `Quick Links · ${tour}`}
                  </div>
                  <ul className="space-y-1">
                    {flatItems.map((item, idx) => {
                      const active = idx === activeIndex;
                      return (
                        <li key={item.key}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => goTo(item.href)}
                            className={clsx(
                              "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                              active
                                ? tour === "WTA"
                                  ? "bg-pink-600/25 text-white"
                                  : "bg-sky-600/25 text-white"
                                : "text-gray-200 hover:bg-gray-800/90"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {item.category === "Player" && item.ioc && (
                                <Flag ioc={item.ioc} className="h-3.5 w-5 shrink-0" />
                              )}
                              {item.category === "H2H" && (item.iocA || item.iocB) && (
                                <span className="inline-flex shrink-0 items-center gap-0.5">
                                  {item.iocA && <Flag ioc={item.iocA} className="h-3 w-4" />}
                                  <span className="text-[10px] text-gray-400">/</span>
                                  {item.iocB && <Flag ioc={item.iocB} className="h-3 w-4" />}
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold">{item.title}</div>
                                {item.subtitle && (
                                  <div className="truncate text-xs text-gray-400">{item.subtitle}</div>
                                )}
                              </div>
                            </div>
                            <span
                              className={clsx(
                                "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                                badgeClass(item.category)
                              )}
                            >
                              {item.category}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {/* Footer hint */}
            <div className="flex items-center justify-between border-t border-gray-800 bg-gray-950/60 px-4 py-2 text-[11px] text-gray-400">
              <span>↑↓ navigate · Enter open · Esc close</span>
              <span className="font-semibold">{tour} index</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
