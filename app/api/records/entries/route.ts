import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = 'force-dynamic';


type PlayerEntry = {
  id: string;
  name: string;
  ioc: string | null;
  entries: number;
};

export async function GET(request: NextRequest) {
  try {
    const tour = await getTour();
    const schema = tour === "WTA" ? "wta" : "public";
    const url = new URL(request.url);
    const selectedSurfaces = url.searchParams.getAll("surface");
    const selectedLevels = url.searchParams.getAll("level");

    const hasFilters = selectedSurfaces.length > 0 || selectedLevels.length > 0;

    let topEntries: PlayerEntry[] = [];
    let totalCount = 0;

    let entriesData: { player_id: string; entries: number }[] = [];

    if (hasFilters) {
      const conditions: string[] = [
        `pt.tourney_level <> 'D'`,
        `NOT EXISTS (SELECT 1 FROM "${schema}"."Match" m WHERE m.event_id = pt.event_id AND m.team_event = true)`,
      ];
      const params: any[] = [];

      if (selectedSurfaces.length) {
        params.push(selectedSurfaces);
        conditions.push(`pt.surface = ANY($${params.length})`);
      }
      if (selectedLevels.length) {
        params.push(selectedLevels);
        conditions.push(`pt.tourney_level = ANY($${params.length})`);
      }

      const rows = await prisma.$queryRawUnsafe<{ player_id: string; entries: number }[]>(
        `SELECT pt.player_id, COUNT(DISTINCT pt.event_id)::int AS entries
         FROM "${schema}"."PlayerTournament" pt
         WHERE ${conditions.join(" AND ")}
         GROUP BY pt.player_id
         ORDER BY entries DESC
         LIMIT 100`,
        ...params
      );

      entriesData = rows.map(r => ({
        player_id: r.player_id,
        entries: Number(r.entries),
      }));
    } else {
      // Nessun filtro → usa la view mVEntries (già filtrata con team_event = false)
      const topPlayed = await prisma.mVEntries.findMany({
        orderBy: { tournaments_played: "desc" },
        take: 100,
        select: { player_id: true, tournaments_played: true },
      });

      entriesData = topPlayed.map(p => ({
        player_id: p.player_id,
        entries: p.tournaments_played,
      }));
    }

    const playerIds = entriesData.map(e => e.player_id);

    // Recupera i nomi e le bandierine
    const players = await prisma.player.findMany({
      where: { id: { in: playerIds } },
      select: { id: true, player: true, atpname: true, ioc: true },
    });

    type PlayerInfo = { name: string; ioc: string | null };
    const playerMap = new Map<string, PlayerInfo>(players.map(p => [
      p.id,
      { name: p.atpname ?? p.player ?? "(Unknown)", ioc: p.ioc ?? null }
    ]));

    topEntries = entriesData.map(e => ({
      id: e.player_id,
      name: playerMap.get(e.player_id)?.name ?? "(Unknown)",
      ioc: playerMap.get(e.player_id)?.ioc ?? null,
      entries: e.entries,
    }));

    totalCount = topEntries.length;

    // Attach slugs when available
    const ids = topEntries.map(p => String(p.id)).filter(Boolean);
    if (ids.length > 0) {
      const rows = await prisma.player.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true } });
      const slugMap = new Map(rows.map(r => [r.id, r.slug] as [string, string | null]));
      topEntries = topEntries.map(p => ({ ...p, slug: slugMap.get(String(p.id)) ?? null }));
    }

    return NextResponse.json({ topEntries, totalCount });
  } catch (error) {
    console.error("[GET /records/participations] Error:", error);
    return NextResponse.json({ topEntries: [], totalCount: 0 }, { status: 500 });
  }
}
