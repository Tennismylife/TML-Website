'use strict';

// 100% local deterministic PostgreSQL executor wired to Records AI v2 (MiniLM-L12-v2 INT8 ONNX).
// ZERO external LLM / Gemini calls. Strictly READ ONLY.

const { PrismaClient } = require('@prisma/client');

let _prisma = null;
function getPrisma() {
  if (!_prisma) {
    _prisma = new PrismaClient();
  }
  return _prisma;
}

const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

const LEVEL_LABELS = {
  G: 'Grand Slam',
  M: 'Masters 1000',
  F: 'ATP Finals',
  '500': 'ATP 500',
  '250': 'ATP 250',
  all: null,
};

const ROUND_LABELS = {
  F: 'finals',
  SF: 'semifinals',
  QF: 'quarterfinals',
  R16: 'round of 16',
  R32: 'round of 32',
  R64: 'round of 64',
  none: null,
};

const SOURCE_NOTE = 'ATP Open Era • PostgreSQL read-only (v4 1M local ONNX, no external LLM) • Davis Cup excluded.';

async function runReadOnly(sql, params = []) {
  const prisma = getPrisma();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '15000'");
    return tx.$queryRawUnsafe(sql, ...params);
  }, { maxWait: 5000, timeout: 20000 });
}

function withTieRanks(rows, formatValue = (v) => String(v), formatExtra = () => undefined) {
  let prior = undefined;
  let rank = 0;
  return rows.map((r, i) => {
    const rawVal = r.value;
    const keyVal = rawVal === null || rawVal === undefined ? null : String(rawVal);
    if (i === 0 || keyVal !== prior) rank = i + 1;
    prior = keyVal;
    const extra = formatExtra(r);
    return {
      rank,
      label: String(r.label || 'Unknown'),
      value: formatValue(rawVal, r),
      ...(extra ? { extra } : {}),
    };
  });
}

function extractLevelFallback(q, clsLevel) {
  if (clsLevel && clsLevel.label !== 'all' && clsLevel.confidence >= 0.65) {
    return clsLevel.label;
  }
  if (/\b(?:grand\s*slams?|slams?|majors?)\b/i.test(q)) return 'G';
  if (/\b(?:masters\s*1000|masters|1000)\b/i.test(q)) return 'M';
  if (/\b(?:atp\s*finals|tour\s*finals|year[- ]end\s*finals)\b/i.test(q)) return 'F';
  if (/\b(?:atp\s*500)\b/i.test(q)) return '500';
  if (/\b(?:atp\s*250)\b/i.test(q)) return '250';
  return 'all';
}

function extractSurfaceFallback(q, clsSurface) {
  if (clsSurface && clsSurface.label !== 'all' && clsSurface.confidence >= 0.65) {
    return clsSurface.label;
  }
  if (/\b(?:clay|terra(?:\s+rossa)?)\b/i.test(q)) return 'Clay';
  if (/\b(?:grass|erba)\b/i.test(q)) return 'Grass';
  if (/\b(?:hard|cemento)\b/i.test(q)) return 'Hard';
  if (/\b(?:carpet|sintetico|moquette)\b/i.test(q)) return 'Carpet';
  return 'all';
}

function extractRoundFallback(q, clsRound) {
  // Check explicit round keywords (incl. typos/IT) first so "semifinals won" never collapses to "F".
  if (/\b(?:semi[- ]?fian?l[ei]s?|semifinal[ei]s?|sf)\b/i.test(q)) return 'SF';
  if (/\b(?:quart?e?r?[- ]?fian?l[ei]s?|quater[- ]?finals?|quarti(?:\s+di\s+finale)?|qf)\b/i.test(q)) return 'QF';
  if (/\b(?:round\s+of\s+16|r16|4th\s+round|fourth\s+round|ottavi)\b/i.test(q)) return 'R16';
  if (/\b(?:round\s+of\s+32|r32|3rd\s+round|third\s+round)\b/i.test(q)) return 'R32';
  if (/\b(?:round\s+of\s+64|r64|2nd\s+round|second\s+round)\b/i.test(q)) return 'R64';
  if (/\b(?:finals?|final[ei])\b/i.test(q)) return 'F';
  if (clsRound && clsRound.label !== 'none' && clsRound.confidence >= 0.65) {
    return clsRound.label;
  }
  return 'none';
}

function extractYear(q) {
  const m = q.match(/\b(196[89]|19[7-9]\d|20[0-2]\d)\b/);
  return m ? Number(m[1]) : null;
}

function extractDecade(q) {
  const m = q.match(/\b(teens?|20s|30s|40s|20\s*anni|30\s*anni|40\s*anni|ventenni|trentenni|quarantenni|diciottenni)\b/i);
  if (!m) return null;
  const tok = m[1].toLowerCase().replace(/\s+/g, '');
  if (tok.startsWith('teen') || tok.startsWith('diciott')) return [13, 20, 'teens'];
  if (tok.startsWith('20') || tok.startsWith('vent')) return [20, 30, '20s'];
  if (tok.startsWith('30') || tok.startsWith('trent')) return [30, 40, '30s'];
  return [40, 55, '40s'];
}

