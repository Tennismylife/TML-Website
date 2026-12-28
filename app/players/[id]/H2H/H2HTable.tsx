"use client";
import { useTourRouter as useRouter } from "@/lib/tour-navigation";

import React, { useEffect, useMemo, useState } from "react";
import Link, { useLinkTour } from "@/components/TourLink";

import { motion } from "framer-motion";
import Flag from '@/components/Flag';
import { createH2HUrl, getPlayerHref } from "@/lib/utils";
import type { Match } from "@/types";
import { useH2HData } from "./useH2HData";
import Pagination from "@/components/Pagination";

interface Filters {
  year: number | "All";
  level: string;
  surface: string;
  round: string;
  tournament: string;
  opponent?: string;
}

interface H2HProps {
  playerId: string;
  playerName: string;
  allMatches: Match[];
  loading: boolean;
  error: string | null;
  filters: Filters;
}

function H2HIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7h12m0 0-3-3m3 3-3 3M21 17H9m0 0 3 3m-3-3 3-3" />
    </svg>
  );
}

function H2HSkeleton() {
  return (
    <div className="rounded-2xl border border-white/10 bg-gray-900/70 p-4 space-y-2.5">
      {[...Array(8)].map((_, i) => (
        <div key={i} className="h-12 bg-gray-800/70 rounded-xl animate-pulse" />
      ))}
    </div>
  );
}

