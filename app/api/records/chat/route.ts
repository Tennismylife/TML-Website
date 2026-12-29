import { NextRequest, NextResponse } from "next/server";
import { prismaForTour } from "@/lib/prisma";
import { getTour } from "@/lib/tour";
import { recordTourPath } from "@/lib/record-tour-path";
import type { Tour } from "@/lib/tour-path";
import sqlExamples from "./examples.json";

type SqlExample = { id: string; tags: string[]; question: string; sql: string };

function retrieveGoldenExamples(question: string, schema: string, k = 3): string {
  const qLower = question.toLowerCase();
  const qTokens = new Set(qLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 2));

  const scored = (sqlExamples as SqlExample[])
    .map((ex) => {
      let score = 0;
      for (const tag of ex.tags) {
        const t = tag.toLowerCase();
        if (qTokens.has(t)) score += 3;
        else if (t.length >= 4 && qLower.includes(t)) score += 2;
      }
      return { ex, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);

  if (!scored.length) return "";
  return (
    "\n\nVerified reference SQL examples (adapt filters/player names to the user's question):\n" +
    scored
      .map(
        ({ ex }, i) =>
          `Example ${i + 1}: "${ex.question}"\n${ex.sql.replaceAll("{SCHEMA}", schema)}`
      )
      .join("\n\n")
  );
}

export const dynamic = "force-dynamic";

type RecordMetric =
  | "wins"
  | "titles"
  | "played"
  | "finals"
  | "round_reached"
  | "percentage"
  | "entries"
  | "timespan"
  | "oldest_winners"
  | "youngest_winners"
  | "oldest_players"
  | "youngest_players"
  | "most_aces"
  | "most_df"
  | "most_wins_season"
  | "most_titles_season"
  | "same_tournament_titles"
  | "same_tournament_wins"
  | "h2h_most_played"
  | "h2h_pair"
  | "longest_match"
  | "most_bagels"
  | "at_age"
  | "streak"
  | "age_of_nth"
  | "rounds_on_entries"
  | "needed_to"
  | "counter_seasons"
  | "player"
  | "unsupported";

const ALL_METRICS: RecordMetric[] = [
  "wins",
  "titles",
  "played",
  "finals",
  "round_reached",
  "percentage",
  "entries",
  "timespan",
  "oldest_winners",
  "youngest_winners",
  "oldest_players",
  "youngest_players",
  "most_aces",
  "most_df",
  "most_wins_season",
  "most_titles_season",
  "same_tournament_titles",
  "same_tournament_wins",
  "h2h_most_played",
  "h2h_pair",
  "longest_match",
  "most_bagels",
  "at_age",
  "streak",
  "age_of_nth",
  "rounds_on_entries",
  "needed_to",
  "counter_seasons",
  "player",
  "unsupported",
];

interface ParsedQuery {
  metric: RecordMetric;
  surface?: "Hard" | "Clay" | "Grass" | "Carpet" | null;
  level?: "G" | "M" | "F" | "O" | "500" | "250" | null;
  round?: "F" | "SF" | "QF" | "R16" | "R32" | "R64" | "R128" | "RR" | null;
  year?: number | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  age?: number | null;
  n?: number | null;
  order?: "asc" | "desc" | null;
  subMetric?: "wins" | "titles" | "played" | "finals" | null;
  playerName?: string | null;
  player2Name?: string | null;
  suggestedPath?: string | null;
  limit?: number;
}

interface ChatRow {
  rank: number;
  label: string;
  slug?: string | null;
  value: string;
  extra?: string;
}

interface ChatResponsePayload {
  answer: string;
  rows: ChatRow[];
  recordUrl?: string;
  recordLabel?: string;
  tour: Tour;
  mode: "gemini" | "local";
}

// ── Rate limiting & TTL cache ─────────────────────────────────────────────────
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 25;
const CACHE_TTL_MS = 5 * 60_000;

const rateMap = new Map<string, { count: number; resetAt: number }>();
const cacheMap = new Map<string, { expiresAt: number; payload: ChatResponsePayload }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count++;
  return true;
}

// ── Normalizers ───────────────────────────────────────────────────────────────
function normalizeSurface(val?: string | null): ParsedQuery["surface"] {
  if (!val) return null;
  const s = val.toLowerCase();
  if (s.includes("clay") || s.includes("terra")) return "Clay";
  if (s.includes("hard") || s.includes("cemento") || s.includes("duro")) return "Hard";
  if (s.includes("grass") || s.includes("erba")) return "Grass";
  if (s.includes("carpet") || s.includes("sintetico") || s.includes("moquette")) return "Carpet";
  return null;
}

function normalizeLevel(val?: string | null): ParsedQuery["level"] {
  if (!val) return null;
  const l = val.toUpperCase();
  if (l === "G" || l.includes("SLAM") || l.includes("MAJOR")) return "G";
  if (l === "M" || l.includes("MASTERS") || l.includes("1000")) return "M";
  if (l === "F" || l.includes("FINALS")) return "F";
  if (l === "O" || l.includes("OLYMPIC") || l.includes("OLIMP")) return "O";
  if (l.includes("500")) return "500";
  if (l.includes("250")) return "250";
  return null;
}

function normalizeRound(val?: string | null): ParsedQuery["round"] {
  if (!val) return null;
  const r = val.toUpperCase().trim();
  if (["F", "SF", "QF", "R16", "R32", "R64", "R128", "RR"].includes(r)) {
    return r as ParsedQuery["round"];
  }
  if (r.includes("SEMI")) return "SF";
  if (r.includes("QUART")) return "QF";
  if (r.includes("FINAL")) return "F";
  if (r.includes("OTTAV") || r.includes("16")) return "R16";
  if (r.includes("32")) return "R32";
  if (r.includes("64")) return "R64";
  if (r.includes("128")) return "R128";
  if (r.includes("ROBIN")) return "RR";
  return null;
}

function formatAge(ageYears: number): string {
  const years = Math.floor(ageYears);
  const days = Math.round((ageYears - years) * 365.25);
  return `${years}y ${days}d`;
}

function levelLabel(level: ParsedQuery["level"], tour: Tour): string {
  if (!level) return "";
  if (level === "G") return "Grand Slam";
  if (level === "M") return tour === "WTA" ? "WTA 1000" : "Masters 1000";
  if (level === "F") return tour === "WTA" ? "WTA Finals" : "ATP Finals";
  if (level === "O") return "Olympics";
  return `${tour} ${level}`;
}

function roundLabel(round: ParsedQuery["round"]): string {
  if (!round) return "";
  const map: Record<NonNullable<ParsedQuery["round"]>, string> = {
    F: "finals",
    SF: "semifinals",
    QF: "quarterfinals",
    R16: "Round of 16",
    R32: "Round of 32",
    R64: "Round of 64",
    R128: "Round of 128",
    RR: "Round Robin",
  };
  return map[round];
}

function buildRecordUrl(q: ParsedQuery, tour: Tour): { url: string; label: string } {
  if (q.metric === "unsupported" && q.suggestedPath) {
    return { url: recordTourPath(q.suggestedPath, tour), label: `Open ${tour} record page` };
  }
  const baseMap: Partial<Record<RecordMetric, string>> = {
    wins: "/records/wins",
    titles: "/records/titles",
    played: "/records/played",
    finals: "/records/rounds/finals",
    round_reached: q.round ? `/records/rounds/${q.round.toLowerCase()}` : "/records/rounds",
    percentage: "/records/percentage",
    entries: "/records/entries",
    timespan: "/records/timespan",
    oldest_winners: "/records/ages/oldest",
    youngest_winners: "/records/ages/youngest",
    oldest_players: "/records/ages/oldest",
    youngest_players: "/records/ages/youngest",
    most_wins_season: "/records/seasons/wins",
    most_titles_season: "/records/seasons/titles",
    same_tournament_titles: "/records/same/titles",
    same_tournament_wins: "/records/same/wins",
    h2h_most_played: "/records/h2h/count",
    h2h_pair: "/h2h",
    at_age: q.age ? `/records/atage/${q.subMetric || "titles"}` : "/records/atage",
    streak: "/records/streak/wins",
    age_of_nth: `/records/ageofnth/${q.subMetric || "titles"}`,
    rounds_on_entries: "/records/roundsonentries",
    needed_to: "/records/neededto/titles",
    counter_seasons: "/records/counterseasons",
  };
  const base = baseMap[q.metric];
  if (!base) {
    return { url: recordTourPath("/records", tour), label: `Browse all ${tour} records` };
  }
  const params = new URLSearchParams();
  if (q.surface) params.set("surface", q.surface);
  if (q.level) params.set("level", q.level);
  const qs = params.toString();
  const localized = base === "/h2h" ? (tour === "WTA" ? "/wta/h2h" : "/h2h") : recordTourPath(base, tour);
  return {
    url: qs && base !== "/h2h" ? `${localized}?${qs}` : localized,
    label: `Open full ${tour} record table`,
  };
}

// ── SQL condition builder ─────────────────────────────────────────────────────
function buildSqlFilters(q: ParsedQuery, extraConditions: string[] = []) {
  const conditions = [
    "status = true",
    "team_event = false",
    ...(!q.level ? ["(tourney_level IS NULL OR tourney_level NOT IN ('D', 'WGT'))"] : []),
    ...extraConditions,
  ];
  const params: any[] = [];
  if (q.surface) {
    params.push(q.surface);
    conditions.push(`surface = $${params.length}`);
  }
  if (q.level) {
    params.push(q.level);
    conditions.push(`tourney_level = $${params.length}`);
  }
  if (q.year) {
    params.push(q.year);
    conditions.push(`year = $${params.length}`);
  } else {
    if (q.yearFrom) {
      params.push(q.yearFrom);
      conditions.push(`year >= $${params.length}`);
    }
    if (q.yearTo) {
      params.push(q.yearTo);
      conditions.push(`year <= $${params.length}`);
    }
  }
  return { conditions, params };
}

async function fetchPlayerMap(db: any, ids: string[]) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return new Map<string, { slug: string | null; name: string }>();
  const players = await db.player.findMany({
    where: { id: { in: unique } },
    select: { id: true, slug: true, atpname: true, player: true },
  });
  return new Map<string, { slug: string | null; name: string }>(
    players.map((p: any) => [String(p.id), { slug: p.slug ?? null, name: p.atpname || p.player || String(p.id) }])
  );
}

