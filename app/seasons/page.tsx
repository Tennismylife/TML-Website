"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link, { useLinkTour } from "@/components/TourLink";
import { tourPath } from "@/lib/tour-path";
import Flag from "@/components/Flag";
import { getSurfaceColor } from "@/lib/colors";

type SlamCode = "AO" | "RG" | "WIM" | "USO" | "AO-1" | "AO-2";

type SlamWinner = {
  code: SlamCode;
  tourney_date: number | string;
  winner_id?: string | number;
  winner_name: string;
  winner_ioc?: string | null;
};

interface Season {
  year: number;
  surfaces: {
    hard: number;
    grass: number;
    clay: number;
    carpet: number;
    unknown?: number;
  };
  slam_winners?: SlamWinner[];
}

const SLAM_BADGE_STYLE: Record<SlamCode, { bg: string; border: string; text: string }> = {
  AO: { bg: "rgba(56, 189, 248, 0.16)", border: "rgba(56, 189, 248, 0.45)", text: "#7dd3fc" },
  "AO-1": { bg: "rgba(56, 189, 248, 0.16)", border: "rgba(56, 189, 248, 0.45)", text: "#7dd3fc" },
  "AO-2": { bg: "rgba(56, 189, 248, 0.16)", border: "rgba(56, 189, 248, 0.45)", text: "#7dd3fc" },
  RG: { bg: "rgba(249, 115, 22, 0.16)", border: "rgba(249, 115, 22, 0.45)", text: "#fdba74" },
  WIM: { bg: "rgba(34, 197, 94, 0.16)", border: "rgba(34, 197, 94, 0.45)", text: "#86efac" },
  USO: { bg: "rgba(99, 102, 241, 0.18)", border: "rgba(99, 102, 241, 0.5)", text: "#a5b4fc" },
};

const SLAM_FULL_NAME: Record<SlamCode, string> = {
  AO: "Australian Open",
  "AO-1": "Australian Open (1)",
  "AO-2": "Australian Open (2)",
  RG: "Roland Garros",
  WIM: "Wimbledon",
  USO: "US Open",
};

const SLAM_ORDER: Record<SlamCode, number> = {
  AO: 1,
  "AO-1": 1,
  RG: 2,
  WIM: 3,
  USO: 4,
  "AO-2": 5,
};

function getTotalEvents(s: Season) {
  return (
    (s.surfaces.hard ?? 0) +
    (s.surfaces.grass ?? 0) +
    (s.surfaces.clay ?? 0) +
    (s.surfaces.carpet ?? 0) +
    (s.surfaces.unknown ?? 0)
  );
}

function getDominantPlayer(winners: SlamWinner[] = []) {
  const counts = new Map<string, number>();
  for (const w of winners) {
    if (!w.winner_name) continue;
    counts.set(w.winner_name, (counts.get(w.winner_name) ?? 0) + 1);
  }
  let topName: string | null = null;
  let topCount = 0;
  for (const [name, c] of counts.entries()) {
    if (c > topCount) {
      topName = name;
      topCount = c;
    }
  }
  if (topCount === 4) return { label: "Calendar Slam", count: 4, name: topName };
  if (topCount === 3) return { label: "3 Slams", count: 3, name: topName };
  return null;
}

