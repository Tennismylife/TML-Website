const express = require('express');
const zlib = require('zlib');
const crypto = require('crypto');
const { xmlHeaderUrlset, xmlFooterUrlset, xmlHeaderSitemapIndex, xmlFooterSitemapIndex, urlEntry, sitemapEntry } = require('./xml.js');

// Simple JS mocks mirroring TS service
const SITE_ROOT = (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '/') + '/sitemaps';
const MAX_PER_FILE = Number(process.env.MAX_URLS_PER_FILE || 40000);
const EXCLUDE_PREFIXES = (process.env.SITEMAP_EXCLUDE_PREFIXES || 'unknown-,qualifier-').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const CACHE_MAX_AGE = Number(process.env.SITEMAP_CACHE_MAX_AGE || process.env.CACHE_MAX_AGE || 3600);
const PLAYER_INDEX_SNAPSHOT_DATE = new Date('2026-04-20T00:00:00.000Z');

const ROOT_ONLY_RECORDS_TOURNAMENT_SLUGS = new Set([
  'brisbane','hong-kong','united-cup','adelaide-3','auckland','montpellier','dallas-2','rotterdam','buenos-aires-2','delray-beach','marseille','doha','rio-de-janeiro','acapulco','dubai','santiago-2','indian-wells-masters','miami-masters','bucharest-2','houston-2','marrakech','monte-carlo-masters','barcelona','munich','madrid-masters','rome-masters','geneva','hamburg','s-hertogenbosch','stuttgart','halle','queens-club','eastbourne','mallorca-2','bastad','gstaad','los-cabos','kitzbuhel','umag','washington','canada-masters','cincinnati-masters','winston-salem','chengdu','hangzhou','beijing','tokyo','shanghai','almaty','brussels-3','stockholm','basel','vienna','paris-masters','athens-2','metz','atp-finals','next-gen-atp-finals',
]);

