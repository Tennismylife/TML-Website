'use strict';

const { matchExtendedQuestion, resolveLocalExtended } = require('../lib/records/local-extended-records.cjs');

// Generate exactly 1,000 deterministic local test cases (EN + IT, parameter sweeps, edge punctuation, negatives).
// Runs 100% locally (0 Gemini calls).
const cases = [];
const push = (group, q, expected) => cases.push([`${group} #${cases.length + 1}`, q, expected]);

// 1) wins_vs_never_top (150)
const vsOpps = [
  'World No. 1', 'world no.1', '#1', 'number 1', 'number one', 'Top 3', 'Top 5', 'Top 10', 'Top 20',
];
const vsExcl = [10, 15, 20, 25, 30, 50, 100];
const vsEnTemplates = [
  (o, e) => `Who has the most career wins against ${o} players without ever entering the Top ${e}?`,
  (o, e) => `Most wins vs ${o} never entered Top ${e}`,
  (o, e) => `Most victories against ${o} without ever reaching Top ${e}`,
  (o, e) => `Player with most wins vs ${o} never been Top ${e}`,
  (o, e) => `Who beat the most ${o} players never reaching Top ${e}?`,
];
for (let i = 0; i < 105; i++) {
  const o = vsOpps[i % vsOpps.length];
  const e = vsExcl[i % vsExcl.length];
  push('vsNever-EN', vsEnTemplates[i % vsEnTemplates.length](o, e), 'wins_vs_never_top');
}
const vsItOpps = ['numeri 1 del mondo', 'numero 1', 'n. 1', 'Top 5', 'Top 10'];
const vsItTemplates = [
  (o, e) => `Giocatore con più vittorie contro ${o} senza essere mai entrato nella Top ${e}`,
  (o, e) => `Più vittorie contro ${o} senza mai entrare in Top ${e}`,
  (o, e) => `Maggior numero di vittorie contro ${o} mai entrato nella Top ${e}`,
];
for (let i = 0; i < 45; i++) {
  const o = vsItOpps[i % vsItOpps.length];
  const e = vsExcl[i % vsExcl.length];
  push('vsNever-IT', vsItTemplates[i % vsItTemplates.length](o, e), 'wins_vs_never_top');
}

// 2) consecutive_deciding_tb_wins (140)
const decTbEn = [
  'Who has the most consecutive wins in deciding-set tiebreaks?',
  'Most consecutive deciding-set tiebreak wins',
  'Longest streak of deciding set tiebreaks won',
  'Most final-set tiebreaks won in a row',
  'Most deciding set tie-break wins consecutively',
  'Longest deciding-set tie-break winning streak',
  'Most consecutive final set tie-break victories',
  'Most deciding-set tiebreaks won in a row',
  'Consecutive wins in deciding set tiebreaks ATP',
  'Record for deciding-set tie-break wins in a row',
  'Who won the most consecutive deciding-set tiebreaks?',
  'Best streak in final-set tiebreaks',
  'Most deciding-set tiebreak wins in a row in Open Era',
  'Longest consecutive run in deciding set tiebreaks',
];
const suffixes = ['', '?', ' in ATP history', ' (Open Era)', ' ever', ' on tour', ' in career', '!', '  ', ' record'];
for (let i = 0; i < 100; i++) {
  const base = decTbEn[i % decTbEn.length];
  const suf = suffixes[Math.floor(i / decTbEn.length) % suffixes.length];
  push('decTB-EN', `${base}${suf}`, 'consecutive_deciding_tb_wins');
}
const decTbIt = [
  'Giocatore con più vittorie consecutive nei tie-break decisivi',
  'Striscia più lunga di tiebreak decisivi vinti',
  'Più tie-break decisivi vinti consecutivamente',
  'Maggior numero di vittorie consecutive al tiebreak decisivo',
  'Record di vittorie consecutive nei tie-break decisivi',
  'Chi ha più vittorie consecutive nei tiebreak decisivi?',
  'Tie-break decisivi vinti consecutivamente in carriera',
  'Più vittorie consecutive in tie-break decisivo ATP',
];
for (let i = 0; i < 40; i++) {
  push('decTB-IT', `${decTbIt[i % decTbIt.length]}${i >= 20 ? '?' : ''}`, 'consecutive_deciding_tb_wins');
}

