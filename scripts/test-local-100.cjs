'use strict';

const { matchExtendedQuestion, resolveLocalExtended } = require('../lib/records/local-extended-records.cjs');

// 100 test cases: 90 positive paraphrases & parameter variations + 10 negative guards.
// Runs 100% locally against PostgreSQL READ ONLY (0 Gemini calls).
const CASES = [
  // --- Family 1: wins_vs_never_top (15) ---
  ['vsNever #1', 'Who has the most career wins against World No. 1 players without ever entering the Top 10?', 'wins_vs_never_top'],
  ['vsNever #2', 'Most wins vs #1 without ever entering Top 10', 'wins_vs_never_top'],
  ['vsNever #3', 'Most victories against number 1 never reached Top 10', 'wins_vs_never_top'],
  ['vsNever #4', 'Player with most wins vs World No. 1 never been Top 20', 'wins_vs_never_top'],
  ['vsNever #5', 'Most wins against Top 5 without ever entering Top 20', 'wins_vs_never_top'],
  ['vsNever #6', 'Most wins vs Top 10 never entered Top 50', 'wins_vs_never_top'],
  ['vsNever #7', 'Most wins vs Top 3 without ever entering Top 10', 'wins_vs_never_top'],
  ['vsNever #8', 'Most victories vs #1 never entered Top 15', 'wins_vs_never_top'],
  ['vsNever #9', 'Giocatore con più vittorie contro numeri 1 del mondo senza essere mai entrato nella Top 10', 'wins_vs_never_top'],
  ['vsNever #10', 'Più vittorie contro numero 1 senza mai entrare in Top 10', 'wins_vs_never_top'],
  ['vsNever #11', 'Vittorie contro Top 5 senza essere mai entrato nella Top 20', 'wins_vs_never_top'],
  ['vsNever #12', 'Vittorie contro Top 10 mai entrato nella Top 30', 'wins_vs_never_top'],
  ['vsNever #13', 'Who beat the most World No. 1 players without ever entering Top 10?', 'wins_vs_never_top'],
  ['vsNever #14', 'Most wins vs #1 without ever reaching Top 10', 'wins_vs_never_top'],
  ['vsNever #15', 'Most wins against World No. 1 never reaching Top 25', 'wins_vs_never_top'],

  // --- Family 2: consecutive_deciding_tb_wins (15) ---
  ['decTB #1', 'Who has the most consecutive wins in deciding-set tiebreaks?', 'consecutive_deciding_tb_wins'],
  ['decTB #2', 'Most consecutive deciding-set tiebreak wins', 'consecutive_deciding_tb_wins'],
  ['decTB #3', 'Longest streak of deciding set tiebreaks won', 'consecutive_deciding_tb_wins'],
  ['decTB #4', 'Most final-set tiebreaks won in a row', 'consecutive_deciding_tb_wins'],
  ['decTB #5', 'Most deciding set tie-break wins consecutively', 'consecutive_deciding_tb_wins'],
  ['decTB #6', 'Longest deciding-set tie-break winning streak', 'consecutive_deciding_tb_wins'],
  ['decTB #7', 'Most consecutive final set tie-break victories', 'consecutive_deciding_tb_wins'],
  ['decTB #8', 'Most deciding-set tiebreaks won in a row', 'consecutive_deciding_tb_wins'],
  ['decTB #9', 'Giocatore con più vittorie consecutive nei tie-break decisivi', 'consecutive_deciding_tb_wins'],
  ['decTB #10', 'Striscia più lunga di tiebreak decisivi vinti', 'consecutive_deciding_tb_wins'],
  ['decTB #11', 'Più tie-break decisivi vinti consecutivamente', 'consecutive_deciding_tb_wins'],
  ['decTB #12', 'Maggior numero di vittorie consecutive al tiebreak decisivo', 'consecutive_deciding_tb_wins'],
  ['decTB #13', 'Consecutive wins in deciding set tiebreaks ATP', 'consecutive_deciding_tb_wins'],
  ['decTB #14', 'Record for deciding-set tie-break wins in a row', 'consecutive_deciding_tb_wins'],
  ['decTB #15', 'Who won the most consecutive deciding-set tiebreaks?', 'consecutive_deciding_tb_wins'],

  // --- Family 3: longest_gap_consecutive_titles (15) ---
  ['gapTit #1', 'Who has the longest time gap between two consecutive ATP titles?', 'longest_gap_consecutive_titles'],
  ['gapTit #2', 'Longest gap between consecutive titles', 'longest_gap_consecutive_titles'],
  ['gapTit #3', 'Biggest gap between two consecutive titles', 'longest_gap_consecutive_titles'],
  ['gapTit #4', 'Largest interval between consecutive ATP titles', 'longest_gap_consecutive_titles'],
  ['gapTit #5', 'Longest span between two consecutive titles', 'longest_gap_consecutive_titles'],
  ['gapTit #6', 'Longest wait between consecutive titles', 'longest_gap_consecutive_titles'],
  ['gapTit #7', 'Longest time between two consecutive ATP titles', 'longest_gap_consecutive_titles'],
  ['gapTit #8', 'Gap between two consecutive titles record', 'longest_gap_consecutive_titles'],
  ['gapTit #9', 'Maggiore intervallo temporale tra due titoli ATP consecutivi', 'longest_gap_consecutive_titles'],
  ['gapTit #10', 'Intervallo più lungo tra due titoli consecutivi', 'longest_gap_consecutive_titles'],
  ['gapTit #11', 'Più lungo intervallo tra due titoli consecutivi', 'longest_gap_consecutive_titles'],
  ['gapTit #12', 'Record intervallo tra due titoli ATP consecutivi', 'longest_gap_consecutive_titles'],
  ['gapTit #13', 'Longest gap between back-to-back titles', 'longest_gap_consecutive_titles'],
  ['gapTit #14', 'Biggest time interval between consecutive titles', 'longest_gap_consecutive_titles'],
  ['gapTit #15', 'Who waited the longest between two consecutive titles?', 'longest_gap_consecutive_titles'],

  // --- Family 4: titles_without_being_broken (15) ---
  ['noBrk #1', 'Who has won the most ATP tournaments without being broken?', 'titles_without_being_broken'],
  ['noBrk #2', 'Most titles won without being broken', 'titles_without_being_broken'],
  ['noBrk #3', 'Most tournaments won without dropping serve', 'titles_without_being_broken'],
  ['noBrk #4', 'Most titles won without losing serve', 'titles_without_being_broken'],
  ['noBrk #5', 'Most ATP titles without being broken once', 'titles_without_being_broken'],
  ['noBrk #6', 'Most tournaments won without ever being broken', 'titles_without_being_broken'],
  ['noBrk #7', 'Record titles won without dropping a service game', 'titles_without_being_broken'],
  ['noBrk #8', 'Tournaments won without conceding a break', 'titles_without_being_broken'],
  ['noBrk #9', 'Giocatore con più tornei ATP vinti senza concedere break', 'titles_without_being_broken'],
  ['noBrk #10', 'Più tornei vinti senza subire break', 'titles_without_being_broken'],
  ['noBrk #11', 'Più titoli vinti senza concedere nemmeno un break', 'titles_without_being_broken'],
  ['noBrk #12', 'Tornei vinti senza mai perdere il servizio', 'titles_without_being_broken'],
  ['noBrk #13', 'Most titles won holding every service game', 'titles_without_being_broken'],
  ['noBrk #14', 'Titles won without being broken ATP', 'titles_without_being_broken'],
  ['noBrk #15', 'Who won the most titles without losing a service game?', 'titles_without_being_broken'],

  // --- Family 5: weeks_no1_decade (15) ---
  ['wkDec #1', 'Who has the most weeks at World No. 1 in his 30s?', 'weeks_no1_decade'],
  ['wkDec #2', 'Most weeks at No. 1 in his 20s', 'weeks_no1_decade'],
  ['wkDec #3', 'Most weeks at number 1 in his teens', 'weeks_no1_decade'],
  ['wkDec #4', 'Most weeks at #1 in his 40s', 'weeks_no1_decade'],
  ['wkDec #5', 'Weeks at World No. 1 in their 30s', 'weeks_no1_decade'],
  ['wkDec #6', 'Most weeks at no 1 in the 20s', 'weeks_no1_decade'],
  ['wkDec #7', 'Who spent the most weeks at #1 in his 30s?', 'weeks_no1_decade'],
  ['wkDec #8', 'Record weeks at World No. 1 in his 20s', 'weeks_no1_decade'],
  ['wkDec #9', 'Most weeks as World No. 1 in his 30s', 'weeks_no1_decade'],
  ['wkDec #10', 'Most weeks as no. 1 in his 20s', 'weeks_no1_decade'],
  ['wkDec #11', 'Più settimane al numero 1 nei suoi 30 anni', 'weeks_no1_decade'],
  ['wkDec #12', 'Settimane al n. 1 nei 20 anni', 'weeks_no1_decade'],
  ['wkDec #13', 'Most weeks at number one in his 30s', 'weeks_no1_decade'],
  ['wkDec #14', 'Most weeks at number one in his 20s', 'weeks_no1_decade'],
  ['wkDec #15', 'Weeks as #1 during his teens', 'weeks_no1_decade'],

  // --- Family 6: oldest_in_top_n (15) ---
  ['oldTop #1', 'Who is the oldest player in the Top 100 rankings?', 'oldest_in_top_n'],
  ['oldTop #2', 'Oldest player in Top 10 ranking', 'oldest_in_top_n'],
  ['oldTop #3', 'Oldest player ranked Top 20', 'oldest_in_top_n'],
  ['oldTop #4', 'Oldest player to appear in the Top 50 rankings', 'oldest_in_top_n'],
  ['oldTop #5', 'Oldest Top 100 player in ATP ranking history', 'oldest_in_top_n'],
  ['oldTop #6', 'Oldest Top 5 player in rankings', 'oldest_in_top_n'],
  ['oldTop #7', 'Oldest player in Top 1 ranking', 'oldest_in_top_n'],
  ['oldTop #8', 'Oldest World No. 1 in ATP rankings', 'oldest_in_top_n'],
  ['oldTop #9', 'Giocatore in Top 100 più vecchio nella ranking ATP', 'oldest_in_top_n'],
  ['oldTop #10', 'Il più anziano nella classifica Top 10', 'oldest_in_top_n'],
  ['oldTop #11', 'Giocatore più vecchio in Top 50 ranking', 'oldest_in_top_n'],
  ['oldTop #12', 'Oldest player ever in the Top 200 rankings', 'oldest_in_top_n'],
  ['oldTop #13', 'Oldest player in Top 30 rankings', 'oldest_in_top_n'],
  ['oldTop #14', 'Who was the oldest player in the Top 100?', 'oldest_in_top_n'],
  ['oldTop #15', 'Oldest player ranked inside Top 10', 'oldest_in_top_n'],

  // --- Negative guards: MUST return null (10) ---
  ['neg #1', 'Who has won the most Grand Slam titles?', null],
  ['neg #2', 'Who has the most match wins on clay?', null],
  ['neg #3', 'Highest win percentage on grass', null],
  ['neg #4', 'Most Masters 1000 titles', null],
  ['neg #5', 'Novak Djokovic vs Roger Federer H2H', null],
  ['neg #6', 'Longest match at Wimbledon', null],
  ['neg #7', 'Most aces in a career', null],
  ['neg #8', 'Who won Wimbledon 2024?', null],
  ['neg #9', 'Most double faults in a season', null],
  ['neg #10', 'Youngest Grand Slam champion', null],
];