function extractTopN(q, fallback = 1) {
  if (/(?:world\s*no\.?\s*1|number\s*(?:1|one)|numer[oi]\s*1|\bn\.?\s*1\b|#1)/i.test(q) && !/top\s*\d+/i.test(q)) {
    return 1;
  }
  const m = q.match(/top\s*(\d+)/i);
  if (m) return Math.max(1, Math.min(500, Number(m[1])));
  return fallback;
}

function extractVsNeverTop(q) {
  const m = q.match(/(?:top\s*(\d+)|world\s*no\.?\s*1|n\.\s*1|#1|number\s*(?:1|one)|numer[oi]\s*1).*(?:without|never|senza|mai).*top\s*(\d+)/i);
  if (m) {
    return {
      oppTop: m[1] ? Math.max(1, Math.min(200, Number(m[1]))) : 1,
      selfExclude: Math.max(1, Math.min(200, Number(m[2]))),
    };
  }
  const nums = [...q.matchAll(/top\s*(\d+)/gi)].map((x) => Number(x[1]));
  if (nums.length >= 2) {
    return { oppTop: Math.min(200, Math.max(1, nums[0])), selfExclude: Math.min(200, Math.max(1, nums[1])) };
  }
  if (nums.length === 1) {
    return { oppTop: 1, selfExclude: Math.min(200, Math.max(1, nums[0])) };
  }
  return { oppTop: 1, selfExclude: 10 };
}

function baseMatchWhere(level, surface, year, params) {
  const where = [
    'm.status = true',
    'm.team_event = false',
    "(m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))",
  ];
  if (level && level !== 'all') {
    params.push(level);
    where.push(`m.tourney_level = $${params.length}`);
  }
  if (surface && surface !== 'all') {
    params.push(surface);
    where.push(`m.surface = $${params.length}`);
  }
  if (year) {
    params.push(year);
    where.push(`m.year = $${params.length}`);
  }
  return where;
}

function scopeLabel(level, surface, year) {
  return [
    LEVEL_LABELS[level] || null,
    surface && surface !== 'all' ? `on ${surface}` : null,
    year ? `in ${year}` : null,
  ].filter(Boolean).join(' ');
}

function makePayload(metric, answer, rows, cls) {
  return {
    tour: 'ATP',
    mode: 'local',
    metric,
    source: 'TennisMyLife Records AI',
    answer: `TennisMyLife Records AI: ${answer} ${SOURCE_NOTE}`,
    rows,
    recordUrl: '/records',
    recordLabel: 'Browse ATP records',
    confidence: cls?.metric?.confidence,
    v2: {
      metric: cls?.metric,
      round: cls?.round,
      level: cls?.level,
      surface: cls?.surface,
      modifier: cls?.modifier,
      elapsed_ms: cls?.elapsed_ms,
    },
  };
}

function makeUnsupported(cls, customMsg) {
  return {
    tour: 'ATP',
    mode: 'local',
    metric: 'unsupported',
    source: 'TennisMyLife Records AI',
    answer: `TennisMyLife Records AI: ${customMsg || 'I cannot reliably interpret this question as an ATP Open Era record query. Try asking about titles, wins, finals/semifinals/quarterfinals, win %, tiebreaks, aces, double faults, rankings, or age records.'} ${SOURCE_NOTE}`,
    rows: [],
    recordUrl: '/records',
    recordLabel: 'Browse ATP records',
    confidence: cls?.metric?.confidence,
    v2: cls ? {
      metric: cls.metric,
      round: cls.round,
      level: cls.level,
      surface: cls.surface,
      modifier: cls.modifier,
      elapsed_ms: cls.elapsed_ms,
    } : undefined,
  };
}

async function executeV2Query(rawQuestion, cls) {
  const q = String(rawQuestion || '').trim();
  const qLower = q.toLowerCase();
  if (!cls || !cls.metric || !cls.metric.label) return null;

  const metricConf = Number(cls.metric.confidence || 0);
  let metric = cls.metric.label;
  const modifier = cls.modifier?.label || 'none';
  const outcome = cls.outcome?.label || 'none';
  const level = extractLevelFallback(qLower, cls.level);
  const surface = extractSurfaceFallback(qLower, cls.surface);
  const round = extractRoundFallback(qLower, cls.round);
  const year = extractYear(qLower);

  // Use the v4 model's native `outcome` head (`reached` / `won` / `lost`) directly!
  const asksWon = outcome === 'won';
  const asksLost = outcome === 'lost';
  if (metric === 'rounds_reached' && round === 'F' && outcome === 'won') {
    metric = 'titles';
  }

  // Guard: clearly out-of-scope / unknown
  if (metric === 'unknown') {
    if (metricConf >= 0.50) {
      return makeUnsupported(cls);
    }
    return null;
  }

  // Low-confidence metric -> let backup handle
  if (metricConf < 0.25) {
    return null;
  }

  // Head-to-head queries: direct user cleanly to /h2h
  if (metric === 'h2h') {
    return makeUnsupported(
      cls,
      'Head-to-head comparisons are available on our dedicated H2H page (/h2h). This assistant computes ATP Open Era leaderboards and records.'
    );
  }

  const cacheKey = JSON.stringify({ metric, round, level, surface, modifier, year, asksWon, asksLost, qLower: ['wins', 'oldest', 'youngest', 'weeks_at_rank'].includes(metric) ? qLower : '' });
  const hit = cache.get(cacheKey);
  if (hit && Date.now() < hit.expiresAt) {
    return { ...hit.payload, v2: { metric: cls.metric, round: cls.round, level: cls.level, surface: cls.surface, modifier: cls.modifier, elapsed_ms: cls.elapsed_ms } };
  }

  let payload = null;

  // 1) ROUNDS REACHED / WON / LOST (F, SF, QF, R16, R32, R64)
  if (metric === 'rounds_reached') {
    const rCode = round !== 'none' ? round : 'F';
    const rLabel = ROUND_LABELS[rCode] || rCode;
    const params = [rCode];
    const where = baseMatchWhere(level, surface, year, params);
    where.push('m.round = $1');

    // Specific: rounds WON (e.g. most semifinals won) or LOST (e.g. most finals lost)
    if ((asksWon && !asksLost) || (asksLost && !asksWon)) {
      const colId = asksWon ? 'm.winner_id' : 'm.loser_id';
      const colName = asksWon ? 'm.winner_name' : 'm.loser_name';
      const verb = asksWon ? 'won' : 'lost';
      where.push("m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
      const raw = await runReadOnly(`
        SELECT MAX(${colName}) AS label, COUNT(DISTINCT m.event_id)::int AS value
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY ${colId}
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v));
      const topVal = rows[0]?.value;
      const leaders = rows.filter((r) => r.value === topVal).map((r) => r.label).join(', ');
      const sc = scopeLabel(level, surface, year);
      payload = makePayload(
        `most_${rCode.toLowerCase()}_${verb}`,
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}${rLabel} ${verb}: ${leaders} (${topVal}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'single_season' && !year) {
      const raw = await runReadOnly(`
        WITH apps AS (
          SELECT DISTINCT m.event_id, m.year, m.winner_id AS pid, m.winner_name AS pname
          FROM public."Match" m WHERE ${where.join(' AND ')}
          UNION
          SELECT DISTINCT m.event_id, m.year, m.loser_id AS pid, m.loser_name AS pname
          FROM public."Match" m WHERE ${where.join(' AND ')}
        )
        SELECT MAX(pname) AS label, COUNT(DISTINCT event_id)::int AS value, year::text AS extra
        FROM apps
        GROUP BY pid, year
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      const sc = scopeLabel(level, surface, null);
      payload = makePayload(
        `most_${rCode.toLowerCase()}_season`,
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}${rLabel} in a single season: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const raw = await runReadOnly(`
        WITH apps AS (
          SELECT DISTINCT m.event_id, m.winner_id AS pid, m.winner_name AS pname
          FROM public."Match" m WHERE ${where.join(' AND ')}
          UNION
          SELECT DISTINCT m.event_id, m.loser_id AS pid, m.loser_name AS pname
          FROM public."Match" m WHERE ${where.join(' AND ')}
        )
        SELECT MAX(pname) AS label, COUNT(DISTINCT event_id)::int AS value
        FROM apps
        GROUP BY pid
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v));
      const topVal = rows[0]?.value;
      const leaders = rows.filter((r) => r.value === topVal).map((r) => r.label).join(', ');
      const sc = scopeLabel(level, surface, year);
      payload = makePayload(
        `most_${rCode.toLowerCase()}`,
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}${rLabel}: ${leaders} (${topVal}).`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 2) TITLES
  else if (metric === 'titles') {
    if (modifier === 'without_being_broken') {
      const raw = await runReadOnly(`
        WITH champs AS (
          SELECT m.event_id, m.year, m.tourney_name, m.winner_id AS pid, m.winner_name AS pname
          FROM public."Match" m
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.round = 'F' AND m.score NOT LIKE '%WEA%' AND m.score != 'To play'
        ),
        per_title AS (
          SELECT c.event_id, c.year, c.tourney_name, c.pid, c.pname
          FROM champs c
          JOIN public."Match" m
            ON m.event_id = c.event_id AND m.year = c.year AND m.winner_id = c.pid
           AND m.status = true AND m.team_event = false
          GROUP BY c.event_id, c.year, c.tourney_name, c.pid, c.pname
          HAVING COUNT(m.id) > 0
             AND COUNT(m.id) = COUNT(m.id) FILTER (WHERE m."w_bpFaced" IS NOT NULL AND m."w_bpSaved" IS NOT NULL)
             AND SUM(CASE WHEN m."w_bpFaced" > m."w_bpSaved" THEN 1 ELSE 0 END) = 0
        )
        SELECT MAX(pname) AS label, COUNT(*)::int AS value,
               string_agg(tourney_name || ' ' || year::text, ', ' ORDER BY year) AS extra
        FROM per_title GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      payload = makePayload(
        'titles_without_being_broken',
        rows.length
          ? `${rows[0].label}: ${rows[0].value} titles without dropping serve (${rows[0].extra}). Tracked break-point stats only.`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'same_tournament') {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push("m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value,
               MAX(m.tourney_name) AS extra
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id, m.tourney_id
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      const sc = scopeLabel(level, surface, year);
      payload = makePayload(
        'titles_same_tournament',
        rows.length
          ? `Most titles at the same ${sc ? sc + ' ' : ''}tournament: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'single_season' && !year) {
      const params = [];
      const where = baseMatchWhere(level, surface, null, params);
      where.push("m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value, m.year::text AS extra
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id, m.year
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      const sc = scopeLabel(level, surface, null);
      payload = makePayload(
        'titles_single_season',
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}titles in a single season: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'none' || modifier === 'higher_ranked') {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push("m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
      if (modifier === 'higher_ranked') {
        where.push('m.winner_rank IS NOT NULL', 'm.loser_rank IS NOT NULL', 'm.winner_rank > m.loser_rank');
      }
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v));
      const topVal = rows[0]?.value;
      const leaders = rows.filter((r) => r.value === topVal).map((r) => r.label).join(', ');
      const sc = scopeLabel(level, surface, year);
      const modDesc = modifier === 'higher_ranked' ? ' defeating a higher-ranked opponent in the final' : '';
      payload = makePayload(
        modifier === 'higher_ranked' ? 'titles_vs_higher_ranked' : 'most_titles',
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}titles${modDesc}: ${leaders} (${topVal}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      // e.g. consecutive titles -> let v0.12 backup answer if it supports it
      return null;
    }
  }

  // 3) WINS
  else if (metric === 'wins') {
    if (modifier === 'never_top_n') {
      const { oppTop, selfExclude } = extractVsNeverTop(qLower);
      const raw = await runReadOnly(`
        WITH career_best AS (
          SELECT r."playerId" AS pid, MIN(r.rank) AS best_rank
          FROM public."Ranking" r
          GROUP BY r."playerId"
        )
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value,
               MAX(cb.best_rank)::int AS best_rank
        FROM public."Match" m
        LEFT JOIN career_best cb ON cb.pid = m.winner_id
        WHERE m.status = true
          AND m.team_event = false
          AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
          AND m.loser_rank IS NOT NULL AND m.loser_rank <= $1
          AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%WEA%'
          AND COALESCE(cb.best_rank, 9999) > $2
        GROUP BY m.winner_id
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, [oppTop, selfExclude]);
      const rows = withTieRanks(raw, (v) => String(v), (r) => (r.best_rank ? `career high #${r.best_rank}` : undefined));
      const targetDesc = oppTop === 1 ? 'World No. 1' : `Top ${oppTop}`;
      const topVal = rows[0]?.value;
      const leaders = rows.filter((r) => r.value === topVal).map((r) => r.label).join(', ');
      payload = makePayload(
        'wins_vs_never_top',
        rows.length
          ? `Most wins vs ${targetDesc} without ever entering the Top ${selfExclude}: ${leaders} (${topVal}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'consecutive') {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
      const raw = await runReadOnly(`
        WITH pm AS (
          SELECT m.winner_id AS pid, m.winner_name AS pname, m.tourney_date, COALESCE(m.match_num, 0) AS mn, m.id, 1 AS is_win
          FROM public."Match" m WHERE ${where.join(' AND ')}
          UNION ALL
          SELECT m.loser_id AS pid, m.loser_name AS pname, m.tourney_date, COALESCE(m.match_num, 0) AS mn, m.id, 0 AS is_win
          FROM public."Match" m WHERE ${where.join(' AND ')}
        ),
        grouped AS (
          SELECT pid, pname, tourney_date, is_win,
                 ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id)
               - ROW_NUMBER() OVER (PARTITION BY pid, is_win ORDER BY tourney_date, mn, id) AS grp
          FROM pm
        )
        SELECT MAX(pname) AS label, COUNT(*)::int AS value,
               MIN(tourney_date)::date::text AS from_date,
               MAX(tourney_date)::date::text AS to_date
        FROM grouped WHERE is_win = 1
        GROUP BY pid, grp
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => `${r.from_date} → ${r.to_date}`);
      const sc = scopeLabel(level, surface, year);
      payload = makePayload(
        'consecutive_wins',
        rows.length
          ? `Longest ${sc ? sc + ' ' : ''}match winning streak: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'single_season' && !year) {
      const params = [];
      const where = baseMatchWhere(level, surface, null, params);
      where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value, m.year::text AS extra
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id, m.year
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      const sc = scopeLabel(level, surface, null);
      payload = makePayload(
        'wins_single_season',
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}match wins in a single season: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v));
      const sc = scopeLabel(level, surface, year);
      const topVal = rows[0]?.value;
      const leaders = rows.filter((r) => r.value === topVal).map((r) => r.label).join(', ');
      payload = makePayload(
        'most_wins',
        rows.length
          ? `Most ${sc ? sc + ' ' : ''}match wins: ${leaders} (${topVal}).`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 4) WIN PERCENTAGE
  else if (metric === 'win_pct') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const minMatches = year ? 20 : (level === 'F' ? 15 : 50);
    params.push(minMatches);
    const minIdx = params.length;
    const raw = await runReadOnly(`
      WITH pm AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, 1 AS w, 0 AS l
        FROM public."Match" m WHERE ${where.join(' AND ')}
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname, 0 AS w, 1 AS l
        FROM public."Match" m WHERE ${where.join(' AND ')}
      )
      SELECT MAX(pname) AS label,
             ROUND(100.0 * SUM(w) / NULLIF(SUM(w) + SUM(l), 0), 2)::float AS value,
             SUM(w)::int AS wins,
             SUM(l)::int AS losses
      FROM pm
      GROUP BY pid
      HAVING SUM(w) + SUM(l) >= $${minIdx}
      ORDER BY value DESC, wins DESC
      LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => `${Number(v).toFixed(2)}%`, (r) => `${r.wins}-${r.losses}`);
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'win_pct',
      rows.length
        ? `Highest ${sc ? sc + ' ' : ''}win percentage (min ${minMatches} matches): ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
        : 'No matching records found.',
      rows,
      cls
    );
  }

  // 5) TIEBREAKS
  else if (metric === 'tiebreaks') {
    if (modifier === 'deciding_set' || (modifier === 'consecutive' && /decisiv|deciding|final[- ]set/i.test(qLower))) {
      const raw = await runReadOnly(`
        WITH deciding_tb AS (
          SELECT m.id, m.tourney_date, COALESCE(m.match_num, 0) AS mn, m.winner_id, m.winner_name, m.loser_id, m.loser_name, m.best_of,
                 string_to_array(trim(m.score), ' ') AS toks
          FROM public."Match" m
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.score IS NOT NULL AND m.score ~ '^[0-9]+-[0-9]+'
            AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%WEA%' AND m.score NOT LIKE '%RET%'
            AND m.best_of IN (3, 5)
        ),
        filtered AS (
          SELECT id, tourney_date, mn, winner_id, winner_name, loser_id, loser_name
          FROM deciding_tb
          WHERE array_length(toks, 1) = best_of AND toks[best_of] ~ '^7-6(\\([0-9]+\\))?$'
        ),
        player_tb AS (
          SELECT winner_id AS pid, winner_name AS pname, tourney_date, mn, id, 1 AS is_win FROM filtered
          UNION ALL
          SELECT loser_id AS pid, loser_name AS pname, tourney_date, mn, id, 0 AS is_win FROM filtered
        ),
        grouped AS (
          SELECT pid, pname, tourney_date, is_win,
                 ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id)
               - ROW_NUMBER() OVER (PARTITION BY pid, is_win ORDER BY tourney_date, mn, id) AS grp
          FROM player_tb
        )
        SELECT MAX(pname) AS label, COUNT(*)::int AS value,
               MIN(tourney_date)::date::text AS from_date,
               MAX(tourney_date)::date::text AS to_date
        FROM grouped WHERE is_win = 1
        GROUP BY pid, grp ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => String(v), (r) => `${r.from_date} → ${r.to_date}`);
      payload = makePayload(
        'consecutive_deciding_tb_wins',
        rows.length
          ? `${rows[0].label}: ${rows[0].value} consecutive deciding-set tiebreak wins (${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'consecutive') {
      const raw = await runReadOnly(`
        WITH tb_sets AS (
          SELECT m.id, m.tourney_date, COALESCE(m.match_num, 0) AS mn,
                 m.winner_id, m.winner_name, m.loser_id, m.loser_name,
                 s.ord, s.tok
          FROM public."Match" m
          CROSS JOIN LATERAL unnest(string_to_array(trim(m.score), ' ')) WITH ORDINALITY AS s(tok, ord)
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%WEA%'
            AND s.tok ~ '^(7-6|6-7)(\\([0-9]+\\))?$'
        ),
        ptb AS (
          SELECT winner_id AS pid, winner_name AS pname, tourney_date, mn, id, ord,
                 CASE WHEN tok ~ '^7-6' THEN 1 ELSE 0 END AS is_win
          FROM tb_sets
          UNION ALL
          SELECT loser_id AS pid, loser_name AS pname, tourney_date, mn, id, ord,
                 CASE WHEN tok ~ '^6-7' THEN 1 ELSE 0 END AS is_win
          FROM tb_sets
        ),
        grouped AS (
          SELECT pid, pname, tourney_date, is_win,
                 ROW_NUMBER() OVER (PARTITION BY pid ORDER BY tourney_date, mn, id, ord)
               - ROW_NUMBER() OVER (PARTITION BY pid, is_win ORDER BY tourney_date, mn, id, ord) AS grp
          FROM ptb
        )
        SELECT MAX(pname) AS label, COUNT(*)::int AS value,
               MIN(tourney_date)::date::text AS from_date,
               MAX(tourney_date)::date::text AS to_date
        FROM grouped WHERE is_win = 1
        GROUP BY pid, grp ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => String(v), (r) => `${r.from_date} → ${r.to_date}`);
      payload = makePayload(
        'consecutive_tb_wins',
        rows.length
          ? `${rows[0].label}: ${rows[0].value} consecutive tiebreak wins (${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const raw = await runReadOnly(`
        WITH tb_sets AS (
          SELECT m.winner_id, m.winner_name, m.loser_id, m.loser_name, s.tok
          FROM public."Match" m
          CROSS JOIN LATERAL unnest(string_to_array(trim(m.score), ' ')) AS s(tok)
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%WEA%'
            AND s.tok ~ '^(7-6|6-7)(\\([0-9]+\\))?$'
        ),
        wins AS (
          SELECT winner_id AS pid, winner_name AS pname FROM tb_sets WHERE tok ~ '^7-6'
          UNION ALL
          SELECT loser_id AS pid, loser_name AS pname FROM tb_sets WHERE tok ~ '^6-7'
        )
        SELECT MAX(pname) AS label, COUNT(*)::int AS value
        FROM wins GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => String(v));
      payload = makePayload(
        'most_tb_wins',
        rows.length
          ? `Most career tiebreak wins: ${rows[0].label} (${rows[0].value}).`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 6) GAP BETWEEN TITLES
  else if (metric === 'gap') {
    if (modifier === 'consecutive' || /consecutiv|back[- ]to[- ]back|two|due/i.test(qLower)) {
      const raw = await runReadOnly(`
        WITH titles AS (
          SELECT m.winner_id AS pid, m.winner_name AS pname, m.tourney_date::date AS dt, m.tourney_name
          FROM public."Match" m
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.round = 'F' AND m.score NOT LIKE '%WEA%' AND m.score != 'To play'
        ),
        gaps AS (
          SELECT pid, pname, tourney_name, dt,
                 LAG(tourney_name) OVER (PARTITION BY pid ORDER BY dt) AS prev_tourney,
                 LAG(dt) OVER (PARTITION BY pid ORDER BY dt) AS prev_dt
          FROM titles
        )
        SELECT pname AS label, (dt - prev_dt)::int AS value,
               prev_dt::text || ' (' || prev_tourney || ') → ' || dt::text || ' (' || tourney_name || ')' AS extra
        FROM gaps WHERE prev_dt IS NOT NULL
        ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => `${v} days`, (r) => r.extra);
      payload = makePayload(
        'longest_gap_consecutive_titles',
        rows.length
          ? `${rows[0].label}: ${rows[0].value} (${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const raw = await runReadOnly(`
        WITH titles AS (
          SELECT m.winner_id AS pid, m.winner_name AS pname, m.tourney_date::date AS dt
          FROM public."Match" m
          WHERE m.status = true AND m.team_event = false
            AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
            AND m.round = 'F' AND m.score NOT LIKE '%WEA%' AND m.score != 'To play'
        )
        SELECT MAX(pname) AS label, (MAX(dt) - MIN(dt))::int AS value,
               MIN(dt)::text || ' → ' || MAX(dt)::text AS extra
        FROM titles
        GROUP BY pid
        HAVING COUNT(*) >= 2
        ORDER BY value DESC, label ASC LIMIT 10
      `);
      const rows = withTieRanks(raw, (v) => `${v} days`, (r) => r.extra);
      payload = makePayload(
        'longest_title_span',
        rows.length
          ? `Longest span between first and last title: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 7) OLDEST / YOUNGEST
  else if (metric === 'oldest' || metric === 'youngest') {
    const isOldest = metric === 'oldest';
    const isRanking = modifier === 'ranking_top_n' || /\b(rank\w*|classific\w*|top\s*\d+|world\s*no\.?\s*1|number\s*(?:1|one)|numero\s*(?:1|uno)|\bn\.?\s*1\b|#1)\b/i.test(qLower);

    if (isRanking) {
      const topN = extractTopN(qLower, 1);
      const aggFn = isOldest ? 'MAX' : 'MIN';
      const dir = isOldest ? 'DESC' : 'ASC';
      const raw = await runReadOnly(`
        WITH edge AS (
          SELECT r."playerId" AS pid, ${aggFn}(rd.date) AS edge_date
          FROM public."Ranking" r
          JOIN public."RankingDate" rd ON rd.id = r."rankingDateId"
          WHERE r.rank <= $1
          GROUP BY r."playerId"
        )
        SELECT pl.atpname AS label,
               ((e.edge_date::date - pl.birthdate::date) / 365)::text || 'y ' || ((e.edge_date::date - pl.birthdate::date) % 365)::text || 'd' AS value,
               e.edge_date::date::text AS extra
        FROM edge e
        JOIN public."Player" pl ON pl.id = e.pid
        WHERE pl.birthdate IS NOT NULL
        ORDER BY (e.edge_date::date - pl.birthdate::date) ${dir}
        LIMIT 10
      `, [topN]);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      payload = makePayload(
        `${metric}_in_top_${topN}`,
        rows.length
          ? `${isOldest ? 'Oldest' : 'Youngest'} player in the Top ${topN} rankings: ${rows[0].label}: ${rows[0].value} (${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push("m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'", 'pl.birthdate IS NOT NULL');
      const dir = isOldest ? 'DESC' : 'ASC';
      const raw = await runReadOnly(`
        SELECT m.winner_name AS label,
               ((m.tourney_date::date - pl.birthdate::date) / 365)::text || 'y ' || ((m.tourney_date::date - pl.birthdate::date) % 365)::text || 'd' AS value,
               m.tourney_name || ' ' || m.year::text AS extra
        FROM public."Match" m
        JOIN public."Player" pl ON pl.id = m.winner_id
        WHERE ${where.join(' AND ')}
        ORDER BY (m.tourney_date::date - pl.birthdate::date) ${dir}
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
      const sc = scopeLabel(level, surface, year);
      payload = makePayload(
        `${metric}_champion`,
        rows.length
          ? `${isOldest ? 'Oldest' : 'Youngest'} ${sc ? sc + ' ' : ''}champion: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 8) WEEKS AT RANK
  else if (metric === 'weeks_at_rank') {
    const dec = extractDecade(qLower);
    const topN = extractTopN(qLower, 1);
    if (dec || modifier === 'age_decade') {
      const [minAge, maxAge, decLabel] = dec || [30, 40, '30s'];
      const raw = await runReadOnly(`
        SELECT pl.atpname AS label, COUNT(*)::int AS value
        FROM public."Ranking" r
        JOIN public."RankingDate" rd ON rd.id = r."rankingDateId"
        JOIN public."Player" pl ON pl.id = r."playerId"
        WHERE r.rank <= $1
          AND pl.birthdate IS NOT NULL
          AND EXTRACT(EPOCH FROM (rd.date - pl.birthdate)) / (365.25 * 86400) >= $2
          AND EXTRACT(EPOCH FROM (rd.date - pl.birthdate)) / (365.25 * 86400) < $3
        GROUP BY pl.id, pl.atpname
        ORDER BY value DESC, label ASC LIMIT 10
      `, [topN, minAge, maxAge]);
      const rows = withTieRanks(raw, (v) => String(v));
      const rankDesc = topN === 1 ? 'World No. 1' : `Top ${topN}`;
      payload = makePayload(
        'weeks_rank_decade',
        rows.length
          ? `Most weeks at ${rankDesc} in his ${decLabel}: ${rows[0].label}: ${rows[0].value} weeks.`
          : 'No matching records found.',
        rows,
        cls
      );
    } else {
      const raw = await runReadOnly(`
        SELECT pl.atpname AS label, COUNT(*)::int AS value
        FROM public."Ranking" r
        JOIN public."Player" pl ON pl.id = r."playerId"
        WHERE r.rank <= $1
        GROUP BY pl.id, pl.atpname
        ORDER BY value DESC, label ASC LIMIT 10
      `, [topN]);
      const rows = withTieRanks(raw, (v) => String(v));
      const rankDesc = topN === 1 ? 'World No. 1' : `Top ${topN}`;
      payload = makePayload(
        'weeks_at_rank',
        rows.length
          ? `Most weeks at ${rankDesc}: ${rows[0].label}: ${rows[0].value} weeks.`
          : 'No matching records found.',
        rows,
        cls
      );
    }
  }

  // 9) ACES
  else if (metric === 'aces') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("NOT (m.tourney_name ILIKE '%Ostrava%' AND m.year = 1997 AND m.w_ace = 36 AND m.l_ace = 34)");
    const raw = await runReadOnly(`
      WITH p_aces AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, COALESCE(m.w_ace, 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m.w_ace IS NOT NULL
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname, COALESCE(m.l_ace, 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m.l_ace IS NOT NULL
      )
      SELECT MAX(pname) AS label, SUM(val)::int AS value
      FROM p_aces GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => Number(v).toLocaleString('en-US'));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_aces',
      rows.length
        ? `Most ${sc ? sc + ' ' : ''}aces: ${rows[0].label} (${rows[0].value}).`
        : 'No matching records found.',
      rows,
      cls
    );
  }

  // 10) DOUBLE FAULTS
  else if (metric === 'df') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("NOT (m.tourney_name ILIKE '%Ostrava%' AND m.year = 1997 AND m.w_ace = 36 AND m.l_ace = 34)");
    const raw = await runReadOnly(`
      WITH p_df AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, COALESCE(m.w_df, 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m.w_df IS NOT NULL
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname, COALESCE(m.l_df, 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m.l_df IS NOT NULL
      )
      SELECT MAX(pname) AS label, SUM(val)::int AS value
      FROM p_df GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => Number(v).toLocaleString('en-US'));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_df',
      rows.length
        ? `Most ${sc ? sc + ' ' : ''}double faults: ${rows[0].label} (${rows[0].value}).`
        : 'No matching records found.',
      rows,
      cls
    );
  }

  // 11) BAGELS (6-0 sets won)
  else if (metric === 'bagels') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const raw = await runReadOnly(`
      WITH sets AS (
        SELECT m.winner_id, m.winner_name, m.loser_id, m.loser_name, s.tok
        FROM public."Match" m
        CROSS JOIN LATERAL unnest(string_to_array(trim(m.score), ' ')) AS s(tok)
        WHERE ${where.join(' AND ')} AND s.tok IN ('6-0', '0-6')
      ),
      wins AS (
        SELECT winner_id AS pid, winner_name AS pname FROM sets WHERE tok = '6-0'
        UNION ALL
        SELECT loser_id AS pid, loser_name AS pname FROM sets WHERE tok = '0-6'
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM wins GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_bagels',
      rows.length
        ? `Most ${sc ? sc + ' ' : ''}6-0 sets (bagels) won: ${rows[0].label} (${rows[0].value}).`
        : 'No matching records found.',
      rows,
      cls
    );
  }

  // 12) LOSSES (v4)
  else if (metric === 'losses') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const raw = await runReadOnly(`
      SELECT MAX(m.loser_name) AS label, COUNT(*)::int AS value
      FROM public."Match" m
      WHERE ${where.join(' AND ')}
      GROUP BY m.loser_id
      ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_losses',
      rows.length ? `Most ${sc ? sc + ' ' : ''}match losses: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 13) MATCHES PLAYED (v4)
  else if (metric === 'matches_played') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const raw = await runReadOnly(`
      WITH pm AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname FROM public."Match" m WHERE ${where.join(' AND ')}
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname FROM public."Match" m WHERE ${where.join(' AND ')}
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM pm GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_matches_played',
      rows.length ? `Most ${sc ? sc + ' ' : ''}matches played: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 14) YEAR-END RANKINGS (v4)
  else if (metric === 'year_end_rank') {
    const topN = extractTopN(qLower, 1);
    const raw = await runReadOnly(`
      WITH ye AS (
        SELECT EXTRACT(YEAR FROM rd.date)::int AS yr, MAX(rd.date) AS last_dt
        FROM public."RankingDate" rd
        GROUP BY EXTRACT(YEAR FROM rd.date)
      )
      SELECT pl.atpname AS label, COUNT(*)::int AS value,
             string_agg(ye.yr::text, ', ' ORDER BY ye.yr) AS extra
      FROM public."Ranking" r
      JOIN public."RankingDate" rd ON rd.id = r."rankingDateId"
      JOIN ye ON ye.last_dt = rd.date
      JOIN public."Player" pl ON pl.id = r."playerId"
      WHERE r.rank <= $1
      GROUP BY pl.id, pl.atpname
      ORDER BY value DESC, label ASC LIMIT 10
    `, [topN]);
    const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
    const rankDesc = topN === 1 ? 'World No. 1' : `Top ${topN}`;
    payload = makePayload(
      'year_end_rank',
      rows.length ? `Most year-end ${rankDesc} finishes: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 15) FIVE-SETTERS (v4)
  else if (metric === 'five_setters') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push('m.best_of = 5', "m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'", "array_length(string_to_array(trim(m.score), ' '), 1) = 5");
    const raw = await runReadOnly(`
      SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value
      FROM public."Match" m WHERE ${where.join(' AND ')}
      GROUP BY m.winner_id ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'five_setters_won',
      rows.length ? `Most ${sc ? sc + ' ' : ''}five-set matches won: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 16) COMEBACKS FROM 0-2 DOWN (v4)
  else if (metric === 'comebacks') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push('m.best_of = 5', "m.score IS NOT NULL", "m.score ~ '^([0-9]+-[0-9]+(\\([0-9]+\\))? ){4}[0-9]+-[0-9]+(\\([0-9]+\\))?$'");
    const raw = await runReadOnly(`
      WITH five AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname,
               string_to_array(trim(m.score), ' ') AS toks
        FROM public."Match" m WHERE ${where.join(' AND ')}
      ),
      cb AS (
        SELECT pid, pname FROM five
        WHERE split_part(regexp_replace(toks[1], '\\([0-9]+\\)', ''), '-', 1)::int < split_part(regexp_replace(toks[1], '\\([0-9]+\\)', ''), '-', 2)::int
          AND split_part(regexp_replace(toks[2], '\\([0-9]+\\)', ''), '-', 1)::int < split_part(regexp_replace(toks[2], '\\([0-9]+\\)', ''), '-', 2)::int
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM cb GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'comebacks_0_2',
      rows.length ? `Most ${sc ? sc + ' ' : ''}comebacks from 0-2 sets down: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 17) BREAK POINTS SAVED (v4)
  else if (metric === 'bp_saved') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    const raw = await runReadOnly(`
      WITH p_bp AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, COALESCE(m."w_bpSaved", 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m."w_bpSaved" IS NOT NULL
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname, COALESCE(m."l_bpSaved", 0) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m."l_bpSaved" IS NOT NULL
      )
      SELECT MAX(pname) AS label, SUM(val)::int AS value
      FROM p_bp GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => Number(v).toLocaleString('en-US'));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_bp_saved',
      rows.length ? `Most ${sc ? sc + ' ' : ''}break points saved: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 18) BREADSTICKS (6-1 sets won, v4)
  else if (metric === 'breadsticks') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const raw = await runReadOnly(`
      WITH sets AS (
        SELECT m.winner_id, m.winner_name, m.loser_id, m.loser_name, s.tok
        FROM public."Match" m
        CROSS JOIN LATERAL unnest(string_to_array(trim(m.score), ' ')) AS s(tok)
        WHERE ${where.join(' AND ')} AND s.tok IN ('6-1', '1-6')
      ),
      wins AS (
        SELECT winner_id AS pid, winner_name AS pname FROM sets WHERE tok = '6-1'
        UNION ALL
        SELECT loser_id AS pid, loser_name AS pname FROM sets WHERE tok = '1-6'
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM wins GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_breadsticks',
      rows.length ? `Most ${sc ? sc + ' ' : ''}6-1 sets (breadsticks) won: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  if (payload) {
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
  }
  return payload;
}

module.exports = { executeV2Query, makeUnsupported };