// 3) longest_gap_consecutive_titles (140)
const gapEn = [
  'Who has the longest time gap between two consecutive ATP titles?',
  'Longest gap between consecutive titles',
  'Biggest gap between two consecutive titles',
  'Largest interval between consecutive ATP titles',
  'Longest span between two consecutive titles',
  'Longest wait between consecutive titles',
  'Longest time between two consecutive ATP titles',
  'Gap between two consecutive titles record',
  'Longest gap between back-to-back titles',
  'Biggest time interval between consecutive titles',
  'Who waited the longest between two consecutive titles?',
  'Longest interval between two consecutive tournament titles',
  'Largest gap between consecutive titles won',
  'Maximum time span between two consecutive titles',
];
for (let i = 0; i < 100; i++) {
  push('gapTit-EN', `${gapEn[i % gapEn.length]}${suffixes[Math.floor(i / gapEn.length) % suffixes.length]}`, 'longest_gap_consecutive_titles');
}
const gapIt = [
  'Maggiore intervallo temporale tra due titoli ATP consecutivi',
  'Intervallo più lungo tra due titoli consecutivi',
  'Più lungo intervallo tra due titoli consecutivi',
  'Record intervallo tra due titoli ATP consecutivi',
  'Qual è il maggiore intervallo tra due titoli consecutivi?',
  'Intervallo massimo tra due titoli consecutivi',
  'Più grande intervallo temporale tra due titoli consecutivi',
  'Tempo massimo tra due titoli ATP consecutivi',
];
for (let i = 0; i < 40; i++) {
  push('gapTit-IT', `${gapIt[i % gapIt.length]}${i % 2 === 0 ? '?' : ''}`, 'longest_gap_consecutive_titles');
}

// 4) titles_without_being_broken (140)
const noBrkEn = [
  'Who has won the most ATP tournaments without being broken?',
  'Most titles won without being broken',
  'Most tournaments won without dropping serve',
  'Most titles won without losing serve',
  'Most ATP titles without being broken once',
  'Most tournaments won without ever being broken',
  'Record titles won without dropping a service game',
  'Tournaments won without conceding a break',
  'Most titles won holding every service game',
  'Titles won without being broken ATP',
  'Who won the most titles without losing a service game?',
  'Most ATP titles won without dropping a serve',
  'Most tournaments won without losing a single service game',
  'Record for titles won without being broken',
];
for (let i = 0; i < 100; i++) {
  push('noBrk-EN', `${noBrkEn[i % noBrkEn.length]}${suffixes[Math.floor(i / noBrkEn.length) % suffixes.length]}`, 'titles_without_being_broken');
}
const noBrkIt = [
  'Giocatore con più tornei ATP vinti senza concedere break',
  'Più tornei vinti senza subire break',
  'Più titoli vinti senza concedere nemmeno un break',
  'Tornei vinti senza mai perdere il servizio',
  'Maggior numero di titoli vinti senza subire un break',
  'Tornei ATP vinti senza concedere alcun break',
  'Chi ha vinto più titoli senza perdere il servizio?',
  'Più titoli ATP vinti senza mai subire break',
];
for (let i = 0; i < 40; i++) {
  push('noBrk-IT', `${noBrkIt[i % noBrkIt.length]}${i % 2 === 0 ? '?' : ''}`, 'titles_without_being_broken');
}

// 5) weeks_no1_decade (140)
const decades = ['teens', '20s', '30s', '40s'];
const wkEnTemplates = [
  (d) => `Who has the most weeks at World No. 1 in his ${d}?`,
  (d) => `Most weeks at No. 1 in his ${d}`,
  (d) => `Most weeks at number 1 in his ${d}`,
  (d) => `Most weeks at #1 in his ${d}`,
  (d) => `Weeks at World No. 1 in their ${d}`,
  (d) => `Most weeks at no 1 in the ${d}`,
  (d) => `Who spent the most weeks at #1 in his ${d}?`,
  (d) => `Record weeks at World No. 1 in his ${d}`,
  (d) => `Most weeks as World No. 1 in his ${d}`,
  (d) => `Most weeks at number one in his ${d}`,
];
for (let i = 0; i < 100; i++) {
  const d = decades[i % decades.length];
  push('wkDec-EN', wkEnTemplates[Math.floor(i / 10) % wkEnTemplates.length](d), 'weeks_no1_decade');
}
const itDec = ['20 anni', '30 anni', '40 anni'];
const wkItTemplates = [
  (d) => `Più settimane al numero 1 nei suoi ${d}`,
  (d) => `Settimane al n. 1 nei ${d}`,
  (d) => `Chi ha più settimane al numero 1 nei suoi ${d}?`,
  (d) => `Record settimane al n. 1 nei ${d}`,
];
for (let i = 0; i < 40; i++) {
  push('wkDec-IT', wkItTemplates[i % wkItTemplates.length](itDec[i % itDec.length]), 'weeks_no1_decade');
}

