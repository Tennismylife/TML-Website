// Automated RAG SQL regression evaluator (zero Gemini API calls by default).
// Verifies every golden example in app/api/records/chat/examples.json executes cleanly
// in PostgreSQL (READ ONLY) against BOTH public (ATP) and wta (WTA) schemas.
// Pass --live to also test live /api/records/chat responses (uses Gemini quota).

const fs = require('fs');
const path = require('path');
const { PrismaClient } = require(path.join(process.cwd(), 'node_modules', '@prisma', 'client'));

const examplesPath = path.join(process.cwd(), 'app', 'api', 'records', 'chat', 'examples.json');
const examples = JSON.parse(fs.readFileSync(examplesPath, 'utf8'));
const liveMode = process.argv.includes('--live');

async function evalSql() {
  const prisma = new PrismaClient();
  let passed = 0;
  let failed = 0;

  for (const schema of ['public', 'wta']) {
    console.log(`\n=== SQL Golden Eval: ${schema} ===`);
    for (const ex of examples) {
      const sql = ex.sql.replaceAll('{SCHEMA}', schema);
      try {
        const rows = await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
          await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '8000'");
          return tx.$queryRawUnsafe(sql);
        }, { timeout: 10000 });
        const top = rows[0] ? `${rows[0].label} => ${rows[0].value}${rows[0].extra ? ' (' + rows[0].extra + ')' : ''}` : '(0 rows)';
        console.log(`PASS  [${ex.id}] ${rows.length} rows | #1: ${top}`);
        passed++;
      } catch (err) {
        console.log(`FAIL  [${ex.id}] ${err.message}`);
        failed++;
      }
    }
  }

  await prisma.$disconnect();
  console.log(`\n=== SQL SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

async function evalLive() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cases = [
    { tour: 'ATP', q: 'longest gap tra 2 partite alle ATP Finals', expect: '2184' },
    { tour: 'WTA', q: 'Giocatore con Maggior numero di sconfitte consecutive come Top 10', expect: '7' },
    { tour: 'ATP', q: 'min cumulative games lost to win ATP Finals', expect: '23' },
    { tour: 'WTA', q: 'min cumulative games lost to win WTA Finals', expect: '14' },
    { tour: 'WTA', q: 'Qual è il bilancio di Martina Navratilova nelle finali Slam?', expect: '18-14' },
  ];
  let passed = 0;
  let failed = 0;
  for (const c of cases) {
    const r = await fetch('http://localhost:3000/api/records/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: `tml-tour=${c.tour}` },
      body: JSON.stringify({ question: c.q }),
    });
    const d = await r.json();
    const ok = String(d.answer || '').includes(c.expect) || (d.rows || []).some((row) => String(row.value).includes(c.expect));
    console.log(`${ok ? 'PASS' : 'FAIL'}  [${c.tour}] ${c.q} -> ${d.answer}`);
    if (ok) passed++;
    else failed++;
    await sleep(5000);
  }
  console.log(`\n=== LIVE SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

(liveMode ? evalLive : evalSql)().catch((err) => {
  console.error(err);
  process.exit(1);
});