const SLAM_RECORDS_TOURNAMENT_SLUGS = new Set([
  'australian-open','roland-garros','wimbledon','us-open',
]);
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function* getPlayersForSitemap() {
  // Load all players to allow normalization/dedup (keep canonical base only)
  const rows = await prisma.player.findMany({ select: { id: true, slug: true } });
  const slugSet = new Set(rows.filter(r => r.slug).map(r => String(r.slug).toLowerCase()));

  // popularity / lastmod per player
  const playerIds = rows.map(r => r.id).filter(Boolean);
  const popularityMap = {};
  if (playerIds.length) {
    try {
      const wins = await /** @type {any} */ (prisma.match).groupBy({ by: ['winner_id'], _count: { _all: true }, _max: { tourney_date: true }, where: { winner_id: { in: playerIds } } });
      for (const w of wins) {
        if (!w.winner_id) continue;
        const id = String(w.winner_id);
        popularityMap[id] = popularityMap[id] || { count: 0 };
        popularityMap[id].count += w._count?._all || 0;
        if (w._max?.tourney_date) popularityMap[id].lastmod = (new Date(w._max.tourney_date)).toISOString().split('T')[0];
      }
      const losses = await /** @type {any} */ (prisma.match).groupBy({ by: ['loser_id'], _count: { _all: true }, _max: { tourney_date: true }, where: { loser_id: { in: playerIds } } });
      for (const l of losses) {
        if (!l.loser_id) continue;
        const id = String(l.loser_id);
        popularityMap[id] = popularityMap[id] || { count: 0 };
        popularityMap[id].count += l._count?._all || 0;
        const ldate = l._max?.tourney_date ? (new Date(l._max.tourney_date)).toISOString().split('T')[0] : undefined;
        if (ldate) {
          const cur = popularityMap[id].lastmod;
          if (!cur || new Date(ldate) > new Date(cur)) popularityMap[id].lastmod = ldate;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function normalizePlayerSlugVariant(slug) {
    if (!slug) return null;
    const s = String(slug).toLowerCase().trim();
    const m1 = s.match(/^(.+?)-[A-Za-z]\d+$/i);
    if (m1) return m1[1];
    const m2 = s.match(/^(.+?)-[A-Za-z0-9]{1,6}$/i);
    if (m2) return m2[1];
    return null;
  }

  const eligiblePlayerIds = new Set();
  const rankingDate = await prisma.rankingDate.findFirst({ where: { date: PLAYER_INDEX_SNAPSHOT_DATE }, select: { id: true } });
  if (rankingDate?.id) {
    const rankingRows = await prisma.ranking.findMany({ where: { rankingDateId: rankingDate.id }, select: { playerId: true } });
    rankingRows.forEach(row => { if (row.playerId) eligiblePlayerIds.add(String(row.playerId)); });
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
  for (const row of titleWinners) {
    if (row.winner_id) eligiblePlayerIds.add(row.winner_id);
  }

  const top20Rows = await prisma.ranking.findMany({ where: { rank: { lte: 20 } }, select: { playerId: true } });
  top20Rows.forEach(row => { if (row.playerId) eligiblePlayerIds.add(String(row.playerId)); });

  const sorted = rows.filter(r => r.slug).map(r => ({ id: r.id, slug: String(r.slug).toLowerCase() })).sort((a,b)=>a.slug.localeCompare(b.slug));
  for (const r of sorted) {
    if (!eligiblePlayerIds.has(r.id)) continue;
    const slug = r.slug;
    if (!slug) continue;
    if (EXCLUDE_PREFIXES.some(pre => slug.startsWith(pre))) continue;
    const base = normalizePlayerSlugVariant(slug);
    if (base && slugSet.has(base) && base !== slug) continue; // skip variant
    const pop = popularityMap[String(r.id)];
    yield { slug, changefreq: 'daily', priority: '0.50', lastmod: pop?.lastmod };
  }
}

async function* getTournamentsForSitemap() {
  const rows = await prisma.tournament.findMany({ select: { id: true, slug: true } });
  const tSlugSet = new Set(rows.filter(r => r.slug).map(r => String(r.slug).toLowerCase()));

  // popularity / lastmod per tournament
  const tourneyIds = rows.map(r => String(r.id)).filter(Boolean);
  const tourneyMap = {};
  if (tourneyIds.length) {
    try {
      const agg = await /** @type {any} */ (prisma.match).groupBy({ by: ['tourney_id'], _count: { _all: true }, _max: { tourney_date: true }, where: { tourney_id: { in: tourneyIds } } });
      for (const a of agg) {
        if (!a.tourney_id) continue;
        const id = String(a.tourney_id);
        tourneyMap[id] = tourneyMap[id] || { count: 0 };
        tourneyMap[id].count += a._count?._all || 0;
        if (a._max?.tourney_date) tourneyMap[id].lastmod = (new Date(a._max.tourney_date)).toISOString().split('T')[0];
      }
    } catch (e) { /* ignore */ }
  }

  function normalizeTournamentSlugVariant(slug) {
    if (!slug) return null;
    const s = String(slug).toLowerCase().trim();
    const m1 = s.match(/^(.+?)-\d+$/);
    if (m1) return m1[1];
    const m2 = s.match(/^(.+?)-[A-Za-z0-9]{1,6}$/i);
    if (m2) return m2[1];
    return null;
  }

  const sorted = rows.filter(r => r.slug).map(r => ({ id: r.id, slug: String(r.slug).toLowerCase() })).sort((a,b)=>a.slug.localeCompare(b.slug));
  for (const r of sorted) {
    const slug = r.slug;
    if (!slug) continue;
    const base = normalizeTournamentSlugVariant(slug);
    if (base && tSlugSet.has(base) && base !== slug) continue;
    const tm = tourneyMap[String(r.id)];
    yield { slug, changefreq: 'weekly', priority: '0.50', lastmod: tm?.lastmod };
  }
}

async function* getSectionUrlsForSitemap() {
  const fs = require('fs');
  const path = require('path');

  // Canonical 200 OK ATP hub sections (no /players 404, no /statistics 308 redirect, no /api/*)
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

  // Blog articles (/blog/[slug])
  try {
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
  } catch (e) { /* ignore */ }

  // ATP Open Era season pages (/seasons/1968 .. current year)
  const currentYear = Math.min(new Date().getUTCFullYear(), 2027);
  for (let y = currentYear; y >= 1968; y--) {
    yield { loc: `/seasons/${y}`, changefreq: y >= currentYear - 1 ? 'daily' : 'monthly', priority: y >= currentYear - 1 ? '0.80' : '0.60' };
  }
}

async function* chunkAsync(iter, size) {
  const out = [];
  for await (const it of iter) {
    out.push(it);
    if (out.length >= size) {
      const copy = out.slice();
      out.length = 0;
      yield copy;
    }
  }
  if (out.length) yield out;
}

async function buildSectionPartitions() {
  const map = new Map();
  let idx = 1;
  for await (const page of chunkAsync(getSectionUrlsForSitemap(), MAX_PER_FILE)) {
    const fileName = idx === 1 ? 'sitemap-sections.xml' : `sitemap-sections-${idx}.xml`;
    map.set(fileName, (async function* (pageLocal) {
      yield xmlHeaderUrlset();
      for (const u of pageLocal) yield urlEntry({ loc: (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + u.loc, changefreq: u.changefreq, priority: u.priority, lastmod: u.lastmod });
      yield xmlFooterUrlset();
    })(page));
    idx++;
  }
  return map;
}

async function buildPlayerPartitions() {
  const groups = {};
  for await (const p of getPlayersForSitemap()) {
    if (!p || !p.slug) continue;
    const slug = p.slug.toLowerCase();
    if (EXCLUDE_PREFIXES.some(pre => slug.startsWith(pre))) continue;
    const letter = /^[a-z]/i.test(slug) ? slug[0].toUpperCase() : 'misc';
    const key = (letter >= 'A' && letter <= 'Z') ? letter : 'misc';
    groups[key] = groups[key] || [];
    groups[key].push({ slug, changefreq: p.changefreq, priority: p.priority, lastmod: p.lastmod });
  }
  const map = new Map();
  for (const [letter, entries] of Object.entries(groups)) {
    let page = 1;
    for (let i = 0; i < entries.length; i += MAX_PER_FILE) {
      const chunk = entries.slice(i, i + MAX_PER_FILE);
      const fileName = page === 1 ? `sitemap-players-${letter}.xml` : `sitemap-players-${letter}-${page}.xml`;
      map.set(fileName, (async function* (chunkLocal) {
        yield xmlHeaderUrlset();
        for (const s of chunkLocal) yield urlEntry({ loc: (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + `/players/${s.slug}`, changefreq: s.changefreq, priority: s.priority, lastmod: s.lastmod });
        yield xmlFooterUrlset();
      })(chunk));
      page++;
    }
  }
  return map;
}

async function buildTournamentPartitions() {
  const groups = {};
  for await (const p of getTournamentsForSitemap()) {
    if (!p || !p.slug) continue;
    const slug = p.slug.toLowerCase();
    const letter = /^[a-z]/i.test(slug) ? slug[0].toUpperCase() : 'misc';
    const key = (letter >= 'A' && letter <= 'Z') ? letter : 'misc';
    groups[key] = groups[key] || [];
    groups[key].push({ slug, changefreq: p.changefreq, priority: p.priority, lastmod: p.lastmod });
  }
  const map = new Map();
  for (const [letter, entries] of Object.entries(groups)) {
    let page = 1;
    for (let i = 0; i < entries.length; i += MAX_PER_FILE) {
      const chunk = entries.slice(i, i + MAX_PER_FILE);
      const fileName = page === 1 ? `sitemap-tournaments-${letter}.xml` : `sitemap-tournaments-${letter}-${page}.xml`;
      map.set(fileName, (async function* (chunkLocal) {
        yield xmlHeaderUrlset();
        for (const s of chunkLocal) {
          yield urlEntry({ loc: (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + `/tournaments/${s.slug}`, changefreq: s.changefreq, priority: s.priority, lastmod: s.lastmod });
          const hasRecordsRoot = ROOT_ONLY_RECORDS_TOURNAMENT_SLUGS.has(s.slug) || SLAM_RECORDS_TOURNAMENT_SLUGS.has(s.slug);
          if (hasRecordsRoot) {
            yield urlEntry({ loc: (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + `/tournaments/${s.slug}/records`, changefreq: 'daily', priority: '1.00', lastmod: s.lastmod });
          }
          if (SLAM_RECORDS_TOURNAMENT_SLUGS.has(s.slug)) {
            const tournamentRecordSegments = ['count/titles','count/wins','count/played','count/entries','percentage/wins','percentage/rounds/R128','percentage/rounds/R64','percentage/rounds/R32','percentage/rounds/R16','percentage/rounds/QF','percentage/rounds/SF','percentage/rounds/F','timespan/rounds/Titles','timespan/rounds/R128','timespan/rounds/R64','timespan/rounds/R32','timespan/rounds/R16','timespan/rounds/QF','timespan/rounds/SF','timespan/rounds/F','roundsonentries/rounds/Winner','roundsonentries/rounds/R32','roundsonentries/rounds/R16','roundsonentries/rounds/QF','roundsonentries/rounds/SF','roundsonentries/rounds/F','least/rounds/R32','least/rounds/R16','least/rounds/QF','least/rounds/SF','least/rounds/F','least/rounds/W','ages/main/youngest','ages/main/oldest','ages/titles/youngest','ages/titles/oldest','ages/youngestrounds/R128','ages/youngestrounds/R64','ages/youngestrounds/R32','ages/youngestrounds/R16','ages/youngestrounds/QF','ages/youngestrounds/SF','ages/youngestrounds/F','ages/oldestrounds/R128','ages/oldestrounds/R64','ages/oldestrounds/R32','ages/oldestrounds/R16','ages/oldestrounds/QF','ages/oldestrounds/SF','ages/oldestrounds/F'];
            for (const seg of tournamentRecordSegments) yield urlEntry({ loc: (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + `/tournaments/${s.slug}/records/${seg}`, changefreq: 'daily', priority: '1.00', lastmod: s.lastmod });
          }
        }
        yield xmlFooterUrlset();
      })(chunk));
      page++;
    }
  }
  return map;
}

async function sendXmlStream(req, res, gen, opts = {}) {
  const parts = [];
  for await (const p of gen) parts.push(Buffer.from(p, 'utf8'));
  const full = Buffer.concat(parts);
  const etag = '"' + crypto.createHash('sha1').update(full).digest('hex') + '"';
  if (req.headers['if-none-match'] && req.headers['if-none-match'] === etag) return res.status(304).end();
  const accept = String(req.headers['accept-encoding'] || req.headers['accept'] || '');
  const useGzip = accept.includes('gzip');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('ETag', etag);
  if (typeof CACHE_MAX_AGE === 'number') res.setHeader('Cache-Control', `public, max-age=${CACHE_MAX_AGE}`);
  if (useGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    const gz = zlib.gzipSync(full, { level: 6 });
    res.setHeader('Content-Length', gz.length.toString());
    res.write(gz);
    res.end();
    return;
  }
  res.setHeader('Content-Length', full.length.toString());
  res.write(full);
  res.end();
}

const router = express.Router();

// Short TTL cache for rendered XML buffers so sequential crawls across A..Z partitions
// do not trigger 26x full-database scans.
const PARTITION_CACHE_TTL_MS = Number(process.env.SITEMAP_MEMORY_TTL_MS || 15 * 60 * 1000);
const partitionXmlCache = {
  sections: { expiresAt: 0, map: null },
  players: { expiresAt: 0, map: null },
  tournaments: { expiresAt: 0, map: null },
};

async function collectXmlMap(builderFn) {
  const rawMap = await builderFn();
  const rendered = new Map();
  for (const [k, gen] of rawMap.entries()) {
    const parts = [];
    for await (const chunk of gen) parts.push(Buffer.from(chunk, 'utf8'));
    rendered.set(k, Buffer.concat(parts));
  }
  return rendered;
}

async function getCachedXmlMap(kind, builderFn) {
  const now = Date.now();
  const slot = partitionXmlCache[kind];
  if (slot.map && slot.expiresAt > now) return slot.map;
  const rendered = await collectXmlMap(builderFn);
  slot.map = rendered;
  slot.expiresAt = now + PARTITION_CACHE_TTL_MS;
  return rendered;
}

function sendXmlBuffer(req, res, full) {
  const etag = '"' + crypto.createHash('sha1').update(full).digest('hex') + '"';
  if (req.headers['if-none-match'] && req.headers['if-none-match'] === etag) return res.status(304).end();
  const accept = String(req.headers['accept-encoding'] || req.headers['accept'] || '');
  const useGzip = accept.includes('gzip');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('ETag', etag);
  if (typeof CACHE_MAX_AGE === 'number') res.setHeader('Cache-Control', `public, max-age=${CACHE_MAX_AGE}`);
  if (useGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    const gz = zlib.gzipSync(full, { level: 6 });
    res.setHeader('Content-Length', gz.length.toString());
    return res.end(gz);
  }
  res.setHeader('Content-Length', full.length.toString());
  return res.end(full);
}

router.get('/sitemap_index.xml', async (req, res, next) => {
  // Fall through to static public/sitemaps/sitemap_index.xml when present so the master index stays authoritative
  const fs = require('fs');
  const path = require('path');
  const staticIndex = path.join(process.cwd(), 'public', 'sitemaps', 'sitemap_index.xml');
  if (fs.existsSync(staticIndex)) return next();

  const [sectionMap, playerMap, tournamentMap] = await Promise.all([
    getCachedXmlMap('sections', buildSectionPartitions),
    getCachedXmlMap('players', buildPlayerPartitions),
    getCachedXmlMap('tournaments', buildTournamentPartitions),
  ]);
  const files = [...sectionMap.keys(), ...playerMap.keys(), ...tournamentMap.keys()].sort();
  const gen = (async function* () {
    yield xmlHeaderSitemapIndex();
    for (const f of files) {
      const loc = (process.env.SITE_ROOT || 'https://stats.tennismylife.org').replace(/\/$/, '') + `/sitemaps/${f}`;
      yield sitemapEntry({ loc });
    }
    yield xmlFooterSitemapIndex();
  })();
  await sendXmlStream(req, res, gen);
});

router.get('/:fname', async (req, res, next) => {
  try {
    const fname = String(req.params.fname || '');
    // Fast-path: do NOT run Prisma queries for static WTA/H2H/records/statistics sitemaps!
    if (/^sitemap-sections(?:-\d+)?\.xml$/.test(fname)) {
      const map = await getCachedXmlMap('sections', buildSectionPartitions);
      if (!map.has(fname)) return next();
      return sendXmlBuffer(req, res, map.get(fname));
    }
    if (/^sitemap-players-(?:[A-Z]|misc)(?:-\d+)?\.xml$/.test(fname)) {
      const map = await getCachedXmlMap('players', buildPlayerPartitions);
      if (!map.has(fname)) return next();
      return sendXmlBuffer(req, res, map.get(fname));
    }
    if (/^sitemap-tournaments-(?:[A-Z]|misc)(?:-\d+)?\.xml$/.test(fname)) {
      const map = await getCachedXmlMap('tournaments', buildTournamentPartitions);
      if (!map.has(fname)) return next();
      return sendXmlBuffer(req, res, map.get(fname));
    }
    return next();
  } catch (e) {
    next(e);
  }
});



module.exports = router;
