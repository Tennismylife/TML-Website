/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * End-to-end LIVE test suite:
 *   1. Starts local Next.js dev server (unless TEST_BASE_URL is already set).
 *   2. Tests real HTTP pages, redirects, cookies, sitemaps, /api/search, /api/wta/dossier.
 *   3. Tests LIVE /api/records/chat (ATP & WTA) using the real Gemini API + PostgreSQL.
 *   4. Stops the spawned server cleanly on exit.
 */

const { spawn } = require('child_process');
const path = require('path');

const PORT = 3011;
const EXTERNAL_URL = process.env.TEST_BASE_URL || '';
const BASE = EXTERNAL_URL || `http://127.0.0.1:${PORT}`;

let passed = 0;
let failed = 0;
const failures = [];

function record(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    const line = `FAIL  ${name}${detail ? ` — ${detail}` : ''}`;
    failures.push(line);
    console.log(line);
  }
}

async function fetchWithTimeout(url, opts = {}, ms = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function waitForServer(url, timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetchWithTimeout(`${url}/sitemap.xml`, { redirect: 'manual' }, 5000);
      if (res.status > 0) return true;
    } catch {
      // keep polling
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  return false;
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function testPage(name, urlPath, expectedStatus, opts = {}) {
  try {
    const res = await fetchWithTimeout(`${BASE}${urlPath}`, { redirect: 'manual', ...opts }, 30000);
    const ok = Array.isArray(expectedStatus)
      ? expectedStatus.includes(res.status)
      : res.status === expectedStatus;
    record(name, ok, `HTTP ${res.status}${res.headers.get('location') ? ` -> ${res.headers.get('location')}` : ''}`);
    return res;
  } catch (e) {
    record(name, false, e.message);
    return null;
  }
}

async function testSearch(name, query, tour, predicate) {
  try {
    const url = `${BASE}/api/search?q=${encodeURIComponent(query)}&tour=${tour}`;
    const res = await fetchWithTimeout(url, {}, 20000);
    const data = await res.json();
    const ok = res.status === 200 && predicate(data);
    record(name, ok, res.status !== 200 ? `HTTP ${res.status}` : ok ? 'ok' : JSON.stringify(data).slice(0, 180));
  } catch (e) {
    record(name, false, e.message);
  }
}

async function testChat(name, tour, question, validator) {
  const t0 = Date.now();
  try {
    const res = await fetchWithTimeout(
      `${BASE}/api/records/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, tour }),
      },
      45000
    );
    const ms = Date.now() - t0;
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      record(name, false, `HTTP ${res.status} non-JSON (${ms}ms): ${text.slice(0, 160)}`);
      return;
    }
    const mode = data.mode || 'unknown';
    const answer = String(data.answer || '');
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const check = res.status === 200 ? validator({ data, answer, rows, mode }) : { ok: false, reason: `HTTP ${res.status}` };
    const isOk = typeof check === 'boolean' ? check : check.ok;
    const reason = typeof check === 'object' && check.reason ? check.reason : '';
    const summary = `[${tour}/${mode}/${ms}ms/rows=${rows.length}] ${answer.replace(/\s+/g, ' ').slice(0, 100)}`;
    record(name, isOk, isOk ? summary : `${reason} | ${summary}`);
  } catch (e) {
    record(name, false, `${e.message} (${Date.now() - t0}ms)`);
  }
}

function hasAnswerAndRows(minRows = 1) {
  return ({ answer, rows }) => ({
    ok: answer.length > 10 && rows.length >= minRows && !/not directly supported/i.test(answer),
    reason: /not directly supported/i.test(answer) ? 'unsupported' : rows.length < minRows ? `expected >=${minRows} rows` : 'empty answer',
  });
}

function matchesRegex(re, label, minRows = 1) {
  return ({ answer, rows }) => {
    const combined = answer + ' ' + JSON.stringify(rows);
    const ok = answer.length > 5 && rows.length >= minRows && re.test(combined) && !/not directly supported/i.test(answer);
    return { ok, reason: ok ? '' : `missing ${label}` };
  };
}

async function main() {
  let serverProc = null;

  if (!EXTERNAL_URL) {
    console.log(`Starting local Next.js dev server on ${BASE} ...`);
    const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
    serverProc = spawn(process.execPath, [nextBin, 'dev', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProc.stderr.on('data', () => {});
    serverProc.stdout.on('data', () => {});

    const ready = await waitForServer(BASE, 90000);
    if (!ready) {
      killProcessTree(serverProc);
      console.error('FATAL: Next.js dev server did not become ready within 90s.');
      process.exit(1);
    }
    console.log('Server is ready.\n');
  } else {
    console.log(`Testing external URL: ${BASE}\n`);
  }

  try {
    console.log('--- 1. Pages, Redirects & Sitemaps ---');
    await testPage('GET / (ATP home)', '/', 200);
    await testPage('GET /wta (WTA home)', '/wta', 200);
    await testPage('GET /ranking', '/ranking', 200);
    await testPage('GET /wta/ranking', '/wta/ranking', 200);
    await testPage('GET /records', '/records', 200);
    await testPage('GET /wta/records', '/wta/records', 200);
    await testPage('GET /tennis-match-database (ATP)', '/tennis-match-database', 200);
    await testPage('GET /tennis-match-database (WTA cookie)', '/tennis-match-database', 200, { headers: { Cookie: 'tml-tour=WTA' } });
    await testPage('GET /wta/tennis-match-database redirect', '/wta/tennis-match-database', [301, 302, 307, 308]);
    await testPage('GET /wta/dossier', '/wta/dossier', 200);
    await testPage('GET /sitemap.xml', '/sitemap.xml', 200);
    await testPage('GET /api/wta/dossier', '/api/wta/dossier', 200);

    console.log('\n--- 2. Global Search API ---');
    await testSearch('Search ATP Djokovic', 'Djokovic', 'ATP', d => JSON.stringify(d).toLowerCase().includes('djokovic'));
    await testSearch('Search WTA Mirra Andreeva', 'Andreeva', 'WTA', d => JSON.stringify(d).toLowerCase().includes('mirra'));
    await testSearch('Search WTA Mima Jausovec', 'Jausovec', 'WTA', d => JSON.stringify(d).toLowerCase().includes('jausovec'));
    await testSearch('Search ATP H2H Nadal vs Federer', 'Nadal vs Federer', 'ATP', d => JSON.stringify(d).toLowerCase().includes('h2h') || (d.h2h && d.h2h.length > 0) || JSON.stringify(d).toLowerCase().includes('federer'));
    await testSearch('Search ATP Wimbledon', 'Wimbledon', 'ATP', d => JSON.stringify(d).toLowerCase().includes('wimbledon'));
    await testSearch('Search WTA Roland Garros', 'Roland Garros', 'WTA', d => JSON.stringify(d).toLowerCase().includes('roland'));

    console.log('\n--- 3. Live Gemini RAG Chat (ATP & WTA) ---');
    await testChat(
      'WTA Mirra Andreeva 2025 wins',
      'WTA',
      'Quante partite ha vinto Mirra Andreeva nel 2025?',
      matchesRegex(/40|mirra/i, 'Mirra Andreeva 2025 stats')
    );
    await testChat(
      'WTA Steffi Graf wins before age 17',
      'WTA',
      'Quante partite ha vinto Steffi Graf prima dei 17 anni?',
      matchesRegex(/graf/i, 'Steffi Graf')
    );
    await testChat(
      'WTA Steffi Graf wins after age 17',
      'WTA',
      'Quante partite ha vinto Steffi Graf dopo i 17 anni?',
      matchesRegex(/graf/i, 'Steffi Graf')
    );
    await testChat(
      'ATP Most Grand Slam titles',
      'ATP',
      'Most Grand Slam titles in the Open Era',
      matchesRegex(/djokovic/i, 'Djokovic')
    );
    await testChat(
      'WTA Most Grand Slam titles',
      'WTA',
      'Most Grand Slam titles in the Open Era',
      matchesRegex(/serena/i, 'Serena Williams')
    );
    await testChat(
      'ATP Longest gap ATP Finals',
      'ATP',
      'longest gap tra 2 partite alle ATP Finals',
      matchesRegex(/gasquet|2184/i, 'Gasquet / 2184')
    );
    await testChat(
      'ATP Min games lost to win Finals',
      'ATP',
      'min cumulative games lost to win ATP Finals',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Fewest games lost in Finals RR wins',
      'ATP',
      'Fewest games lost in 3 round-robin wins at the ATP Finals',
      matchesRegex(/djokovic|9/i, 'Djokovic / 9')
    );
    await testChat(
      'ATP Deciding-set tiebreak win rate',
      'ATP',
      'Highest career win rate in deciding-set tiebreaks (min 16 played)',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Most distinct nations beaten',
      'ATP',
      'Most different nations beaten in career',
      matchesRegex(/djokovic|61|5[5-9]|6[0-5]/i, 'nations count')
    );
    await testChat(
      'ATP Most seasons with 20+ wins',
      'ATP',
      'Most seasons with at least 20 match wins',
      matchesRegex(/djokovic|connors|federer/i, 'top seasons')
    );
    await testChat(
      'ATP Consecutive finals lost streak',
      'ATP',
      'Maggior numero di sconfitte consecutive in finale',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Most consecutive losses as Top 10',
      'ATP',
      'Giocatore con maggior numero di sconfitte consecutive come Top 10',
      hasAnswerAndRows(1)
    );
    await testChat(
      'WTA Most consecutive losses as Top 10',
      'WTA',
      'Giocatrice con maggior numero di sconfitte consecutive come Top 10',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Slam wins at Alcaraz current age',
      'ATP',
      'Chi ha vinto più partite degli Slam all\'età attuale di Alcaraz?',
      matchesRegex(/alcaraz|borg|becker/i, 'Alcaraz/Borg/Becker')
    );
    await testChat(
      'ATP Slam title losing most sets',
      'ATP',
      'Chi ha vinto uno Slam perdendo più set lungo il cammino per il titolo?',
      hasAnswerAndRows(1)
    );
    await testChat(
      'WTA Slam title losing most sets',
      'WTA',
      'Chi ha vinto uno Slam perdendo più set lungo il cammino per il titolo?',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Consecutive wins vs higher-ranked (router fix)',
      'ATP',
      'Maggior numero di vittorie consecutive contro avversari meglio classificati',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP 5-set comeback wins from 0-2 down',
      'ATP',
      'Giocatore con il maggior numero di vittorie al quinto set dopo essere stato sotto di due set',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Grand Slam tiebreak win % (min 50)',
      'ATP',
      'Giocatore con la maggiore percentuale di tie-break vinti nei tornei del Grande Slam (minimo 50)',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Most Top 10 wins outside Top 10 in single tournament',
      'ATP',
      'Most Top 10 wins in a single tournament by a player ranked outside the Top 10',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Oldest player to beat 3 Top 10 same tournament',
      'ATP',
      'Oldest player to beat at least 3 Top 10 opponents in the same tournament',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Most Slam titles beating 3+ Top 10',
      'ATP',
      'Most Grand Slam titles won beating 3 or more Top 10 opponents',
      matchesRegex(/djokovic|federer|nadal/i, 'Big 3')
    );
    await testChat(
      'ATP Tallest Grand Slam champion',
      'ATP',
      'Tallest player to win a Grand Slam in the Open Era',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP Most different tournaments won',
      'ATP',
      'Most different tournaments won in career',
      matchesRegex(/connors|57/i, 'Connors / 57')
    );
    await testChat(
      'WTA Martina Navratilova Slam finals W-L',
      'WTA',
      'Qual è il bilancio di Martina Navratilova nelle finali Slam?',
      matchesRegex(/navratilova|18/i, 'Navratilova 18')
    );
    await testChat(
      'ATP Direct H2H Djokovic vs Nadal',
      'ATP',
      'Quante vittorie ha ottenuto Djokovic contro Nadal?',
      matchesRegex(/31|djokovic/i, 'Djokovic vs Nadal')
    );
    await testChat(
      'ATP Oldest player to beat World No. 1',
      'ATP',
      'Oldest player to beat a World No. 1',
      hasAnswerAndRows(1)
    );
    await testChat(
      'WTA Most titles without losing a final in a year',
      'WTA',
      'Most titles in a single year without losing a final',
      hasAnswerAndRows(1)
    );
    await testChat(
      'ATP 3-0 straight sets in Finals RR',
      'ATP',
      'Most times going 3-0 without dropping a set in Finals round robin',
      matchesRegex(/lendl|djokovic/i, 'Lendl/Djokovic')
    );

    console.log(`\n=== SUMMARY: ${passed}/${passed + failed} passed, ${failed} failed ===`);
    if (failures.length > 0) {
      console.log('\nFailures:');
      for (const f of failures) console.log('  ' + f);
    }
  } finally {
    killProcessTree(serverProc);
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
