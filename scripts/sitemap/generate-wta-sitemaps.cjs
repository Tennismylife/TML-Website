#!/usr/bin/env node
/* Generate complete, Google Search Console-ready WTA sitemaps covering the entire WTA sector.
   Usage: node scripts/sitemap/generate-wta-sitemaps.cjs
*/
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PrismaClient } = require('@prisma/client');

const SITE_ORIGIN = (process.env.NEXT_PUBLIC_SITE_ORIGIN || process.env.SITE_URL || 'https://stats.tennismylife.org').replace(/\/+$/, '');
const OUT_DIR = path.join(process.cwd(), 'public', 'sitemaps');
const TODAY = new Date().toISOString().slice(0, 10);
const MAX_URLS_PER_FILE = 45000;

function getWtaDatabaseUrl() {
  let dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    const envPath = path.join(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      const env = fs.readFileSync(envPath, 'utf8');
      const match = env.match(/^DATABASE_URL=(.*)$/m);
      if (match) dbUrl = match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  if (!dbUrl) throw new Error('DATABASE_URL not found');
  const url = new URL(dbUrl);
  url.searchParams.set('schema', 'wta');
  return url.toString();
}

function escXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function writeUrlset(baseName, urls, { changefreq = 'weekly', priority } = {}) {
  const unique = Array.from(new Set(urls.filter(Boolean)));
  const writtenFiles = [];

  const chunks = [];
  if (unique.length <= MAX_URLS_PER_FILE) {
    chunks.push({ filename: `${baseName}.xml`, items: unique });
  } else {
    for (let i = 0; i < unique.length; i += MAX_URLS_PER_FILE) {
      const idx = Math.floor(i / MAX_URLS_PER_FILE) + 1;
      chunks.push({ filename: `${baseName}-${idx}.xml`, items: unique.slice(i, i + MAX_URLS_PER_FILE) });
    }
  }

  for (const chunk of chunks) {
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ];
    for (const loc of chunk.items) {
      lines.push('  <url>');
      lines.push(`    <loc>${escXml(loc)}</loc>`);
      lines.push(`    <lastmod>${TODAY}</lastmod>`);
      if (changefreq) lines.push(`    <changefreq>${changefreq}</changefreq>`);
      if (priority !== undefined) lines.push(`    <priority>${priority}</priority>`);
      lines.push('  </url>');
    }
    lines.push('</urlset>');
    const xml = lines.join('\n') + '\n';
    const outPath = path.join(OUT_DIR, chunk.filename);
    fs.writeFileSync(outPath, xml, 'utf8');
    fs.writeFileSync(outPath + '.gz', zlib.gzipSync(Buffer.from(xml, 'utf8'), { level: 6 }));
    writtenFiles.push({ filename: chunk.filename, count: chunk.items.length });
  }

  return writtenFiles;
}

function collectCategoryVals(category) {
  const vals = [];
  function collect(v) {
    if (typeof v === 'string') vals.push(v.toUpperCase().trim());
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  }
  collect(category);
  return vals;
}

function isTeamCupOnly(category) {
  const vals = collectCategoryVals(category).filter((v) => v && v !== 'UNKNOWN');
  return vals.length > 0 && vals.every((v) => v === 'D');
}

function shouldIndexRecords(category, years) {
  const vals = collectCategoryVals(category);
  const ALWAYS = new Set(['G', 'M', 'F', 'O', 'T1', 'GRAND_SLAM', 'MASTERS_1000', 'FINALS', 'OLYMPICS']);
  if (vals.some((v) => ALWAYS.has(v))) return true;
  const RECENT = new Set(['500', '250', 'P', 'ATP500', 'ATP250']);
  if (vals.some((v) => RECENT.has(v))) {
    const yearsList = Array.isArray(years) ? years : [];
    const maxYear = yearsList.reduce((max, y) => {
      const n = parseInt(String(y), 10);
      return isNaN(n) ? max : Math.max(max, n);
    }, 0);
    return maxYear >= 2020;
  }
  return false;
}

