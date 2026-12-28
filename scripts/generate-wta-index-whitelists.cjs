const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

function getWtaDatabaseUrl() {
  let dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    const envPath = path.join(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const env = fs.readFileSync(envPath, 'utf8');
      const match = env.match(/^DATABASE_URL=(.*)$/m);
      if (match) {
        dbUrl = match[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  if (!dbUrl) {
    throw new Error('DATABASE_URL not found in environment or .env');
  }
  const url = new URL(dbUrl);
  url.searchParams.set('schema', 'wta');
  return url.toString();
}

async function main() {
  const prisma = new PrismaClient({ datasourceUrl: getWtaDatabaseUrl() });
  try {
    const latestRankingDate = await prisma.rankingDate.findFirst({
      orderBy: { date: 'desc' },
      select: { id: true, date: true },
    });

    if (!latestRankingDate) {
      throw new Error('No ranking dates found in wta schema');
    }

    const snapshotDate = latestRankingDate.date.toISOString().slice(0, 10);

    const [top200Rows, formerNo1Rows] = await Promise.all([
      prisma.ranking.findMany({
        where: {
          rankingDateId: latestRankingDate.id,
          rank: { lte: 200 },
        },
        orderBy: { rank: 'asc' },
        select: {
          rank: true,
          player: { select: { id: true, slug: true, atpname: true, player: true } },
        },
      }),
      prisma.ranking.findMany({
        where: { rank: 1 },
        distinct: ['playerId'],
        select: {
          player: { select: { id: true, slug: true, atpname: true, player: true } },
        },
      }),
    ]);

    const displayName = (p) => String(p?.atpname || p?.player || '').trim();
    const cleanSlug = (p) => String(p?.slug || '').trim().toLowerCase();

    // 1. public/wta-ranking-to-index.txt — Top 200 (by rank) + former World No. 1s (alphabetical)
    const rankingNames = [];
    const seenRankingNames = new Set();

    for (const row of top200Rows) {
      const name = displayName(row.player);
      if (!name || seenRankingNames.has(name)) continue;
      seenRankingNames.add(name);
      rankingNames.push(name);
    }

    const extraNo1Names = formerNo1Rows
      .map((r) => displayName(r.player))
      .filter((name) => name && !seenRankingNames.has(name))
      .sort((a, b) => a.localeCompare(b));

    for (const name of extraNo1Names) {
      seenRankingNames.add(name);
      rankingNames.push(name);
    }

    const rankingTxtPath = path.join(process.cwd(), 'public', 'wta-ranking-to-index.txt');
    fs.writeFileSync(rankingTxtPath, rankingNames.join('\n') + '\n', 'utf8');

    // 2. public/wta-players-surface-whitelist.json — Top 100 + former World No. 1s
    const top100Slugs = [];
    const seenTop100 = new Set();
    for (const row of top200Rows) {
      if (row.rank > 100) continue;
      const slug = cleanSlug(row.player);
      if (!slug || seenTop100.has(slug)) continue;
      seenTop100.add(slug);
      top100Slugs.push(slug);
    }

    const manualAllowlist = Array.from(
      new Set(formerNo1Rows.map((r) => cleanSlug(r.player)).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    const allSlugs = Array.from(new Set([...top100Slugs, ...manualAllowlist]));
    const surfacePages = [];
    for (const slug of allSlugs) {
      surfacePages.push(`/players/${slug}/clay`);
      surfacePages.push(`/players/${slug}/hard`);
      surfacePages.push(`/players/${slug}/grass`);
    }

    const surfaceJson = {
      generatedAt: new Date().toISOString(),
      source: `wta.Ranking?date=${snapshotDate}`,
      snapshotDate,
      manualAllowlist,
      top100Count: top100Slugs.length,
      totalSlugs: allSlugs.length,
      slugs: allSlugs,
      surfacePages,
    };

    const surfaceJsonPath = path.join(process.cwd(), 'public', 'wta-players-surface-whitelist.json');
    fs.writeFileSync(surfaceJsonPath, JSON.stringify(surfaceJson, null, 2) + '\n', 'utf8');

    console.log(JSON.stringify({
      snapshotDate,
      wtaRankingToIndexCount: rankingNames.length,
      wtaTop100Count: top100Slugs.length,
      wtaManualAllowlistCount: manualAllowlist.length,
      wtaSurfaceSlugsCount: allSlugs.length,
      wtaSurfacePagesCount: surfacePages.length,
      files: [
        'public/wta-ranking-to-index.txt',
        'public/wta-players-surface-whitelist.json',
      ],
    }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
