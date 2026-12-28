"use client";
import { usePlayerLevel } from "@/lib/use-player-level";
import { sortPlayerLevels } from "@/lib/player-levels";

import React, { useEffect, useMemo, useState } from "react";
import type { Match } from "@/types";

const ROUND_ORDER = ["R128", "R64", "R32", "R16", "RR", "QF", "SF", "F", "W", "BR", "Unknown"];
const SURFACE_ORDER = ["Hard", "Clay", "Grass", "Carpet", "Unknown"];

const DEFAULT_FILTERS: {
  year: number | "All";
  level: string;
  surface: string;
  round: string;
  tournament: string;
} = {
  year: "All",
  level: "All",
  surface: "All",
  round: "All",
  tournament: "All",
};

interface PerformanceFilterProps {
  allMatches: Match[];
  loading?: boolean;
  error?: string | null;
  filters?: {
    year: number | "All";
    level: string;
    surface: string;
    round: string;
    tournament: string;
  };
  setFilters?: (partial: Partial<PerformanceFilterProps["filters"]>) => void;
  onFilteredChange?: (filtered: Match[]) => void;
}

export default function PerformanceFilter({
  allMatches,
  loading,
  error,
  filters: controlledFilters,
  setFilters: controlledSetFilters,
  onFilteredChange = () => {},
}: PerformanceFilterProps) {
  const levelNameFor = usePlayerLevel();
  const [localFilters, setLocalFilters] = useState<PerformanceFilterProps["filters"]>(DEFAULT_FILTERS);

  const filters = controlledFilters ?? localFilters;
  const setFilters =
    controlledSetFilters ??
    ((partial: Partial<PerformanceFilterProps["filters"]>) => {
      setLocalFilters((prev) => ({ ...prev, ...partial } as PerformanceFilterProps["filters"]));
    });

  const yearOptions = useMemo(() => {
    const ys = new Set<number>();
    allMatches.forEach((m) => {
      if (m.year != null) ys.add(m.year);
    });
    return Array.from(ys).sort((a, b) => b - a);
  }, [allMatches]);

  const levelOptions = useMemo(() => {
    const s = new Set(allMatches.map((m) => m.tourney_level ?? "Unknown"));
    return sortPlayerLevels(s);
  }, [allMatches]);

  const surfaceOptions = useMemo(() => {
    const s = new Set(allMatches.map((m) => m.surface ?? "Unknown"));
    return SURFACE_ORDER.filter((surf) => s.has(surf));
  }, [allMatches]);

  const roundOptions = useMemo(() => {
    const s = new Set(allMatches.map((m) => m.round ?? "Unknown"));
    return ROUND_ORDER.filter((r) => s.has(r));
  }, [allMatches]);

  const tournamentOptions = useMemo(() => {
    const s = new Set<string>();
    allMatches.forEach((m) => {
      if (m.tourney_name && !m.tourney_name.toLowerCase().includes("davis")) {
        s.add(m.tourney_name);
      }
    });
    return Array.from(s).sort();
  }, [allMatches]);

  const filteredMatches = useMemo(() => {
    return allMatches.filter((m) => {
      if (filters!.year !== "All" && m.year !== filters!.year) return false;
      if (filters!.level !== "All" && (m.tourney_level ?? "Unknown") !== filters!.level) return false;
      if (filters!.surface !== "All" && (m.surface ?? "Unknown") !== filters!.surface) return false;
      if (filters!.round !== "All" && (m.round ?? "Unknown") !== filters!.round) return false;
      if (filters!.tournament !== "All" && (m.tourney_name ?? "") !== filters!.tournament) return false;
      return true;
    });
  }, [allMatches, filters]);

  useEffect(() => {
    onFilteredChange(filteredMatches);
  }, [filteredMatches, onFilteredChange]);

  const hasActiveFilters =
    filters!.year !== "All" ||
    filters!.level !== "All" ||
    filters!.surface !== "All" ||
    filters!.round !== "All" ||
    filters!.tournament !== "All";

  const labelClass = "text-[11px] font-bold uppercase tracking-[0.12em] text-gray-400";
  const selectClass =
    "w-full rounded-xl border border-white/15 bg-gray-950/75 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/40 transition-colors disabled:opacity-50";

  return (
    <div className="rounded-2xl border border-white/10 bg-gray-900/75 p-4 backdrop-blur-sm shadow-lg">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Season</label>
          <select
            value={filters!.year === "All" ? "All" : String(filters!.year)}
            onChange={(e) => setFilters({ year: e.target.value === "All" ? "All" : Number(e.target.value) })}
            className={selectClass}
            disabled={loading || !!error}
          >
            <option value="All">All</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Level</label>
          <select
            value={filters!.level}
            onChange={(e) => setFilters({ level: e.target.value })}
            className={selectClass}
            disabled={loading || !!error}
          >
            <option value="All">All</option>
            {levelOptions.map((lv) => (
              <option key={lv} value={lv}>
                {levelNameFor(lv)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Surface</label>
          <select
            value={filters!.surface}
            onChange={(e) => setFilters({ surface: e.target.value })}
            className={selectClass}
            disabled={loading || !!error}
          >
            <option value="All">All</option>
            {surfaceOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Round</label>
          <select
            value={filters!.round}
            onChange={(e) => setFilters({ round: e.target.value })}
            className={selectClass}
            disabled={loading || !!error}
          >
            <option value="All">All</option>
            {roundOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Tournament</label>
          <select
            value={filters!.tournament}
            onChange={(e) => setFilters({ tournament: e.target.value })}
            className={selectClass}
            disabled={loading || !!error}
          >
            <option value="All">All</option>
            {tournamentOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {hasActiveFilters && (
        <div className="mt-3 flex justify-end border-t border-white/10 pt-2.5">
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-gray-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      )}
    </div>
  );
}
