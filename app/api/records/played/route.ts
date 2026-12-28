import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = 'force-dynamic';


export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);

    // Filtri
    const selectedSurfaces = url.searchParams.getAll("surface");
    const selectedLevels = url.searchParams.getAll("level");
    const selectedRounds = url.searchParams.getAll("round");
    const selectedBestOf = url.searchParams
      .getAll("bestOf")
      .map(b => parseInt(b))
      .filter(n => !isNaN(n));

    const hasFilters =
      selectedSurfaces.length ||
      selectedLevels.length ||
      selectedRounds.length ||
      selectedBestOf.length;

    let players: { id: string; name: string; ioc: string; totalPlayed: number }[] = [];
    let totalCount = 0;

    if (hasFilters) {
      const excludeWightman = selectedLevels.includes("D") && (await getTour()) === "WTA";
      const matchWhere = {
        status: true,
        ...(selectedSurfaces.length ? { surface: { in: selectedSurfaces } } : {}),
        ...(selectedLevels.length ? { tourney_level: { in: selectedLevels } } : {}),
        ...(excludeWightman ? { NOT: { tourney_name: { contains: "Wightman", mode: "insensitive" as const } } } : {}),
        ...(selectedRounds.length ? { round: { in: selectedRounds } } : {}),
        ...(selectedBestOf.length > 0 ? { best_of: { in: selectedBestOf } } : {}),
      };

      // Query live filtrata
      const filtered = await prisma.match.groupBy({
        by: ["winner_id", "winner_name", "winner_ioc"],
        where: matchWhere,
        _count: { winner_id: true },
      });

      const filteredLosers = await prisma.match.groupBy({
        by: ["loser_id", "loser_name", "loser_ioc"],
        where: matchWhere,
        _count: { loser_id: true },
      });

      // Somma vincitori e perdenti (accumulando anche varianti di nome/IOC null)
      const playerMap = new Map<string, { id: string; name: string; ioc: string; totalPlayed: number }>();
      for (const w of filtered) {
        if (!w.winner_id) continue;
        const key = String(w.winner_id);
        const existing = playerMap.get(key);
        if (existing) {
          existing.totalPlayed += w._count.winner_id;
          if (!existing.ioc && w.winner_ioc) existing.ioc = w.winner_ioc;
          if (!existing.name && w.winner_name) existing.name = w.winner_name;
        } else {
          playerMap.set(key, {
            id: key,
            name: w.winner_name ?? "",
            ioc: w.winner_ioc ?? "",
            totalPlayed: w._count.winner_id,
          });
        }
      }
      for (const l of filteredLosers) {
        if (!l.loser_id) continue;
        const key = String(l.loser_id);
        const existing = playerMap.get(key);
        if (existing) {
          existing.totalPlayed += l._count.loser_id;
          if (!existing.ioc && l.loser_ioc) existing.ioc = l.loser_ioc;
          if (!existing.name && l.loser_name) existing.name = l.loser_name;
        } else {
          playerMap.set(key, {
            id: key,
            name: l.loser_name ?? "",
            ioc: l.loser_ioc ?? "",
            totalPlayed: l._count.loser_id,
          });
        }
      }

      const allPlayers = Array.from(playerMap.values()).sort((a, b) => b.totalPlayed - a.totalPlayed);
      totalCount = allPlayers.length;
      players = allPlayers.slice(0, 100); // <-- solo i primi 100
    } else {
      // Nessun filtro → materialized view limitata ai primi 100
      const topPlayed = await prisma.mVTopPlayed.findMany({
        orderBy: { total_played: "desc" },
        take: 100,
      });
      totalCount = await prisma.mVTopPlayed.count();
      players = topPlayed.map(p => ({
        id: p.player_id,
        name: p.player_name ?? "",
        ioc: p.player_ioc ?? "",
        totalPlayed: p.total_played,
      }));
    }

    // Attach slugs when available so frontend can prefer slug-based URLs
    const ids = players.map(p => String(p.id));
    if (ids.length > 0) {
      const playerRows = await prisma.player.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true } });
      const slugMap = new Map(playerRows.map(r => [r.id, r.slug] as [string, string | null]));
      players = players.map(p => ({ ...p, slug: slugMap.get(String(p.id)) ?? null }));
    }

    return NextResponse.json({ players, totalCount });
  } catch (error) {
    console.error("Error in GET /records/played:", error);
    return NextResponse.json({ players: [], totalCount: 0 }, { status: 500 });
  }
}