function parseRecordsRankingIndexUrls() {
  const filePath = path.join(process.cwd(), 'app', 'recordsranking', 'indexability.ts');
  const content = fs.readFileSync(filePath, 'utf8');
  const blockMatch = content.match(/export const INDEX_FOLLOW_URLS = \[([\s\S]*?)\] as const;/);
  if (!blockMatch) return [];
  const matches = Array.from(blockMatch[1].matchAll(/'(\/recordsranking[^']*)'/g));
  return matches.map((m) => `${SITE_ORIGIN}/wta${m[1]}`);
}

// Mirror lib/record-tour-path.ts WTA slug conversion for Tier-1 narratives
const RECORD_QUALIFIER = /^(most|fewest|least|best|highest|lowest|longest|shortest|youngest|oldest)-/;
const WTA_EXPLICIT_RECORD_SLUGS = {
  'played': 'wta-matches-played',
  'titles': 'wta-tournament-titles',
  'entries': 'wta-tournament-appearances',
  'percentage': 'wta-match-winning-percentage',
  'most-career-wins': 'most-wta-match-wins',
  'most-grand-slam-wins': 'most-wta-grand-slam-match-wins',
  'most-masters-1000-wins': 'most-wta-1000-match-wins',
  'most-wins-in-atp-finals': 'most-wta-finals-match-wins',
  'most-atp-250-wins': 'most-wta-250-match-wins',
  'most-atp-500-wins': 'most-wta-500-match-wins',
  'most-davis-cup-wins': 'most-wta-match-wins-in-billie-jean-king-cup',
  'most-wins-on-hard-court': 'most-wta-match-wins-on-hard-court',
  'most-wins-on-clay-court': 'most-wta-match-wins-on-clay-court',
  'most-wins-on-grass-court': 'most-wta-match-wins-on-grass-court',
  'most-wins-on-carpet-court': 'most-wta-match-wins-on-carpet-court',
  'most-matches-played': 'most-wta-matches-played',
  'most-finals-reached': 'most-wta-tournament-finals-reached',
  'most-finals-at-single-tournament': 'most-wta-finals-reached-at-one-tournament',
  'most-finals-in-a-single-season': 'most-wta-tournament-finals-in-a-single-season',
  'most-atp-titles': 'most-wta-tournament-titles',
  'most-grand-slam-titles': 'most-wta-grand-slam-titles',
  'most-appearances': 'most-wta-tournament-appearances',
  'best-winning-percentage': 'highest-wta-match-winning-percentage',
  'longest-winning-streak': 'longest-wta-match-winning-streak',
  'most-played-h2h': 'most-played-wta-head-to-head-rivalries',
};

function toWtaRecordUrl(atpPath) {
  const segs = atpPath.replace(/\/$/, '').split('/');
  const last = segs.length - 1;
  if (last > 1) {
    const src = segs[last];
    if (WTA_EXPLICIT_RECORD_SLUGS[src]) {
      segs[last] = WTA_EXPLICIT_RECORD_SLUGS[src];
    } else {
      const desc = src
        .replace(/\bwins\b/g, 'match-wins')
        .replace(/\batp\b/g, 'wta')
        .replace(/\bmasters-1000\b/g, 'wta-1000')
        .replace(/\bdavis-cup\b/g, 'billie-jean-king-cup');
      segs[last] = /\bwta\b/.test(desc)
        ? desc
        : RECORD_QUALIFIER.test(desc)
        ? desc.replace(RECORD_QUALIFIER, '$1-wta-')
        : `wta-${desc}`;
    }
  }
  return `${SITE_ORIGIN}/wta${segs.join('/')}`;
}

function getTier1WtaRecordUrls() {
  const narrativesPath = path.join(process.cwd(), 'app', 'records', 'wta-narratives.json');
  const narratives = JSON.parse(fs.readFileSync(narrativesPath, 'utf8'));
  const keys = Object.keys(narratives)
    .filter((k) => !/best-of-5/i.test(k))
    .sort();
  return [`${SITE_ORIGIN}/wta/records`, ...keys.map(toWtaRecordUrl)];
}

