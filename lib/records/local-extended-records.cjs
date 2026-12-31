'use strict';

// 100% local deterministic PostgreSQL resolvers (READ ONLY, zero external LLM / Gemini calls).
// Used as companion for TennisMyLife Records AI v0.28 when a question is outside the ONNX v0.12 schema/metrics.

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

function matchExtendedQuestion(rawQuestion) {
  const q = String(rawQuestion || '').trim().toLowerCase();
  if (!q) return null;

  // 1) Wins vs World No. 1 (or Top X) without ever entering Top Y
  const vsNever = q.match(/(?:wins?|victories|beat|vittorie).*(?:world\s*no\.?\s*1|n\.\s*1|#1|number\s*(?:1|one)|numer[oi]\s*1|top\s*(\d+)).*(?:without\s+ever|never\s+(?:entered|reached|reaching|been)|senza\s+(?:essere\s+)?mai|mai\s+entrat).*top\s*(\d+)/i);
  if (vsNever) {
    const oppTop = vsNever[1] ? Math.max(1, Math.min(200, Number(vsNever[1]))) : 1;
    const selfExclude = Math.max(1, Math.min(200, Number(vsNever[2])));
    return { kind: 'wins_vs_never_top', oppTop, selfExclude };
  }

  // 2) Consecutive wins in deciding-set tiebreaks
  if (/(?:consecutive|consecutiv\w*|streak|striscia|row).*(?:deciding[- ]set|final[- ]set|decisiv\w*).*(?:tie[- ]?break)/i.test(q) ||
      /(?:consecutive|consecutiv\w*|streak|striscia|row).*(?:tie[- ]?break).*(?:deciding[- ]set|final[- ]set|decisiv\w*)/i.test(q) ||
      /(?:deciding[- ]set|final[- ]set|decisiv\w*).*(?:tie[- ]?break).*(?:consecutive|consecutiv\w*|streak|striscia|row)/i.test(q) ||
      /(?:tie[- ]?break).*(?:deciding[- ]set|final[- ]set|decisiv\w*).*(?:consecutive|consecutiv\w*|streak|striscia|row)/i.test(q)) {
    return { kind: 'consecutive_deciding_tb_wins' };
  }

  // 3) Longest time gap between two consecutive titles
  if (/(?:gap|interval|time|tempo|span|wait|waited|intervallo).*(?:between|tra).*(?:two\s+|due\s+)?(?:consecutive|consecutiv\w*|back[- ]to[- ]back).*(?:titles?|titol\w*)/i.test(q) ||
      /(?:gap|interval|time|tempo|span|wait|waited|intervallo).*(?:between|tra).*(?:two\s+|due\s+)?(?:titles?|titol\w*).*(?:consecutive|consecutiv\w*|back[- ]to[- ]back)/i.test(q)) {
    return { kind: 'longest_gap_consecutive_titles' };
  }

  // 4) Most tournaments/titles won without being broken / dropping serve
  if (/(?:tournaments?|titles?|torne\w*|titol\w*).*(?:without|senza).*(?:(?:being\s+)?broken|dropping\s+(?:a\s+)?(?:single\s+)?(?:serve|service\s+game)|losing\s+(?:a\s+)?(?:single\s+)?(?:serve|service\s+game)|conceding\s+(?:a\s+)?break|subir\w*.*break|conceder\w*.*break|perder\w*\s+il\s+servizio)/i.test(q) ||
      /(?:tournaments?|titles?|torne\w*|titol\w*).*(?:won|vint\w*).*(?:holding\s+every\s+service\s+game)/i.test(q) ||
      /(?:won|vint\w*).*(?:tournaments?|titles?|torne\w*|titol\w*).*(?:without|senza).*(?:(?:being\s+)?broken|dropping\s+(?:a\s+)?(?:single\s+)?(?:serve|service\s+game)|losing\s+(?:a\s+)?(?:single\s+)?(?:serve|service\s+game)|conceding\s+(?:a\s+)?break|subir\w*.*break|conceder\w*.*break|perder\w*\s+il\s+servizio)/i.test(q)) {
    return { kind: 'titles_without_being_broken' };
  }

  // 5) Weeks at World No. 1 in his teens / 20s / 30s / 40s
  const wkDecade = q.match(/(?:weeks?|settimane).*(?:no\.?\s*1|n\.\s*1|number\s*(?:1|one)|numer[oi]\s*1|#1).*(?:in\s+(?:his|her|their|the)\s+|during\s+(?:his|her|their)\s+|nei\s+(?:suoi\s+)?)?(teens?|20s|30s|40s|20\s*anni|30\s*anni|40\s*anni)/i);
  if (wkDecade) {
    const tok = wkDecade[1].toLowerCase().replace(/\s+/g, '');
    const [minAge, maxAge, label] =
      tok.startsWith('teen') ? [13, 20, 'teens'] :
      tok.startsWith('20') ? [20, 30, '20s'] :
      tok.startsWith('30') ? [30, 40, '30s'] :
      [40, 55, '40s'];
    return { kind: 'weeks_no1_decade', minAge, maxAge, label };
  }

  // 6) Oldest player in Top N rankings (including World No. 1)
  if (/(?:oldest|vecchi\w*|anzian\w*).*(?:world\s*no\.?\s*1|number\s*(?:1|one)|#1).*(?:rank\w*|classific\w*)/i.test(q)) {
    return { kind: 'oldest_in_top_n', topN: 1 };
  }
  const oldTop = q.match(/(?:oldest|vecchi\w*|anzian\w*).*top\s*(\d+)/i) ||
                 q.match(/top\s*(\d+).*(?:oldest|vecchi\w*|anzian\w*)/i);
  if (oldTop && !/\b(beat|defeat\w*|battut\w*|win|won|title|slam|match)\b/i.test(q)) {
    const topN = Math.max(1, Math.min(500, Number(oldTop[1])));
    return { kind: 'oldest_in_top_n', topN };
  }

  // 7) Most rounds reached (finals / semifinals / quarterfinals / R16 / R32) — optional level & surface.
  //    Also fixes typo variants like "quartefinals" / "quaterfinals" and prevents ONNX from confusing SF/QF with F.
  const isRoundStreak = /\b(consecutive|consecutiv\w*|streak|striscia|row|lost|lose|pers\w*|won|win|vint\w*|winning|losing|percentage|pct|%)\b/i.test(q);
  const isH2h = /\b(vs\.?|versus|h2h|head[- ]to[- ]head|contro)\b/i.test(q);
  if (!isRoundStreak && !isH2h) {
    let round = null;
    let roundLabel = null;
    if (/\b(?:semi[- ]?finals?|semifinal[ei]|sf)\b/i.test(q)) { round = 'SF'; roundLabel = 'semifinals'; }
    else if (/\b(?:quart?e?r?[- ]?finals?|quater[- ]?finals?|quarti(?:\s+di\s+finale)?|qf)\b/i.test(q)) { round = 'QF'; roundLabel = 'quarterfinals'; }
    else if (/\b(?:finals?|final[ei])\b/i.test(q)) { round = 'F'; roundLabel = 'finals'; }
    else if (/\b(?:round\s+of\s+16|r16|4th\s+round|fourth\s+round|ottavi)\b/i.test(q)) { round = 'R16'; roundLabel = 'round of 16'; }

    if (round && (/\b(most|record|leader|who|chi|maggior|reached|raggiunt\w*|appearances?|presenz\w*|all[- ]time)\b/i.test(q) || /(?:^|\s)pi[ùu](?:\s|$)/i.test(q))) {
      let level = null;
      let levelLabel = null;
      if (/\b(?:grand\s*slams?|slams?|majors?)\b/i.test(q)) { level = 'G'; levelLabel = 'Grand Slam'; }
      else if (/\b(?:masters\s*1000|masters)\b/i.test(q)) { level = 'M'; levelLabel = 'Masters 1000'; }
      else if (/\b(?:atp\s*finals|tour\s*finals|year[- ]end\s*finals)\b/i.test(q)) { level = 'F'; levelLabel = 'ATP Finals'; }
      else if (/\b(?:atp\s*500)\b/i.test(q)) { level = '500'; levelLabel = 'ATP 500'; }
      else if (/\b(?:atp\s*250)\b/i.test(q)) { level = '250'; levelLabel = 'ATP 250'; }

      let surface = null;
      if (/\b(?:clay|terra)\b/i.test(q)) surface = 'Clay';
      else if (/\b(?:grass|erba)\b/i.test(q)) surface = 'Grass';
      else if (/\b(?:hard|cemento)\b/i.test(q)) surface = 'Hard';
      else if (/\b(?:carpet|sintetico)\b/i.test(q)) surface = 'Carpet';

      return { kind: 'rounds_reached', round, roundLabel, level, levelLabel, surface };
    }
  }

  return null;
}

async function resolveLocalExtended(rawQuestion) {
  const spec = matchExtendedQuestion(rawQuestion);
  if (!spec) return null;

  const cacheKey = JSON.stringify(spec);
  const hit = cache.get(cacheKey);
  if (hit && Date.now() < hit.expiresAt) return hit.payload;

  const source = 'ATP Open Era • PostgreSQL read-only (local engine, no external LLM) • Davis Cup excluded.';
  let payload = null;

  if (spec.kind === 'wins_vs_never_top') {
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
    `, [spec.oppTop, spec.selfExclude]);
    const rows = withTieRanks(raw, (v) => String(v), (r) => r.best_rank ? `career high #${r.best_rank}` : undefined);
    const targetDesc = spec.oppTop === 1 ? 'World No. 1' : `Top ${spec.oppTop}`;
    const topVal = rows[0]?.value;
    const leaders = rows.filter(r => r.value === topVal).map(r => r.label).join(', ');
    payload = {
      tour: 'ATP', mode: 'local', metric: 'wins_vs_never_top', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: Most wins vs ${targetDesc} without ever entering the Top ${spec.selfExclude}: ${leaders} (${topVal}). ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'consecutive_deciding_tb_wins') {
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
    payload = {
      tour: 'ATP', mode: 'local', metric: 'consecutive_deciding_tb_wins', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: ${rows[0].label}: ${rows[0].value} consecutive deciding-set tiebreak wins (${rows[0].extra}). ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'longest_gap_consecutive_titles') {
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
    payload = {
      tour: 'ATP', mode: 'local', metric: 'longest_gap_consecutive_titles', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: ${rows[0].label}: ${rows[0].value} (${rows[0].extra}). ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'titles_without_being_broken') {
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
    payload = {
      tour: 'ATP', mode: 'local', metric: 'titles_without_being_broken', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: ${rows[0].label}: ${rows[0].value} titles without dropping serve (${rows[0].extra}). Matches with tracked break-point stats only. ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'weeks_no1_decade') {
    const raw = await runReadOnly(`
      SELECT pl.atpname AS label, COUNT(*)::int AS value
      FROM public."Ranking" r
      JOIN public."RankingDate" rd ON rd.id = r."rankingDateId"
      JOIN public."Player" pl ON pl.id = r."playerId"
      WHERE r.rank = 1
        AND pl.birthdate IS NOT NULL
        AND EXTRACT(EPOCH FROM (rd.date - pl.birthdate)) / (365.25 * 86400) >= $1
        AND EXTRACT(EPOCH FROM (rd.date - pl.birthdate)) / (365.25 * 86400) < $2
      GROUP BY pl.id, pl.atpname
      ORDER BY value DESC, label ASC LIMIT 10
    `, [spec.minAge, spec.maxAge]);
    const rows = withTieRanks(raw, (v) => String(v));
    payload = {
      tour: 'ATP', mode: 'local', metric: 'weeks_no1_decade', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: Most weeks at World No. 1 in his ${spec.label}: ${rows[0].label}: ${rows[0].value} weeks. ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'oldest_in_top_n') {
    const raw = await runReadOnly(`
      WITH latest AS (
        SELECT r."playerId" AS pid, MAX(rd.date) AS last_date
        FROM public."Ranking" r
        JOIN public."RankingDate" rd ON rd.id = r."rankingDateId"
        WHERE r.rank <= $1
        GROUP BY r."playerId"
      )
      SELECT pl.atpname AS label,
             ((l.last_date::date - pl.birthdate::date) / 365)::text || 'y ' || ((l.last_date::date - pl.birthdate::date) % 365)::text || 'd' AS value,
             l.last_date::date::text AS extra
      FROM latest l
      JOIN public."Player" pl ON pl.id = l.pid
      WHERE pl.birthdate IS NOT NULL
      ORDER BY (l.last_date::date - pl.birthdate::date) DESC LIMIT 10
    `, [spec.topN]);
    const rows = withTieRanks(raw, (v) => String(v), (r) => r.extra);
    payload = {
      tour: 'ATP', mode: 'local', metric: 'oldest_in_top_n', source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: Oldest player in the Top ${spec.topN} rankings: ${rows[0].label}: ${rows[0].value} (last on ${rows[0].extra}). ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  } else if (spec.kind === 'rounds_reached') {
    const where = [
      'm.status = true',
      'm.team_event = false',
      "(m.tourney_level IS NULL OR m.tourney_level NOT IN ('D', 'WGT'))",
      'm.round = $1',
    ];
    const params = [spec.round];
    if (spec.level) {
      params.push(spec.level);
      where.push(`m.tourney_level = $${params.length}`);
    }
    if (spec.surface) {
      params.push(spec.surface);
      where.push(`m.surface = $${params.length}`);
    }
    const raw = await runReadOnly(`
      WITH apps AS (
        SELECT DISTINCT m.event_id, m.winner_id AS pid, m.winner_name AS pname
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
        UNION
        SELECT DISTINCT m.event_id, m.loser_id AS pid, m.loser_name AS pname
        FROM public."Match" m
        WHERE ${where.join(' AND ')}
      )
      SELECT MAX(pname) AS label, COUNT(DISTINCT event_id)::int AS value
      FROM apps
      GROUP BY pid
      ORDER BY value DESC, label ASC
      LIMIT 10
    `, params);
    const scopeParts = [spec.levelLabel, spec.roundLabel, spec.surface ? `on ${spec.surface}` : null].filter(Boolean);
    const scopeDesc = scopeParts.join(' ');
    const rows = withTieRanks(raw, (v) => String(v));
    const topVal = rows[0]?.value;
    const leaders = rows.filter(r => r.value === topVal).map(r => r.label).join(', ');
    const metricName = `most_${spec.round.toLowerCase()}`;
    payload = {
      tour: 'ATP', mode: 'local', metric: metricName, source: 'TennisMyLife Records AI',
      answer: rows.length
        ? `TennisMyLife Records AI: Most ${scopeDesc}: ${leaders} (${topVal}). ${source}`
        : `TennisMyLife Records AI: No matching records found. ${source}`,
      rows, recordUrl: '/records', recordLabel: 'Browse ATP records',
    };
  }

  if (payload) {
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
  }
  return payload;
}

module.exports = { matchExtendedQuestion, resolveLocalExtended };