export default function H2HTable({ playerId, playerName, allMatches, loading, error, filters }: H2HProps) {
  const tour = useLinkTour();
  const isWta = tour === "WTA";
  const { rows, lastByOpponent, sortKey, sortDir, handleSort } = useH2HData(allMatches, playerId, filters);
  const router = useRouter();
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // ORDINAMENTO GLOBALE
  const globalSortedRows = useMemo(() => {
    if (!rows) return [];
    const copy = [...rows];
    copy.sort((a, b) => b.matches - a.matches || a.oppName.localeCompare(b.oppName));
    if (sortKey) {
      copy.sort((a, b) => {
        let aVal: any, bVal: any;
        switch (sortKey) {
          case "oppName": aVal = a.oppName; bVal = b.oppName; break;
          case "lastMatch": aVal = lastByOpponent.get(a.oppId)?.dateMs ?? 0; bVal = lastByOpponent.get(b.oppId)?.dateMs ?? 0; break;
          case "matches": aVal = a.matches; bVal = b.matches; break;
          case "wins": aVal = a.wins; bVal = b.wins; break;
          case "losses": aVal = a.losses; bVal = b.losses; break;
          case "winPct": aVal = a.winPct; bVal = b.winPct; break;
          default: return 0;
        }
        if (typeof aVal === "string") return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
        if (typeof aVal === "number") return sortDir === "asc" ? aVal - bVal : bVal - aVal;
        return 0;
      });
    }
    return copy;
  }, [rows, sortKey, sortDir, lastByOpponent]);

  // RESET PAGINA AD OGNI CAMBIO ORDINAMENTO O DATI
  useEffect(() => {
    setCurrentPage(1);
  }, [globalSortedRows.length, sortKey, sortDir]);

  // FILTRO SOLO PER L’OPPONENT
  const filteredRows = useMemo(() => {
    if (!globalSortedRows) return [];
    if (!filters.opponent || filters.opponent === "") return globalSortedRows;
    return globalSortedRows.filter(row =>
      row.oppName.toLowerCase().includes(filters.opponent!.toLowerCase())
    );
  }, [globalSortedRows, filters.opponent]);

  // PAGINAZIONE
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / itemsPerPage));
  const paginatedRows = useMemo(
    () => filteredRows.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filteredRows, currentPage]
  );

  const goToMatchesVs = (oppIdOrSlug: string, oppName: string) => {
    const h2hUrl = createH2HUrl(playerName, oppName);
    router.push(h2hUrl, { scroll: false });
  };

  if (loading) return <H2HSkeleton />;
  if (error) return <div className="text-red-500 text-center py-16 text-xl font-medium">{error}</div>;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl overflow-hidden shadow-2xl border border-white/10 bg-gray-900/90 backdrop-blur-sm"
    >
      <style>{`.h2h-table-th { color: #FFFFFF !important; -webkit-text-fill-color: #FFFFFF !important; }`}</style>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr
              style={{
                background: isWta
                  ? "linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)"
                  : "linear-gradient(90deg, #0284c7 0%, #0369a1 50%, #0284c7 100%)",
              }}
            >
              {[
                ["oppName", "Opponent"],
                ["lastMatch", "Last Match"],
                ["matches", "Matches"],
                ["wins", "W"],
                ["losses", "L"],
                ["winPct", "Win%"],
              ].map(([key, label]) => (
                <th
                  key={key}
                  onClick={() => handleSort(key)}
                  style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
                  className="h2h-table-th border-b border-white/20 px-4 py-3 text-center text-xs font-extrabold uppercase tracking-wider cursor-pointer select-none transition-colors hover:bg-white/10 whitespace-nowrap"
                  aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  <div className="inline-flex items-center justify-center gap-1.5">
                    <span>{label}</span>
                    {sortKey === key ? (
                      <span className="text-[10px] leading-none">{sortDir === "asc" ? "▲" : "▼"}</span>
                    ) : (
                      <span className="text-[10px] leading-none opacity-40">↕</span>
                    )}
                  </div>
                </th>
              ))}
              <th
                style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
                className="h2h-table-th border-b border-white/20 px-4 py-3 text-center text-xs font-extrabold uppercase tracking-wider whitespace-nowrap"
              >
                H2H
              </th>
            </tr>
          </thead>

          <tbody className="text-gray-100 divide-y divide-white/10">
            {paginatedRows.map((r, idx) => {
              const last = lastByOpponent.get(r.oppId);

              return (
                <motion.tr
                  key={(r as any).oppSlug ?? r.oppId}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.02, 0.25) }}
                  className="hover:bg-white/5 transition-colors"
                >
                  {/* Opponent */}
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    <div className="flex items-center justify-center gap-2.5">
                      <Flag ioc={r.ioc} className="w-5 h-3.5 shrink-0 inline-block rounded-[2px]" />
                      <Link
                        href={getPlayerHref((r as any).oppSlug ?? String(r.oppId))}
                        className="font-semibold text-white hover:underline transition-colors"
                      >
                        {r.oppName}
                      </Link>
                    </div>
                  </td>

                  {/* Last Match */}
                  <td className="px-4 py-3 text-center max-w-sm">
                    {last ? (
                      <div className="flex flex-col items-center gap-0.5">
                        <div className="flex items-center justify-center gap-2">
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white ${
                              last.won ? "bg-emerald-600/90" : "bg-rose-600/90"
                            }`}
                          >
                            {last.won ? "Won" : "Lost"}
                          </span>
                          <span className="font-medium text-gray-200 truncate">
                            {last.tourney_name ?? "-"}{last.year ? ` ${last.year}` : ""}
                          </span>
                        </div>
                        <div className="text-xs text-gray-400 truncate">
                          {[last.surface, last.round, last.score].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    ) : (
                      <span className="text-gray-500">—</span>
                    )}
                  </td>

                  {/* Matches */}
                  <td className="px-4 py-3 text-center font-semibold text-gray-200 tabular-nums">
                    {r.matches}
                  </td>

                  {/* WINS */}
                  <td className="px-4 py-3 text-center tabular-nums">
                    <span
                      style={{
                        fontSize: `${Math.min(15 + r.wins * 3.5, 40)}px`,
                        lineHeight: 1.05,
                        opacity: r.wins === 0 ? 0.35 : 1,
                      }}
                      className="inline-block font-black text-emerald-400 drop-shadow-sm"
                    >
                      {r.wins}
                    </span>
                  </td>

                  {/* LOSSES */}
                  <td className="px-4 py-3 text-center tabular-nums">
                    <span
                      style={{
                        fontSize: `${Math.min(15 + r.losses * 3.5, 40)}px`,
                        lineHeight: 1.05,
                        opacity: r.losses === 0 ? 0.35 : 1,
                      }}
                      className="inline-block font-black text-rose-400 drop-shadow-sm"
                    >
                      {r.losses}
                    </span>
                  </td>

                  {/* WIN% BAR */}
                  <td className="px-4 py-3">
                    <div className="flex justify-center">
                      <div className="relative w-28 h-7 bg-gray-800 rounded-full overflow-hidden border border-white/15">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${r.winPct}%` }}
                          transition={{ duration: 0.6, delay: Math.min(idx * 0.02, 0.2), ease: "easeOut" }}
                          className={`h-full ${
                            r.winPct < 50 ? "bg-rose-600/85" :
                            r.winPct > 50 ? "bg-emerald-500/85" :
                            "bg-amber-500/85"
                          }`}
                        />
                        <span className="absolute inset-0 flex items-center justify-center font-bold text-white text-xs tabular-nums drop-shadow">
                          {r.winPct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* H2H Button */}
                  <td className="px-4 py-3 text-center">
                    <button
                      onClick={() => goToMatchesVs((r as any).oppSlug ?? r.oppId, r.oppName)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        isWta
                          ? "border-pink-400/40 bg-pink-500/15 text-pink-200 hover:bg-pink-500/30"
                          : "border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/30"
                      }`}
                      aria-label={`View matches vs ${r.oppName}`}
                    >
                      <H2HIcon className="w-3.5 h-3.5" />
                      <span>H2H</span>
                    </button>
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>

        {paginatedRows.length === 0 && (
          <div className="py-16 text-center text-gray-400 text-sm">
            No opponents found with the selected filters.
          </div>
        )}
      </div>

      <div className="border-t border-white/10 bg-gray-950/60 px-4 py-3">
        <Pagination page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
      </div>
    </motion.div>
  );
}