const STAT_SLUGS = [
  'aces',
  'df',
  '1stserve',
  '1stservewon',
  '2ndservewon',
  'servicewon',
  'bpsaved',
  'bpwon',
  '1streturnwon',
  '2ndreturnwon',
  'returnwon',
  'totalpoints',
  'totalpointswon',
  'totalpointswonpct',
  'totalgames',
  'totalgameswon',
  'gameswonpct',
  'tiebreaksplayed',
  'tiebreakswon',
  'tiebreakswonpct',
  'setsplayed',
  'setswon',
  'setswonpct',
  'totalminutes',
  'avgminutes',
];

async function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const prisma = new PrismaClient({ datasourceUrl: getWtaDatabaseUrl() });
  const generated = [];

  try {
    // 1. Core WTA sections & hubs (including /wta/dossier)
    const sectionPaths = [
      '/wta',
      '/wta/tournaments',
      '/wta/players',
      '/wta/h2h',
      '/wta/records',
      '/wta/recordsranking',
      '/wta/ranking',
      '/wta/rankingtables',
      '/wta/seasons',
      '/wta/statistics',
      '/wta/dossier',
    ];
    generated.push(...writeUrlset('sitemap-wta-sections', sectionPaths.map((p) => `${SITE_ORIGIN}${p}`), { changefreq: 'daily', priority: '0.9' }));

    // 2. WTA Tier-1 canonical records (153 URLs with dedicated WTA narratives)
    const recordUrls = getTier1WtaRecordUrls();
    generated.push(...writeUrlset('sitemap-wta-records', recordUrls, { changefreq: 'weekly', priority: '0.8' }));

    // 3. WTA recordsranking (exact same INDEX_FOLLOW_URLS as ATP)
    const recordsRankingUrls = parseRecordsRankingIndexUrls();
    generated.push(...writeUrlset('sitemap-wta-recordsranking', recordsRankingUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 4. WTA statistics leaderboards (/wta/statistics/<stat>)
    const statisticsUrls = [
      `${SITE_ORIGIN}/wta/statistics`,
      ...STAT_SLUGS.map((s) => `${SITE_ORIGIN}/wta/statistics/${s}`),
    ];
    generated.push(...writeUrlset('sitemap-wta-statistics', statisticsUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 5. WTA seasons (/wta/seasons/<year>)
    const distinctYears = await prisma.match.findMany({
      where: { status: true, year: { not: null } },
      select: { year: true },
      distinct: ['year'],
      orderBy: { year: 'desc' },
    });
    const seasonPageUrls = distinctYears
      .map((r) => Number(r.year))
      .filter((y) => Number.isInteger(y) && y >= 1968 && y <= new Date().getFullYear() + 1)
      .map((y) => `${SITE_ORIGIN}/wta/seasons/${y}`);
    generated.push(...writeUrlset('sitemap-wta-seasons', seasonPageUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 6. WTA tournaments + indexable tournament records pages (excluding Fed/BJK Cup D-only ties)
    const tournaments = await prisma.tournament.findMany({
      select: { id: true, slug: true, category: true, years: true },
      orderBy: { slug: 'asc' },
    });

    const tournamentUrls = [];
    const recordSubpaths = [
      'records',
      'records/count/titles',
      'records/count/wins',
      'records/count/played',
      'records/count/entries',
      'records/percentage/overall',
      'records/percentage/wins',
      'records/streak',
      'records/ages/main',
      'records/ages/titles',
    ];
    for (const t of tournaments) {
      if (!t.slug) continue;
      if (t.id < 0 || t.id === 9000901) continue;
      if (isTeamCupOnly(t.category)) continue;
      const base = `${SITE_ORIGIN}/wta/tournaments/${encodeURIComponent(t.slug)}`;
      tournamentUrls.push(base);
      if (shouldIndexRecords(t.category, t.years)) {
        for (const sub of recordSubpaths) {
          tournamentUrls.push(`${base}/${sub}`);
        }
      }
    }
    generated.push(...writeUrlset('sitemap-wta-tournaments', tournamentUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 7. WTA player surfaces (from static whitelist JSON)
    const surfaceWhitelistPath = path.join(process.cwd(), 'public', 'wta-players-surface-whitelist.json');
    const surfaceWhitelist = JSON.parse(fs.readFileSync(surfaceWhitelistPath, 'utf8'));
    const surfaceUrls = (surfaceWhitelist.surfacePages || []).map((p) => `${SITE_ORIGIN}${p}`);
    generated.push(...writeUrlset('sitemap-wta-player-surfaces', surfaceUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 8. WTA player ranking tab (from static txt allowlist)
    const rankingTxtPath = path.join(process.cwd(), 'public', 'wta-ranking-to-index.txt');
    const rankingNames = fs.readFileSync(rankingTxtPath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rankingPlayers = await prisma.player.findMany({
      where: {
        OR: [
          { atpname: { in: rankingNames } },
          { player: { in: rankingNames } },
        ],
      },
      select: { slug: true, atpname: true, player: true },
    });
    const rankingNameSet = new Set(rankingNames);
    const rankingUrls = [];
    const seenRankingSlugs = new Set();
    for (const p of rankingPlayers) {
      const display = String(p.atpname || p.player || '').trim();
      if (!rankingNameSet.has(display) || !p.slug || seenRankingSlugs.has(p.slug)) continue;
      seenRankingSlugs.add(p.slug);
      rankingUrls.push(`${SITE_ORIGIN}/players/${encodeURIComponent(p.slug)}/ranking`);
    }
    generated.push(...writeUrlset('sitemap-wta-player-ranking', rankingUrls, { changefreq: 'weekly', priority: '0.7' }));

    // 9. WTA indexable player landing pages (active 18m OR >=1 WTA title OR ever Top 20)
    const threshold18m = new Date();
    threshold18m.setMonth(threshold18m.getMonth() - 18);

    const [activeMatches, titleMatches, top20Rankings, top10Rankings, latestRankDate] = await Promise.all([
      prisma.match.findMany({
        where: {
          status: true,
          tourney_date: { gte: threshold18m },
          tourney_level: { not: 'D' },
        },
        select: { winner_id: true, loser_id: true },
      }),
      prisma.match.findMany({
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
        distinct: ['winner_id'],
      }),
      prisma.ranking.findMany({
        where: { rank: { lte: 20 } },
        select: { playerId: true },
        distinct: ['playerId'],
      }),
      prisma.ranking.findMany({
        where: { rank: { lte: 10 } },
        select: { playerId: true },
        distinct: ['playerId'],
      }),
      prisma.rankingDate.findFirst({ orderBy: { date: 'desc' }, select: { id: true } }),
    ]);

    const indexablePlayerIds = new Set();
    for (const m of activeMatches) {
      if (m.winner_id) indexablePlayerIds.add(String(m.winner_id));
      if (m.loser_id) indexablePlayerIds.add(String(m.loser_id));
    }
    for (const m of titleMatches) {
      if (m.winner_id) indexablePlayerIds.add(String(m.winner_id));
    }
    const top20Ids = new Set(top20Rankings.map((r) => String(r.playerId)));
    for (const id of top20Ids) indexablePlayerIds.add(id);

    const indexablePlayers = await prisma.player.findMany({
      where: { id: { in: Array.from(indexablePlayerIds) } },
      select: { id: true, slug: true },
      orderBy: { slug: 'asc' },
    });

    const playerLandingUrls = indexablePlayers
      .filter((p) => p.slug)
      .map((p) => `${SITE_ORIGIN}/players/${encodeURIComponent(p.slug)}`);
    generated.push(...writeUrlset('sitemap-wta-players', playerLandingUrls, { changefreq: 'weekly', priority: '0.8' }));

    // 10. WTA player seasons (years >= 2024 with matches, OR ever Top 10 for earlier years)
    const top10Ids = new Set(top10Rankings.map((r) => String(r.playerId)));
    const slugById = new Map(indexablePlayers.map((p) => [String(p.id), p.slug]));
    const seasonRows = await prisma.match.findMany({
      where: {
        status: true,
        year: { not: null },
        OR: [
          { year: { gte: 2024 } },
          { winner_id: { in: Array.from(top10Ids) } },
          { loser_id: { in: Array.from(top10Ids) } },
        ],
      },
      select: { year: true, winner_id: true, loser_id: true },
    });

    const seasonSet = new Set();
    for (const row of seasonRows) {
      const y = Number(row.year);
      if (!Number.isInteger(y) || y < 1900 || y > new Date().getFullYear() + 1) continue;
      for (const pid of [row.winner_id, row.loser_id]) {
        if (!pid) continue;
        const idStr = String(pid);
        if (y >= 2024 || top10Ids.has(idStr)) {
          const slug = slugById.get(idStr);
          if (slug) seasonSet.add(`${SITE_ORIGIN}/players/${encodeURIComponent(slug)}/season/${y}`);
        }
      }
    }
    const seasonUrls = Array.from(seasonSet).sort();
    generated.push(...writeUrlset('sitemap-wta-player-seasons', seasonUrls, { changefreq: 'weekly', priority: '0.6' }));

    // 11. WTA H2H matchups (Top 100 active WTA pairs + historical ever-Top-20 rivalries with >= 3 matches)
    const h2hUrlSet = new Set();
    if (latestRankDate) {
      const top100Rows = await prisma.ranking.findMany({
        where: { rankingDateId: latestRankDate.id, rank: { lte: 100 } },
        select: { playerId: true },
        orderBy: { rank: 'asc' },
      });
      const top100Ids = top100Rows.map((r) => String(r.playerId));
      const top100Players = await prisma.player.findMany({
        where: { id: { in: top100Ids } },
        select: { id: true, slug: true },
      });
      const top100Slugs = top100Players.map((p) => p.slug).filter(Boolean).sort();
      for (let i = 0; i < top100Slugs.length; i++) {
        for (let j = i + 1; j < top100Slugs.length; j++) {
          h2hUrlSet.add(`${SITE_ORIGIN}/wta/h2h/${encodeURIComponent(top100Slugs[i])}-vs-${encodeURIComponent(top100Slugs[j])}`);
        }
      }
    }

    // Add historical WTA rivalries (>= 3 direct matches between ever-Top-20 players)
    const top20Arr = Array.from(top20Ids);
    const top20Matches = await prisma.match.findMany({
      where: {
        status: true,
        winner_id: { in: top20Arr },
        loser_id: { in: top20Arr },
      },
      select: { winner_id: true, loser_id: true },
    });
    const pairCounts = new Map();
    for (const m of top20Matches) {
      const s1 = slugById.get(String(m.winner_id));
      const s2 = slugById.get(String(m.loser_id));
      if (!s1 || !s2 || s1 === s2) continue;
      const [a, b] = s1 < s2 ? [s1, s2] : [s2, s1];
      const key = `${a}-vs-${b}`;
      pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
    }
    for (const [pairSlug, count] of pairCounts.entries()) {
      if (count >= 3) {
        h2hUrlSet.add(`${SITE_ORIGIN}/wta/h2h/${pairSlug}`);
      }
    }
    const h2hUrls = Array.from(h2hUrlSet).sort();
    generated.push(...writeUrlset('sitemap-wta-h2h', h2hUrls, { changefreq: 'weekly', priority: '0.6' }));

    // 12. Master WTA sitemap index
    const indexLines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ];
    for (const item of generated) {
      indexLines.push('  <sitemap>');
      indexLines.push(`    <loc>${escXml(`${SITE_ORIGIN}/sitemaps/${item.filename}`)}</loc>`);
      indexLines.push(`    <lastmod>${TODAY}</lastmod>`);
      indexLines.push('  </sitemap>');
    }
    indexLines.push('</sitemapindex>');
    fs.writeFileSync(path.join(OUT_DIR, 'sitemap-wta-index.xml'), indexLines.join('\n') + '\n', 'utf8');

    const totalUrls = generated.reduce((sum, g) => sum + g.count, 0);
    console.log(JSON.stringify({
      index: 'public/sitemaps/sitemap-wta-index.xml',
      submitUrl: `${SITE_ORIGIN}/sitemaps/sitemap-wta-index.xml`,
      totalUrls,
      sitemaps: generated,
    }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
