import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";
import { tourPath, type Tour } from "@/lib/tour-path";
import { createH2HUrl } from "@/lib/utils";
import { getWtaTeamTournamentIds } from "@/lib/wta-team-tournaments";
import { WHITELIST_ENTRIES } from "@/lib/seo/records-policy";
import wtaNarratives from "@/app/records/wta-narratives.json";

export const dynamic = "force-dynamic";

type TournamentCacheEntry = {
  id: number;
  slug: string | null;
  displayName: string;
  searchText: string;
  surfaces: string[];
};

type RecordEntry = {
  title: string;
  basePath: string;
  searchText: string;
};

const TOURNAMENT_CACHE = new Map<Tour, { expiresAt: number; items: TournamentCacheEntry[] }>();
const RECORD_CACHE = new Map<Tour, RecordEntry[]>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function extractFirstString(field: unknown): string {
  if (!field) return "";
  if (typeof field === "string") return field;
  if (Array.isArray(field)) {
    for (const el of field) {
      const s = extractFirstString(el);
      if (s) return s;
    }
    return "";
  }
  if (typeof field === "object") {
    for (const v of Object.values(field as Record<string, unknown>)) {
      const s = extractFirstString(v);
      if (s) return s;
    }
  }
  return "";
}

function extractNames(field: unknown): string[] {
  if (!field) return [];
  if (typeof field === "string") return [field];
  if (Array.isArray(field)) return field.flatMap((f) => extractNames(f));
  if (typeof field === "object") {
    return Object.values(field as Record<string, unknown>).flatMap((v) => extractNames(v));
  }
  return [];
}

function normalizeTournamentName(raw: unknown): string {
  return extractFirstString(raw)
    .replace("Australian Championships", "Australian Open")
    .replace("Australia Open", "Australian Open")
    .replace("French Championships", "Roland Garros")
    .replace("British Championships", "Wimbledon")
    .replace("US Championships", "US Open")
    .trim();
}