export default function SeasonsPage() {
  const router = useRouter();
  const tour = useLinkTour();
  const isWta = tour === "WTA";
  const accentHex = isWta ? "#F4A7B9" : "#89CFF0";
  const accentGlow = isWta ? "rgba(244, 167, 185, 0.25)" : "rgba(137, 207, 240, 0.25)";

  const [seasons, setSeasons] = useState<Season[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDecade, setSelectedDecade] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "table">("table");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/seasons", { signal: controller.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => setSeasons(Array.isArray(data) ? data : []))
      .catch(() => setSeasons([]))
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  const decades = useMemo(() => {
    const set = new Set<number>();
    for (const s of seasons) {
      set.add(Math.floor(s.year / 10) * 10);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [seasons]);

  const stats = useMemo(() => {
    const totalSeasons = seasons.length;
    const totalEvents = seasons.reduce((sum, s) => sum + getTotalEvents(s), 0);
    const totalSlams = seasons.reduce((sum, s) => sum + (s.slam_winners?.length ?? 0), 0);
    const latestYear = seasons.length ? Math.max(...seasons.map((s) => s.year)) : null;
    const firstYear = seasons.length ? Math.min(...seasons.map((s) => s.year)) : null;
    return { totalSeasons, totalEvents, totalSlams, latestYear, firstYear };
  }, [seasons]);

  const filteredSeasons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return seasons.filter((s) => {
      if (selectedDecade !== "all") {
        const d = Math.floor(s.year / 10) * 10;
        if (String(d) !== selectedDecade) return false;
      }
      if (!q) return true;
      if (String(s.year).includes(q)) return true;
      return (s.slam_winners ?? []).some((w) => w.winner_name?.toLowerCase().includes(q));
    });
  }, [seasons, selectedDecade, query]);

  if (loading) {
    return (
      <main className="min-h-screen w-full px-4 sm:px-6 py-8 text-gray-100">
        <div className="max-w-7xl mx-auto">
          <div className="h-36 rounded-3xl bg-gray-800/60 border border-white/10 animate-pulse mb-8" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="h-64 rounded-2xl bg-gray-800/60 border border-white/10 animate-pulse" />
            ))}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen w-full px-4 sm:px-6 py-8 text-gray-100">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Hero Banner */}
        <section
          className="relative overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-gray-900 via-gray-800/95 to-gray-900 p-6 sm:p-8 shadow-2xl"
          style={{ boxShadow: `0 20px 60px -20px ${accentGlow}` }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full blur-3xl opacity-20"
            style={{ backgroundColor: accentHex }}
          />
          <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3 py-1 mb-3">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: accentHex }}
                />
                <span className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: accentHex }}>
                  {tour} Open Era Archive
                </span>
              </div>
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                Seasons
              </h1>
              <p className="mt-2 max-w-2xl text-sm sm:text-base text-gray-300">
                Browse every season from{" "}
                <span className="font-semibold text-white">{stats.firstYear ?? "1968"}</span> to{" "}
                <span className="font-semibold text-white">{stats.latestYear ?? "2026"}</span>:
                surface balance, tournament totals, and all Grand Slam champions at a glance.
              </p>
            </div>

            {/* KPI chips */}
            <div className="grid grid-cols-3 gap-3 shrink-0">
              {[
                { label: "Seasons", value: stats.totalSeasons.toLocaleString('en-US') },
                { label: "Tournaments", value: stats.totalEvents.toLocaleString('en-US') },
                { label: "Slam Titles", value: stats.totalSlams.toLocaleString('en-US') },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-2xl border border-white/10 bg-black/35 px-4 py-3 text-center backdrop-blur-sm"
                >
                  <div className="text-xl sm:text-2xl font-extrabold text-white leading-none">
                    {kpi.value}
                  </div>
                  <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-400">
                    {kpi.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Controls Bar */}
        <section className="rounded-2xl border border-white/10 bg-gray-900/80 p-4 backdrop-blur-md space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Decade pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDecade("all")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer border ${
                  selectedDecade === "all"
                    ? "border-transparent shadow-sm"
                    : "border-white/10 bg-gray-800/80 text-gray-300 hover:bg-gray-700"
                }`}
                style={
                  selectedDecade === "all"
                    ? { backgroundColor: accentHex, color: "#000000", WebkitTextFillColor: "#000000" }
                    : undefined
                }
              >
                All
              </button>
              {decades.map((d) => {
                const active = selectedDecade === String(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDecade(String(d))}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer border ${
                      active
                        ? "border-transparent shadow-sm"
                        : "border-white/10 bg-gray-800/80 text-gray-300 hover:bg-gray-700"
                    }`}
                    style={
                      active
                        ? { backgroundColor: accentHex, color: "#000000", WebkitTextFillColor: "#000000" }
                        : undefined
                    }
                  >
                    {d}s
                  </button>
                );
              })}
            </div>

            {/* Search + View Toggle */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 md:w-64">
                <svg
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter year or champion..."
                  className="w-full rounded-xl border border-white/15 bg-gray-950/70 pl-9 pr-3 py-1.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-white/35"
                />
              </div>
              <div className="inline-flex rounded-xl border border-white/15 bg-gray-950/70 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  aria-label="Timeline view"
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    viewMode === "table" ? "bg-white/15 text-white" : "text-gray-400 hover:text-white"
                  }`}
                >
                  Timeline
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  aria-label="Grid view"
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    viewMode === "grid" ? "bg-white/15 text-white" : "text-gray-400 hover:text-white"
                  }`}
                >
                  Cards
                </button>
              </div>
            </div>
          </div>

          {/* Legend & Count */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              {(["hard", "clay", "grass", "carpet"] as const).map((s) => (
                <div key={s} className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: getSurfaceColor(s) }}
                  />
                  <span className="capitalize text-gray-300 font-medium">{s}</span>
                </div>
              ))}
            </div>
            <span className="text-gray-400">
              Showing <span className="font-semibold text-white">{filteredSeasons.length}</span> of {seasons.length} seasons
            </span>
          </div>
        </section>

        {/* Empty state */}
        {filteredSeasons.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-gray-900/60 p-12 text-center">
            <p className="text-gray-300 font-semibold">No seasons match your filters.</p>
            <button
              type="button"
              onClick={() => {
                setSelectedDecade("all");
                setQuery("");
              }}
              className="mt-3 rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : viewMode === "grid" ? (
          /* Cards Grid View */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filteredSeasons.map((season) => {
              const total = getTotalEvents(season);
              const winners = [...(season.slam_winners ?? [])].sort(
                (a, b) => (SLAM_ORDER[a.code] ?? 9) - (SLAM_ORDER[b.code] ?? 9)
              );
              const dominant = getDominantPlayer(winners);

              const surfaceSlices = (["hard", "clay", "grass", "carpet"] as const)
                .map((key) => ({
                  key,
                  count: season.surfaces[key] ?? 0,
                  pct: total ? ((season.surfaces[key] ?? 0) / total) * 100 : 0,
                  color: getSurfaceColor(key),
                }))
                .filter((s) => s.count > 0);

              return (
                <Link
                  key={season.year}
                  href={`/seasons/${season.year}`}
                  className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-gray-800/90 to-gray-900/95 shadow-lg transition-all duration-200 hover:-translate-y-1 hover:border-white/30 hover:shadow-2xl"
                >
                  {/* Top proportional surface strip */}
                  <div className="flex h-1.5 w-full bg-gray-800">
                    {surfaceSlices.map((s) => (
                      <div
                        key={s.key}
                        style={{ width: `${s.pct}%`, backgroundColor: s.color }}
                      />
                    ))}
                  </div>

                  <div className="flex flex-col flex-1 p-4">
                    {/* Header: Year + Events */}
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-2xl font-extrabold tracking-tight text-white group-hover:text-sky-200 transition-colors">
                            {season.year}
                          </h2>
                          {dominant && (
                            <span
                              className="rounded-full border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300"
                              title={dominant.name ?? undefined}
                            >
                              ★ {dominant.label}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {total} tournament{total !== 1 ? "s" : ""}
                        </p>
                      </div>
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-300 transition-all group-hover:translate-x-0.5 group-hover:bg-white/15 group-hover:text-white">
                        →
                      </span>
                    </div>

                    {/* Sleek surface bar */}
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-700/70 mb-2">
                      {surfaceSlices.map((s) => (
                        <div
                          key={s.key}
                          style={{ width: `${s.pct}%`, backgroundColor: s.color }}
                          title={`${s.key}: ${s.count}`}
                        />
                      ))}
                    </div>

                    {/* Compact surface numbers */}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-300 mb-4">
                      {surfaceSlices.map((s) => (
                        <span key={s.key} className="inline-flex items-center gap-1 capitalize">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          {s.key[0].toUpperCase()} {s.count}
                        </span>
                      ))}
                    </div>

                    {/* Grand Slam winners */}
                    <div className="mt-auto space-y-1.5">
                      {winners.length > 0 ? (
                        winners.map((sw) => {
                          const style = SLAM_BADGE_STYLE[sw.code] ?? SLAM_BADGE_STYLE.AO;
                          return (
                            <div
                              key={`${season.year}-${sw.code}-${sw.tourney_date}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/25 px-2.5 py-1.5"
                            >
                              <span
                                style={{
                                  backgroundColor: style.bg,
                                  borderColor: style.border,
                                  color: style.text,
                                }}
                                className="shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wide"
                              >
                                {SLAM_FULL_NAME[sw.code] ?? sw.code}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0">
                                {sw.winner_ioc ? (
                                  <Flag ioc={sw.winner_ioc} className="w-4 h-3 shrink-0" />
                                ) : (
                                  <span className="text-xs shrink-0">🏳️</span>
                                )}
                                <span
                                  className="text-xs font-semibold text-gray-100 truncate"
                                  title={sw.winner_name}
                                >
                                  {sw.winner_name}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="rounded-xl border border-white/5 bg-black/20 px-3 py-2 text-center text-xs text-gray-500">
                          No Grand Slam winners recorded
                        </div>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          /* Compact Timeline Table View */
          <div className="overflow-x-auto rounded-2xl border border-white/15 bg-gray-900/90 shadow-xl">
            <style>{`.seasons-timeline-th { color: #FFFFFF !important; -webkit-text-fill-color: #FFFFFF !important; }`}</style>
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr
                  style={{
                    background: isWta
                      ? "linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)"
                      : "linear-gradient(90deg, #0284c7 0%, #0369a1 50%, #0284c7 100%)",
                  }}
                >
                  {["Year", "Events", "Surface Mix", "Australian Open", "Roland Garros", "Wimbledon", "US Open"].map((h) => (
                    <th
                      key={h}
                      style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
                      className="seasons-timeline-th border-b border-white/20 px-3 py-2.5 text-left first:text-center font-extrabold tracking-wide whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredSeasons.map((season) => {
                  const total = getTotalEvents(season);
                  const winners = season.slam_winners ?? [];
                  const findWinner = (codes: SlamCode[]) =>
                    winners.filter((w) => codes.includes(w.code));

                  const renderWinnerCell = (list: SlamWinner[]) => {
                    if (list.length === 0) return <span className="text-gray-600">—</span>;
                    return (
                      <div className="flex flex-col gap-1">
                        {list.map((sw) => (
                          <div key={`${season.year}-${sw.code}-${sw.tourney_date}`} className="flex items-center gap-1.5 whitespace-nowrap">
                            {sw.winner_ioc && <Flag ioc={sw.winner_ioc} className="w-4 h-3 shrink-0" />}
                            <span className="text-xs font-medium text-gray-100">{sw.winner_name}</span>
                          </div>
                        ))}
                      </div>
                    );
                  };

                  return (
                    <tr
                      key={season.year}
                      onClick={() => router.push(tourPath(`/seasons/${season.year}`, tour))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          router.push(tourPath(`/seasons/${season.year}`, tour));
                        }
                      }}
                      tabIndex={0}
                      role="link"
                      aria-label={`Open ${season.year} season`}
                      className="border-b border-white/10 hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none transition-colors cursor-pointer"
                    >
                      <td className="px-3 py-2.5 text-center">
                        <Link
                          href={`/seasons/${season.year}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-extrabold text-white hover:underline"
                          style={{ color: accentHex }}
                        >
                          {season.year}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-gray-300 text-xs">{total}</td>
                      <td className="px-3 py-2.5 w-44">
                        {(() => {
                          const slices = ([
                            { key: "hard", label: "H" },
                            { key: "clay", label: "C" },
                            { key: "grass", label: "G" },
                            { key: "carpet", label: "Ca" },
                          ] as const)
                            .map((s) => ({
                              ...s,
                              count: season.surfaces[s.key] ?? 0,
                              color: getSurfaceColor(s.key),
                            }))
                            .filter((s) => s.count > 0);
                          return (
                            <div className="flex flex-col gap-1.5">
                              <div className="flex h-2.5 w-40 overflow-hidden rounded-full bg-gray-700/80">
                                {slices.map((s) => (
                                  <div
                                    key={s.key}
                                    style={{
                                      width: `${total ? (s.count / total) * 100 : 0}%`,
                                      backgroundColor: s.color,
                                    }}
                                    title={`${s.key}: ${s.count}`}
                                  />
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-semibold text-gray-200 whitespace-nowrap">
                                {slices.map((s) => (
                                  <span
                                    key={s.key}
                                    className="inline-flex items-center gap-1"
                                    title={`${s.key}: ${s.count}`}
                                  >
                                    <span
                                      className="h-2 w-2 rounded-full shrink-0"
                                      style={{ backgroundColor: s.color }}
                                    />
                                    <span>{s.count}</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2.5">{renderWinnerCell(findWinner(["AO", "AO-1", "AO-2"]))}</td>
                      <td className="px-3 py-2.5">{renderWinnerCell(findWinner(["RG"]))}</td>
                      <td className="px-3 py-2.5">{renderWinnerCell(findWinner(["WIM"]))}</td>
                      <td className="px-3 py-2.5">{renderWinnerCell(findWinner(["USO"]))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
