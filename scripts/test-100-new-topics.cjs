/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * 100 brand-new LIVE end-to-end HTTP + API + Gemini RAG tests
 * covering topics NOT tested in scripts/test-100.cjs or scripts/test-e2e-live.cjs.
 */

const { spawn } = require('child_process');
const path = require('path');

const PORT = 3015;
const BASE = process.env.TEST_BASE_URL || `http://127.0.0.1:${PORT}`;
const EXTERNAL = Boolean(process.env.TEST_BASE_URL);

let passed = 0;
let failed = 0;
const failures = [];

function rec(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`PASS [${passed + failed}] ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    const line = `FAIL [${passed + failed}] ${name}${detail ? ` — ${detail}` : ''}`;
    failures.push(line);
    console.log(line);
  }
}

async function fetchTO(url, opts = {}, ms = 45000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: c.signal });
  } finally {
    clearTimeout(t);
  }
}

async function waitReady(ms = 90000) {
  const s = Date.now();
  while (Date.now() - s < ms) {
    try {
      const r = await fetchTO(`${BASE}/sitemap.xml`, {}, 5000);
      if (r.status > 0) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 1500));
  }
  return false;
}

function killTree(p) {
  if (!p?.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      p.kill('SIGTERM');
    }
  } catch {}
}

async function testGet(name, urlPath, expected = [200], opts = {}, bodyCheck = null) {
  const t0 = Date.now();
  try {
    const r = await fetchTO(`${BASE}${urlPath}`, { redirect: 'manual', ...opts }, 45000);
    let ok = expected.includes(r.status);
    let extra = `HTTP ${r.status} (${Date.now() - t0}ms)`;
    if (ok && bodyCheck) {
      const txt = await r.text();
      const bc = bodyCheck(txt, r);
      if (!bc.ok) {
        ok = false;
        extra += ` | ${bc.reason}`;
      }
    }
    rec(name, ok, extra);
  } catch (e) {
    rec(name, false, e.message);
  }
}

async function testJson(name, urlPath, predicate, opts = {}) {
  const t0 = Date.now();
  try {
    const r = await fetchTO(`${BASE}${urlPath}`, opts, 30000);
    const txt = await r.text();
    let d;
    try {
      d = JSON.parse(txt);
    } catch {
      rec(name, false, `HTTP ${r.status} non-JSON (${Date.now() - t0}ms): ${txt.slice(0, 120)}`);
      return;
    }
    const ok = r.status === 200 && predicate(d);
    rec(name, ok, `HTTP ${r.status} (${Date.now() - t0}ms)${ok ? '' : ' | ' + JSON.stringify(d).slice(0, 150)}`);
  } catch (e) {
    rec(name, false, e.message);
  }
}

async function testChat(name, tour, question, validator) {
  const t0 = Date.now();
  try {
    const r = await fetchTO(`${BASE}/api/records/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, tour }),
    }, 45000);
    const ms = Date.now() - t0;
    const d = await r.json();
    const ans = String(d.answer || '');
    const rows = Array.isArray(d.rows) ? d.rows : [];
    const res = r.status === 200 ? validator({ d, ans, rows }) : { ok: false, reason: `HTTP ${r.status}` };
    const ok = typeof res === 'boolean' ? res : res.ok;
    const reason = typeof res === 'object' && res.reason ? res.reason : '';
    rec(
      name,
      ok,
      `[${tour}/${d.mode}/${d.metric}/${ms}ms/rows=${rows.length}]${reason ? ' ' + reason + ' |' : ''} ${ans.replace(/\s+/g, ' ').slice(0, 95)}`
    );
  } catch (e) {
    rec(name, false, e.message);
  }
}

