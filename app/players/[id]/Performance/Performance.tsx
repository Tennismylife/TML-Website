"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { Match } from "@/types";
import { useLinkTour } from "@/components/TourLink";
import PerformanceFilter from "./PerformanceFilter";
import PieStatChart from "./PieStatChart";
import PerformanceCalculations, { type StatRow } from "./PerformanceCalculations";

interface PerformanceProps {
  playerId: string;
}

function SectionCard({
  title,
  subtitle,
  gradient,
  children,
}: {
  title: string;
  subtitle?: string;
  gradient: string;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="overflow-hidden rounded-2xl border border-white/10 bg-gray-900/90 shadow-xl backdrop-blur-sm"
    >
      <div
        className="flex items-center justify-between px-5 py-3 border-b border-white/15"
        style={{ background: gradient }}
      >
        <h3
          className="text-sm font-extrabold uppercase tracking-[0.14em]"
          style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
        >
          {title}
        </h3>
        {subtitle && (
          <span
            className="text-[11px] font-semibold opacity-90"
            style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
          >
            {subtitle}
          </span>
        )}
      </div>
      <div className="p-5">{children}</div>
    </motion.div>
  );
}

function StatBarList({ rows }: { rows: StatRow[] }) {
  if (rows.length === 0) {
    return <div className="py-6 text-center text-sm text-gray-500">No matches in this split.</div>;
  }

  return (
    <div className="space-y-3">
      {rows.map((r) => {
        const barColor =
          r.winPct >= 70
            ? "linear-gradient(90deg, #10b981, #34d399)"
            : r.winPct >= 50
            ? "linear-gradient(90deg, #0ea5e9, #38bdf8)"
            : "linear-gradient(90deg, #e11d48, #fb7185)";

        return (
          <div key={r.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-gray-200 truncate">{r.label}</span>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="text-emerald-400 font-bold">{r.W}W</span>
                <span className="text-rose-400 font-bold">{r.L}L</span>
                <span className="w-12 text-right font-extrabold text-white">
                  {r.winPct.toFixed(1)}%
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-800 border border-white/5">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(r.winPct, r.matches > 0 ? 2 : 0)}%` }}
                transition={{ duration: 0.55, ease: "easeOut" }}
                className="h-full rounded-full"
                style={{ background: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PerformanceSkeleton() {
  return (
    <div className="mt-6 space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-2xl bg-gray-800/70 border border-white/10 animate-pulse" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-72 rounded-2xl bg-gray-800/70 border border-white/10 animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export default function Performance({ playerId }: PerformanceProps) {
  const tour = useLinkTour();
  const isWta = tour === "WTA";
  const headerGradient = isWta
    ? "linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)"
    : "linear-gradient(90deg, #0284c7 0%, #0369a1 50%, #0284c7 100%)";
  const accentHex = isWta ? "#F4A7B9" : "#89CFF0";

  const [allMatches, setAllMatches] = useState<Match[]>([]);
  const [filtered, setFiltered] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let abort = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`/api/players/performance?id=${encodeURIComponent(playerId)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: Match[] = await res.json();
        if (!abort) setAllMatches(data);
      } catch {
        if (!abort) setError("Error loading match performance data.");
      } finally {
        if (!abort) setLoading(false);
      }
    })();
    return () => {
      abort = true;
    };
  }, [playerId]);

  const { summary, perfRows, surfaceRows, roundsRows, matchupRows, durationRows, pressureRows } =
    PerformanceCalculations({ filtered, playerId });

  const { setsRows, rankingsRows } = pressureRows;

  return (
    <section className="p-4 space-y-6">
      <PerformanceFilter
        allMatches={allMatches}
        loading={loading}
        error={error}
        onFilteredChange={setFiltered}
      />

      {loading && <PerformanceSkeleton />}
      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-center text-rose-300 font-semibold">
          {error}
        </div>
      )}

      {!loading && !error && (
        <div className="space-y-6">
          {/* Hero KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                label: "Record (W–L)",
                value: `${summary.W}–${summary.L}`,
                sub: `${summary.matches} matches`,
                accent: "#FFFFFF",
              },
              {
                label: "Win Rate",
                value: `${summary.winPct.toFixed(1)}%`,
                sub: "Overall efficiency",
                accent: summary.winPct >= 60 ? "#34d399" : summary.winPct >= 50 ? accentHex : "#fb7185",
              },
              {
                label: "Titles / Finals",
                value: `${summary.titles} / ${summary.finals}`,
                sub: summary.finals > 0 ? `${((summary.titles / summary.finals) * 100).toFixed(0)}% conversion` : "No finals",
                accent: "#facc15",
              },
              {
                label: "Current Streak",
                value: summary.currentStreakType ? `${summary.currentStreakType}${summary.currentStreakLen}` : "—",
                sub: "Latest run",
                accent: summary.currentStreakType === "W" ? "#34d399" : summary.currentStreakType === "L" ? "#fb7185" : "#94a3b8",
              },
              {
                label: "Best Win Streak",
                value: `${summary.bestWinStreak}`,
                sub: `Longest loss: ${summary.worstLossStreak}`,
                accent: "#34d399",
              },
              {
                label: "Avg Duration",
                value: summary.avgMinutes ? `${summary.avgMinutes}m` : "—",
                sub: "Per match",
                accent: accentHex,
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-2xl border border-white/10 bg-gradient-to-b from-gray-800/80 to-gray-900/95 p-4 text-center shadow-lg"
              >
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">
                  {kpi.label}
                </div>
                <div
                  className="mt-1.5 text-2xl font-extrabold tabular-nums leading-none"
                  style={{ color: kpi.accent }}
                >
                  {kpi.value}
                </div>
                <div className="mt-1.5 text-[11px] text-gray-400">{kpi.sub}</div>
              </div>
            ))}
          </div>

          {/* Recent Form + Dominance Highlights */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-gray-900/80 px-5 py-3.5">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">
                  Recent Form (Last 10)
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  {summary.last10.filter(Boolean).length}W – {summary.last10.filter((x) => !x).length}L in last {summary.last10.length}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {summary.last10.length === 0 ? (
                  <span className="text-xs text-gray-500">—</span>
                ) : (
                  summary.last10.map((won, i) => (
                    <span
                      key={i}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-extrabold text-white shadow ${
                        won ? "bg-emerald-600" : "bg-rose-600"
                      }`}
                    >
                      {won ? "W" : "L"}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 rounded-2xl border border-white/10 bg-gray-900/80 px-4 py-3 text-center">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  Bagels (6-0)
                </div>
                <div className="mt-1 text-base font-extrabold tabular-nums">
                  <span className="text-emerald-400">{summary.bagelsWon}</span>
                  <span className="mx-1 text-gray-600">/</span>
                  <span className="text-rose-400">{summary.bagelsLost}</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  Comebacks
                </div>
                <div className="mt-1 text-base font-extrabold text-amber-300 tabular-nums">
                  {summary.comebacks}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  Straight-Set W
                </div>
                <div className="mt-1 text-base font-extrabold text-sky-300 tabular-nums">
                  {summary.straightSetWins}
                </div>
              </div>
            </div>
          </div>

          {/* Donuts: Levels & Surfaces */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard title="Levels" subtitle={`${perfRows.length} splits`} gradient={headerGradient}>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {perfRows.map((r) => (
                  <div
                    key={r.key}
                    className="rounded-xl border border-white/5 bg-black/25 p-3 text-center"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-300 mb-1 truncate" title={r.label}>
                      {r.label}
                    </h4>
                    <PieStatChart W={r.W} L={r.L} compact />
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard title="Surfaces" subtitle={`${surfaceRows.length} surfaces`} gradient={headerGradient}>
              <div className="grid grid-cols-2 gap-4">
                {surfaceRows.map((r) => (
                  <div
                    key={r.key}
                    className="rounded-xl border border-white/5 bg-black/25 p-3 text-center"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-300 mb-1">
                      {r.label}
                    </h4>
                    <PieStatChart W={r.W} L={r.L} />
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          {/* Horizontal Bar Splits: Pressure/Sets & Rankings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard title="Pressure & Sets" subtitle="Clutch performance" gradient={headerGradient}>
              <StatBarList rows={setsRows} />
            </SectionCard>

            <SectionCard title="By Opponent Ranking" subtitle="Tier breakdown" gradient={headerGradient}>
              <StatBarList rows={rankingsRows} />
            </SectionCard>
          </div>

          {/* New Splits: Rounds, Matchup/Style & Duration */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <SectionCard title="By Round" subtitle="Draw depth" gradient={headerGradient}>
              <StatBarList rows={roundsRows} />
            </SectionCard>

            <SectionCard title="Matchup & Style" subtitle="Hand, seed & entry" gradient={headerGradient}>
              <StatBarList rows={matchupRows} />
            </SectionCard>

            <SectionCard title="Match Duration" subtitle="By length" gradient={headerGradient}>
              <StatBarList rows={durationRows} />
            </SectionCard>
          </div>
        </div>
      )}
    </section>
  );
}
