export const SITE_ROOT = (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '/') ;
export const MAX_PER_FILE = Number(process.env.MAX_URLS_PER_FILE || 40000);
export const EXCLUDE_PREFIXES = (process.env.SITEMAP_EXCLUDE_PREFIXES || 'unknown-,qualifier-').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
export const CACHE_MAX_AGE = Number(process.env.SITEMAP_CACHE_MAX_AGE || process.env.CACHE_MAX_AGE || 3600);

// Placeholder async iterables (MOCK). TODO: replace with Prisma-based streaming queries.
import { prisma } from '@/lib/prisma';

const PLAYER_INDEX_SNAPSHOT_DATE = new Date('2026-04-20T00:00:00.000Z');

export async function* getPlayersForSitemap(): AsyncIterable<{ slug: string; changefreq?: string; priority?: string; lastmod?: string }> {
  // Load full list of players (ids + slugs) to enable normalization/deduplication
  const players = await prisma.player.findMany({ select: { id: true, slug: true } });
  const slugSet = new Set(players.filter(p => p.slug).map(p => String(p.slug).toLowerCase()));

  // Build popularity/lastmod map using groupBy
  const playerIds = players.map(p => p.id).filter(Boolean);
  const popularityMap: Record<string, { count: number; lastmod?: string }> = {};
  if (playerIds.length) {
    try {
      const wins = await (prisma.match as any).groupBy({ by: ['winner_id'], _count: { _all: true }, _max: { tourney_date: true }, where: { winner_id: { in: playerIds } } });
      for (const w of wins) {
        if (!w.winner_id) continue;
        popularityMap[String(w.winner_id)] = popularityMap[String(w.winner_id)] || { count: 0 };
        popularityMap[String(w.winner_id)].count += w._count?._all || 0;
        if (w._max?.tourney_date) popularityMap[String(w.winner_id)].lastmod = (new Date(w._max.tourney_date)).toISOString().split('T')[0];
      }
      const losses = await (prisma.match as any).groupBy({ by: ['loser_id'], _count: { _all: true }, _max: { tourney_date: true }, where: { loser_id: { in: playerIds } } });
      for (const l of losses) {
        if (!l.loser_id) continue;
        popularityMap[String(l.loser_id)] = popularityMap[String(l.loser_id)] || { count: 0 };
        popularityMap[String(l.loser_id)].count += l._count?._all || 0;
        const ldate = l._max?.tourney_date ? (new Date(l._max.tourney_date)).toISOString().split('T')[0] : undefined;
        if (ldate) {
          const cur = popularityMap[String(l.loser_id)].lastmod;
          if (!cur || new Date(ldate) > new Date(cur)) popularityMap[String(l.loser_id)].lastmod = ldate;
        }
      }
    } catch (e) {
      // ignore grouping errors
    }
  }

  const eligiblePlayerIds = new Set<string>();
  const rankingDate = await prisma.rankingDate.findFirst({ where: { date: PLAYER_INDEX_SNAPSHOT_DATE }, select: { id: true } });
  if (rankingDate?.id) {
    const top100Rows = await prisma.ranking.findMany({ where: { rankingDateId: rankingDate.id, rank: { lte: 100 } }, select: { playerId: true } });
    top100Rows.forEach(row => { if (row.playerId) eligiblePlayerIds.add(String(row.playerId)); });
  }

  const thresholdDate = new Date();
  thresholdDate.setMonth(thresholdDate.getMonth() - 18);
  const recentMatches = await prisma.match.findMany({ where: { status: true, tourney_date: { gte: thresholdDate }, tourney_level: { not: 'D' } }, select: { winner_id: true, loser_id: true } });
  for (const match of recentMatches) {
    if (match.winner_id) eligiblePlayerIds.add(match.winner_id);
    if (match.loser_id) eligiblePlayerIds.add(match.loser_id);
  }

  const titleWinners = await prisma.match.findMany({
    where: {
      status: true,
      round: 'F',
      team_event: false,
      tourney_level: { not: 'D' },
      NOT: {
        OR: [
          { score: { contains: 'WEA' } },
          { score: 'To play' },
        ],
      },
    },
    select: { winner_id: true },
  });
  titleWinners.forEach(row => { if (row.winner_id) eligiblePlayerIds.add(row.winner_id); });

  const top20Rows = await prisma.ranking.findMany({ where: { rank: { lte: 20 } }, select: { playerId: true } });
  top20Rows.forEach(row => { if (row.playerId) eligiblePlayerIds.add(String(row.playerId)); });

  const { normalizePlayerSlugVariant } = await import('@/lib/utils');

  // Yield canonical slugs only (normalize variants like name-D214 -> name if base exists)
  const sorted = players.filter(p => p.slug).map(p => ({ id: p.id, slug: String(p.slug).toLowerCase() })).sort((a, b) => a.slug.localeCompare(b.slug));
  for (const p of sorted) {
    if (!eligiblePlayerIds.has(p.id)) continue;
    const slug = p.slug;
    if (!slug) continue;
    if (EXCLUDE_PREFIXES.some(pre => slug.startsWith(pre))) continue;
    const base = normalizePlayerSlugVariant(slug);
    if (base && slugSet.has(base) && base !== slug) continue; // skip variant if base exists
    const pop = popularityMap[String(p.id)];
    yield { slug, changefreq: 'daily', priority: '0.50', lastmod: pop?.lastmod };
  }
} 

export async function* getSectionUrlsForSitemap(): AsyncIterable<{ loc: string; changefreq?: string; priority?: string; lastmod?: string }> {
  const sections = [
    '/',
    '/tournaments',
    '/records',
    '/recordsranking',
    '/ranking',
    '/rankingtables',
    '/h2h',
    '/seasons',
    '/tennis-match-database',
    '/forecasts',
    '/blog',
  ];
  for (const s of sections) yield { loc: s, changefreq: 'weekly', priority: s === '/' ? '1.00' : '0.80' };

  try {
    const fs = await import('fs');
    const path = await import('path');
    const blogDir = path.join(process.cwd(), 'content', 'blog');
    if (fs.existsSync(blogDir)) {
      const slugs = Array.from(
        new Set(
          fs.readdirSync(blogDir)
            .filter((f) => /\.(md|mdx)$/i.test(f))
            .map((f) => f.replace(/\.(md|mdx)$/i, ''))
        )
      ).sort();
      for (const slug of slugs) {
        yield { loc: `/blog/${encodeURIComponent(slug)}`, changefreq: 'monthly', priority: '0.70' };
      }
    }
  } catch {
    // ignore
  }

  const currentYear = Math.min(new Date().getUTCFullYear(), 2027);
  for (let y = currentYear; y >= 1968; y--) {
    yield { loc: `/seasons/${y}`, changefreq: y >= currentYear - 1 ? 'daily' : 'monthly', priority: y >= currentYear - 1 ? '0.80' : '0.60' };
  }
}
