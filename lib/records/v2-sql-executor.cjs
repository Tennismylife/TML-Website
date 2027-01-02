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

const SOURCE_NOTE = '';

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
  if (/\b(?:davis\s*cup|coppa\s*davis)\b/i.test(q)) return 'D';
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

function extractTourneyName(q) {
  const map = [
    [/\bwimbledon\b/i, 'Wimbledon'],
    [/\b(?:roland\s*garros|french\s*open)\b/i, 'Roland Garros'],
    [/\bus\s*open\b/i, 'US Open'],
    [/\baustralian\s*open\b/i, 'Australian Open'],
    [/\bindian\s*wells\b/i, 'Indian Wells'],
    [/\bmiami\b/i, 'Miami'],
    [/\bmonte[- ]?carlo\b/i, 'Monte Carlo'],
    [/\bmadrid\b/i, 'Madrid'],
    [/\b(?:rome|roma|internazionali)\b/i, 'Rome'],
    [/\bcincinnati\b/i, 'Cincinnati'],
    [/\bshanghai\b/i, 'Shanghai'],
    [/\bparis\s*(?:masters|bercy)?\b/i, 'Paris'],
    [/\bbarcelona\b/i, 'Barcelona'],
    [/\bhalle\b/i, 'Halle'],
    [/\bbasel\b/i, 'Basel'],
  ];
  for (const [re, name] of map) {
    if (re.test(q)) return name;
  }
  return null;
}

