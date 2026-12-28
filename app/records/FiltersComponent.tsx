"use client";
import { useTourRouter as useRouter, currentTourPath } from "@/lib/tour-navigation";

import React from 'react';
import { Dispatch, SetStateAction, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { keyFromParamLabel } from '@/lib/levels';
import { recordTourPath } from '@/lib/record-tour-path';
import { useRecordsTour } from './AtpRecordCommentary';

const SURFACE_LIST = ["Hard", "Clay", "Grass", "Carpet"];
const ROUND_LIST = ["R128", "R64", "R32", "R16", "QF", "SF", "F"];
const BEST_OF_LIST = [3, 5, 1];

interface FiltersComponentProps {
  selectedSurfaces: Set<string>;
  setSelectedSurfaces: Dispatch<SetStateAction<Set<string>>>;
  selectedLevels: Set<string>;
  setSelectedLevels: Dispatch<SetStateAction<Set<string>>>;
  selectedRounds: string;
  setSelectedRounds: Dispatch<SetStateAction<string>>;
  selectedBestOf: number | null;
  setSelectedBestOf: Dispatch<SetStateAction<number | null>>;
  activeTab: string;
  activeSubTab?: string;
}

function FilterButton({
  isActive,
  onClick,
  tour,
  children,
}: {
  isActive: boolean;
  onClick: () => void;
  tour?: string;
  children: React.ReactNode;
}) {
  const isWta = tour === "WTA";
  const activeBg = isWta ? "#db2777" : "#0284c7";
  const activeShadow = isWta ? "0 0 14px rgba(219, 39, 119, 0.35)" : "0 0 14px rgba(2, 132, 199, 0.35)";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      style={
        isActive
          ? { backgroundColor: activeBg, color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF", boxShadow: activeShadow }
          : undefined
      }
      className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold border transition-all duration-150 flex items-center gap-2 cursor-pointer ${
        isActive
          ? "border-transparent"
          : "bg-gray-800/75 border-white/10 text-gray-300 hover:bg-white/10 hover:text-white hover:border-white/25"
      }`}
    >
      {children}
    </button>
  );
}

export default function FiltersComponent({
  selectedSurfaces,
  setSelectedSurfaces,
  selectedLevels,
  setSelectedLevels,
  selectedRounds,
  setSelectedRounds,
  selectedBestOf,
  setSelectedBestOf,
  activeTab,
  activeSubTab,
}: FiltersComponentProps) {
  const tour = useRecordsTour();
  const router = useRouter();
  const searchParams = useSearchParams();
  const lastAppliedQS = useRef<string | null>(null);
  // Persist the last canonical query we applied across navigations so an in-memory ref reset
  // doesn't cause repeated normalization (common when router.replace remounts the component).
  const STORAGE_KEY = "records-last-applied-canon";

  const surfaceEmojis: Record<string, string> = {
    Hard: "🟦",
    Clay: "🟧",
    Grass: "🟩",
    Carpet: "🟪",
  };

  const levelList = ["G", "M", "F", "A", "250", "500", "D"];
  const levelNames: Record<string, string> = {
    G: "Grand Slam",
    M: "Masters 1000",
    F: "ATP Finals",
    500: "500",
    250: "250",
    A: "Others",
    D: "Davis Cup",
  };

  const isSeasonsOrSame = activeTab === "same" || activeTab === "seasons";
  const isAtAgeLike = activeTab === "atage" || activeTab === "ageofnth";
  const hideRoundAndBestOfSubtabs = ["oldest","youngest","oldestWinners","youngestWinners","oldestTitleWinners","youngestTitleWinners","oldest-winners","youngest-winners","oldest-title-winners","youngest-title-winners"];

  const shouldShowFilter = (filter: "levels" | "rounds" | "bestOf" | "surfaces") => {
    // Percentage → tutti i filtri attivi
    if (activeTab === "percentage") return true;

    // H2H Count → tutti i filtri attivi
    if (activeTab === "h2h" && activeSubTab === "count") return true;

    // Streak → wins
    if (activeTab === "streak" && activeSubTab === "wins") return true;

    // Streak → round
    if (activeTab === "streak" && activeSubTab === "round") {
      return ["levels", "surfaces", "rounds"].includes(filter);
    }

    // Ages → oldest / youngest
    if (activeTab === "ages" && (activeSubTab === "oldest" || activeSubTab === "youngest" || activeSubTab === "oldestMainDraw" || activeSubTab === "youngestMainDraw")) {
      return ["levels", "surfaces", "rounds"].includes(filter);
    }

    // Wins, Played, Ages, Percentage → tutti i filtri visibili (eccetto subtab che nascondono round/bestOf)
    if (
      ["wins","played"].includes(activeTab) || 
      activeTab === "ages" || 
      (activeTab === "seasons" && ["wins","played","percentage"].includes(activeSubTab || "")) ||
      (isAtAgeLike && ["wins","played"].includes(activeSubTab || ""))
    ) {
      if (hideRoundAndBestOfSubtabs.includes(activeSubTab || "") && (filter === "rounds" || filter === "bestOf")) return false;
      return true;
    }

    // Entries / Titles → Level e Surface
    if (
      ["entries","titles"].includes(activeTab) || 
      (isSeasonsOrSame && ["entries","titles"].includes(activeSubTab || "")) ||
      (isAtAgeLike && ["entries","titles"].includes(activeSubTab || "")) ||
      (activeTab === "neededto" && activeSubTab === "titles")
    ) {
      return ["levels","surfaces"].includes(filter);
    }

    // Count / Rounds → Level, Surface, Round
    if (activeTab === "count" || activeTab === "rounds") {
      return ["levels","surfaces","rounds"].includes(filter);
    }

    // Timespan
    if (activeTab === "timespan") {
      if (["entries","titles"].includes(activeSubTab || "")) return ["levels","surfaces"].includes(filter);
      if (activeSubTab === "rounds") return ["levels","surfaces","rounds"].includes(filter);
    }

    // Roundsonentries
    if (activeTab === "roundsonentries") {
      if (activeSubTab === "titles") return ["levels","surfaces"].includes(filter);
      if (activeSubTab === "round" ) return ["levels","surfaces","rounds"].includes(filter);
    }

    // Same / Seasons
    if (isSeasonsOrSame) {
      if (["wins","played","percentage"].includes(activeSubTab || "")) return true;
      if (["entries","titles"].includes(activeSubTab || "")) return ["levels","surfaces"].includes(filter);
      if (activeSubTab === "round" ) return ["levels","surfaces","rounds"].includes(filter);
    }

    // ATAge / AgeOfNth
    if (isAtAgeLike) {
      if (["entries","titles"].includes(activeSubTab || "")) return ["levels","surfaces"].includes(filter);
      if (["slam","slams"].includes(activeSubTab || "")) return ["surfaces","rounds"].includes(filter);
      if (activeSubTab === "round" ) return ["levels","surfaces","rounds"].includes(filter);
    }

    // CounterSeasons → rounds subtab
    if (activeTab === "counterseasons" && activeSubTab === "round") {
      return ["levels","surfaces","rounds"].includes(filter);
    }

    // CounterSeasons → titles subtab
    if (activeTab === "counterseasons" && activeSubTab === "titles") {
      return ["levels","surfaces"].includes(filter);
    }

    // CounterSeasons → wins subtab
    if (activeTab === "counterseasons" && activeSubTab === "wins") {
      return ["levels","surfaces","bestOf","rounds"].includes(filter);
    }

    return false;
  };

  const showLevels = shouldShowFilter("levels");
  const showRounds = shouldShowFilter("rounds");
  const showBestOf = shouldShowFilter("bestOf");
  const showSurfaces = shouldShowFilter("surfaces");

  const showAllRounds = !(
    (isAtAgeLike && activeSubTab === "round") ||
    (activeTab === "same" && activeSubTab === "round") ||
    (activeTab === "seasons" && activeSubTab === "round") ||
    (activeTab === "timespan" && activeSubTab === "rounds") ||
    (activeTab === "roundsonentries" && activeSubTab === "round") ||
    (activeTab === "counterseasons" && activeSubTab === "round") ||
    (activeTab === "streak" && activeSubTab === "round") ||
    activeTab === "count"
  );

  const filteredLevelList = levelList.filter(l => {
    if (isAtAgeLike && activeSubTab === "wins") return true;
    if (["count","entries","titles","timespan","roundsonentries","round","same"].includes(activeTab) && l === "D") return false;
    if (activeTab === 'ages' && l === 'D') return false;
    if (activeTab === "seasons" && ["entries","titles","round"].includes(activeSubTab || "") && l === "D") return false;
    if (activeTab === "seasons" && activeSubTab === "titles" && l === "F") return false;
    if (isAtAgeLike && ["entries","titles","round"].includes(activeSubTab || "") && l === "D") return false;
    if (activeTab === "neededto" && activeSubTab === "titles" && l === "D") return false;
    if (activeTab === "counterseasons" && ["round","titles"].includes(activeSubTab || "") && l === "D") return false;
    if (activeTab === "streak" && activeSubTab === "round" && l === "D") return false;
    return true;
  });

  useEffect(() => {
    const surfaces = searchParams?.getAll("surface") ?? [];
    const levelParams = searchParams?.getAll("level") ?? [];
    const rounds = searchParams?.get("round") ?? "";
    const bestOf = searchParams?.get("bestOf") ? Number(searchParams?.get("bestOf")) : null;

    // Map level param labels (e.g. "Grand-Slam") back to keys (e.g. 'G') so the UI highlighting works
    const levelKeys = levelParams.map(p => {
      const k = keyFromParamLabel(p);
      return k || String(p).toUpperCase();
    });

    // Normalize surface values to Title Case for UI highlighting (e.g., 'clay' -> 'Clay')
    const surfaceTitles = surfaces.map(s => typeof s === 'string' ? (s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()) : s);

    setSelectedSurfaces(new Set(surfaceTitles));
    setSelectedLevels(new Set(levelKeys));

    setSelectedRounds(rounds || (activeTab === 'timespan' && activeSubTab === 'rounds' ? 'F' : ''));
    setSelectedBestOf(bestOf);
  }, [searchParams, activeTab, activeSubTab]);

  useEffect(() => {
    const params = new URLSearchParams();
    // Use Title Case surface param values in the URL (e.g. "Hard") so they match UI labels
    Array.from(selectedSurfaces).sort().forEach(s => params.append("surface", String(s).charAt(0).toUpperCase() + String(s).slice(1).toLowerCase()));
    // Use single-letter level code (e.g. 'G') in the URL
    Array.from(selectedLevels).sort().forEach(l => params.append("level", String(l).toUpperCase()));
    if (selectedRounds) params.set("round", String(selectedRounds).toUpperCase());
    // If we're on CounterSeasons → round subtab and URL has no round, preselect Finals (F)
    if (activeTab === 'counterseasons' && activeSubTab === 'round' && !(searchParams?.get('round'))) {
      params.set('round', 'F');
    }
    // If we're on Timespan → rounds subtab and URL has no round, preselect Finals (F)
    if (activeTab === 'timespan' && activeSubTab === 'rounds' && !(searchParams?.get('round'))) {
      params.set('round', 'F');
    }
    if (selectedBestOf !== null) params.set("bestOf", selectedBestOf.toString());

    // Preserve incoming tab/subtab value but normalize to use only `subtab` in the URL
    // If an older client provided `tab` we convert it to `subtab` and do NOT write `tab`.
    const incomingTabKey = searchParams?.has("subtab") ? "subtab" : (searchParams?.has("tab") ? "tab" : null);
    let incomingSubtab: string | null = null;
    if (incomingTabKey) {
      const incomingValue = searchParams?.get(incomingTabKey);
      if (incomingValue) {
        // Normalize to canonical `subtab` key only
        params.set("subtab", incomingValue);
        incomingSubtab = incomingValue;
      }
    }
    // NOTE: do NOT write activeSubTab as a default into the URL here,
    // to avoid overwriting a subtab coming from another client.
    // The Tabs component should write the subtab when the user explicitly selects one.

    // Remove any legacy `record` and `tab` params from the query params - we'll encode them in the pathname/subtab
    params.delete("record");
    params.delete("tab");

    const canonicalize = (uParams: URLSearchParams) => {
      const map = new Map<string, string[]>();
      for (const [k, v] of uParams.entries()) {
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(v);
      }
      const parts: string[] = [];
      const keys = Array.from(map.keys()).sort();
      for (const k of keys) {
        const vals = map.get(k)!.slice().sort();
        for (const v of vals) parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
      }
      return parts.join("&");
    };

    const newCanon = canonicalize(params);
    const currentCanon = canonicalize(new URLSearchParams(window.location.search));
    // Use the activeTab and activeSubTab props directly (they come from server-side canonical resolution)
    // instead of parsing the pathname, which can be a canonical alias
    const resolvedSubtab = activeSubTab || incomingSubtab || null;
    const newPath = `/records/${encodeURIComponent(activeTab)}${resolvedSubtab ? `/${encodeURIComponent(resolvedSubtab)}` : ""}`;

    const desiredSearch = newCanon ? `?${newCanon}` : "";
    const desiredHref = `${window.location.origin}${newPath}${desiredSearch}`;

    const debugMode = new URLSearchParams(window.location.search).has("__debug");
    if (debugMode) {
      console.log("[filters-debug] effect start", {
        selectedSurfaces: Array.from(selectedSurfaces).sort(),
        selectedLevels: Array.from(selectedLevels).sort(),
        selectedRounds,
        selectedBestOf,
        incomingSearch: window.location.search,
      });
      console.log("[filters-debug] desiredHref:", desiredHref);
      console.log("[filters-debug] currentHref:", window.location.href);
      console.log("[filters-debug] newCanon:", newCanon, "currentCanon:", currentCanon);
    }

    // If the full href already matches, nothing to do
    if (window.location.href === desiredHref) {
      if (debugMode) console.log("[filters-debug] hrefs equal - skip replace");
      return;
    }

    // Compare current filter values as sets to avoid replacing when values already match
    const currentParams = new URLSearchParams(window.location.search);
    const setFromParams = (key: string) => new Set(currentParams.getAll(key));
    const currentSurfaces = setFromParams("surface");
    const currentLevels = setFromParams("level");
    const currentRound = currentParams.get("round") || "";
    const currentBestOf = currentParams.get("bestOf") ? Number(currentParams.get("bestOf")) : null;

    const setsEqual = (a: Set<string>, b: Set<string>) => {
      if (a.size !== b.size) return false;
      for (const x of a) if (!b.has(x)) return false;
      return true;
    };

    // Check sessionStorage to avoid repeating a normalization across navigations/remounts
    let storedCanon: string | null = null;
    try {
      storedCanon = sessionStorage.getItem(STORAGE_KEY);
      if (debugMode) console.log("[filters-debug] storedCanon:", storedCanon);
    } catch (e) {
      if (debugMode) console.warn("[filters-debug] sessionStorage unavailable", e);
    }

    if (window.location.pathname === newPath && setsEqual(currentSurfaces, selectedSurfaces) && setsEqual(currentLevels, selectedLevels) && currentRound === selectedRounds && currentBestOf === selectedBestOf) {
      // If the canonical strings differ (ordering/canonicalization), do a single replace to normalize, otherwise skip
      if (currentCanon === newCanon) {
        if (debugMode) console.log("[filters-debug] values equal and canon equal - skip replace");
        return;
      }

      // If we've already stored that we applied this canonicalization, skip doing it again
      if (storedCanon === newCanon) {
        if (debugMode) console.log("[filters-debug] canon already normalized in session - skip replace");
        return;
      }

      if (debugMode) console.log("[filters-debug] values equal but canon differs - normalizing once");

      try {
        sessionStorage.setItem(STORAGE_KEY, newCanon);
      } catch (e) {
        if (debugMode) console.warn("[filters-debug] failed to write sessionStorage", e);
      }

      lastAppliedQS.current = newCanon;
      try {
        if (typeof window !== 'undefined') window.history.replaceState(null, '', newPath + desiredSearch);
      } catch (e) {
        try { router.replace(newPath + desiredSearch); } catch {}
      }
      return;
    }

    // Avoid repeating the same replacement multiple times
    if (lastAppliedQS.current === newCanon || storedCanon === newCanon) {
      if (debugMode) console.log("[filters-debug] already applied canonical qs - skip");
      return;
    }

    // Apply replacement once and remember it *before* calling replace to avoid loops
    try {
      sessionStorage.setItem(STORAGE_KEY, newCanon);
    } catch (e) {
      if (debugMode) console.warn("[filters-debug] failed to write sessionStorage", e);
    }
    lastAppliedQS.current = newCanon;
    if (debugMode) console.log("[filters-debug] performing replace ->", newPath + desiredSearch);
    try {
      if (typeof window !== 'undefined') window.history.replaceState(null, '', currentTourPath(newPath + desiredSearch));
    } catch (e) {
      try { router.replace(newPath + desiredSearch); } catch {}
    }
  }, [selectedSurfaces, selectedLevels, selectedRounds, selectedBestOf, activeTab, activeSubTab, searchParams, router, tour]);

  const surfaceColors: Record<string, string> = {
    Hard: "#38bdf8",
    Clay: "#f97316",
    Grass: "#22c55e",
    Carpet: "#a855f7",
  };

  const selectSurface = (surface: string) =>
    setSelectedSurfaces(prev => (prev.size === 1 && prev.has(surface) ? new Set() : new Set([surface])));
  const selectLevel = (level: string) =>
    setSelectedLevels(prev => (prev.size === 1 && prev.has(level) ? new Set() : new Set([level])));

  const hasAnyActive =
    selectedSurfaces.size > 0 ||
    selectedLevels.size > 0 ||
    selectedRounds !== "" ||
    selectedBestOf !== null;

  const resetAllFilters = () => {
    setSelectedSurfaces(new Set());
    setSelectedLevels(new Set());
    setSelectedRounds("");
    setSelectedBestOf(null);
  };

  return (
    <div className="mb-5 rounded-2xl border border-white/10 bg-gray-900/80 p-4 shadow-xl backdrop-blur-sm text-gray-100 space-y-3">
      {showSurfaces && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Surface
          </span>
          <div className="flex flex-wrap gap-2">
            <FilterButton
              tour={tour}
              isActive={selectedSurfaces.size === 0}
              onClick={() => setSelectedSurfaces(new Set())}
            >
              All
            </FilterButton>
            {SURFACE_LIST.map(surface => (
              <FilterButton
                key={surface}
                tour={tour}
                isActive={selectedSurfaces.has(surface)}
                onClick={() => selectSurface(surface)}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: surfaceColors[surface] }}
                />
                <span>{surface}</span>
              </FilterButton>
            ))}
          </div>
        </div>
      )}

      {showLevels && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Level
          </span>
          <div className="flex flex-wrap gap-2">
            <FilterButton
              tour={tour}
              isActive={selectedLevels.size === 0}
              onClick={() => setSelectedLevels(new Set())}
            >
              All
            </FilterButton>
            {filteredLevelList.map(level => (
              <FilterButton
                key={level}
                tour={tour}
                isActive={selectedLevels.has(level)}
                onClick={() => selectLevel(level)}
              >
                {levelNames[level] || level}
              </FilterButton>
            ))}
          </div>
        </div>
      )}

      {showRounds && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Rounds
          </span>
          <div className="flex flex-wrap gap-2">
            {showAllRounds && !(activeTab === 'counterseasons' && activeSubTab === 'round') && (
              <FilterButton
                tour={tour}
                isActive={selectedRounds === ""}
                onClick={() => setSelectedRounds("")}
              >
                All
              </FilterButton>
            )}
            {ROUND_LIST.map(round => (
              <FilterButton
                key={round}
                tour={tour}
                isActive={selectedRounds === round}
                onClick={() => setSelectedRounds(prev => (prev === round ? "" : round))}
              >
                {round}
              </FilterButton>
            ))}
          </div>
        </div>
      )}

      {showBestOf && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Best Of
          </span>
          <div className="flex flex-wrap gap-2">
            <FilterButton
              tour={tour}
              isActive={selectedBestOf === null}
              onClick={() => setSelectedBestOf(null)}
            >
              All
            </FilterButton>
            {BEST_OF_LIST.map(bestOf => (
              <FilterButton
                key={bestOf}
                tour={tour}
                isActive={selectedBestOf === bestOf}
                onClick={() => setSelectedBestOf(prev => (prev === bestOf ? null : bestOf))}
              >
                {bestOf}
              </FilterButton>
            ))}
          </div>
        </div>
      )}

      {hasAnyActive && (
        <div className="flex justify-end pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={resetAllFilters}
            className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-gray-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      )}
    </div>
  );
}