(async () => {
  if (CASES.length !== 100) {
    console.error(`Expected 100 cases, got ${CASES.length}`);
    process.exit(2);
  }
  let matchPass = 0;
  const failures = [];
  for (const [label, q, expected] of CASES) {
    const spec = matchExtendedQuestion(q);
    const got = spec ? spec.kind : null;
    if (got === expected) {
      matchPass++;
    } else {
      failures.push({ label, expected, got, q });
    }
  }
  console.log(`INTENT MATCH: ${matchPass}/100 passed`);
  if (failures.length) {
    console.log('\nFAILURES:');
    for (const f of failures) {
      console.log(`  [${f.label}] expected=${f.expected} got=${f.got} | ${f.q}`);
    }
  }

  // Also execute 1 representative SQL query per distinct parameter set against local PG (0 Gemini calls)
  const execQs = [
    ['wins_vs_never_top (1/10)', 'Who has the most career wins against World No. 1 players without ever entering the Top 10?'],
    ['wins_vs_never_top (5/20)', 'Most wins against Top 5 without ever entering Top 20'],
    ['consecutive_deciding_tb_wins', 'Who has the most consecutive wins in deciding-set tiebreaks?'],
    ['longest_gap_consecutive_titles', 'Who has the longest time gap between two consecutive ATP titles?'],
    ['titles_without_being_broken', 'Who has won the most ATP tournaments without being broken?'],
    ['weeks_no1_decade (20s)', 'Most weeks at No. 1 in his 20s'],
    ['weeks_no1_decade (30s)', 'Who has the most weeks at World No. 1 in his 30s?'],
    ['oldest_in_top_n (10)', 'Oldest player in Top 10 ranking'],
    ['oldest_in_top_n (100)', 'Who is the oldest player in the Top 100 rankings?'],
  ];
  let sqlPass = 0;
  console.log('\nSQL EXECUTION SMOKE:');
  for (const [label, q] of execQs) {
    const t0 = Date.now();
    const res = await resolveLocalExtended(q);
    if (res && Array.isArray(res.rows) && res.rows.length > 0) {
      sqlPass++;
      console.log(`  PASS [${label}] ${Date.now() - t0}ms | #1 ${res.rows[0].label}: ${res.rows[0].value}`);
    } else {
      console.log(`  FAIL [${label}] ${Date.now() - t0}ms`);
    }
  }
  console.log(`\nSQL SMOKE: ${sqlPass}/${execQs.length} passed`);
  process.exit(matchPass === 100 && sqlPass === execQs.length ? 0 : 1);
})();
