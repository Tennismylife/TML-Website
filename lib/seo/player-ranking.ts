import { prisma } from '@/lib/prisma';
import { getTour } from '@/lib/tour';

// WTA match rows already carry the ranking at the event date. Use those
// observations when weekly WTA ranking history is not available.
export async function hasPlayerEverRankedInTop(playerId: string, limit: number): Promise<boolean> {
  const historicalRank = await prisma.ranking.findFirst({
    where: { playerId, rank: { lte: limit } },
    select: { id: true },
  });
  if (historicalRank) return true;
  if (await getTour() !== 'WTA') return false;

  const observedRank = await prisma.match.findFirst({
    where: {
      OR: [
        { winner_id: playerId, winner_rank: { gt: 0, lte: limit } },
        { loser_id: playerId, loser_rank: { gt: 0, lte: limit } },
      ],
    },
    select: { id: true },
  });
  return Boolean(observedRank);
}

export async function isWtaPlayerInTop100(playerId: string): Promise<boolean> {
  const latestRankingDate = await prisma.rankingDate.findFirst({
    orderBy: { date: 'desc' },
    select: { id: true },
  });
  if (latestRankingDate) {
    return Boolean(await prisma.ranking.findFirst({
      where: { playerId, rankingDateId: latestRankingDate.id, rank: { lte: 100 } },
      select: { id: true },
    }));
  }

  const threshold = new Date();
  threshold.setUTCMonth(threshold.getUTCMonth() - 18);
  const latestObservation = await prisma.match.findFirst({
    where: {
      tourney_date: { gte: threshold },
      OR: [
        { winner_id: playerId, winner_rank: { gt: 0 } },
        { loser_id: playerId, loser_rank: { gt: 0 } },
      ],
    },
    orderBy: [{ tourney_date: 'desc' }, { match_num: 'desc' }, { id: 'desc' }],
    select: { winner_id: true, winner_rank: true, loser_rank: true },
  });
  if (!latestObservation) return false;

  const rank = latestObservation.winner_id === playerId
    ? latestObservation.winner_rank
    : latestObservation.loser_rank;
  return rank != null && rank <= 100;
}