async function main() {
  let srv = null;
  if (!EXTERNAL) {
    console.log(`Starting local Next.js dev server on ${BASE} ...`);
    const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
    srv = spawn(process.execPath, [nextBin, 'dev', '-p', String(PORT)], {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    srv.stderr.on('data', d => {
      const s = d.toString();
      if (s.includes('TypeError:') || s.includes('ReferenceError:')) process.stdout.write('  [ERR] ' + s.slice(0, 220));
    });
    if (!(await waitReady())) {
      killTree(srv);
      console.error('FATAL: Server failed to start');
      process.exit(1);
    }
    console.log('Server ready.\n');
  }

  try {
    // ── A. Player Profile Sub-pages (ATP & WTA) — 16 tests ──────────────────
    const playerPages = [
      ['Player ATP Sinner profile', '/players/jannik-sinner'],
      ['Player ATP Sinner ranking', '/players/jannik-sinner/ranking'],
      ['Player ATP Sinner seasons', '/players/jannik-sinner/seasons'],
      ['Player ATP Sinner surfaces', '/players/jannik-sinner/surfaces'],
      ['Player ATP Sinner matches', '/players/jannik-sinner/matches'],
      ['Player ATP Alcaraz profile', '/players/carlos-alcaraz'],
      ['Player ATP Federer profile', '/players/roger-federer'],
      ['Player ATP Nadal ranking', '/players/rafael-nadal/ranking'],
      ['Player WTA Swiatek profile', '/players/iga-swiatek'],
      ['Player WTA Swiatek ranking', '/players/iga-swiatek/ranking'],
      ['Player WTA Sabalenka profile', '/players/aryna-sabalenka'],
      ['Player WTA Gauff seasons', '/players/coco-gauff/seasons'],
      ['Player WTA Graf surfaces', '/players/steffi-graf/surfaces'],
      ['Player WTA Serena matches', '/players/serena-williams/matches'],
      ['Player WTA Mima Jausovec ranking (SLO flag)', '/players/mima-jausovec/ranking'],
      ['Player nonexistent returns 404', '/players/definitely-not-a-real-player-xyz-999'],
    ];
    for (const [name, p] of playerPages) {
      await testGet(name, p, name.includes('nonexistent') ? [404] : [200]);
    }

    // ── B. H2H Pages (ATP & WTA) — 10 tests ─────────────────────────────────
    const h2hPages = [
      ['H2H ATP Sinner vs Alcaraz', '/h2h/jannik-sinner-vs-carlos-alcaraz'],
      ['H2H ATP Djokovic vs Federer', '/h2h/novak-djokovic-vs-roger-federer'],
      ['H2H ATP Nadal vs Djokovic', '/h2h/rafael-nadal-vs-novak-djokovic'],
      ['H2H ATP Borg vs McEnroe', '/h2h/bjorn-borg-vs-john-mcenroe'],
      ['H2H ATP Sampras vs Agassi', '/h2h/pete-sampras-vs-andre-agassi'],
      ['H2H WTA Graf vs Seles', '/wta/h2h/steffi-graf-vs-monica-seles'],
      ['H2H WTA Serena vs Sharapova', '/wta/h2h/serena-williams-vs-maria-sharapova'],
      ['H2H WTA Swiatek vs Sabalenka', '/wta/h2h/iga-swiatek-vs-aryna-sabalenka'],
      ['H2H WTA Navratilova vs Evert', '/wta/h2h/martina-navratilova-vs-chris-evert'],
      ['H2H ATP root page', '/h2h'],
    ];
    for (const [name, p] of h2hPages) {
      await testGet(name, p, [200, 307, 308]);
    }

    // ── C. Tournament Pages (ATP & WTA) — 10 tests ──────────────────────────
    const tourneyPages = [
      ['Tourneys ATP list', '/tournaments'],
      ['Tourneys WTA list', '/wta/tournaments'],
      ['Tourney ATP Wimbledon', '/tournaments/wimbledon'],
      ['Tourney ATP Roland Garros', '/tournaments/roland-garros'],
      ['Tourney ATP Australian Open', '/tournaments/australian-open'],
      ['Tourney ATP US Open', '/tournaments/us-open'],
      ['Tourney ATP Rome', '/tournaments/rome'],
      ['Tourney ATP Indian Wells', '/tournaments/indian-wells'],
      ['Tourney WTA Wimbledon', '/wta/tournaments/wimbledon'],
      ['Tourney WTA Roland Garros', '/wta/tournaments/roland-garros'],
    ];
    for (const [name, p] of tourneyPages) {
      await testGet(name, p, [200, 307, 308, 404]);
    }

    // ── D. Records Sub-pages & Statistics Pages — 14 tests ──────────────────
    const recPages = [
      ['Records ATP wins', '/records/wins'],
      ['Records ATP titles', '/records/titles'],
      ['Records ATP played', '/records/played'],
      ['Records ATP percentage', '/records/percentage'],
      ['Records ATP entries', '/records/entries'],
      ['Records ATP streak', '/records/streak'],
      ['Records ATP ages', '/records/ages'],
      ['Records WTA wins', '/wta/records/wins'],
      ['Records WTA titles', '/wta/records/titles'],
      ['Records WTA percentage', '/wta/records/percentage'],
      ['Records WTA ages', '/wta/records/ages'],
      ['Statistics ATP page', '/statistics'],
      ['Statistics WTA page', '/wta/statistics'],
      ['Ranking tables ATP/WTA', '/wta/ranking'],
    ];
    for (const [name, p] of recPages) {
      await testGet(name, p, [200, 307, 308]);
    }

    // ── E. Global Search API Edge Cases & Diverse Queries — 16 tests ────────
    const searchCases = [
      ['Search empty q returns empty arrays', '/api/search?q=&tour=ATP', d => Array.isArray(d.players) && d.players.length === 0],
      ['Search 1-char q returns empty', '/api/search?q=a&tour=ATP', d => d.players.length === 0],
      ['Search ATP Alcaraz', '/api/search?q=Alcaraz&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.players).toLowerCase().includes('alcaraz')],
      ['Search ATP Sinner', '/api/search?q=Sinner&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.players).toLowerCase().includes('sinner')],
      ['Search ATP Borg', '/api/search?q=Borg&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.players).toLowerCase().includes('borg')],
      ['Search ATP Agassi', '/api/search?q=Agassi&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.players).toLowerCase().includes('agassi')],
      ['Search WTA Swiatek', '/api/search?q=Swiatek&tour=WTA', d => d.tour === 'WTA' && JSON.stringify(d.players).toLowerCase().includes('swiatek')],
      ['Search WTA Sabalenka', '/api/search?q=Sabalenka&tour=WTA', d => d.tour === 'WTA' && JSON.stringify(d.players).toLowerCase().includes('sabalenka')],
      ['Search WTA Gauff', '/api/search?q=Gauff&tour=WTA', d => d.tour === 'WTA' && JSON.stringify(d.players).toLowerCase().includes('gauff')],
      ['Search WTA Graf', '/api/search?q=Graf&tour=WTA', d => d.tour === 'WTA' && JSON.stringify(d.players).toLowerCase().includes('graf')],
      ['Search ATP H2H slash syntax', '/api/search?q=Sinner%20/%20Alcaraz&tour=ATP', d => d.tour === 'ATP' && Array.isArray(d.h2h) && d.h2h.length > 0],
      ['Search ATP H2H dash syntax', '/api/search?q=Borg%20-%20McEnroe&tour=ATP', d => d.tour === 'ATP' && Array.isArray(d.h2h) && d.h2h.length > 0],
      ['Search WTA H2H Graf vs Seles', '/api/search?q=Graf%20vs%20Seles&tour=WTA', d => d.tour === 'WTA' && Array.isArray(d.h2h) && d.h2h.length > 0],
      ['Search ATP tourney Rome', '/api/search?q=Rome&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.tournaments).toLowerCase().includes('rome')],
      ['Search ATP tourney Monte Carlo', '/api/search?q=Monte%20Carlo&tour=ATP', d => d.tour === 'ATP' && JSON.stringify(d.tournaments).toLowerCase().includes('monte')],
      ['Search ATP record keyword streak', '/api/search?q=streak&tour=ATP', d => d.tour === 'ATP' && Array.isArray(d.records)],
    ];
    for (const [name, u, pred] of searchCases) {
      await testJson(name, u, pred);
    }

    // ── F. Records & Statistics REST API Endpoints — 14 tests ───────────────
    const apiCases = [
      ['API records/wins ATP', '/api/records/wins', d => d !== null && typeof d === 'object'],
      ['API records/titles ATP', '/api/records/titles', d => d !== null && typeof d === 'object'],
      ['API records/played ATP', '/api/records/played', d => d !== null && typeof d === 'object'],
      ['API records/percentage ATP', '/api/records/percentage', d => d !== null && typeof d === 'object'],
      ['API records/entries ATP', '/api/records/entries', d => d !== null && typeof d === 'object'],
      ['API records/ages/oldestwinners', '/api/records/ages/oldestwinners', d => d !== null && typeof d === 'object'],
      ['API records/ages/youngestwinners', '/api/records/ages/youngestwinners', d => d !== null && typeof d === 'object'],
      ['API records/streak/wins', '/api/records/streak/wins', d => d !== null && typeof d === 'object'],
      ['API records/same/titles', '/api/records/same/titles', d => d !== null && typeof d === 'object'],
      ['API records/h2h/timespan', '/api/records/h2h/timespan', d => d !== null && typeof d === 'object'],
      ['API statistics/avgminutes', '/api/statistics/avgminutes', d => d !== null && typeof d === 'object'],
      ['API statistics/bpsaved', '/api/statistics/bpsaved', d => d !== null && typeof d === 'object'],
      ['API chat rejects empty question (400)', '/api/records/chat', () => false, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: '', tour: 'ATP' }) }],
      ['API sitemaps-wta file valid', '/sitemaps/sitemap-wta-records.xml', () => false],
    ];
    for (const [name, u, pred, opts] of apiCases) {
      if (name.includes('rejects empty')) {
        const r = await fetchTO(`${BASE}${u}`, opts, 15000);
        rec(name, r.status === 400, `HTTP ${r.status}`);
      } else if (name.includes('sitemaps-wta')) {
        await testGet(name, u, [200], {}, txt => ({ ok: txt.includes('<urlset') && txt.includes('</urlset>'), reason: 'invalid xml' }));
      } else {
        await testJson(name, u, pred);
      }
    }

    // ── G. 20 BRAND-NEW LIVE GEMINI RAG QUESTIONS (Diverse Topics!) ─────────
    const anyRealResult = ({ ans, rows }) => ({
      ok: ans.length > 10 && !/temporarily unavailable/i.test(ans) && (rows.length > 0 || !/not directly supported/i.test(ans)),
      reason: /temporarily unavailable/i.test(ans) ? 'AI unavailable' : rows.length === 0 ? '0 rows' : 'empty answer',
    });

    const chatCases = [
      ['RAG-NEW 01: ATP most aces career', 'ATP', 'Who has hit the most aces in ATP history?', anyRealResult],
      ['RAG-NEW 02: WTA most aces career', 'WTA', 'Who has hit the most aces in WTA history?', anyRealResult],
      ['RAG-NEW 03: ATP most double faults career', 'ATP', 'Who has committed the most double faults in ATP history?', anyRealResult],
      ['RAG-NEW 04: ATP shortest Grand Slam champion', 'ATP', 'Who is the shortest player to win a Grand Slam in the Open Era?', anyRealResult],
      ['RAG-NEW 05: WTA shortest Grand Slam champion', 'WTA', 'Who is the shortest player to win a Grand Slam in the Open Era?', anyRealResult],
      ['RAG-NEW 06: ATP most double bagels 6-0 6-0', 'ATP', 'How many double bagels (6-0 6-0) were won in the Open Era?', anyRealResult],
      ['RAG-NEW 07: ATP most Monte Carlo titles', 'ATP', 'Who won the most titles at Monte Carlo?', anyRealResult],
      ['RAG-NEW 08: ATP most Rome titles', 'ATP', 'Who won the most titles in Rome?', anyRealResult],
      ['RAG-NEW 09: WTA most Roland Garros titles', 'WTA', 'Who won the most Roland Garros titles in the Open Era?', anyRealResult],
      ['RAG-NEW 10: ATP most Olympic singles matches won', 'ATP', 'Most match wins at the Olympics in singles', anyRealResult],
      ['RAG-NEW 11: ATP oldest ATP Finals champion', 'ATP', 'Who is the oldest winner of the ATP Finals?', anyRealResult],
      ['RAG-NEW 12: WTA youngest Slam champion', 'WTA', 'Who is the youngest Grand Slam winner in the Open Era?', anyRealResult],
      ['RAG-NEW 13: ATP most wins by a left-hander', 'ATP', 'Which left-handed player has the most career wins?', anyRealResult],
      ['RAG-NEW 14: ATP longest single match', 'ATP', 'What is the longest ATP match by duration?', anyRealResult],
      ['RAG-NEW 15: ATP most titles before age 20', 'ATP', 'Most ATP titles won before turning 20 years old', anyRealResult],
      ['RAG-NEW 16: WTA most wins after age 35', 'WTA', 'Most WTA matches won after turning 35 years old', anyRealResult],
      ['RAG-NEW 17: ATP most wins against World No. 1', 'ATP', 'Who has the most wins against World No. 1 players?', anyRealResult],
      ['RAG-NEW 18: ATP most titles in a single year', 'ATP', 'Most ATP titles won in a single season', anyRealResult],
      ['RAG-NEW 19: WTA longest winning streak', 'WTA', 'What is the longest winning streak in WTA history?', anyRealResult],
      ['RAG-NEW 20: ATP most matches played in 2024', 'ATP', 'Who played the most ATP matches in 2024?', anyRealResult],
    ];

    console.log('\n--- Running 20 brand-new LIVE Gemini RAG tests ---');
    for (const [name, tour, q, val] of chatCases) {
      await testChat(name, tour, q, val);
      // Gentle pause to respect both app rate limit (25/min) and Gemini RPM
      await new Promise(r => setTimeout(r, 2800));
    }

    console.log(`\n=== SUMMARY: ${passed}/${passed + failed} passed, ${failed} failed ===`);
    if (failures.length > 0) {
      console.log('\nFailures:');
      for (const f of failures) console.log('  ' + f);
    }
    process.exitCode = failed > 0 ? 1 : 0;
  } finally {
    killTree(srv);
  }
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