// 6) oldest_in_top_n (140)
const topNs = [1, 2, 3, 5, 10, 15, 20, 25, 30, 50, 75, 100, 150, 200, 500];
const oldEnTemplates = [
  (n) => `Who is the oldest player in the Top ${n} rankings?`,
  (n) => `Oldest player in Top ${n} ranking`,
  (n) => `Oldest player ranked Top ${n}`,
  (n) => `Oldest player to appear in the Top ${n} rankings`,
  (n) => `Oldest Top ${n} player in ATP ranking history`,
  (n) => `Oldest player ever in the Top ${n} rankings`,
  (n) => `Who was the oldest player in the Top ${n}?`,
  (n) => `Oldest player ranked inside Top ${n}`,
];
for (let i = 0; i < 105; i++) {
  const n = topNs[i % topNs.length];
  push('oldTop-EN', oldEnTemplates[i % oldEnTemplates.length](n), 'oldest_in_top_n');
}
const oldItTemplates = [
  (n) => `Giocatore in Top ${n} più vecchio nella ranking ATP`,
  (n) => `Il più anziano nella classifica Top ${n}`,
  (n) => `Giocatore più vecchio in Top ${n} ranking`,
  (n) => `Chi è il più vecchio nella Top ${n}?`,
  (n) => `Tennista più anziano in Top ${n}`,
];
for (let i = 0; i < 35; i++) {
  push('oldTop-IT', oldItTemplates[i % oldItTemplates.length](topNs[i % topNs.length]), 'oldest_in_top_n');
}

// 7) Negative guards (150 — MUST return null, zero false positives!)
const negBases = [
  'Who has won the most Grand Slam titles?',
  'Who has the most match wins on clay?',
  'Highest win percentage on grass',
  'Most Masters 1000 titles',
  'Novak Djokovic vs Roger Federer H2H',
  'Longest match at Wimbledon',
  'Most aces in a career',
  'Who won Wimbledon 2024?',
  'Most double faults in a season',
  'Youngest Grand Slam champion',
  'Oldest player to win a Grand Slam',
  'Oldest player to beat a World No. 1',
  'Oldest Top 10 match winner',
  'Most titles won in a single season',
  'Most matches played in career',
  'Rafael Nadal vs Novak Djokovic on clay',
  'Most ATP Finals titles',
  'Most tournament appearances',
  'Highest career win percentage',
  'Longest winning streak in Open Era',
  'Longest losing streak as Top 10',
  'Most consecutive wins against Top 10',
  'Most finals reached at Grand Slams',
  'Who won Roland Garros 2025?',
  'Most consecutive tournaments won',
  'Most double bagels won',
  'Tallest Grand Slam champion',
  'Most games lost to win a Slam',
  'Best win rate at US Open',
  'Most 5-set wins in career',
];
const negCtx = ['', ' in ATP', ' in the Open Era', '?', ' ever'];
for (let i = 0; i < 150; i++) {
  push('negative', `${negBases[i % negBases.length]}${negCtx[Math.floor(i / negBases.length) % negCtx.length]}`, null);
}

if (cases.length !== 1000) {
  console.error(`Expected exactly 1000 cases, got ${cases.length}`);
  process.exit(2);
}

(async () => {
  const t0 = Date.now();
  let pass = 0;
  const failures = [];
  for (const [label, q, expected] of cases) {
    const spec = matchExtendedQuestion(q);
    const got = spec ? spec.kind : null;
    if (got === expected) {
      pass++;
    } else {
      failures.push({ label, expected, got, q });
    }
  }
  console.log(`LOCAL 1000-TEST SUITE: ${pass}/1000 passed in ${Date.now() - t0}ms (0 Gemini calls)`);
  if (failures.length) {
    console.log(`\nFAILURES (${failures.length}):`);
    for (const f of failures.slice(0, 40)) {
      console.log(`  [${f.label}] expected=${f.expected} got=${f.got} | ${f.q}`);
    }
    if (failures.length > 40) console.log(`  ... and ${failures.length - 40} more`);
  }
  process.exit(pass === 1000 ? 0 : 1);
})();