// ── Local free intent parser (fallback when Gemini unavailable) ───────────────
function parseQuestionLocally(question: string): ParsedQuery {
  const q = question.toLowerCase().trim();
  const surface = normalizeSurface(q);
  const level = normalizeLevel(q);
  const round = normalizeRound(q);
  const yearMatch = q.match(/\b(19\d{2}|20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;

  // H2H pair detection (e.g. "Djokovic vs Nadal")
  const vsMatch = question.match(/\b([a-z][a-z'\-\s]{2,24}?)\s+(?:vs\.?|contro|against)\s+([a-z][a-z'\-\s]{2,24})\??$/i);
  if (vsMatch) {
    return {
      metric: "h2h_pair",
      surface,
      level,
      playerName: vsMatch[1].replace(/^(?:h2h|head to head|bilancio|scontri diretti)\s+/i, "").trim(),
      player2Name: vsMatch[2].trim(),
      limit: 5,
    };
  }

  let metric: RecordMetric = "wins";
  if (/timespan|longevit|primo e ultimo|first and last|arco temporale|carriera pi[ùu] lunga/.test(q)) {
    metric = "timespan";
  } else if (/h2h|head.to.head|rivalit|scontri diretti|pi[ùu] sfid|most played rival/.test(q)) {
    metric = "h2h_most_played";
  } else if (/bagel|6-0|6–0/.test(q)) {
    metric = "most_bagels";
  } else if (/ace|aces/.test(q)) {
    metric = "most_aces";
  } else if (/double fault|doppi fall|doppio fallo/.test(q)) {
    metric = "most_df";
  } else if (/longest match|partit[ae] pi[ùu] lung|match pi[ùu] lung|duration|durata/.test(q)) {
    metric = "longest_match";
  } else if (/(stesso|same|single|singolo)\s+torne/.test(q)) {
    metric = /titl|titol/.test(q) ? "same_tournament_titles" : "same_tournament_wins";
  } else if (/(single|singol[ao]|in a|in una|una)\s+(season|stagion|year|anno)/.test(q)) {
    metric = /titl|titol/.test(q) ? "most_titles_season" : "most_wins_season";
  } else if (/oldest|pi[ùu]\s+(anzian|vecchi)/.test(q)) {
    metric = /win|champ|vincit|titl|titol/.test(q) ? "oldest_winners" : "oldest_players";
  } else if (/youngest|pi[ùu]\s+giovan/.test(q)) {
    metric = /win|champ|vincit|titl|titol/.test(q) ? "youngest_winners" : "youngest_players";
  } else if (/entr|appearanc|presenz|tornei giocat|unique tournament/.test(q)) {
    metric = "entries";
  } else if (/percent|win\s*%|win\s*rate|ratio|percentual/.test(q)) {
    metric = "percentage";
  } else if (round && round !== "F" && /semifinal|quarter|ottav|r16|r32|r64|r128|round robin/.test(q)) {
    metric = "round_reached";
  } else if (/titl|titol|troph|trofe|won the most|pi[ùu]\s*tornei/.test(q)) {
    metric = "titles";
  } else if (/final|finali/.test(q)) {
    metric = "finals";
  } else if (/played|giocat|matches\s+played|pi[ùu]\s*match|pi[ùu]\s*partit/.test(q)) {
    metric = "played";
  }

  return { metric, surface, level, round, year, limit: 5 };
}

// ── Gemini function-calling router ────────────────────────────────────────────
async function parseQuestionWithGemini(question: string, tour: Tour): Promise<ParsedQuery | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = `You route user questions about ${tour} tennis records to a single tool call: query_tennis_records.
Understand English and Italian questions.
Map precisely:
- "most wins" / "più vittorie" -> metric="wins"
- "most titles" / "più titoli" -> metric="titles"
- "most matches played" / "più partite giocate" -> metric="played"
- "most finals" / "più finali" -> metric="finals"
- "most semifinals/quarterfinals/R16/R32/R64/R128/RR" -> metric="round_reached" with round="SF"|"QF"|"R16"|"R32"|"R64"|"R128"|"RR"
- "win percentage" / "percentuale vittorie" -> metric="percentage"
- "entries" / "appearances" / "presenze" / "tornei giocati" -> metric="entries"
- "timespan" / "primo e ultimo torneo" / "longest career span" -> metric="timespan"
- "oldest champion/winner" / "vincitore più anziano" -> metric="oldest_winners"
- "youngest champion/winner" / "vincitore più giovane" -> metric="youngest_winners"
- "oldest player" / "giocatore più anziano" -> metric="oldest_players"
- "youngest player" / "giocatore più giovane" -> metric="youngest_players"
- "most aces" / "più ace" -> metric="most_aces"
- "most double faults" / "più doppi falli" -> metric="most_df"
- "most wins in a single season/year" -> metric="most_wins_season"
- "most titles in a single season/year" -> metric="most_titles_season"
- "most titles at the same/single tournament" (e.g. Nadal RG) -> metric="same_tournament_titles"
- "most wins at the same/single tournament" -> metric="same_tournament_wins"
- "most played rivalry / H2H" -> metric="h2h_most_played"
- specific head-to-head between TWO named players (e.g. "Djokovic vs Nadal") -> metric="h2h_pair" with playerName and player2Name
- "longest match" / "partita più lunga" (GENERAL all-tour / year / surface / level ONLY; if a SPECIFIC tournament like Roland Garros / Wimbledon / US Open / Rome is named, use metric="unsupported" so the SQL engine filters tourney_name!) -> metric="longest_match"
- "most bagels" / "most 6-0 sets" / "più 6-0" (single 6-0 sets ONLY; for "double bagel" / "doppi bagel" / "6-0 6-0" use metric="unsupported" so the SQL engine filters '6-0 6-0'!) -> metric="most_bagels"
- "most finals reached" -> metric="finals" (ONLY finals reached, NOT finals lost! For "most finals lost" / "finali perse" use metric="unsupported" so the SQL engine filters loser_id!).
- "most wins/titles/slams/finals/matches played at or by age X" OR "how many wins/titles did <player> have before/at age X" (e.g. "Chi aveva più Slam all'età di 24 anni?", "Quante partite ha vinto Steffi Graf prima dei 17 anni?") -> metric="at_age", age=<integer>, subMetric="titles"|"wins"|"played"|"finals", playerName if a specific player is named! IMPORTANT: ONLY use at_age for "before turning X" / "prima dei X anni" / "under X" (age = X - 1) OR "at age X" / "all'età di X anni" / "by age X" (age = X). DO NOT use at_age for "after age X" / "dopo i X anni" / age ranges (use metric="unsupported" so the general SQL engine handles it!). If asking about Grand Slams, set level="G" and subMetric="titles".
- "longest win streak" / "striscia di vittorie più lunga" / "vittorie consecutive" -> metric="streak"
- "youngest/oldest to reach N wins/titles/slams/finals" (e.g. "più giovane a vincere 5 Slam", "youngest to 100 wins") -> metric="age_of_nth", n=<integer>, subMetric="titles"|"wins"|"finals", order="asc" (youngest) or "desc" (oldest)
- "best titles/finals/semifinals per entry/appearance ratio" / "rapporto titoli su tornei giocati" -> metric="rounds_on_entries", subMetric="titles"|"finals"|"played" (or round="SF"|"QF")
- "fewest tournaments/entries needed to win N titles/slams" / "meno tornei per vincere N titoli" -> metric="needed_to", n=<integer>, subMetric="titles"
- "most seasons with at least 1 win/title/slam/final" / "più stagioni con almeno un titolo" -> metric="counter_seasons", subMetric="wins"|"titles"|"finals"
- stats/wins/titles/aces/double faults of ONE specific player (e.g. "Quanti doppi falli ha fatto Zverev nel 2024?", "Quante partite ha vinto Rybakina su erba nel 2023?", "Quanti titoli ha vinto Sabalenka sul cemento?") -> metric="unsupported" with playerName (so the SQL engine calculates the exact filtered stat!), OR metric="player" ONLY for general career/season summary (W-L, win %, titles, Slam titles). NEVER pick a leaderboard metric (wins/titles/most_df/most_aces) when a specific player is named!
- ANY question with conditions NOT strictly covered above (e.g. "after age X" / "dopo i X anni", age ranges like 20-25, opponent ranking filters like "vs Top 10", tie-breaks, comebacks, serve/return stats, match duration > X, custom percentages, Elo, prize money, ranking weeks, etc.) -> metric="unsupported" so our general read-only SQL engine can answer it accurately! NEVER shoehorn a question into a wrong metric!
Map "Grand Slam"/"Slam"/"Major" -> level="G", "Masters 1000"/"WTA 1000"/"1000" -> level="M", "Finals" -> level="F", "Olympics"/"Olimpiadi" -> level="O", "500" -> level="500", "250" -> level="250".
Map "terra"/"clay" -> surface="Clay", "cemento"/"hard"/"duro" -> surface="Hard", "erba"/"grass" -> surface="Grass", "carpet"/"sintetico" -> surface="Carpet".
Extract any specific year (e.g. "nel 2026" / "in 2025") into year=<number>, or ranges (e.g. "dal 2020 al 2026" / "since 2015") into yearFrom/yearTo.`;

  const body = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: question }] }],
    tools: [
      {
        function_declarations: [
          {
            name: "query_tennis_records",
            description: "Query exact read-only tennis records from PostgreSQL.",
            parameters: {
              type: "OBJECT",
              properties: {
                metric: { type: "STRING", enum: ALL_METRICS },
                surface: { type: "STRING", enum: ["Hard", "Clay", "Grass", "Carpet"] },
                level: { type: "STRING", enum: ["G", "M", "F", "O", "500", "250"] },
                round: { type: "STRING", enum: ["F", "SF", "QF", "R16", "R32", "R64", "R128", "RR"] },
                year: { type: "INTEGER", description: "Specific season year (e.g. 2026, 2025, 2008)." },
                yearFrom: { type: "INTEGER", description: "Start year for a range query." },
                yearTo: { type: "INTEGER", description: "End year for a range query." },
                age: { type: "INTEGER", description: "Inclusive age year: for 'at age 24' pass 24 (matches age < 25); for 'before turning 17' / 'prima dei 17 anni' pass 16 (matches age < 17)." },
                n: { type: "INTEGER", description: "Target milestone count for age_of_nth or needed_to (e.g. 5, 10, 100)." },
                order: { type: "STRING", enum: ["asc", "desc"], description: "asc=youngest, desc=oldest for age_of_nth." },
                subMetric: { type: "STRING", enum: ["wins", "titles", "played", "finals"], description: "Sub-metric used with at_age, age_of_nth, rounds_on_entries, needed_to, counter_seasons." },
                playerName: { type: "STRING" },
                player2Name: { type: "STRING" },
                suggestedPath: { type: "STRING" },
                limit: { type: "INTEGER" },
              },
              required: ["metric"],
            },
          },
        ],
      },
    ],
    tool_config: { function_calling_config: { mode: "ANY", allowed_function_names: ["query_tennis_records"] } },
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`[records/chat] Gemini parse HTTP ${res.status}:`, errText.slice(0, 300));
      return null;
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const fnCall = parts.find((p: any) => p?.functionCall?.name === "query_tennis_records")?.functionCall;
    if (!fnCall?.args) return null;

    const args = fnCall.args;
    const metric = (ALL_METRICS.includes(args.metric) ? args.metric : "unsupported") as RecordMetric;
    const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10);
    const numOrNull = (v: any) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 1968 && n <= 2030 ? n : null;
    };
    const ageVal = Number(args.age);
    const age = Number.isFinite(ageVal) && ageVal >= 14 && ageVal <= 50 ? ageVal : null;
    const subMetric = (["wins", "titles", "played", "finals"].includes(args.subMetric)
      ? args.subMetric
      : null) as ParsedQuery["subMetric"];
    const nVal = Number(args.n);
    const n = Number.isInteger(nVal) && nVal >= 1 && nVal <= 2000 ? nVal : null;
    const order = args.order === "desc" ? "desc" : args.order === "asc" ? "asc" : null;
    return {
      metric,
      surface: normalizeSurface(args.surface),
      level: normalizeLevel(args.level),
      round: normalizeRound(args.round),
      year: numOrNull(args.year),
      yearFrom: numOrNull(args.yearFrom),
      yearTo: numOrNull(args.yearTo),
      age,
      n,
      order,
      subMetric,
      playerName: args.playerName ? String(args.playerName).trim() : null,
      player2Name: args.player2Name ? String(args.player2Name).trim() : null,
      suggestedPath: args.suggestedPath ? String(args.suggestedPath).trim() : null,
      limit,
    };
  } catch (err) {
    console.error("[records/chat] Gemini parse error:", err);
    return null;
  }
}

