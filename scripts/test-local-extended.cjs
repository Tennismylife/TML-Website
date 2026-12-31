const { resolveLocalExtended } = require('../lib/records/local-extended-records.cjs');

const tests = [
  ['#5 EN', 'Who has the most career wins against World No. 1 players without ever entering the Top 10?'],
  ['#5 IT', 'Giocatore con più vittorie contro numeri 1 del mondo senza essere mai entrato nella Top 10'],
  ['#6 EN', 'Who has the most consecutive wins in deciding-set tiebreaks?'],
  ['#6 IT', 'Giocatore con più vittorie consecutive nei tie-break decisivi'],
  ['#7 EN', 'Who has the longest time gap between two consecutive ATP titles?'],
  ['#7 IT', 'Maggiore intervallo temporale tra due titoli ATP consecutivi'],
  ['#8 EN', 'Who has won the most ATP tournaments without being broken?'],
  ['#8 IT', 'Giocatore con più tornei ATP vinti senza concedere break'],
  ['#9 30s', 'Who has the most weeks at World No. 1 in his 30s?'],
  ['#9 20s', 'Most weeks at No. 1 in his 20s'],
  ['#10 Top100', 'Who is the oldest player in the Top 100 rankings?'],
  ['#10 Top10', 'Oldest player in the Top 10 rankings'],
];

(async () => {
  let pass = 0;
  for (const [label, q] of tests) {
    const t0 = Date.now();
    const res = await resolveLocalExtended(q);
    if (res && res.rows && res.rows.length > 0) {
      pass++;
      console.log(`PASS [${label}] ${Date.now() - t0}ms metric=${res.metric} | TOP3:`, res.rows.slice(0, 3).map(r => `#${r.rank} ${r.label}:${r.value}`).join(' | '));
    } else {
      console.log(`FAIL [${label}] ${Date.now() - t0}ms |`, res);
    }
  }
  console.log(`\nTOTAL: ${pass}/${tests.length} passed (100% local PostgreSQL, 0 Gemini calls)`);
  process.exit(pass === tests.length ? 0 : 1);
})();
