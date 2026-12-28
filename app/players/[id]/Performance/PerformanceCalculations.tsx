import { usePlayerLevel } from "@/lib/use-player-level";
import { useLinkTour } from "@/components/TourLink";
import { sortPlayerLevels } from "@/lib/player-levels";
import { useMemo } from "react";
import type { Match } from "@/types";

interface PerformanceCalculationsProps {
  filtered: Match[];
  playerId: string;
}

export interface StatRow {
  key: string;
  label: string;
  W: number;
  L: number;
  matches: number;
  winPct: number;
}

function parseSets(score: string | undefined | null) {
  if (!score) return [] as { a: number; b: number; tb: boolean }[];
  const tokens = String(score).trim().split(/\s+/);
  const setRe = /^(\d+)-(\d+)(\(\d{1,2}\))?$/;
  return tokens
    .map((t) => {
      const m = t.match(setRe);
      return m ? { a: +m[1], b: +m[2], tb: !!m[3] } : null;
    })
    .filter(Boolean) as { a: number; b: number; tb: boolean }[];
}

function pct(n: number, d: number) {
  return d ? (n / d) * 100 : 0;
}

function wlFrom(matches: Match[], playerId: string) {
  let W = 0,
    L = 0;
  for (const m of matches) {
    const win = String(m.winner_id) === String(playerId);
    win ? W++ : L++;
  }
  return { W, L, matches: W + L, winPct: pct(W, W + L) };
}

function getOpponentRank(m: Match, playerId: string): number | undefined {
  const iAmWinner = String(m.winner_id) === String(playerId);
  const r = iAmWinner ? m.loser_rank : m.winner_rank;
  return typeof r === "number" ? r : typeof r === "string" ? Number(r) : undefined;
}

function getOpponentHand(m: Match, playerId: string): string | null {
  const iAmWinner = String(m.winner_id) === String(playerId);
  const h = iAmWinner ? (m as any).loser_hand : (m as any).winner_hand;
  return h ? String(h).trim().toUpperCase() : null;
}