async function generateNaturalAnswerWithGemini(
  question: string,
  tour: Tour,
  rows: ChatRow[],
  fallbackAnswer: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || rows.length === 0) return fallbackAnswer;

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const dataSummary = rows
    .map((r) => `${r.rank}. ${r.label}: ${r.value}${r.extra ? ` (${r.extra})` : ""}`)
    .join("\n");

  const body = {
    system_instruction: {
      parts: [
        {
          text: `You are a concise, knowledgeable ${tour} tennis statistics assistant on TennisMyLife.
Reply in the SAME language as the user's question (Italian if asked in Italian, English if asked in English).
Use ONLY the exact numbers provided in the database results below. Never invent numbers or extra stats.
Keep your answer to 1-3 crisp sentences, mentioning the leader and optionally a brief comparison from the top rows.`,
        },
      ],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: `Question: ${question}\n\nExact ${tour} database results:\n${dataSummary}` }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 600,
    },
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`[records/chat] Gemini answer HTTP ${res.status}:`, errText.slice(0, 300));
      return fallbackAnswer;
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p: any) => p?.text || "")
      .join("")
      .trim();
    return text || fallbackAnswer;
  } catch (err) {
    console.error("[records/chat] Gemini answer error:", err);
    return fallbackAnswer;
  }
}

