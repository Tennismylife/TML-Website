import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";

function buildLevelWhere(levels: string[], isWta: boolean) {
  if (levels.length === 0) return {};
  if (!isWta || !levels.includes("F")) {
    return { tourney_level: { in: levels } };
  }
  const otherLevels = levels.filter((l) => l !== "F");
  if (otherLevels.length === 0) {
    // Only true WTA Finals (exclude Tournament of Champions 1043 & Zhuhai Elite Trophy 1081)
    return { tourney_level: "F", tourney_id: "808" };
  }
  return {
    OR: [
      { tourney_level: { in: otherLevels } },
      { tourney_level: "F", tourney_id: "808" },
    ],
  };
}

export async function GET(request: NextRequest) {
  try {
    const isWta = (await getTour()) === "WTA";
    const { searchParams } = new URL(request.url);

    const surfacesParam = searchParams.getAll("surface");
    const levelsParam = searchParams.getAll("level");
    const roundsParam = searchParams.getAll("round");
    const typeParam = searchParams.get("type") || "oldest";
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(100, Math.floor(limitParam))) : 100;
    const isYoungest = typeParam === "youngest";
    const levelWhere = buildLevelWhere(levelsParam, isWta);

    // Funzione per prendere top giocatori (winner + loser) direttamente dal DB
    const getTopPlayers = async (type: "winner" | "loser") => {
      return prisma.match.findMany({
        where: {
          team_event: false,
          [`${type}_age`]: { not: null },
          ...(surfacesParam.length > 0 && { surface: { in: surfacesParam } }),
          ...levelWhere,
          ...(roundsParam.length > 0 && { round: { in: roundsParam } }),
        },
        select: {
          id: true,
          [`${type}_id`]: true,
          [`${type}_name`]: true,
          [`${type}_ioc`]: true,
          [`${type}_age`]: true,
          tourney_id: true,
          tourney_name: true,
          event_id: true,
          year: true,
        },
        orderBy: { [`${type}_age`]: isYoungest ? "asc" : "desc" },
        take: limit * 2, // prendiamo un buffer per eventuali duplicati
      });
    };

    // Parallelizza le query
    const [winners, losers] = await Promise.all([
      getTopPlayers("winner"),
      getTopPlayers("loser"),
    ]);

    // Unisci in mappa per evitare duplicati
    const playersMap = new Map<string, any>();

    const processPlayer = (p: any, type: "winner" | "loser") => {
      const key = `${p[type + "_id"]}_${p.event_id ?? "noEvent"}`;
      if (!playersMap.has(key)) {
        playersMap.set(key, {
          id: p[type + "_id"],
          name: p[type + "_name"],
          ioc: p[type + "_ioc"],
          age: p[type + "_age"],
          event_id: p.event_id ?? "noEvent",
          tourney_id: p.tourney_id,
          tourney_name: p.tourney_name,
          year: p.year,
        });
      }
    };

    winners.forEach(p => processPlayer(p, "winner"));
    losers.forEach(p => processPlayer(p, "loser"));

    // Ordina e limita il risultato finale
    const playersSorted = Array.from(playersMap.values())
      .sort((a, b) => (isYoungest ? a.age - b.age : b.age - a.age))
      .slice(0, limit);

    const responseKey = isYoungest ? "youngestPlayers" : "oldestPlayers";

    // Attach player and tournament slugs when available
    const playerIds = playersSorted.map(p => String(p.id)).filter(Boolean);

    // Collect tourney id parts (some values may include composite strings like "581-1977")
    const tourneyIdParts = playersSorted.map(p => {
      const tid = String(p.tourney_id ?? '');
      return tid.includes('-') ? tid.split('-')[0] : tid;
    }).filter(Boolean);

    const uniqueTourneyIds = Array.from(new Set(tourneyIdParts.map(t => Number(t)).filter(n => Number.isFinite(n))));

    const result = playersSorted;

    if (playerIds.length > 0) {
      const playerRows = await prisma.player.findMany({ where: { id: { in: playerIds } }, select: { id: true, slug: true } });
      const playerSlugMap = new Map(playerRows.map(r => [String(r.id), r.slug] as [string, string | null]));
      result.forEach(p => { (p as any).slug = playerSlugMap.get(String(p.id)) ?? null; });
    }

    if (uniqueTourneyIds.length > 0) {
      const tourneyRows = await prisma.tournament.findMany({ where: { id: { in: uniqueTourneyIds } }, select: { id: true, slug: true } });
      const tourneySlugMap = new Map(tourneyRows.map(r => [String(r.id), r.slug] as [string, string | null]));
      result.forEach(p => {
        const tid = String(p.tourney_id ?? '');
        const tidPart = tid.includes('-') ? tid.split('-')[0] : tid;
        (p as any).tourney_slug = tourneySlugMap.get(tidPart) ?? null;
      });
    }

    return NextResponse.json({ [responseKey]: result });
  } catch (error) {
    console.error("Error fetching players:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