function extractMinMatches(q, fallback = 50) {
  const m = q.match(/\b(?:min(?:imum)?|at\s+least|almeno|minimo)\s*(\d{1,4})\s*(?:match(?:es)?|partit[ei]|incontri)?\b/i);
  if (m) return Math.max(5, Math.min(1000, Number(m[1])));
  return fallback;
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
    "(m.tourney_level IS NULL OR m.tourney_level <> 'WGT')",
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
    source: 'Timi answers',
    answer: `Timi answers: ${answer}`,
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
    source: 'Timi answers',
    answer: `Timi answers: ${customMsg || 'I cannot reliably interpret this question as an ATP Open Era record query. Try asking about titles, wins, finals/semifinals/quarterfinals, win %, tiebreaks, aces, double faults, rankings, or age records.'}`,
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
  let modifier = cls.modifier?.label || 'none';
  const outcome = cls.outcome?.label || 'none';
  const level = extractLevelFallback(qLower, cls.level);
  const surface = extractSurfaceFallback(qLower, cls.surface);
  const round = extractRoundFallback(qLower, cls.round);
  const year = extractYear(qLower);

  // Strict honesty guard: never substitute an unrelated leaderboard for unimplemented stats/filters!
  const unimplementedChecks = [
    [/\b(?:prize\s*money|earnings|salary|montepremi|guadagn\w*|richest)\b/i, 'Prize money records are not tracked in this local assistant.'],
    [/\b(?:walkovers?|w\/o)\b/i, 'Walkover records are not yet implemented in this local assistant.'],
    [/\b(?:defaults?|disqualif\w*|squalific\w*)\b/i, 'Default/disqualification records are not yet implemented in this local assistant.'],
    [/\b(?:match\s*points?|palle?\s*match)\b/i, 'Match-point saved/faced statistics are not available in this database.'],
    [/\b(?:total\s*points?\s*won|punti\s*totali)\b/i, 'Total points won career leaderboards are not yet implemented.'],
    [/\b(?:games?\s*won|game\s*vinti)\b/i, 'Total games won leaderboards are not yet implemented.'],
    [/\b(?:return\s*games?\s*won|service\s*games?\s*won|hold\s*percentage)\b/i, 'Service/return games won percentage is not yet implemented.'],
    [/\b(?:calendar\s*(?:year\s*)?grand\s*slams?|career\s*grand\s*slams?|golden\s*slams?)\b/i, 'Calendar/Career Grand Slam records are not yet implemented in this local assistant.'],
    [/\b(?:defend\w*\s+(?:titles?|in\s+a\s+row)|titles?\s+defended|titoli\s+difesi)\b/i, 'Title-defense streaks are not yet implemented.'],
    [/\b(?:without\s+winning\s+(?:a\s+)?title|senza\s+vincere\s+un\s+titolo|mai\s+vinto\s+un\s+titolo)\b/i, 'Finals played without winning a title is not yet implemented.'],
    [/\b(?:davis\s*cup\s+ties?|incontri\s+di\s+coppa\s+davis)\b/i, 'Davis Cup tie-level leaderboards are not yet implemented (Davis Cup matches are included in career match stats).'],
    [/\b(?:left[- ]hand\w*|lefties|mancin\w*|right[- ]hand\w*|destr\w*)\b/i, 'Handedness filters (left/right-handed) are not yet implemented in this local assistant.'],
    [/\b(?:indoor|outdoor|al\s+coperto|all['’]aperto)\b/i, 'Indoor/outdoor split filters are not yet implemented in this local assistant.'],
    [/\b(?:losing\s+streak|striscia\s+di\s+sconfitte|consecutive\s+(?:losses|sets?\s+lost)|sconfitte\s+consecutive)\b/i, 'Losing streak records are not yet implemented.'],
    [/\b(?:tie[- ]?breaks?\s+lost|tie[- ]?break\s+persi)\b/i, 'Tiebreaks lost leaderboards are not yet implemented.'],
    [/\b(?:(?:aces?|double\s*faults?|doppi\s*falli)\b.*\b(?:single\s+match|one\s+match|in\s+a\s+match|single\s+season|one\s+year|in\s+a\s+season|una\s+partita|una\s+stagione))\b/i, 'Single-match and single-season ace/double-fault records are not yet implemented (career totals are supported).'],
    [/\b(?:(?:losses?|sconfitte)\s+(?:to|against|vs\.?|contro)\s+(?:world\s+(?:no\.?|number)\s*1|number\s*1|#1|top\s*\d+|numero\s*1))\b/i, 'Losses vs #1 / Top N leaderboards are not yet implemented.'],
    [/\b(?:reach\s+an\s+atp\s+ranking|first\s+ranking)\b/i, 'That specific age milestone is not yet implemented (supported: oldest/youngest #1, Top N, tournament champion, and GS main-draw winner).'],
  ];
  for (const [re, msg] of unimplementedChecks) {
    if (re.test(qLower)) {
      return makeUnsupported(cls, msg);
    }
  }

  // v9 deterministic safety overrides for live-discovered misclassifications
  if (/\b(?:win(?:ning)?\s*%|win(?:ning)?\s*percentage|percentuale\s+(?:di\s+)?vittori[ea])\b/i.test(qLower)) {
    metric = 'win_pct';
    if (modifier === 'consecutive') modifier = 'none';
  } else if (/\b(?:lost|perse|perso)\b/i.test(qLower) && /\bfinal[ei]s?\b/i.test(qLower)) {
    metric = 'rounds_reached';
  } else if (/\bconsecutive\s+weeks?\b|\bsettimane\s+consecutive\b/i.test(qLower) && /(?:no\.?\s*1|number\s*1|numero\s*1|#1)/i.test(qLower)) {
    metric = 'consecutive_weeks_no1';
  } else if (/\bconsecutive\s+seasons?\b|\bstagioni\s+consecutive\b/i.test(qLower) && /\btitle|titol/i.test(qLower)) {
    metric = 'consecutive_seasons_with_title';
  } else if (/\b(?:beaten|wins?|victories|vittorie)\b/i.test(qLower) && /\b(?:world\s+(?:no\.?|number)\s*1|number\s*1|#1|numero\s*1)\b/i.test(qLower) && !/(?:never|mai)\s+.*top\s*\d+/i.test(qLower)) {
    metric = 'wins_vs_no1';
  } else if (/\b(?:wins?|victories|vittorie|beaten)\b/i.test(qLower) && /\btop[- ]?10\b/i.test(qLower) && !/(?:never|mai)\s+.*top\s*\d+/i.test(qLower)) {
    metric = 'wins_vs_top_10';
  } else if (/\boldest\b.*\bmain[- ]draw\b/i.test(qLower)) {
    metric = 'oldest_main_draw';
  } else if (/\btimespan\b.*\bfirst\b.*\blast\b.*\btitle\b/i.test(qLower) || /\bintervallo\b.*\bprimo\b.*\bultimo\b.*\btitol/i.test(qLower)) {
    metric = 'timespan_titles';
  } else if (/\byoungest\b.*\btitle\s+winner\b|\byoungest\b.*\bchampion\b/i.test(qLower) && metric === 'unknown') {
    metric = 'youngest';
  } else if (/\boldest\b.*\btitle\s+winner\b|\boldest\b.*\bchampion\b/i.test(qLower) && metric === 'unknown') {
    metric = 'oldest';
  } else if (/\b(?:oldest|youngest|pi[uù]\s+(?:vecchio|anziano|giovane))\b/i.test(qLower) && /\b(?:world\s+(?:no\.?|number)\s*1|number\s*1|numero\s*1|#1|ranked)\b/i.test(qLower)) {
    metric = /\b(?:youngest|giovane)\b/i.test(qLower) ? 'youngest' : 'oldest';
    modifier = 'ranking_top_n';
  }

  // Disambiguate "at a single/same tournament" vs "in a single season/year"
  if (/(?:same|single)\s+(?:grand\s*slam\s+|slam\s+|major\s+|masters\s*1000\s+|atp\s+)?(?:tournament|event)|stesso\s+torneo|singolo\s+torneo/i.test(qLower) &&
      !/\b(season|year|stagion\w*|anno)\b/i.test(qLower)) {
    modifier = 'same_tournament';
  }
  // Disambiguate "wins vs #1 never Top N"
  if (metric === 'wins' && /(?:never|mai)\s+(?:entered\s+|reached\s+|been\s+|entrat\w*\s+)?(?:in\s+|the\s+)?top\s*\d+/i.test(qLower)) {
    modifier = 'never_top_n';
  }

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

  const cacheKey = JSON.stringify({ metric, round, level, surface, modifier, year, asksWon, asksLost, qLower: ['wins', 'win_pct', 'oldest', 'youngest', 'weeks_at_rank', 'duration', 'retirements', 'at_age', 'age_of_nth', 'needed_to', 'first_n'].includes(metric) ? qLower : '' });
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
    where.push('m.team_event = false', 'm.round = $1');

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
      where.push('m.team_event = false', "m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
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
      where.push('m.team_event = false', "m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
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
      where.push('m.team_event = false', "m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'");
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
  // 3) WINS (incl. tourney-specific, never_top_n, consecutive, single_season, same_tournament)
  else if (metric === 'wins') {
    const specificTourney = extractTourneyName(qLower);
    if (specificTourney && modifier !== 'consecutive' && modifier !== 'single_season' && modifier !== 'never_top_n') {
      const params = [`%${specificTourney}%`];
      const where = [
        'm.status = true',
        "(m.tourney_level IS NULL OR m.tourney_level <> 'WGT')",
        'm.tourney_name ILIKE $1',
      ];
      if (year) { params.push(year); where.push(`m.year = $${params.length}`); }
      const raw = await runReadOnly(`
        SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        GROUP BY m.winner_id
        ORDER BY value DESC, label ASC
        LIMIT 10
      `, params);
      const rows = withTieRanks(raw, (v) => String(v));
      payload = makePayload(
        'wins_at_tournament',
        rows.length
          ? `Most match wins at ${specificTourney}${year ? ' ' + year : ''}: ${rows[0].label} (${rows[0].value}).`
          : 'No matching records found.',
        rows,
        cls
      );
    } else if (modifier === 'never_top_n') {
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
          AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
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
    } else if (modifier === 'same_tournament') {
      const params = [];
      const where = baseMatchWhere(level, surface, year, params);
      where.push('m.team_event = false', "m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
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
        'wins_same_tournament',
        rows.length
          ? `Most match wins at a single ${sc ? sc + ' ' : ''}tournament: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
          : 'No matching records found.',
        rows,
        cls
      );
      payload.recordUrl = '/records/same';
      payload.recordLabel = 'Open Same Tournament records';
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

  // 4) WIN PERCENTAGE (supports dynamic "min N matches" AND optional round filter e.g. Grand Slam finals!)
  else if (metric === 'win_pct') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    if (round && round !== 'none') {
      params.push(round);
      where.push(`m.round = $${params.length}`);
    }
    const defaultMin = round === 'F' ? 5 : (year ? 20 : (level === 'F' ? 15 : 50));
    const minMatches = extractMinMatches(qLower, defaultMin);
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
    const rdTxt = round && round !== 'none' ? `in ${ROUND_LABELS[round] || round} ` : '';
    payload = makePayload(
      'win_pct',
      rows.length
        ? `Highest ${sc ? sc + ' ' : ''}${rdTxt}win percentage (min ${minMatches} matches): ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).`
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
          WHERE m.status = true
            AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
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
          WHERE m.status = true
            AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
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
          WHERE m.status = true
            AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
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
      where.push('m.team_event = false', "m.round = 'F'", "m.score NOT LIKE '%WEA%'", "m.score != 'To play'", 'pl.birthdate IS NOT NULL');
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

  // 19) ENTRIES (official /records/entries)
  else if (metric === 'entries') {
    const params = [];
    const where = ["pt.tourney_level <> 'D'", 'NOT EXISTS (SELECT 1 FROM public."Match" m WHERE m.event_id = pt.event_id AND m.team_event = true)'];
    if (level && level !== 'all') { params.push(level); where.push(`pt.tourney_level = $${params.length}`); }
    if (surface && surface !== 'all') { params.push(surface); where.push(`pt.surface = $${params.length}`); }
    const raw = await runReadOnly(`
      SELECT COALESCE(MAX(pl.atpname), MAX(pl.player), 'Unknown') AS label, COUNT(DISTINCT pt.event_id)::int AS value
      FROM public."PlayerTournament" pt
      LEFT JOIN public."Player" pl ON pl.id = pt.player_id
      WHERE ${where.join(' AND ')}
      GROUP BY pt.player_id
      ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, null);
    payload = makePayload(
      'most_entries',
      rows.length ? `Most ${sc ? sc + ' ' : ''}tournament entries: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
    payload.recordUrl = '/records/entries';
    payload.recordLabel = 'Open Entries records';
  }

  // 20) STRAIGHT-SET WINS (official /records/sets/straights)
  else if (metric === 'sets_straights') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'", "m.score NOT LIKE '%RET%'", 'm.best_of IN (3, 5)');
    const raw = await runReadOnly(`
      WITH clean AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, m.best_of,
               string_to_array(trim(m.score), ' ') AS toks
        FROM public."Match" m WHERE ${where.join(' AND ')}
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM clean
      WHERE (best_of = 3 AND array_length(toks, 1) = 2)
         OR (best_of = 5 AND array_length(toks, 1) = 3)
      GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'sets_straights',
      rows.length ? `Most ${sc ? sc + ' ' : ''}straight-set wins: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
    payload.recordUrl = '/records/sets';
    payload.recordLabel = 'Open Sets records';
  }

  // 21) DECIDING SET WINS (official /records/sets/deciders)
  else if (metric === 'deciding_set') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'", "m.score NOT LIKE '%RET%'", 'm.best_of IN (3, 5)');
    const raw = await runReadOnly(`
      WITH clean AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, m.best_of,
               string_to_array(trim(m.score), ' ') AS toks
        FROM public."Match" m WHERE ${where.join(' AND ')}
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM clean
      WHERE array_length(toks, 1) = best_of
      GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'deciding_set_wins',
      rows.length ? `Most ${sc ? sc + ' ' : ''}deciding-set wins: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
    payload.recordUrl = '/records/sets';
    payload.recordLabel = 'Open Sets records';
  }

  // 22) H2H RECORDS (official /records/h2h/count — most meetings + W-L breakdown!)
  else if (metric === 'h2h_records') {
    const raw = await runReadOnly(`
      SELECT LEAST(m.winner_id, m.loser_id) AS id1,
             GREATEST(m.winner_id, m.loser_id) AS id2,
             LEAST(m.winner_name, m.loser_name) || ' vs ' || GREATEST(m.winner_name, m.loser_name) AS label,
             COUNT(*)::int AS value,
             COUNT(*) FILTER (WHERE m.winner_id = LEAST(m.winner_id, m.loser_id))::int AS w1,
             COUNT(*) FILTER (WHERE m.winner_id = GREATEST(m.winner_id, m.loser_id))::int AS w2
      FROM public."Match" m
      WHERE m.status = true
        AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
      GROUP BY LEAST(m.winner_id, m.loser_id), GREATEST(m.winner_id, m.loser_id),
               LEAST(m.winner_name, m.loser_name), GREATEST(m.winner_name, m.loser_name)
      ORDER BY value DESC, label ASC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => String(v), (r) => `${r.w1}–${r.w2}`);
    payload = makePayload(
      'h2h_records',
      rows.length ? `Most played rivalry in ATP Open Era: ${rows[0].label} (${rows[0].value} matches, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
    payload.recordUrl = '/records/h2h';
    payload.recordLabel = 'Open H2H records';
  }

  // 30) v9 NEW RESOLVERS: wins_vs_top_10, wins_vs_no1, consecutive_seasons_with_title, consecutive_weeks_no1, oldest_main_draw, timespan_titles
  else if (metric === 'wins_vs_top_10' || metric === 'wins_vs_no1') {
    const targetRank = metric === 'wins_vs_no1' ? 1 : 10;
    const raw = await runReadOnly(`
      SELECT MAX(m.winner_name) AS label, COUNT(*)::int AS value
      FROM public."Match" m
      WHERE m.status = true
        AND (m.tourney_level IS NULL OR m.tourney_level <> 'WGT')
        AND m.loser_rank IS NOT NULL AND m.loser_rank <= $1
      GROUP BY m.winner_id
      ORDER BY value DESC, label ASC LIMIT 10
    `, [targetRank]);
    const rows = withTieRanks(raw, (v) => String(v));
    payload = makePayload(
      metric,
      rows.length ? `Most wins vs ${targetRank === 1 ? 'World No. 1' : 'Top 10 opponents'}: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }
  else if (metric === 'consecutive_seasons_with_title') {
    const raw = await runReadOnly(`
      WITH yrs AS (
        SELECT DISTINCT m.winner_id AS pid, MAX(m.winner_name) AS pname, m.year
        FROM public."Match" m
        WHERE m.status = true AND m.team_event = false
          AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
          AND m.round = 'F' AND m.score NOT LIKE '%WEA%' AND m.score != 'To play'
          AND m.year IS NOT NULL
        GROUP BY m.winner_id, m.year
      ),
      grouped AS (
        SELECT pid, pname, year, year - ROW_NUMBER() OVER (PARTITION BY pid ORDER BY year) AS grp
        FROM yrs
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value,
             MIN(year)::text || '–' || MAX(year)::text AS extra
      FROM grouped
      GROUP BY pid, grp
      ORDER BY value DESC, label ASC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => `${v} seasons`, (r) => r.extra);
    payload = makePayload(
      'consecutive_seasons_with_title',
      rows.length ? `Longest streak of consecutive seasons with at least one title: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }
  else if (metric === 'consecutive_weeks_no1') {
    const raw = await runReadOnly(`
      WITH all_dates AS (
        SELECT id, date, ROW_NUMBER() OVER (ORDER BY date) AS seq
        FROM public."RankingDate"
      ),
      no1 AS (
        SELECT r."playerId" AS pid, d.date, d.seq,
               d.seq - ROW_NUMBER() OVER (PARTITION BY r."playerId" ORDER BY d.seq) AS grp
        FROM public."Ranking" r
        JOIN all_dates d ON d.id = r."rankingDateId"
        WHERE r.rank = 1
      )
      SELECT pl.atpname AS label, COUNT(*)::int AS value,
             MIN(n.date)::date::text || ' → ' || MAX(n.date)::date::text AS extra
      FROM no1 n
      JOIN public."Player" pl ON pl.id = n.pid
      GROUP BY n.pid, pl.atpname, n.grp
      ORDER BY value DESC, label ASC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => `${v} weeks`, (r) => r.extra);
    payload = makePayload(
      'consecutive_weeks_no1',
      rows.length ? `Most consecutive weeks at World No. 1: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }
  else if (metric === 'oldest_main_draw') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    const raw = await runReadOnly(`
      SELECT pl.atpname AS label,
             ((m.tourney_date::date - pl.birthdate::date) / 365)::text || 'y ' || ((m.tourney_date::date - pl.birthdate::date) % 365)::text || 'd' AS value,
             m.tourney_name || ' ' || m.year::text AS extra
      FROM public."Match" m
      JOIN public."Player" pl ON pl.id = m.winner_id
      WHERE ${where.join(' AND ')} AND pl.birthdate IS NOT NULL AND m.tourney_date IS NOT NULL
      ORDER BY (m.tourney_date::date - pl.birthdate::date) DESC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'oldest_main_draw',
      rows.length ? `Oldest ${sc ? sc + ' ' : ''}main-draw match winner: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }
  else if (metric === 'timespan_titles') {
    const raw = await runReadOnly(`
      WITH titles AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, m.tourney_date::date AS dt
        FROM public."Match" m
        WHERE m.status = true AND m.team_event = false
          AND (m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))
          AND m.round = 'F' AND m.score NOT LIKE '%WEA%' AND m.score != 'To play'
      )
      SELECT MAX(pname) AS label,
             ((MAX(dt) - MIN(dt)) / 365)::text || 'y ' || ((MAX(dt) - MIN(dt)) % 365)::text || 'd' AS value,
             MIN(dt)::text || ' → ' || MAX(dt)::text AS extra
      FROM titles
      GROUP BY pid
      HAVING COUNT(*) >= 2
      ORDER BY (MAX(dt) - MIN(dt)) DESC, label ASC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
    payload = makePayload(
      'timespan_titles',
      rows.length ? `Longest timespan between first and last career title: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 23) Official /records API proxy for least/*, roundsonentries, counterseasons, atage, ageofnth, neededto, firstn
  else if ([
    'least_bp_faced', 'least_breaks', 'least_games_lost', 'least_minutes', 'least_sets_lost',
    'rounds_on_entries', 'counter_seasons', 'at_age', 'age_of_nth', 'needed_to', 'first_n',
  ].includes(metric)) {
    const routeMap = {
      least_bp_faced: ['/api/records/least/breakpoints', '/records/least', 'Fewest break points faced winning a title'],
      least_breaks: ['/api/records/least/breaks', '/records/least', 'Fewest times broken winning a title'],
      least_games_lost: ['/api/records/least/gameslost', '/records/least', 'Fewest games lost winning a title'],
      least_minutes: ['/api/records/least/minutes', '/records/least', 'Fewest minutes played winning a title'],
      least_sets_lost: ['/api/records/least/sets', '/records/least', 'Fewest sets lost winning a title'],
      rounds_on_entries: ['/api/records/roundsonentries/titles', '/records/roundsonentries', 'Titles per tournament entries ratio'],
      counter_seasons: ['/api/records/counterseasons/titles', '/records/counterseasons', 'Seasons with title records'],
      at_age: ['/api/records/atage/titles', '/records/atage', 'Titles won at/before age'],
      age_of_nth: ['/api/records/ageofnth/titles', '/records/ageofnth', 'Age at Nth title'],
      needed_to: ['/api/records/neededto/titles', '/records/neededto', 'Fewest matches needed for Nth title'],
      first_n: ['/api/records/firstn/count', '/records/firstn', 'Best start in first N matches'],
    };
    const [apiPath, pageUrl, titleDesc] = routeMap[metric];
    const qs = new URLSearchParams();
    if (level && level !== 'all') qs.append('level', level);
    if (surface && surface !== 'all') qs.append('surface', surface);
    const numMatch = qLower.match(/\b(\d{1,3})\b/);
    if (metric === 'at_age') qs.set('age', numMatch ? numMatch[1] : '23');
    if (metric === 'age_of_nth') qs.set('n', numMatch ? numMatch[1] : '10');
    if (metric === 'needed_to') qs.set('maxTitles', numMatch ? numMatch[1] : '10');
    if (metric === 'first_n') qs.set('n', numMatch ? numMatch[1] : '50');
    try {
      const apiUrl = `http://127.0.0.1:3000${apiPath}${qs.toString() ? '?' + qs.toString() : ''}`;
      const apiRes = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
      if (apiRes.ok) {
        const apiJson = await apiRes.json();
        const list = apiJson.records || apiJson.FinalWins || apiJson.topEntries || apiJson.data || apiJson.rows || apiJson.players || (Array.isArray(apiJson) ? apiJson : []);
        const rows = (Array.isArray(list) ? list : []).slice(0, 10).map((it, i) => {
          const pName = typeof it.player === 'object' && it.player ? it.player.name : (it.name || it.player_name || it.player || it.winner?.name || 'Unknown');
          const rawVal = it.titles_at_age ?? it.age_at_title ?? it.tournaments_played ?? it.totalSeasons ?? it.totalMinutes ?? it.breaksSuffered ?? it.bpFaced ?? it.gamesLost ?? it.setsLost ?? (it.percentage != null ? `${it.percentage}%` : undefined) ?? it.value ?? it.count ?? it.titles ?? it.entries ?? (Array.isArray(it.matches) ? it.matches.length : undefined) ?? '—';
          const extra = it.tournament || it.tourney_name
            ? `${it.tournament || it.tourney_name}${it.year ? ' ' + it.year : ''}`
            : (it.entries != null && it.wins != null ? `${it.wins}/${it.entries}` : (it.tournaments_played != null && it.titles != null ? `${it.titles} titles` : undefined));
          return {
            rank: i + 1,
            label: String(pName || 'Unknown'),
            value: String(rawVal),
            ...(extra ? { extra } : {}),
          };
        });
        payload = makePayload(
          metric,
          rows.length
            ? `${titleDesc}: ${rows[0].label} (${rows[0].value}).`
            : `Browse the official ${titleDesc} table on ${pageUrl}.`,
          rows,
          cls
        );
        payload.recordUrl = pageUrl;
        payload.recordLabel = `Open ${titleDesc}`;
      }
    } catch (e) {
      console.error('[v6-records-api]', metric, e?.message || e);
    }
    if (!payload) {
      payload = makePayload(
        metric,
        `Explore the complete official table for "${titleDesc}" directly on ${pageUrl}.`,
        [],
        cls
      );
      payload.recordUrl = pageUrl;
      payload.recordLabel = `Open ${titleDesc}`;
    }
  }

  // 24) BREAK POINTS CONVERTED
  else if (metric === 'bp_converted') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    const raw = await runReadOnly(`
      WITH p_bpc AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname, GREATEST(0, COALESCE(m."l_bpFaced", 0) - COALESCE(m."l_bpSaved", 0)) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m."l_bpFaced" IS NOT NULL AND m."l_bpSaved" IS NOT NULL
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname, GREATEST(0, COALESCE(m."w_bpFaced", 0) - COALESCE(m."w_bpSaved", 0)) AS val
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m."w_bpFaced" IS NOT NULL AND m."w_bpSaved" IS NOT NULL
      )
      SELECT MAX(pname) AS label, SUM(val)::int AS value
      FROM p_bpc GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => Number(v).toLocaleString('en-US'));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_bp_converted',
      rows.length ? `Most ${sc ? sc + ' ' : ''}break points converted: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 25) FIRST SERVE % / FIRST SERVE WON % / SECOND SERVE WON %
  else if (metric === 'first_serve_pct' || metric === 'first_serve_won' || metric === 'second_serve_won') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push('m."w_svpt" IS NOT NULL', 'm."w_svpt" > 0', 'm."w_1stIn" IS NOT NULL');
    const expr = metric === 'first_serve_pct'
      ? '100.0 * SUM(s_in) / NULLIF(SUM(s_pt), 0)'
      : metric === 'first_serve_won'
        ? '100.0 * SUM(s_1w) / NULLIF(SUM(s_in), 0)'
        : '100.0 * SUM(s_2w) / NULLIF(SUM(s_pt - s_in), 0)';
    const labelTxt = metric === 'first_serve_pct'
      ? 'first-serve percentage'
      : metric === 'first_serve_won'
        ? 'first-serve points won %'
        : 'second-serve points won %';
    const raw = await runReadOnly(`
      WITH srv AS (
        SELECT m.winner_id AS pid, m.winner_name AS pname,
               COALESCE(m."w_svpt", 0) AS s_pt, COALESCE(m."w_1stIn", 0) AS s_in,
               COALESCE(m."w_1stWon", 0) AS s_1w, COALESCE(m."w_2ndWon", 0) AS s_2w
        FROM public."Match" m WHERE ${where.join(' AND ')}
        UNION ALL
        SELECT m.loser_id AS pid, m.loser_name AS pname,
               COALESCE(m."l_svpt", 0) AS s_pt, COALESCE(m."l_1stIn", 0) AS s_in,
               COALESCE(m."l_1stWon", 0) AS s_1w, COALESCE(m."l_2ndWon", 0) AS s_2w
        FROM public."Match" m WHERE ${where.join(' AND ')} AND m."l_svpt" IS NOT NULL AND m."l_svpt" > 0 AND m."l_1stIn" IS NOT NULL
      )
      SELECT MAX(pname) AS label, ROUND((${expr})::numeric, 2)::float AS value, COUNT(*)::int AS matches
      FROM srv
      GROUP BY pid
      HAVING COUNT(*) >= 50
      ORDER BY value DESC, matches DESC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => `${Number(v).toFixed(2)}%`, (r) => `${r.matches} matches`);
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      metric,
      rows.length ? `Highest ${sc ? sc + ' ' : ''}${labelTxt} (min 50 tracked matches): ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 26) SETS WON
  else if (metric === 'sets_won') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score IS NOT NULL", "m.score NOT IN ('W/O', 'DEF')", "m.score NOT LIKE '%WEA%'");
    const raw = await runReadOnly(`
      WITH sets AS (
        SELECT m.winner_id, m.winner_name, m.loser_id, m.loser_name,
               regexp_replace(s.tok, '\\([0-9]+\\)', '') AS tok
        FROM public."Match" m
        CROSS JOIN LATERAL unnest(string_to_array(trim(m.score), ' ')) AS s(tok)
        WHERE ${where.join(' AND ')} AND s.tok ~ '^[0-9]+-[0-9]+'
      ),
      wins AS (
        SELECT winner_id AS pid, winner_name AS pname FROM sets WHERE split_part(tok, '-', 1)::int > split_part(tok, '-', 2)::int
        UNION ALL
        SELECT loser_id AS pid, loser_name AS pname FROM sets WHERE split_part(tok, '-', 2)::int > split_part(tok, '-', 1)::int
      )
      SELECT MAX(pname) AS label, COUNT(*)::int AS value
      FROM wins GROUP BY pid ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const sc = scopeLabel(level, surface, year);
    payload = makePayload(
      'most_sets_won',
      rows.length ? `Most ${sc ? sc + ' ' : ''}sets won: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 27) RETIREMENTS
  else if (metric === 'retirements') {
    const params = [];
    const where = baseMatchWhere(level, surface, year, params);
    where.push("m.score LIKE '%RET%'");
    const colId = asksWon ? 'm.winner_id' : 'm.loser_id';
    const colName = asksWon ? 'm.winner_name' : 'm.loser_name';
    const raw = await runReadOnly(`
      SELECT MAX(${colName}) AS label, COUNT(*)::int AS value
      FROM public."Match" m WHERE ${where.join(' AND ')}
      GROUP BY ${colId} ORDER BY value DESC, label ASC LIMIT 10
    `, params);
    const rows = withTieRanks(raw, (v) => String(v));
    const desc = asksWon ? 'wins by retirement' : 'retirements';
    payload = makePayload(
      asksWon ? 'wins_by_retirement' : 'most_retirements',
      rows.length ? `Most ${desc}: ${rows[0].label} (${rows[0].value}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 28) MATCH DURATION (longest / shortest completed match in minutes)
  else if (metric === 'duration') {
    const isShortest = /\b(shortest|quickest|fastest|cort\w*|brevec|breve|rapid\w*)\b/i.test(qLower);
    const dir = isShortest ? 'ASC' : 'DESC';
    const raw = await runReadOnly(`
      SELECT m.winner_name || ' def. ' || m.loser_name AS label,
             m.minutes::int AS value,
             m.tourney_name || ' ' || m.year::text || ' (' || m.round || ')' AS extra
      FROM public."Match" m
      WHERE m.status = true
        AND m.minutes IS NOT NULL AND m.minutes >= ${isShortest ? 20 : 120} AND m.minutes <= 700
        AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%RET%' AND m.score NOT LIKE '%WEA%'
      ORDER BY m.minutes ${dir}, m.tourney_date DESC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => `${Math.floor(v / 60)}h ${v % 60}m (${v}m)`, (r) => r.extra);
    payload = makePayload(
      isShortest ? 'shortest_match' : 'longest_match',
      rows.length ? `${isShortest ? 'Shortest' : 'Longest'} ATP match: ${rows[0].label} — ${rows[0].value} (${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  // 29) UPSETS (biggest ranking gap win)
  else if (metric === 'upsets') {
    const raw = await runReadOnly(`
      SELECT m.winner_name || ' (#' || m.winner_rank || ') def. ' || m.loser_name || ' (#' || m.loser_rank || ')' AS label,
             (m.winner_rank - m.loser_rank)::int AS value,
             m.tourney_name || ' ' || m.year::text AS extra
      FROM public."Match" m
      WHERE m.status = true
        AND m.winner_rank IS NOT NULL AND m.loser_rank IS NOT NULL
        AND m.loser_rank <= 10 AND m.winner_rank > m.loser_rank
        AND m.score IS NOT NULL AND m.score NOT IN ('W/O', 'DEF') AND m.score NOT LIKE '%WEA%'
      ORDER BY (m.winner_rank - m.loser_rank) DESC LIMIT 10
    `);
    const rows = withTieRanks(raw, (v) => `+${v} rank gap`, (r) => r.extra);
    payload = makePayload(
      'biggest_upsets',
      rows.length ? `Biggest upsets vs Top 10: ${rows[0].label} (${rows[0].value}, ${rows[0].extra}).` : 'No matching records found.',
      rows,
      cls
    );
  }

  if (payload) {
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
    return payload;
  }
  return makeUnsupported(cls, 'That specific combination of record and filter is not yet implemented in this local assistant.');
}

module.exports = { executeV2Query, makeUnsupported };