// ── Read-only query executor ──────────────────────────────────────────────────
async function executeRecordQuery(
  q: ParsedQuery,
  tour: Tour,
  mode: "gemini" | "local"
): Promise<ChatResponsePayload> {
  const db = prismaForTour(tour);
  const schema = tour === "WTA" ? "wta" : "public";
  const limit = Math.min(Math.max(q.limit ?? 5, 1), 10);

  const baseWhere: Record<string, any> = {
    status: true,
    team_event: false,
    ...(!q.level ? { AND: [{ OR: [{ tourney_level: null }, { tourney_level: { notIn: ["D", "WGT"] } }] }] } : {}),
  };
  if (q.surface) baseWhere.surface = q.surface;
  if (q.level) baseWhere.tourney_level = q.level;
  if (q.year) {
    baseWhere.year = q.year;
  } else if (q.yearFrom || q.yearTo) {
    baseWhere.year = {
      ...(q.yearFrom ? { gte: q.yearFrom } : {}),
      ...(q.yearTo ? { lte: q.yearTo } : {}),
    };
  }

  const filterParts: string[] = [];
  if (q.year) filterParts.push(`in ${q.year}`);
  else if (q.yearFrom && q.yearTo) filterParts.push(`${q.yearFrom}–${q.yearTo}`);
  else if (q.yearFrom) filterParts.push(`since ${q.yearFrom}`);
  else if (q.yearTo) filterParts.push(`through ${q.yearTo}`);
  if (q.level) filterParts.push(levelLabel(q.level, tour));
  if (q.surface) filterParts.push(`on ${q.surface}`);
  const filterSuffix = filterParts.length ? ` (${filterParts.join(" ")})` : "";
  const linkInfo = buildRecordUrl(q, tour);

  // 1. Unsupported metric (honest fallback)
  if (q.metric === "unsupported") {
    return {
      answer: `This specific metric isn't directly supported in chat yet. You can explore the exact ${tour} table using the link below.`,
      rows: [],
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // Helper: pick the most prominent matching player (exact match first, then most career matches via mv_top_played)
  const findBestPlayer = async (name: string) => {
    const clean = name.trim();
    if (!clean) return null;
    const slugPattern = `%${clean.toLowerCase().replace(/\s+/g, "-")}%`;
    const containsPattern = `%${clean}%`;
    const rows: Array<{ id: string; slug: string | null; atpname: string | null; player: string | null }> =
      await db.$queryRawUnsafe(
        `SELECT p.id::text AS id, p.slug, p.atpname, p.player
         FROM "${schema}"."Player" p
         LEFT JOIN "${schema}"."mv_top_played" mv ON mv.player_id = p.id
         WHERE p.atpname ILIKE $1 OR p.player ILIKE $1 OR p.slug ILIKE $2
         ORDER BY
           CASE
             WHEN LOWER(COALESCE(p.atpname, '')) = LOWER($3) OR LOWER(COALESCE(p.player, '')) = LOWER($3) THEN 0
             ELSE 1
           END,
           COALESCE(mv.total_played, 0) DESC,
           p.atpname ASC
         LIMIT 1`,
        containsPattern,
        slugPattern,
        clean
      );
    return rows[0] ?? null;
  };

  // 1b. Records at/by a specific age (e.g. most Grand Slam titles at age 24, or player wins before age 17)
  if (q.metric === "at_age" && q.age) {
    const sub = q.subMetric || "titles";
    const cutoffAge = q.age + 1; // "at age 24" includes all matches while 24.x (age < 25)
    const { conditions, params } = buildSqlFilters(q);
    params.push(cutoffAge);
    const ageIdx = params.length;

    let rankedSql: string;
    if (sub === "titles") {
      rankedSql = `
        SELECT winner_id AS pid, COUNT(*)::int AS total
        FROM "${schema}"."Match"
        WHERE ${conditions.join(" AND ")}
          AND round = 'F'
          AND winner_id IS NOT NULL
          AND winner_age IS NOT NULL
          AND winner_age < $${ageIdx}
          AND score NOT LIKE '%WEA%'
          AND score != 'To play'
        GROUP BY winner_id
      `;
    } else if (sub === "wins") {
      rankedSql = `
        SELECT winner_id AS pid, COUNT(*)::int AS total
        FROM "${schema}"."Match"
        WHERE ${conditions.join(" AND ")}
          AND winner_id IS NOT NULL
          AND winner_age IS NOT NULL
          AND winner_age < $${ageIdx}
        GROUP BY winner_id
      `;
    } else if (sub === "finals") {
      rankedSql = `
        WITH pf AS (
          SELECT winner_id AS pid FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age < $${ageIdx}
          UNION ALL
          SELECT loser_id AS pid FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = 'F' AND loser_id IS NOT NULL AND loser_age IS NOT NULL AND loser_age < $${ageIdx}
        )
        SELECT pid, COUNT(*)::int AS total FROM pf GROUP BY pid
      `;
    } else {
      rankedSql = `
        WITH pp AS (
          SELECT winner_id AS pid FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age < $${ageIdx}
          UNION ALL
          SELECT loser_id AS pid FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL AND loser_age IS NOT NULL AND loser_age < $${ageIdx}
        )
        SELECT pid, COUNT(*)::int AS total FROM pp GROUP BY pid
      `;
    }

    const word = sub === "titles" ? "titles" : sub === "wins" ? "wins" : sub === "finals" ? "finals" : "matches played";

    // Player-specific age query (e.g. "Quante partite ha vinto Steffi Graf prima dei 17 anni?")
    if (q.playerName) {
      const player = await findBestPlayer(q.playerName);
      if (!player) {
        return {
          answer: `I couldn't find a ${tour} player matching "${q.playerName}".`,
          rows: [],
          recordUrl: linkInfo.url,
          recordLabel: linkInfo.label,
          tour,
          mode,
        };
      }
      const playerParams = [...params, player.id];
      const pidIdx = playerParams.length;
      const [playerRow]: any[] = await db.$queryRawUnsafe(
        `WITH totals AS (${rankedSql}),
              ranked AS (SELECT pid, total, RANK() OVER (ORDER BY total DESC)::int AS rnk FROM totals)
         SELECT total, rnk FROM ranked WHERE pid = $${pidIdx}`,
        ...playerParams
      );
      const total = Number(playerRow?.total ?? 0);
      const rnk = playerRow?.rnk ? Number(playerRow.rnk) : null;
      const name = player.atpname || player.player || player.id;

      // Also include top 3 benchmark leaders for context
      const leaderParams = [...params, 3];
      const leaders: any[] = await db.$queryRawUnsafe(
        `WITH totals AS (${rankedSql}) SELECT pid, total FROM totals ORDER BY total DESC LIMIT $${leaderParams.length}`,
        ...leaderParams
      );
      const pMap = await fetchPlayerMap(db, leaders.map((r) => String(r.pid)));
      const rows: ChatRow[] = [
        {
          rank: rnk ?? 0,
          label: `${name} (${word} before age ${cutoffAge})`,
          slug: player.slug,
          value: String(total),
          extra: rnk ? `#${rnk} all-time` : undefined,
        },
        ...leaders
          .filter((r) => String(r.pid) !== String(player.id))
          .slice(0, 3)
          .map((r, i) => {
            const p = pMap.get(String(r.pid));
            return {
              rank: i + 1,
              label: p?.name || String(r.pid),
              slug: p?.slug ?? null,
              value: String(r.total),
              extra: "leader",
            };
          }),
      ];

      return {
        answer: `${name} recorded ${total} ${tour} ${word}${filterSuffix} before turning ${cutoffAge}${rnk ? ` (ranked #${rnk} all-time)` : ""}.`,
        rows,
        recordUrl: `/players/${encodeURIComponent(player.slug || player.id)}`,
        recordLabel: `Open ${name} profile`,
        tour,
        mode,
      };
    }

    params.push(limit);
    const limitIdx = params.length;
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH totals AS (${rankedSql}) SELECT pid, total FROM totals ORDER BY total DESC LIMIT $${limitIdx}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.total) };
    });
    return {
      answer: rows[0]
        ? `Most ${tour} ${word}${filterSuffix} by age ${q.age}: ${rows[0].label} (${rows[0].value}).`
        : `No ${tour} data found for age ${q.age}.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 1c. Longest winning streak (gaps-and-islands)
  if (q.metric === "streak") {
    const { conditions, params } = buildSqlFilters(q, ["tourney_date IS NOT NULL"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH pm AS (
        SELECT winner_id AS pid, 1 AS won, tourney_date, COALESCE(match_num, 0) AS mn, id
        FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
        UNION ALL
        SELECT loser_id AS pid, 0 AS won, tourney_date, COALESCE(match_num, 0) AS mn, id
        FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL
      ),
      ordered AS (
        SELECT pid, won, tourney_date,
               ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id) AS rn_all,
               ROW_NUMBER() OVER (PARTITION BY pid, won ORDER BY tourney_date, mn, id) AS rn_w
        FROM pm
      ),
      streaks AS (
        SELECT pid, COUNT(*)::int AS len, MIN(tourney_date) AS s_date, MAX(tourney_date) AS e_date
        FROM ordered
        WHERE won = 1
        GROUP BY pid, (rn_all - rn_w)
      )
      SELECT pid, len, s_date, e_date
      FROM streaks
      ORDER BY len DESC
      LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return {
        rank: i + 1,
        label: p?.name || String(r.pid),
        slug: p?.slug ?? null,
        value: String(r.len),
        extra: `${new Date(r.s_date).toISOString().slice(0, 10)} → ${new Date(r.e_date).toISOString().slice(0, 10)}`,
      };
    });
    return {
      answer: rows[0] ? `Longest ${tour} win streak${filterSuffix}: ${rows[0].label} with ${rows[0].value} consecutive wins (${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 1d. Youngest / Oldest to reach Nth win/title/final
  if (q.metric === "age_of_nth") {
    const nTarget = q.n ?? (q.subMetric === "wins" ? 100 : q.level === "G" ? 5 : 10);
    const sub = q.subMetric || "titles";
    const dir = q.order === "desc" ? "DESC" : "ASC";
    const { conditions, params } = buildSqlFilters(q, ["tourney_date IS NOT NULL"]);
    params.push(nTarget);
    const nIdx = params.length;
    params.push(limit);
    const limitIdx = params.length;

    let innerSql: string;
    if (sub === "titles") {
      innerSql = `
        SELECT winner_id AS pid, winner_age AS age, tourney_name, year,
               ROW_NUMBER() OVER (PARTITION BY winner_id ORDER BY tourney_date, COALESCE(match_num,0), id) AS rn
        FROM "${schema}"."Match"
        WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age > 12 AND score NOT LIKE '%WEA%' AND score != 'To play'
      `;
    } else if (sub === "finals") {
      innerSql = `
        WITH pf AS (
          SELECT winner_id AS pid, winner_age AS age, tourney_name, year, tourney_date, COALESCE(match_num,0) AS mn, id FROM "${schema}"."Match"
            WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age > 12
          UNION ALL
          SELECT loser_id AS pid, loser_age AS age, tourney_name, year, tourney_date, COALESCE(match_num,0) AS mn, id FROM "${schema}"."Match"
            WHERE ${conditions.join(" AND ")} AND round = 'F' AND loser_id IS NOT NULL AND loser_age IS NOT NULL AND loser_age > 12
        )
        SELECT pid, age, tourney_name, year, ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id) AS rn FROM pf
      `;
    } else {
      innerSql = `
        SELECT winner_id AS pid, winner_age AS age, tourney_name, year,
               ROW_NUMBER() OVER (PARTITION BY winner_id ORDER BY tourney_date, COALESCE(match_num,0), id) AS rn
        FROM "${schema}"."Match"
        WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age > 12
      `;
    }
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH ranked AS (${innerSql}) SELECT pid, age, tourney_name, year FROM ranked WHERE rn = $${nIdx} ORDER BY age ${dir} LIMIT $${limitIdx}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: formatAge(Number(r.age)), extra: `${r.tourney_name ?? ""} ${r.year ?? ""}`.trim() };
    });
    const adj = dir === "DESC" ? "Oldest" : "Youngest";
    return {
      answer: rows[0] ? `${adj} ${tour} player to reach ${nTarget} ${sub}${filterSuffix}: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found for ${nTarget} ${sub}.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 1e. Rounds / Titles per tournament entry (percentage efficiency)
  if (q.metric === "rounds_on_entries") {
    const sub = q.subMetric || "titles";
    const targetRound = q.round || (sub === "finals" ? "F" : "F");
    const minEntries = q.level === "G" ? 15 : q.level ? 20 : 40;
    const { conditions, params } = buildSqlFilters(q, ["event_id IS NOT NULL"]);
    params.push(minEntries);
    const minIdx = params.length;
    params.push(limit);
    const limitIdx = params.length;

    const hitSql =
      sub === "titles"
        ? `SELECT winner_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL AND score NOT LIKE '%WEA%' AND score != 'To play'`
        : `SELECT winner_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = '${targetRound}' AND winner_id IS NOT NULL
           UNION SELECT loser_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = '${targetRound}' AND loser_id IS NOT NULL`;

    const raw: any[] = await db.$queryRawUnsafe(
      `WITH entries AS (
         SELECT pid, COUNT(DISTINCT event_id)::int AS ent FROM (
           SELECT winner_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
           UNION
           SELECT loser_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL
         ) e GROUP BY pid HAVING COUNT(DISTINCT event_id) >= $${minIdx}
       ),
       hits AS (
         SELECT pid, COUNT(DISTINCT event_id)::int AS cnt FROM (${hitSql}) h GROUP BY pid
       )
       SELECT e.pid, COALESCE(h.cnt, 0) AS cnt, e.ent, (COALESCE(h.cnt, 0)::float / e.ent * 100) AS pct
       FROM entries e LEFT JOIN hits h ON e.pid = h.pid
       ORDER BY pct DESC, cnt DESC
       LIMIT $${limitIdx}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: `${Number(r.pct).toFixed(1)}%`, extra: `${r.cnt}/${r.ent}` };
    });
    const word = sub === "titles" ? "titles" : roundLabel(targetRound);
    return {
      answer: rows[0] ? `Best ${tour} ${word} per entry${filterSuffix} (min. ${minEntries} entries): ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 1f. Fewest tournaments needed to reach N titles
  if (q.metric === "needed_to") {
    const nTarget = q.n ?? (q.level === "G" ? 5 : 10);
    const { conditions, params } = buildSqlFilters(q, ["event_id IS NOT NULL", "tourney_date IS NOT NULL"]);
    params.push(nTarget);
    const nIdx = params.length;
    params.push(limit);
    const limitIdx = params.length;

    const raw: any[] = await db.$queryRawUnsafe(
      `WITH ev AS (
         SELECT pid, event_id, MIN(tourney_date) AS ev_date,
                BOOL_OR(won_title) AS is_title
         FROM (
           SELECT winner_id AS pid, event_id, tourney_date,
                  (round = 'F' AND score NOT LIKE '%WEA%' AND score != 'To play') AS won_title
           FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
           UNION ALL
           SELECT loser_id AS pid, event_id, tourney_date, false AS won_title
           FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL
         ) x
         GROUP BY pid, event_id
       ),
       cum AS (
         SELECT pid, is_title,
                ROW_NUMBER() OVER (PARTITION BY pid ORDER BY ev_date, event_id) AS ent_num,
                SUM(CASE WHEN is_title THEN 1 ELSE 0 END) OVER (PARTITION BY pid ORDER BY ev_date, event_id) AS title_num
         FROM ev
       )
       SELECT pid, ent_num::int AS needed
       FROM cum
       WHERE is_title AND title_num = $${nIdx}
       ORDER BY needed ASC
       LIMIT $${limitIdx}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: `${r.needed}`, extra: "tournaments" };
    });
    return {
      answer: rows[0] ? `Fewest ${tour} tournaments needed to win ${nTarget} titles${filterSuffix}: ${rows[0].label} (${rows[0].value} tournaments).` : `No data found for ${nTarget} titles.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 1g. Most seasons with at least 1 win / title / final
  if (q.metric === "counter_seasons") {
    const sub = q.subMetric || "titles";
    const { conditions, params } = buildSqlFilters(q, ["year IS NOT NULL"]);
    params.push(limit);
    const limitIdx = params.length;

    let sql: string;
    if (sub === "titles") {
      sql = `SELECT winner_id AS pid, COUNT(DISTINCT year)::int AS seasons FROM "${schema}"."Match"
             WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL AND score NOT LIKE '%WEA%' AND score != 'To play'
             GROUP BY winner_id ORDER BY seasons DESC LIMIT $${limitIdx}`;
    } else if (sub === "finals") {
      sql = `WITH pf AS (
               SELECT winner_id AS pid, year FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = 'F' AND winner_id IS NOT NULL
               UNION
               SELECT loser_id AS pid, year FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND round = 'F' AND loser_id IS NOT NULL
             )
             SELECT pid, COUNT(DISTINCT year)::int AS seasons FROM pf GROUP BY pid ORDER BY seasons DESC LIMIT $${limitIdx}`;
    } else {
      sql = `SELECT winner_id AS pid, COUNT(DISTINCT year)::int AS seasons FROM "${schema}"."Match"
             WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
             GROUP BY winner_id ORDER BY seasons DESC LIMIT $${limitIdx}`;
    }
    const raw: any[] = await db.$queryRawUnsafe(sql, ...params);
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.seasons), extra: "seasons" };
    });
    const word = sub === "titles" ? "title" : sub === "finals" ? "final" : "match win";
    return {
      answer: rows[0] ? `Most ${tour} seasons with at least 1 ${word}${filterSuffix}: ${rows[0].label} (${rows[0].value} seasons).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 2. H2H between two specific players
  if (q.metric === "h2h_pair" && q.playerName && q.player2Name) {
    const [p1, p2] = await Promise.all([findBestPlayer(q.playerName), findBestPlayer(q.player2Name)]);
    if (!p1 || !p2) {
      return {
        answer: `I couldn't match both ${tour} players ("${q.playerName}" vs "${q.player2Name}"). Try using their full names.`,
        rows: [],
        recordUrl: linkInfo.url,
        recordLabel: linkInfo.label,
        tour,
        mode,
      };
    }

    const [p1Wins, p2Wins] = await Promise.all([
      db.match.count({ where: { ...baseWhere, winner_id: p1.id, loser_id: p2.id } }),
      db.match.count({ where: { ...baseWhere, winner_id: p2.id, loser_id: p1.id } }),
    ]);
    const n1 = p1.atpname || p1.player || p1.id;
    const n2 = p2.atpname || p2.player || p2.id;
    const [sA, sB] = [p1.slug || p1.id, p2.slug || p2.id].sort();
    const h2hUrl = tour === "WTA" ? `/wta/h2h/${sA}-vs-${sB}` : `/h2h/${sA}-vs-${sB}`;
    return {
      answer: `${n1} vs ${n2} H2H${filterSuffix}: ${n1} leads ${p1Wins}–${p2Wins} over ${p1Wins + p2Wins} matches.`,
      rows: [
        { rank: 1, label: n1, slug: p1.slug, value: `${p1Wins} wins` },
        { rank: 2, label: n2, slug: p2.slug, value: `${p2Wins} wins` },
      ],
      recordUrl: h2hUrl,
      recordLabel: `Open full ${n1} vs ${n2} H2H`,
      tour,
      mode,
    };
  }

  // 3. Single player career summary
  if (q.metric === "player" && q.playerName) {
    const player = await findBestPlayer(q.playerName);
    if (!player) {
      return {
        answer: `I couldn't find a ${tour} player matching "${q.playerName}".`,
        rows: [],
        recordUrl: linkInfo.url,
        recordLabel: linkInfo.label,
        tour,
        mode,
      };
    }
    const name = player.atpname || player.player || player.id;
    const [wins, losses, titles, finals, slamTitles] = await Promise.all([
      db.match.count({ where: { ...baseWhere, winner_id: player.id } }),
      db.match.count({ where: { ...baseWhere, loser_id: player.id } }),
      db.match.count({
        where: { ...baseWhere, winner_id: player.id, round: "F", NOT: [{ score: { contains: "WEA" } }, { score: "To play" }] },
      }),
      db.match.count({ where: { ...baseWhere, round: "F", OR: [{ winner_id: player.id }, { loser_id: player.id }] } }),
      db.match.count({
        where: { ...baseWhere, tourney_level: "G", winner_id: player.id, round: "F", NOT: [{ score: { contains: "WEA" } }, { score: "To play" }] },
      }),
    ]);
    const total = wins + losses;
    const pct = total > 0 ? ((wins / total) * 100).toFixed(1) : "0.0";
    return {
      answer: `${name}${filterSuffix}: ${wins}–${losses} (${pct}%), ${titles} titles (${finals} finals), ${slamTitles} Grand Slam titles.`,
      rows: [
        { rank: 1, label: "Matches Won", value: String(wins), slug: player.slug },
        { rank: 2, label: "Matches Lost", value: String(losses), slug: player.slug },
        { rank: 3, label: "Win Rate", value: `${pct}%`, slug: player.slug },
        { rank: 4, label: "Titles (Finals)", value: `${titles} (${finals})`, slug: player.slug },
        { rank: 5, label: "Grand Slam Titles", value: String(slamTitles), slug: player.slug },
      ],
      recordUrl: `/players/${encodeURIComponent(player.slug || player.id)}`,
      recordLabel: `Open ${name} profile`,
      tour,
      mode,
    };
  }

  // 4. Timespan (first → last tournament)
  if (q.metric === "timespan") {
    const { conditions, params } = buildSqlFilters(q, ["tourney_date IS NOT NULL"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH pm AS (
        SELECT winner_id AS pid, tourney_date FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
        UNION ALL
        SELECT loser_id AS pid, tourney_date FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL
      )
      SELECT pid, MIN(tourney_date) AS first_date, MAX(tourney_date) AS last_date,
             (MAX(tourney_date)::date - MIN(tourney_date)::date) AS span_days
      FROM pm GROUP BY pid HAVING COUNT(*) >= 2 ORDER BY span_days DESC LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      const days = Number(r.span_days) || 0;
      const y = Math.floor(days / 365.25);
      const d = Math.round(days - y * 365.25);
      return {
        rank: i + 1,
        label: p?.name || String(r.pid),
        slug: p?.slug ?? null,
        value: `${y}y ${d}d`,
        extra: `${new Date(r.first_date).toISOString().slice(0, 10)} → ${new Date(r.last_date).toISOString().slice(0, 10)}`,
      };
    });
    return {
      answer: rows[0] ? `Longest ${tour} timespan${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 5. Unique tournament entries
  if (q.metric === "entries") {
    const { conditions, params } = buildSqlFilters(q, ["event_id IS NOT NULL"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH pe AS (
        SELECT winner_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL
        UNION
        SELECT loser_id AS pid, event_id FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL
      )
      SELECT pid, COUNT(*)::int AS entries FROM pe GROUP BY pid ORDER BY entries DESC LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.entries) };
    });
    return {
      answer: rows[0] ? `Most ${tour} tournament entries${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 6. Oldest / Youngest winners
  if (q.metric === "oldest_winners" || q.metric === "youngest_winners") {
    const dir = q.metric === "oldest_winners" ? "DESC" : "ASC";
    const { conditions, params } = buildSqlFilters(q, [
      "round = 'F'",
      "winner_age IS NOT NULL",
      "winner_age > 12",
      "winner_id IS NOT NULL",
      "score NOT LIKE '%WEA%'",
      "score != 'To play'",
    ]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `SELECT winner_id AS pid, winner_age AS age, tourney_name, year
       FROM "${schema}"."Match"
       WHERE ${conditions.join(" AND ")}
       ORDER BY winner_age ${dir}
       LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return {
        rank: i + 1,
        label: p?.name || String(r.pid),
        slug: p?.slug ?? null,
        value: formatAge(Number(r.age)),
        extra: `${r.tourney_name ?? ""} ${r.year ?? ""}`.trim(),
      };
    });
    const adj = q.metric === "oldest_winners" ? "Oldest" : "Youngest";
    return {
      answer: rows[0] ? `${adj} ${tour} champion${filterSuffix}: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 7. Oldest / Youngest players to play a match
  if (q.metric === "oldest_players" || q.metric === "youngest_players") {
    const dir = q.metric === "oldest_players" ? "DESC" : "ASC";
    const extra = q.round ? [`round = '${q.round}'`] : [];
    const { conditions, params } = buildSqlFilters(q, extra);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH pa AS (
        SELECT winner_id AS pid, winner_age AS age, tourney_name, year FROM "${schema}"."Match"
          WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL AND winner_age IS NOT NULL AND winner_age > 12
        UNION ALL
        SELECT loser_id AS pid, loser_age AS age, tourney_name, year FROM "${schema}"."Match"
          WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL AND loser_age IS NOT NULL AND loser_age > 12
      )
      SELECT pid, age, tourney_name, year FROM pa ORDER BY age ${dir} LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return {
        rank: i + 1,
        label: p?.name || String(r.pid),
        slug: p?.slug ?? null,
        value: formatAge(Number(r.age)),
        extra: `${r.tourney_name ?? ""} ${r.year ?? ""}`.trim(),
      };
    });
    const adj = q.metric === "oldest_players" ? "Oldest" : "Youngest";
    return {
      answer: rows[0] ? `${adj} ${tour} player${filterSuffix}: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 8. Most Aces / Most Double Faults
  if (q.metric === "most_aces" || q.metric === "most_df") {
    const wCol = q.metric === "most_aces" ? "w_ace" : "w_df";
    const lCol = q.metric === "most_aces" ? "l_ace" : "l_df";
    const { conditions, params } = buildSqlFilters(q);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH st AS (
        SELECT winner_id AS pid, COALESCE(${wCol}, 0) AS val FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL AND ${wCol} IS NOT NULL
        UNION ALL
        SELECT loser_id AS pid, COALESCE(${lCol}, 0) AS val FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL AND ${lCol} IS NOT NULL
      )
      SELECT pid, SUM(val)::int AS total FROM st GROUP BY pid ORDER BY total DESC LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.total) };
    });
    const label = q.metric === "most_aces" ? "aces" : "double faults";
    return {
      answer: rows[0] ? `Most ${tour} ${label}${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 9. Most Wins / Titles in a single season
  if (q.metric === "most_wins_season" || q.metric === "most_titles_season") {
    const extra = q.metric === "most_titles_season"
      ? ["round = 'F'", "year IS NOT NULL", "winner_id IS NOT NULL", "score NOT LIKE '%WEA%'", "score != 'To play'"]
      : ["year IS NOT NULL", "winner_id IS NOT NULL"];
    const { conditions, params } = buildSqlFilters(q, extra);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `SELECT winner_id AS pid, year, COUNT(*)::int AS total
       FROM "${schema}"."Match"
       WHERE ${conditions.join(" AND ")}
       GROUP BY winner_id, year
       ORDER BY total DESC
       LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.total), extra: String(r.year) };
    });
    const word = q.metric === "most_titles_season" ? "titles" : "wins";
    return {
      answer: rows[0] ? `Most ${tour} ${word} in a single season${filterSuffix}: ${rows[0].label} (${rows[0].value} in ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 10. Most Titles / Wins at the same single tournament
  if (q.metric === "same_tournament_titles" || q.metric === "same_tournament_wins") {
    const extra = q.metric === "same_tournament_titles"
      ? ["round = 'F'", "tourney_id IS NOT NULL", "winner_id IS NOT NULL", "score NOT LIKE '%WEA%'", "score != 'To play'"]
      : ["tourney_id IS NOT NULL", "winner_id IS NOT NULL"];
    const { conditions, params } = buildSqlFilters(q, extra);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `SELECT winner_id AS pid, tourney_id, MAX(tourney_name) AS tourney_name, COUNT(*)::int AS total
       FROM "${schema}"."Match"
       WHERE ${conditions.join(" AND ")}
       GROUP BY winner_id, tourney_id
       ORDER BY total DESC
       LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.total), extra: r.tourney_name || String(r.tourney_id) };
    });
    const word = q.metric === "same_tournament_titles" ? "titles" : "wins";
    return {
      answer: rows[0] ? `Most ${tour} ${word} at a single tournament${filterSuffix}: ${rows[0].label} (${rows[0].value} at ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 11. Most played H2H rivalries
  if (q.metric === "h2h_most_played") {
    const { conditions, params } = buildSqlFilters(q, ["winner_id IS NOT NULL", "loser_id IS NOT NULL"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `SELECT LEAST(winner_id, loser_id) AS p1, GREATEST(winner_id, loser_id) AS p2, COUNT(*)::int AS total
       FROM "${schema}"."Match"
       WHERE ${conditions.join(" AND ")}
       GROUP BY LEAST(winner_id, loser_id), GREATEST(winner_id, loser_id)
       ORDER BY total DESC
       LIMIT $${params.length}`,
      ...params
    );
    const ids = raw.flatMap((r) => [String(r.p1), String(r.p2)]);
    const pMap = await fetchPlayerMap(db, ids);
    const rows: ChatRow[] = raw.map((r, i) => {
      const n1 = pMap.get(String(r.p1))?.name || String(r.p1);
      const n2 = pMap.get(String(r.p2))?.name || String(r.p2);
      return { rank: i + 1, label: `${n1} vs ${n2}`, value: String(r.total), extra: "matches" };
    });
    return {
      answer: rows[0] ? `Most played ${tour} rivalry${filterSuffix}: ${rows[0].label} (${rows[0].value} matches).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 12. Longest matches by duration
  if (q.metric === "longest_match") {
    const { conditions, params } = buildSqlFilters(q, ["minutes IS NOT NULL", "minutes > 0", "minutes < 700"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `SELECT winner_name, loser_name, tourney_name, year, minutes, score
       FROM "${schema}"."Match"
       WHERE ${conditions.join(" AND ")}
       ORDER BY minutes DESC
       LIMIT $${params.length}`,
      ...params
    );
    const rows: ChatRow[] = raw.map((r, i) => {
      const mins = Number(r.minutes);
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return {
        rank: i + 1,
        label: `${r.winner_name ?? "?"} def. ${r.loser_name ?? "?"}`,
        value: `${h}h ${m}m`,
        extra: `${r.tourney_name ?? ""} ${r.year ?? ""}`.trim(),
      };
    });
    return {
      answer: rows[0] ? `Longest ${tour} match${filterSuffix}: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 13. Most bagels (6-0 sets won)
  if (q.metric === "most_bagels") {
    const { conditions, params } = buildSqlFilters(q, ["score IS NOT NULL"]);
    params.push(limit);
    const raw: any[] = await db.$queryRawUnsafe(
      `WITH b AS (
        SELECT winner_id AS pid, (LENGTH(score) - LENGTH(REPLACE(score, '6-0', ''))) / 3 AS cnt
        FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND winner_id IS NOT NULL AND score LIKE '%6-0%'
        UNION ALL
        SELECT loser_id AS pid, (LENGTH(score) - LENGTH(REPLACE(score, '0-6', ''))) / 3 AS cnt
        FROM "${schema}"."Match" WHERE ${conditions.join(" AND ")} AND loser_id IS NOT NULL AND score LIKE '%0-6%'
      )
      SELECT pid, SUM(cnt)::int AS total FROM b GROUP BY pid ORDER BY total DESC LIMIT $${params.length}`,
      ...params
    );
    const pMap = await fetchPlayerMap(db, raw.map((r) => String(r.pid)));
    const rows: ChatRow[] = raw.map((r, i) => {
      const p = pMap.get(String(r.pid));
      return { rank: i + 1, label: p?.name || String(r.pid), slug: p?.slug ?? null, value: String(r.total) };
    });
    return {
      answer: rows[0] ? `Most ${tour} 6-0 sets (bagels) won${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 14. Finals / Round Reached
  if (q.metric === "finals" || q.metric === "round_reached") {
    const targetRound = q.metric === "finals" ? "F" : q.round || "SF";
    const [wGroups, lGroups] = await Promise.all([
      db.match.groupBy({ by: ["winner_id"], where: { ...baseWhere, round: targetRound, winner_id: { not: null } }, _count: { _all: true } }),
      db.match.groupBy({ by: ["loser_id"], where: { ...baseWhere, round: targetRound, loser_id: { not: null } }, _count: { _all: true } }),
    ]);
    const totals = new Map<string, number>();
    for (const r of wGroups) if (r.winner_id) totals.set(r.winner_id, (totals.get(r.winner_id) ?? 0) + r._count._all);
    for (const r of lGroups) if (r.loser_id) totals.set(r.loser_id, (totals.get(r.loser_id) ?? 0) + r._count._all);
    const top = Array.from(totals.entries()).sort((a, b) => b[1] - a[1]).slice(0, limit);
    const pMap = await fetchPlayerMap(db, top.map(([id]) => id));
    const rows: ChatRow[] = top.map(([id, count], i) => {
      const p = pMap.get(id);
      return { rank: i + 1, label: p?.name || id, slug: p?.slug ?? null, value: String(count) };
    });
    const rName = roundLabel(targetRound);
    return {
      answer: rows[0] ? `Most ${tour} ${rName} reached${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 15. Wins / Titles
  if (q.metric === "wins" || q.metric === "titles") {
    if (q.metric === "titles") {
      baseWhere.round = "F";
      baseWhere.NOT = [{ score: { contains: "WEA" } }, { score: "To play" }];
    }
    const grouped = await db.match.groupBy({
      by: ["winner_id"],
      where: { ...baseWhere, winner_id: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { winner_id: "desc" } },
      take: limit,
    });
    const pMap = await fetchPlayerMap(db, grouped.map((g) => String(g.winner_id)));
    const rows: ChatRow[] = grouped.map((g, i) => {
      const p = pMap.get(String(g.winner_id));
      return { rank: i + 1, label: p?.name || String(g.winner_id), slug: p?.slug ?? null, value: String(g._count._all) };
    });
    const word = q.metric === "titles" ? "titles" : "match wins";
    return {
      answer: rows[0] ? `All-time ${tour} leader for most ${word}${filterSuffix}: ${rows[0].label} (${rows[0].value}).` : `No data found.`,
      rows,
      recordUrl: linkInfo.url,
      recordLabel: linkInfo.label,
      tour,
      mode,
    };
  }

  // 16. Matches Played & Win Percentage
  const [winGroups, lossGroups] = await Promise.all([
    db.match.groupBy({ by: ["winner_id"], where: { ...baseWhere, winner_id: { not: null } }, _count: { _all: true } }),
    db.match.groupBy({ by: ["loser_id"], where: { ...baseWhere, loser_id: { not: null } }, _count: { _all: true } }),
  ]);
  const wl = new Map<string, { w: number; l: number }>();
  for (const r of winGroups) {
    if (!r.winner_id) continue;
    const prev = wl.get(r.winner_id) ?? { w: 0, l: 0 };
    prev.w += r._count._all;
    wl.set(r.winner_id, prev);
  }
  for (const r of lossGroups) {
    if (!r.loser_id) continue;
    const prev = wl.get(r.loser_id) ?? { w: 0, l: 0 };
    prev.l += r._count._all;
    wl.set(r.loser_id, prev);
  }
  const minMatches = q.metric === "percentage" ? (q.level ? 20 : q.surface ? 40 : 100) : 1;
  const ranked = Array.from(wl.entries())
    .map(([id, { w, l }]) => ({ id, w, l, total: w + l, pct: w + l > 0 ? (w / (w + l)) * 100 : 0 }))
    .filter((item) => item.total >= minMatches)
    .sort((a, b) => (q.metric === "percentage" ? b.pct - a.pct || b.w - a.w : b.total - a.total))
    .slice(0, limit);
  const pMap = await fetchPlayerMap(db, ranked.map((r) => r.id));
  const rows: ChatRow[] = ranked.map((item, i) => {
    const p = pMap.get(item.id);
    return {
      rank: i + 1,
      label: p?.name || item.id,
      slug: p?.slug ?? null,
      value: q.metric === "percentage" ? `${item.pct.toFixed(1)}%` : String(item.total),
      extra: `${item.w}–${item.l}`,
    };
  });
  const answer =
    q.metric === "percentage"
      ? rows[0] ? `Highest ${tour} win %${filterSuffix} (min. ${minMatches} matches): ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`
      : rows[0] ? `Most ${tour} matches played${filterSuffix}: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : `No data found.`;
  return { answer, rows, recordUrl: linkInfo.url, recordLabel: linkInfo.label, tour, mode };
}

function sanitizeReadOnlySql(rawSql: string): string | null {
  let sql = rawSql
    .trim()
    .replace(/^```(?:sql)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/;\s*$/, "")
    .trim();
  if (!sql) return null;
  if (!/^(SELECT|WITH)\b/i.test(sql)) return null;
  if (sql.includes(";")) return null;
  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|VACUUM|ANALYZE|DO|PREPARE|DEALLOCATE|PG_SLEEP|PG_CATALOG|INFORMATION_SCHEMA)\b/i;
  if (forbidden.test(sql)) return null;
  if (!/\bLIMIT\s+\d+/i.test(sql)) {
    sql = `${sql}\nLIMIT 15`;
  }
  return sql;
}

async function generateSqlWithGemini(
  question: string,
  tour: Tour,
  previousError?: string
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const schema = tour === "WTA" ? "wta" : "public";
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const todayIso = new Date().toISOString().slice(0, 10);
  const systemPrompt = `You are a PostgreSQL expert generating ONE read-only SELECT (or WITH ... SELECT) query for TennisMyLife (${tour}).
Today's date is ${todayIso}. NEVER guess a player's current age — ALWAYS compute it in SQL with (CURRENT_DATE - p.birthdate::date) / 365.25!
Use ONLY the schema "${schema}" with double-quoted identifiers:

Tables:
- "${schema}"."Match":
  id, event_id, tourney_id, tourney_name, surface ('Hard'|'Clay'|'Grass'|'Carpet'), draw_size,
  tourney_level ('G'=Grand Slam, 'M'=Masters/WTA 1000, 'F'=Finals, 'O'=Olympics, '500', '250', 'P', 'I', 'D'),
  tourney_date (date/timestamp), year (int), match_num (int),
  status (boolean - ALWAYS filter status = true),
  team_event (boolean - ALWAYS filter team_event = false unless asked about Davis/BJK Cup),
  winner_id (text), winner_name (text), winner_hand ('R'|'L'), winner_ht (int), winner_ioc (text), winner_age (double precision, e.g. 17.42), winner_rank (int),
  loser_id (text), loser_name (text), loser_hand ('R'|'L'), loser_ht (int), loser_ioc (text), loser_age (double precision), loser_rank (int),
  score (text), best_of (int), round ('R128'|'R64'|'R32'|'R16'|'QF'|'SF'|'F'|'RR'), minutes (int),
  w_ace, w_df, w_svpt, "w_1stIn", "w_1stWon", "w_2ndWon", "w_SvGms", "w_bpSaved", "w_bpFaced",
  l_ace, l_df, l_svpt, "l_1stIn", "l_1stWon", "l_2ndWon", "l_SvGms", "l_bpSaved", "l_bpFaced" (NOTE: mixed-case columns MUST be double-quoted!)
- "${schema}"."Player":
  id (text), slug (text), atpname (text), player (text), ioc (text), hand (text), height (int), birthdate (date/timestamp)
- "${schema}"."mv_top_played":
  player_id (text), total_played (int) -- use to break fuzzy name ties if needed
- "${schema}"."Ranking":
  id, "playerId" (text, joins Player.id), rank (int), points (int), "rankingDateId" (int, joins RankingDate.id)
- "${schema}"."RankingDate":
  id (int), date (timestamp/date)
- "${schema}"."v_match_games":
  id, event_id, tourney_id, tourney_name, tourney_level, surface, year, round, tourney_date, status, team_event,
  winner_id, winner_name, winner_rank, winner_age, loser_id, loser_name, loser_rank, loser_age, score,
  w_games (int - total games won by winner, tie-break parens already stripped),
  l_games (int - total games won by loser = winner's games lost),
  total_games (int - w_games + l_games),
  sets_played (int - number of valid sets played),
  w_sets (int - exact sets won by winner),
  l_sets (int - exact sets won by loser = winner's sets lost),
  w_tb (int - tie-breaks won by winner, sets = '7-6'),
  l_tb (int - tie-breaks won by loser, sets = '6-7'),
  down_2_0_win (boolean - true if completed 5-set win after losing BOTH set 1 and set 2)

Rules:
- Return ONLY raw SQL, NO markdown, NO explanation, NO trailing semicolon.
- PLAYER MATCHING: NEVER compare winner_id/loser_id to a player's name (they are short IDs like 'S0AG' or numeric strings)! Always match by winner_name/loser_name ILIKE '%Name%' OR JOIN "${schema}"."Player" p ON p.id = ... WHERE p.atpname ILIKE '%Name%' OR p.player ILIKE '%Name%'.
- ALWAYS aggregate for "how many" / "quanti" / "total" / "percentage" questions (return 1 row with COUNT/SUM, NEVER unaggregated per-match rows truncated by LIMIT!).
- DENOMINATOR RULE: for percentages/win rates under a filter (e.g. vs Top 10, on clay, in finals), BOTH numerator AND denominator MUST use the exact same filter! Example for vs Top 10: wins = (winner_id = p AND loser_rank <= 10), total matches = (winner_id = p AND loser_rank <= 10) OR (loser_id = p AND winner_rank <= 10).
- SCORE PARSING: best_of = 5 only means best-of-5 format, NOT a 5-set match! To filter actual 5-set matches, count set tokens excluding RET/W/O/DEF: score !~* '(RET|W/O|DEF)' AND array_length(regexp_split_to_array(trim(score), '\s+'), 1) = 5.
- GAMES/SETS WON/LOST / TOTAL GAMES / SETS PLAYED: ALWAYS query "${schema}"."v_match_games" instead of parsing score with regex!
  For a player pid across a match g: games_won = CASE WHEN g.winner_id = pid THEN g.w_games ELSE g.l_games END, games_lost = CASE WHEN g.winner_id = pid THEN g.l_games ELSE g.w_games END, sets_won = CASE WHEN g.winner_id = pid THEN g.w_sets ELSE g.l_sets END, sets_lost = CASE WHEN g.winner_id = pid THEN g.l_sets ELSE g.w_sets END. NEVER compute sets_lost as sets_played - 2!
  For "cumulative ... to win <tournament>", first select champions (event_id, year, winner_id AS pid, winner_name AS name) from "${schema}"."v_match_games" where status=true AND team_event=false AND round='F' AND score NOT LIKE '%WEA%' AND score != 'To play' [AND tourney_level=...], then JOIN "${schema}"."v_match_games" g ON g.event_id = c.event_id AND g.status=true AND g.team_event=false AND (g.winner_id = c.pid OR g.loser_id = c.pid), and GROUP BY c.pid, c.name, c.year, c.event_id!
- Prefer LIMIT 5 to 10 on leaderboard/record queries so ties are visible.
- BAGELS (6-0 sets won): for a player, sum across matches where winner_id = p: (length(score) - length(replace(score, '6-0', ''))) / 3, plus where loser_id = p: (length(score) - length(replace(score, '0-6', ''))) / 3.
- CONSECUTIVE STREAKS (vittorie/sconfitte consecutive): NEVER use plain COUNT(*)! ALWAYS use gaps-and-islands over BOTH wins AND losses (so the opposite result breaks the streak), ordered by tourney_date, COALESCE(match_num,0), id:
  - For a LOSING streak: win branch sets 0 AS is_loss, loss branch sets 1 AS is_loss; final query filters WHERE is_loss = 1!
  - For a WINNING streak: win branch sets 1 AS is_win, loss branch sets 0 AS is_win; final query filters WHERE is_win = 1!
  - seq = ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id) - ROW_NUMBER() OVER (PARTITION BY pid, is_target ORDER BY tourney_date, mn, id) AS grp; GROUP BY pid, name, grp; ORDER BY COUNT(*) DESC!
  - If joining Player, ALWAYS join with ON p.id = seq.pid (never a cross join!).
- RANK FILTERS (CRITICAL — NEVER mix these up!):
  - "AS Top X" / "come Top X" / "da Top X" (player's OWN rank): winner_rank IS NOT NULL AND winner_rank <= X on the win branch; loser_rank IS NOT NULL AND loser_rank <= X on the loss branch.
  - "VS Top X" / "contro Top X" / "against Top X" (OPPONENT's rank): loser_rank IS NOT NULL AND loser_rank <= X on the win branch; winner_rank IS NOT NULL AND winner_rank <= X on the loss branch.
- W-L RECORD RULE: for "bilancio" / "record" / "W-L" questions, ALWAYS return BOTH wins AND losses in ONE row (e.g. label = player name, value = wins::text || '-' || losses::text, extra = total matches)! NEVER return only wins.
- Note: there is NO "indoor" column on "Match", NO "Event" table, and NO tournament "country" column.
- For "never entered Top X" / "mai entrato nella Top X": use NOT EXISTS (SELECT 1 FROM "${schema}"."Ranking" r WHERE r."playerId" = pid AND r.rank <= X) — remember double quotes around "playerId"!
- For "future No. 1" / "futuri numeri 1": select DISTINCT "playerId" FROM "${schema}"."Ranking" WHERE rank = 1!
- For tie-break win rates (career/Slam/etc.): use "${schema}"."v_match_games" columns w_tb and l_tb (winner gets w_tb won / l_tb lost; loser gets l_tb won / w_tb lost).
- For comebacks from 0-2 sets down (5-setters): filter "${schema}"."v_match_games" WHERE down_2_0_win = true!
- In score, the MATCH WINNER is ALWAYS on the left: "lost first set 6-0 and won" => score LIKE '0-6 %' (NEVER '%6-0%'!). For "won from a set down" / "won after losing the first set": parse the first set token (strip tiebreak parens) and check split_part(tok1,'-',1)::int < split_part(tok1,'-',2)::int (do NOT use unsafe regexes; use regexp_replace(split_part(trim(score),' ',1), '\\([0-9]+\\)', '', 'g') and compare split_part(..., '-', 1)::int < split_part(..., '-', 2)::int!). For N CONSECUTIVE comeback wins in a tournament, ALWAYS use gaps-and-islands over the player's matches ordered by tourney_date, match_num, id and require HAVING COUNT(*) >= N!
- For "losses to the eventual tournament champion" / "sconfitte contro il futuro vincitore": first select champs (event_id, winner_id AS champ_id) from round='F' (excluding WEA/To play), then JOIN ALL matches m ON m.event_id = c.event_id AND m.winner_id = c.champ_id AND m.status=true AND m.team_event=false (DO NOT filter m.round='F' or m.tourney_level='F'!).
- For cumulative minutes to win a tournament: select champs (event_id, year, tourney_name, winner_id AS pid, winner_name AS name) from round='F' (excluding WEA/To play), then JOIN ALL matches m ON m.event_id = c.event_id AND m.status=true AND m.team_event=false AND (m.winner_id = c.pid OR m.loser_id = c.pid) AND m.minutes IS NOT NULL, and SUM(m.minutes)!
- For ranking difference between two finalists: ABS(winner_rank - loser_rank) with round='F' AND winner_rank IS NOT NULL AND loser_rank IS NOT NULL!
- Titles / Tournament champion / Slam winner: ALWAYS filter team_event = false AND (tourney_level IS NULL OR tourney_level NOT IN ('D', 'WGT')) AND round = 'F' AND score NOT LIKE '%WEA%' AND score != 'To play' AND use winner_id/winner_name/winner_ht/winner_age! Exclude ALL team events (Davis Cup, Fed/BJK Cup, Wightman Cup, United Cup, Laver Cup, ATP Cup, Hopman Cup). NEVER forget round = 'F' when asked who WON a tournament or Slam.
- SINGLE-PLAYER vs COMBINED MATCH STATS (aces/double faults): when asked for "most aces in a match" / "maggior numero di ace in una partita" (or best-of-3 / best-of-5 / Grand Slam), default to SINGLE-PLAYER stats via UNION ALL (winner_name/w_ace and loser_name/l_ace) — ONLY sum w_ace + l_ace when the user explicitly asks for "combined" / "total" / "both players" / "combinati" / "insieme" / "tra i due"! Also exclude Ostrava 1997 (corrupt placeholder ace stats w_ace=36, l_ace=34) when querying ace/df records.
- CUMULATIVE "BY AGE" / "AT AGE X" (weeks at No. 1, wins, titles): ALWAYS use an inclusive upper bound (rd.date::date <= (pl.birthdate::date + INTERVAL 'X years Y months Z days')::date, or winner_age <= X), NEVER exact equality '=' (which only matches 1 single week!).
- DEBUT / FIRST APPEARANCE ("on his/her debut", "all'esordio", "first tournament"): FIRST find each player's earliest tournament (event_id) matching the requested tourney_level (via ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, COALESCE(match_num,0), id) = 1 over BOTH winner_id AND loser_id), THEN filter that exact event_id for the result (e.g. round IN ('QF','SF','F') for quarterfinals or better). NEVER return total career counts!
- ALWAYS include explicit ORDER BY (e.g. DESC for most/tallest/highest, ASC for fewest/youngest/shortest) before LIMIT!
- Age filtering: "prima dei 17 anni" / "before turning 17" => age < 17. "dopo i 17 anni" / "after age 17" => age >= 18 (or explain if age >= 17). "a 17 anni" => age >= 17 AND age < 18.
- Prefer clean aliases: label, value, and optionally slug (from Player.slug) and extra.
- CONSECUTIVE GAP ("longest gap/interval between two consecutive titles/finals/matches/wins"): NEVER use MAX(date) - MIN(date)! ALWAYS use LAG(tourney_date::date) OVER (PARTITION BY pid ORDER BY tourney_date) and order by (dt - prev_dt) DESC!
- BREAK POINTS ("without being broken", "senza concedere break", "palle break salvate/concesse"): the columns on "Match" are camelCase and MUST be double-quoted: "w_bpFaced", "w_bpSaved", "l_bpFaced", "l_bpSaved"! A match winner held every service game (not broken) when "w_bpFaced" IS NOT NULL AND "w_bpSaved" IS NOT NULL AND "w_bpFaced" = "w_bpSaved".
- Always include LIMIT 10 (between 5 and 15 — NEVER use LIMIT 1 for record/leaderboard questions so ties are never hidden!).
- For career MATCH WINS vs No. 1 / Top X (NOT titles): do NOT exclude Davis Cup (tourney_level = 'D') unless the user explicitly asks to exclude Davis Cup / team events; filter only m.status = true AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND (m.score NOT LIKE '%WEA%').
- Strictly read-only SELECT/WITH only.${retrieveGoldenExamples(question, schema, 3)}`;

  const userText = previousError
    ? `Question: ${question}\nPrevious SQL failed with PostgreSQL error: ${previousError}\nFix the SQL query and return ONLY the corrected SQL.`
    : `Question: ${question}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userText }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 1200 },
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  }
}

async function runTextToSqlFallback(question: string, tour: Tour): Promise<ChatResponsePayload | null> {
  const db = prismaForTour(tour) as any;
  let lastError: string | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const rawSql = await generateSqlWithGemini(question, tour, lastError);
    if (!rawSql) return null;
    const sql = sanitizeReadOnlySql(rawSql);
    if (!sql) {
      lastError = "Previous output was not a valid single SELECT/WITH query.";
      continue;
    }

    try {
      const rawRows: any[] = await db.$transaction(async (tx: any) => {
        await tx.$executeRawUnsafe(`SET TRANSACTION READ ONLY`);
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '25000'`);
        return tx.$queryRawUnsafe(sql);
      }, { timeout: 15000 });

      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return {
          answer: `No matching ${tour} records were found for that query.`,
          rows: [],
          recordUrl: recordTourPath("/records", tour),
          recordLabel: `Browse ${tour} records`,
          tour,
          mode: "gemini",
        };
      }

      const toDisplay = (v: unknown): string => {
        if (v === null || v === undefined) return "";
        if (typeof v === "bigint") return v.toString();
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        return String(v);
      };

      const rows: ChatRow[] = rawRows.slice(0, 15).map((r, i) => {
        const keys = Object.keys(r || {});
        const labelVal = r.label ?? r.name ?? r.player ?? r.atpname ?? r[keys[0]];
        const valueKey =
          "value" in r ? "value" : keys.find((k) => k !== "label" && k !== "slug" && k !== "extra" && k !== "id" && k !== "name" && k !== "player" && k !== "atpname") ?? keys[0];
        const slugVal = typeof r.slug === "string" && r.slug.trim() ? r.slug.trim() : null;
        const extraVal = r.extra !== undefined && r.extra !== null ? toDisplay(r.extra) : undefined;
        return {
          rank: i + 1,
          label: toDisplay(labelVal) || `Row ${i + 1}`,
          slug: slugVal,
          value: toDisplay(r[valueKey]),
          extra: extraVal,
        };
      });

      const firstSlug = rows.find((r) => r.slug)?.slug;
      const fallbackText = rows[0] ? `${rows[0].label}: ${rows[0].value}` : "Query completed.";
      const answer = await generateNaturalAnswerWithGemini(question, tour, rows, fallbackText);

      return {
        answer,
        rows,
        recordUrl: firstSlug ? `/players/${encodeURIComponent(firstSlug)}` : recordTourPath("/records", tour),
        recordLabel: firstSlug ? `Open player profile` : `Browse ${tour} records`,
        tour,
        mode: "gemini",
      };
    } catch (err: any) {
      const fullErr = String(err?.message || err);
      const pgMatch = fullErr.match(/Message:\s*`?([^\n`]+)/i);
      lastError = (pgMatch ? pgMatch[1] : fullErr.slice(-320)).trim();
      console.warn(`[records/chat] text-to-sql attempt ${attempt + 1} failed:`, lastError);
    }
  }

  return null;
}

type HistoryItem = { role: "user" | "assistant"; text: string };

function isLikelyFollowUp(question: string): boolean {
  const words = question.trim().split(/\s+/).length;
  if (words <= 7) return true;
  return /^\s*(e\b|and\b|ma\b|but\b|anche\b|also\b|what about|how about|invece\b|instead\b|solo\b|only\b)/i.test(question) ||
    /\b(he|she|they|him|her|them|his|their|this|that|these|those|same|it|lui|lei|loro|quest[oaie]|quell[oaie]|stess[oaie]|di questi|di loro|invece|instead|anche|also|there|l[ìi])\b/i.test(question);
}

async function rewriteFollowUpWithGemini(
  question: string,
  history: HistoryItem[],
  tour: Tour
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || history.length === 0 || !isLikelyFollowUp(question)) {
    return question;
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const transcript = history
    .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`)
    .join("\n");

  const prompt = `Given this recent ${tour} tennis records chat history:
${transcript}

Rewrite the user's latest message into a single self-contained standalone question in the SAME language so it can be answered without reading the history.
- If it IS a follow-up (e.g. "And on clay?", "E prima dei 25 anni?", "What about Djokovic?", "How many of those were Slams?"), carry over the relevant metric, tournament, age, surface, or player(s) from the history.
- If it is a COMPLETELY new unrelated question, return it UNCHANGED.
Return ONLY the rewritten question text, nothing else.

Latest message: ${question}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 120 },
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return question;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts ?? [])
      .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!text || text.length > 300) return question;
    return text;
  } catch {
    return question;
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "local";
    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a minute and try again." },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawQuestion = String(body?.question ?? "").trim();
    if (!rawQuestion || rawQuestion.length > 300) {
      return NextResponse.json(
        { error: "Please enter a question (max 300 characters)." },
        { status: 400 }
      );
    }

    const tour: Tour =
      body?.tour === "WTA" || body?.tour === "ATP" ? body.tour : await getTour();

    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const history: HistoryItem[] = rawHistory
      .filter((h: any) => (h?.role === "user" || h?.role === "assistant") && typeof h?.text === "string" && h.text.trim().length > 0)
      .slice(-6)
      .map((h: any) => ({ role: h.role as "user" | "assistant", text: String(h.text).trim().slice(0, 300) }));

    const question = await rewriteFollowUpWithGemini(rawQuestion, history, tour);

    const cacheKey = `${tour}:${question.toLowerCase()}`;
    const cached = cacheMap.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return NextResponse.json(cached.payload);
    }

    // Fast deterministic detection for explicit "Player A vs Player B" / "tra A e B" / "A contro B" H2H queries
    const directVs =
      question.match(/^\s*(?:h2h|head[- ]to[- ]head|bilancio|scontri diretti)?\s*([a-z][a-z'\-\s]{2,26}?)\s+(?:vs\.?|contro|against)\s+([a-z][a-z'\-\s]{2,26}?)(?:\s+(?:on|su|sulla|in|nel|at)\s+([a-z0-9\s]+))?\??\s*$/i) ||
      question.match(/(?:h2h|head[- ]to[- ]head|bilancio|scontri diretti).*?\b(?:tra|between)\s+([a-z][a-z'\-\s]{2,26}?)\s+(?:e|and)\s+([a-z][a-z'\-\s]{2,26}?)(?:\s+(?:on|su|sulla|in|nel|at)\s+([a-z0-9\s]+))?\??\s*$/i) ||
      question.match(/(?:quante|how many)\s+(?:partite|match|vittorie|wins|matches).*?\b(?:vinto|ottenuto|won|beat)\s+([a-z][a-z'\-\s]{2,26}?)\s+(?:contro|against|vs\.?)\s+([a-z][a-z'\-\s]{2,26}?)(?:\s+(?:on|su|sulla|in|nel|at)\s+([a-z0-9\s]+))?\??\s*$/i);
    if (directVs) {
      const h2hParsed: ParsedQuery = {
        metric: "h2h_pair",
        playerName: directVs[1].trim(),
        player2Name: directVs[2].trim(),
        surface: normalizeSurface(directVs[3] || question),
        level: normalizeLevel(directVs[3] || question),
        limit: 5,
      };
      const payload = await executeRecordQuery(h2hParsed, tour, process.env.GEMINI_API_KEY ? "gemini" : "local");
      if (process.env.GEMINI_API_KEY && payload.rows.length > 0) {
        payload.answer = await generateNaturalAnswerWithGemini(question, tour, payload.rows, payload.answer);
      }
      cacheMap.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
      return NextResponse.json(payload);
    }

    const hasComplexSqlCondition =
      /\b(tornei consecutivi|consecutive tournaments|titol[io] consecutiv\w*|consecutive titles?|intervallo\s+temporale|longest\s+(?:gap|interval)|gap\s+between|tra\s+due\s+\w+|between\s+two\s+\w+|semifinal[ei]?|semi-final|pi[ùu] giovani di|younger than|pi[ùu] vecchi di|older than|meglio classificat[ioae]?|higher[- ]ranked|futur[ioae]?|future|senza\b|without\b|sotto di due set|down (?:two|2) sets|0[-–]2|mai entrat[ioae]?|never (?:entered|reached)|generazion[ei]?\w*|generations?|tie[- ]?break\w*|break\s*point\w*|pall[ea]\s+break|concedere.{0,15}break|subir[e]?.*break|being\s+broken|dropped\s+serve|hold(?:ing)?\s+serve|set persi|sets lost|game persi|games lost|set consecutiv\w*|consecutive sets?|stessa superficie|same surface|perdendo\b.{0,20}\b(?:set|game)|losing\b.{0,20}\b(?:sets?|games?)|lungo il cammino|rimont\w*|comeback\w*|medesimo torneo|stesso torneo|same tournament|single tournament|singolo torneo|un solo torneo|first defeat|prima sconfitta|et[àa] attuale|current age|left[- ]?hand\w*|mancin[io]|right[- ]?hand\w*|destrors[io]|before (?:turning|age)\s+\d+|after (?:turning|age)\s+\d+|prima dei\s+\d+|dopo i\s+\d+|top\s*\d+|ranking|classifica|world\s*no\.?\s*\d*|numero\s*\d+|weeks?\s+at|settimane\s+al|no\.?\s*1|n[°º.]?\s*1|by\s+age\s+\d+|at\s+age\s+\d+|all['’]et[àa]\s+di\s+\d+|debut\w*|esordio|first appearance|prima apparizione)\b/i.test(question);

    const mentionsSpecificTourneyName =
      /\b(roland garros|french open|wimbledon|australian open|us open|indian wells|miami|rome|roma|madrid|monte[- ]?carlo|cincinnati|paris|parigi|shanghai|canada|toronto|montreal|stuttgart|halle|queen(?:'s)?|doha|dubai|beijing|pechino|wuhan|acapulco|barcelona|barcellona|hamburg|amburgo|basel|basilea|vienna|rotterdam|tokyo|sydney|melbourne|charleston|st\.?\s*petersburg)\b/i.test(question);

    const isComplexFallbackBlocked = (reason: string): NextResponse =>
      NextResponse.json({
        tour,
        mode: "local",
        metric: "unsupported",
        answer: reason,
        rows: [],
        ctaLabel: `Browse all ${tour} records`,
        ctaPath: tour === "WTA" ? "/wta/records" : "/records",
      });

    // Fast path: skip the Gemini router call when the question already requires Text-to-SQL
    if (hasComplexSqlCondition && process.env.GEMINI_API_KEY) {
      const sqlPayload = await runTextToSqlFallback(question, tour);
      if (sqlPayload) {
        if (sqlPayload.rows.length > 0) cacheMap.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload: sqlPayload });
        return NextResponse.json(sqlPayload);
      }
      return isComplexFallbackBlocked(
        `I couldn't compute this specific ${tour} record right now (AI query temporarily unavailable or timed out). Please try again in a moment.`
      );
    }

    const geminiParsed = await parseQuestionWithGemini(question, tour);
    const mode: "gemini" | "local" = geminiParsed ? "gemini" : "local";
    const parsed = geminiParsed ?? parseQuestionLocally(question);

    const isPlayerSpecificOnLeaderboard =
      Boolean(parsed.playerName) &&
      !["player", "h2h_pair", "at_age", "unsupported"].includes(parsed.metric);

    const mentionsSpecificTourney =
      ["longest_match", "same_tournament_titles", "same_tournament_wins", "titles", "wins", "finals", "played", "round_reached", "percentage", "entries", "most_titles_season", "most_wins_season"].includes(parsed.metric) &&
      mentionsSpecificTourneyName;

    if ((parsed.metric === "unsupported" || isPlayerSpecificOnLeaderboard || mentionsSpecificTourney) && process.env.GEMINI_API_KEY) {
      const sqlPayload = await runTextToSqlFallback(question, tour);
      if (sqlPayload) {
        if (sqlPayload.rows.length > 0) cacheMap.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload: sqlPayload });
        return NextResponse.json(sqlPayload);
      }
      if (isPlayerSpecificOnLeaderboard || mentionsSpecificTourney) {
        return isComplexFallbackBlocked(
          `I couldn't compute this specific ${tour} record right now (AI query temporarily unavailable or timed out). Please try again in a moment.`
        );
      }
    }

    // Never return a misleading unrelated leaderboard when Gemini failed on a complex condition
    if (hasComplexSqlCondition) {
      return isComplexFallbackBlocked(
        `This specific ${tour} metric isn't directly supported in local mode. Please try again when AI search is available.`
      );
    }

    const payload = await executeRecordQuery(parsed, tour, mode);
    if (mode === "gemini" && payload.rows.length > 0) {
      payload.answer = await generateNaturalAnswerWithGemini(question, tour, payload.rows, payload.answer);
    }
    if (payload.rows.length > 0) {
      cacheMap.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
    }
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[records/chat] error:", err);
    return NextResponse.json(
      { error: "Unable to query records right now. Please try again." },
      { status: 500 }
    );
  }
}