function getOpponentSeed(m: Match, playerId: string): number | null {
  const iAmWinner = String(m.winner_id) === String(playerId);
  const s = iAmWinner ? (m as any).loser_seed : (m as any).winner_seed;
  const n = typeof s === "number" ? s : Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function getMySeed(m: Match, playerId: string): number | null {
  const iAmWinner = String(m.winner_id) === String(playerId);
  const s = iAmWinner ? (m as any).winner_seed : (m as any).loser_seed;
  const n = typeof s === "number" ? s : Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function getOpponentEntry(m: Match, playerId: string): string {
  const iAmWinner = String(m.winner_id) === String(playerId);
  const e = iAmWinner ? (m as any).loser_entry : (m as any).winner_entry;
  return String(e ?? "").trim().toUpperCase();
}

export default function PerformanceCalculations({
  filtered,
  playerId,
}: PerformanceCalculationsProps) {
  const levelNameFor = usePlayerLevel();
  const tour = useLinkTour();

  // --- Summary KPIs, streaks, form & dominance ---
  const summary = useMemo(() => {
    const overall = wlFrom(filtered, playerId);

    // Sort chronologically for streaks & form
    const sorted = [...filtered].sort((a, b) => {
      const da = a.tourney_date ? new Date(a.tourney_date as any).getTime() : 0;
      const db = b.tourney_date ? new Date(b.tourney_date as any).getTime() : 0;
      if (da !== db) return da - db;
      return (Number((a as any).match_num) || 0) - (Number((b as any).match_num) || 0);
    });

    let bestWinStreak = 0;
    let worstLossStreak = 0;
    let curW = 0;
    let curL = 0;
    let titles = 0;
    let finals = 0;
    let bagelsWon = 0;
    let bagelsLost = 0;
    let straightSetWins = 0;
    let comebacks = 0;
    let chokes = 0;
    let durationSum = 0;
    let durationCount = 0;

    for (const m of sorted) {
      const won = String(m.winner_id) === String(playerId);
      if (won) {
        curW++;
        curL = 0;
        if (curW > bestWinStreak) bestWinStreak = curW;
      } else {
        curL++;
        curW = 0;
        if (curL > worstLossStreak) worstLossStreak = curL;
      }

      if (m.round === "F" && !(m as any).team_event && m.tourney_level !== "D") {
        const sc = String((m as any).score ?? "");
        if (!sc.includes("WEA") && sc !== "To play") {
          finals++;
          if (won) titles++;
        }
      }

      const mins = Number((m as any).minutes);
      if (Number.isFinite(mins) && mins > 0 && mins < 600) {
        durationSum += mins;
        durationCount++;
      }

      const sets = parseSets((m as any).score);
      if (sets.length > 0) {
        // Bagels (6-0) from player perspective
        for (const s of sets) {
          const myG = won ? s.a : s.b;
          const oppG = won ? s.b : s.a;
          if (myG === 6 && oppG === 0) bagelsWon++;
          if (myG === 0 && oppG === 6) bagelsLost++;
        }

        // Straight sets win (no set lost)
        if (won && sets.length >= 2 && sets.every((s) => s.a > s.b)) {
          straightSetWins++;
        }

        // Comeback (won after losing 1st set) / Choke (lost after winning 1st set)
        if (won && sets[0].a < sets[0].b) comebacks++;
        if (!won && sets[0].b > sets[0].a) chokes++;
      }
    }

    const last10 = sorted.slice(-10).map((m) => String(m.winner_id) === String(playerId));
    const currentStreakType = curW > 0 ? "W" : curL > 0 ? "L" : null;
    const currentStreakLen = curW > 0 ? curW : curL;

    return {
      ...overall,
      titles,
      finals,
      bestWinStreak,
      worstLossStreak,
      currentStreakType,
      currentStreakLen,
      last10,
      bagelsWon,
      bagelsLost,
      straightSetWins,
      comebacks,
      chokes,
      avgMinutes: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
    };
  }, [filtered, playerId]);

  const perfRows = useMemo<StatRow[]>(() => {
    const categories = [
      { key: "overall", label: "Overall", filter: () => true },
      { key: "gs", label: "Grand Slam", filter: (m: Match) => m.tourney_level === "G" },
      { key: "tf", label: levelNameFor("F", "Tour Finals"), filter: (m: Match) => m.tourney_level === "F" },
      { key: "masters", label: levelNameFor("M", "Masters"), filter: (m: Match) => m.tourney_level === "M" },
      { key: "olympics", label: "Olympics", filter: (m: Match) => m.tourney_level === "O" },
    ];

    const levels = sortPlayerLevels(new Set(filtered.map((match) => match.tourney_level ?? "Unknown")));
    const definitions =
      tour === "WTA"
        ? levels.map((level) => ({
            key: level,
            label: levelNameFor(level),
            filter: (match: Match) => (match.tourney_level ?? "Unknown") === level,
          }))
        : categories;

    return definitions
      .map((d) => ({ key: d.key, label: d.label, ...wlFrom(filtered.filter(d.filter), playerId) }))
      .filter((r) => r.matches > 0 || r.key === "overall");
  }, [filtered, playerId, tour, levelNameFor]);

  const surfaceRows = useMemo<StatRow[]>(() => {
    const kinds = ["Hard", "Clay", "Grass", "Carpet"] as const;
    return kinds
      .map((k) => ({
        key: k,
        label: k,
        ...wlFrom(filtered.filter((m) => m.surface === k), playerId),
      }))
      .filter((r) => r.matches > 0 || r.key !== "Carpet");
  }, [filtered, playerId]);

  const roundsRows = useMemo<StatRow[]>(() => {
    const defs = [
      { key: "F", label: "Finals" },
      { key: "SF", label: "Semifinals" },
      { key: "QF", label: "Quarterfinals" },
      { key: "R16", label: "Round of 16" },
      { key: "R32", label: "Round of 32" },
      { key: "R64", label: "Round of 64" },
      { key: "R128", label: "Round of 128" },
      { key: "RR", label: "Round Robin" },
    ];
    return defs
      .map((d) => ({
        key: d.key,
        label: d.label,
        ...wlFrom(filtered.filter((m) => m.round === d.key), playerId),
      }))
      .filter((r) => r.matches > 0);
  }, [filtered, playerId]);

  const matchupRows = useMemo<StatRow[]>(() => {
    const defs = [
      { key: "vsLeft", label: "Vs Left-Handed", filter: (m: Match) => getOpponentHand(m, playerId) === "L" },
      { key: "vsRight", label: "Vs Right-Handed", filter: (m: Match) => getOpponentHand(m, playerId) === "R" },
      { key: "vsSeeded", label: "Vs Seeded", filter: (m: Match) => getOpponentSeed(m, playerId) !== null },
      { key: "vsUnseeded", label: "Vs Unseeded", filter: (m: Match) => getOpponentSeed(m, playerId) === null },
      { key: "asSeeded", label: "As Seeded", filter: (m: Match) => getMySeed(m, playerId) !== null },
      {
        key: "vsQWC",
        label: "Vs Qualifiers / WC",
        filter: (m: Match) => {
          const e = getOpponentEntry(m, playerId);
          return e === "Q" || e === "WC" || e === "LL";
        },
      },
    ];
    return defs
      .map((d) => ({ key: d.key, label: d.label, ...wlFrom(filtered.filter(d.filter), playerId) }))
      .filter((r) => r.matches > 0);
  }, [filtered, playerId]);

  const durationRows = useMemo<StatRow[]>(() => {
    const withMin = (m: Match) => {
      const mins = Number((m as any).minutes);
      return Number.isFinite(mins) && mins > 0 && mins < 600 ? mins : null;
    };
    const defs = [
      { key: "u60", label: "Under 60 min", filter: (m: Match) => { const v = withMin(m); return v !== null && v < 60; } },
      { key: "60_90", label: "60–90 min", filter: (m: Match) => { const v = withMin(m); return v !== null && v >= 60 && v < 90; } },
      { key: "90_120", label: "90–120 min", filter: (m: Match) => { const v = withMin(m); return v !== null && v >= 90 && v < 120; } },
      { key: "120_180", label: "2–3 hours", filter: (m: Match) => { const v = withMin(m); return v !== null && v >= 120 && v < 180; } },
      { key: "180p", label: "3+ hours", filter: (m: Match) => { const v = withMin(m); return v !== null && v >= 180; } },
    ];
    return defs
      .map((d) => ({ key: d.key, label: d.label, ...wlFrom(filtered.filter(d.filter), playerId) }))
      .filter((r) => r.matches > 0);
  }, [filtered, playerId]);

  const pressureRows = useMemo(() => {
    const setsParser = (m: Match) => parseSets((m as any).score);

    const defsSets = [
      {
        key: "straight",
        label: "Straight Sets",
        filter: (m: Match) => {
          const s = setsParser(m);
          if (s.length < 2) return false;
          const allW = s.every((x) => x.a > x.b);
          const allL = s.every((x) => x.b > x.a);
          return allW || allL;
        },
      },
      {
        key: "deciding",
        label: "Deciding Set",
        filter: (m: Match) => {
          const score = (m as any).score || "";
          const hasRet = /RET/i.test(score);
          const dashCount = (score.match(/-/g) || []).length;
          const bo = m.best_of;
          if (hasRet) return dashCount === bo;
          const s = setsParser(m);
          return (bo === 3 && s.length === 3) || (bo === 5 && s.length === 5);
        },
      },
      {
        key: "fifth",
        label: "5th Set",
        filter: (m: Match) => setsParser(m).length >= 5,
      },
      {
        key: "win1st",
        label: "After Winning 1st Set",
        filter: (m: Match) => {
          const s = setsParser(m);
          if (!s[0]) return false;
          const i = String(m.winner_id) === String(playerId);
          return i ? s[0].a > s[0].b : s[0].b > s[0].a;
        },
      },
      {
        key: "lose1st",
        label: "After Losing 1st Set",
        filter: (m: Match) => {
          const s = setsParser(m);
          if (!s[0]) return false;
          const i = String(m.winner_id) === String(playerId);
          return i ? s[0].a < s[0].b : s[0].b < s[0].a;
        },
      },
      {
        key: "deciding_tb",
        label: "Deciding Set Tie-Break",
        filter: (m: Match) => {
          const s = setsParser(m);
          const decidingSet = m.best_of === 5 ? 5 : 3;
          return s.length === decidingSet && s[s.length - 1]?.tb;
        },
      },
      {
        key: "tbs",
        label: "Tie-Break Matches",
        filter: (m: Match) => setsParser(m).some((s) => s.tb),
      },
    ];

    const defsRankings = [
      { key: "vs1", label: "Vs No. 1", filter: (m: Match) => getOpponentRank(m, playerId) === 1 },
      { key: "vs5", label: "Vs Top 5", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r <= 5; } },
      { key: "vs10", label: "Vs Top 10", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r <= 10; } },
      { key: "vs20", label: "Vs Top 20", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r <= 20; } },
      { key: "vs50", label: "Vs Top 50", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r <= 50; } },
      { key: "vs100", label: "Vs Top 100", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r <= 100; } },
      { key: "vs100plus", label: "Vs 100+ Ranked", filter: (m: Match) => { const r = getOpponentRank(m, playerId); return r != null && r > 100; } },
      {
        key: "higher",
        label: "Vs Higher-Ranked",
        filter: (m: Match) => {
          const opp = getOpponentRank(m, playerId);
          const me = String(m.winner_id) === String(playerId) ? m.winner_rank : m.loser_rank;
          return !!opp && !!me && opp < me;
        },
      },
      {
        key: "lower",
        label: "Vs Lower-Ranked",
        filter: (m: Match) => {
          const opp = getOpponentRank(m, playerId);
          const me = String(m.winner_id) === String(playerId) ? m.winner_rank : m.loser_rank;
          return !!opp && !!me && opp > me;
        },
      },
    ];

    const setsRows: StatRow[] = defsSets
      .map((d) => ({ key: d.key, label: d.label, ...wlFrom(filtered.filter(d.filter), playerId) }))
      .filter((r) => r.matches > 0);

    const rankingsRows: StatRow[] = defsRankings
      .map((d) => ({ key: d.key, label: d.label, ...wlFrom(filtered.filter(d.filter), playerId) }))
      .filter((r) => r.matches > 0);

    return { setsRows, rankingsRows };
  }, [filtered, playerId]);

  return { summary, perfRows, surfaceRows, roundsRows, matchupRows, durationRows, pressureRows };
}