function slugToTitle(path: string, tour: Tour): string {
  const slug = path.replace(/^\/(?:wta\/)?records\//, "").replace(/^\/+/, "");
  const parts = slug
    .split(/[-/]+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (lower === "atp") return "ATP";
      if (lower === "wta") return "WTA";
      if (lower === "h2h") return "H2H";
      if (lower === "bjk") return "BJK";
      if (lower === "ageofnth") return "Age of Nth";
      if (lower === "in" || lower === "on" || lower === "of" || lower === "at" || lower === "per" || lower === "a" || lower === "by" || lower === "the" || lower === "to") {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    });
  if (!parts.length) return tour === "WTA" ? "WTA Records" : "ATP Records";
  parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
  return parts.join(" ");
}

function getRecordsForTour(tour: Tour): RecordEntry[] {
  const cached = RECORD_CACHE.get(tour);
  if (cached) return cached;

  const seen = new Set<string>();
  const items: RecordEntry[] = [];

  if (tour === "WTA") {
    for (const key of Object.keys(wtaNarratives as Record<string, unknown>)) {
      if (!key.startsWith("/records/")) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      const title = slugToTitle(key, "WTA");
      items.push({
        title,
        basePath: key,
        searchText: `${title} ${key.replace(/[-/]/g, " ")}`.toLowerCase(),
      });
    }
  } else {
    for (const entry of WHITELIST_ENTRIES) {
      const basePath = entry.canonicalPath || `/records/${entry.slug.join("/")}`;
      if (seen.has(basePath)) continue;
      seen.add(basePath);
      const title = entry.title ? entry.title.replace(/\s*\|\s*.*$/, "").trim() : slugToTitle(basePath, "ATP");
      items.push({
        title,
        basePath,
        searchText: `${title} ${basePath.replace(/[-/]/g, " ")}`.toLowerCase(),
      });
    }
  }

  RECORD_CACHE.set(tour, items);
  return items;
}

async function getTournamentsForTour(tour: Tour): Promise<TournamentCacheEntry[]> {
  const now = Date.now();
  const cached = TOURNAMENT_CACHE.get(tour);
  if (cached && cached.expiresAt > now) return cached.items;

  const [rows, teamIds] = await Promise.all([
    prisma.tournament.findMany({
      select: { id: true, slug: true, name: true, category: true, surfaces: true },
      orderBy: { id: "asc" },
    }),
    tour === "WTA" ? getWtaTeamTournamentIds() : Promise.resolve(null),
  ]);

  const items: TournamentCacheEntry[] = [];
  for (const t of rows) {
    const categories = extractNames(t.category);
    if (teamIds && (teamIds.has(String(t.id)) || categories.includes("D") || categories.includes("WGT"))) {
      continue;
    }
    const rawNames = extractNames(t.name).map(normalizeTournamentName).filter(Boolean);
    const displayName = rawNames[0] || "";
    if (!displayName) continue;
    const surfaces = Array.from(
      new Set(
        extractNames(t.surfaces)
          .map((s) => s.replace(/\(.*indoor.*\)/i, "").replace(/\bindoor\b/gi, "").trim())
          .filter(Boolean)
      )
    );
    items.push({
      id: t.id,
      slug: t.slug ?? null,
      displayName,
      surfaces,
      searchText: `${rawNames.join(" ")} ${t.slug ?? ""} ${surfaces.join(" ")} ${t.id}`.toLowerCase(),
    });
  }

  TOURNAMENT_CACHE.set(tour, { expiresAt: now + CACHE_TTL_MS, items });
  return items;
}

async function searchPlayers(term: string, tour: Tour, limit = 6) {
  const q = term.trim();
  if (!q) return [];
  const schema = tour === "WTA" ? "wta" : "public";
  const containsPattern = `%${q}%`;

  const rows = await prisma.$queryRawUnsafe<
    Array<{ id: string; slug: string | null; atpname: string | null; ioc: string | null; played: number }>
  >(
    `SELECT p.id::text AS id, p.slug, p.atpname, p.ioc, COALESCE(mv.total_played, 0)::int AS played
     FROM "${schema}"."Player" p
     LEFT JOIN "${schema}"."mv_top_played" mv ON mv.player_id = p.id
     WHERE p.atpname ILIKE $1
     ORDER BY
       CASE WHEN LOWER(p.atpname) = LOWER($2) THEN 0 ELSE 1 END,
       COALESCE(mv.total_played, 0) DESC,
       p.atpname ASC
     LIMIT $3`,
    containsPattern,
    q,
    limit
  );

  return rows.map((p) => ({
    id: String(p.id),
    name: p.atpname || String(p.id),
    ioc: p.ioc || null,
    href: `/players/${p.slug || p.id}`,
  }));
}

function parseH2HQuery(q: string): [string, string] | null {
  const match = q.match(/^\s*(.+?)\s+(?:vs\.?|v\.?|\/|-)\s+(.+?)\s*$/i);
  if (!match) return null;
  const a = match[1].trim();
  const b = match[2].trim();
  if (a.length < 2 || b.length < 2) return null;
  return [a, b];
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawQ = (searchParams.get("q") || "").trim();
    const tourParam = (searchParams.get("tour") || "").toUpperCase();
    const tour: Tour = tourParam === "WTA" || tourParam === "ATP" ? tourParam : await getTour();

    if (rawQ.length < 2) {
      return NextResponse.json({
        tour,
        query: rawQ,
        players: [],
        tournaments: [],
        records: [],
        h2h: [],
      });
    }

    const lowerQ = rawQ.toLowerCase();
    const tokens = lowerQ.split(/\s+/).filter(Boolean);
    const h2hPair = parseH2HQuery(rawQ);

    const [players, allTournaments, h2hMatches] = await Promise.all([
      h2hPair ? Promise.resolve([]) : searchPlayers(rawQ, tour, 6),
      h2hPair ? Promise.resolve([]) : getTournamentsForTour(tour),
      h2hPair
        ? Promise.all([searchPlayers(h2hPair[0], tour, 3), searchPlayers(h2hPair[1], tour, 3)])
        : Promise.resolve([[], []] as const),
    ]);

    const h2h: { title: string; subtitle: string; href: string; iocA: string | null; iocB: string | null }[] = [];
    if (h2hPair) {
      const [listA, listB] = h2hMatches;
      const seenPairs = new Set<string>();
      for (const a of listA) {
        for (const b of listB) {
          if (a.id === b.id) continue;
          const href = tourPath(createH2HUrl(a.name, b.name), tour);
          if (seenPairs.has(href)) continue;
          seenPairs.add(href);
          h2h.push({
            title: `${a.name} vs ${b.name}`,
            subtitle: `${tour} Head-to-Head`,
            href,
            iocA: a.ioc,
            iocB: b.ioc,
          });
          if (h2h.length >= 6) break;
        }
        if (h2h.length >= 6) break;
      }
    } else if (players.length >= 2) {
      // Offer a quick H2H shortcut between the top two matched players
      const [a, b] = players;
      if (a.id !== b.id) {
        h2h.push({
          title: `${a.name} vs ${b.name}`,
          subtitle: `Compare top matches · ${tour} H2H`,
          href: tourPath(createH2HUrl(a.name, b.name), tour),
          iocA: a.ioc,
          iocB: b.ioc,
        });
      }
    }

    const tournaments = h2hPair
      ? []
      : allTournaments
          .filter((t) => tokens.every((tok) => t.searchText.includes(tok)))
          .sort((a, b) => {
            const aStarts = a.displayName.toLowerCase().startsWith(lowerQ) ? 0 : 1;
            const bStarts = b.displayName.toLowerCase().startsWith(lowerQ) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
            return a.displayName.localeCompare(b.displayName);
          })
          .slice(0, 5)
          .map((t) => ({
            id: t.id,
            name: t.displayName,
            surfaces: t.surfaces.slice(0, 2),
            href: tourPath(`/tournaments/${t.slug || t.id}`, tour),
          }));

    const records = h2hPair
      ? []
      : getRecordsForTour(tour)
          .filter((r) => tokens.every((tok) => r.searchText.includes(tok)))
          .slice(0, 6)
          .map((r) => ({
            title: r.title,
            href: tourPath(r.basePath, tour),
          }));

    return NextResponse.json({
      tour,
      query: rawQ,
      players,
      tournaments,
      records,
      h2h,
    });
  } catch (err) {
    console.error("Global search error:", err);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
