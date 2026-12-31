'use strict';

// Distilled multi-head dataset generator (v2) — 100% offline, reusable for:
//   1) Local lightweight char+word n-gram multi-head model (Node, <1MB, ~2ms)
//   2) Colab GPU fine-tuning & INT8 ONNX distillation of MiniLM-22M / multilingual MiniLM
//
// Outputs: ml/records_distilled_v2.jsonl

const fs = require('fs');
const path = require('path');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(202612312);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

function corruptWord(word) {
  if (word.length < 5 || !/^[a-z]+$/.test(word)) return word;
  const r = rng();
  const idx = 1 + Math.floor(rng() * (word.length - 2));
  if (r < 0.45) return word.slice(0, idx) + word.slice(idx + 1);
  if (r < 0.85) return word.slice(0, idx) + word[idx + 1] + word[idx] + word.slice(idx + 2);
  return word.slice(0, idx) + word[idx] + word[idx] + word.slice(idx + 1);
}

function maybeTypo(text, prob = 0.25) {
  if (rng() > prob) return text;
  const parts = text.split(/\s+/);
  const cands = parts.map((w, i) => [w, i]).filter(([w]) => w.length >= 6 && /^[a-z]+$/i.test(w));
  if (!cands.length) return text;
  const [w, i] = pick(cands);
  parts[i] = corruptWord(w.toLowerCase());
  return parts.join(' ');
}

const LEVELS = [
  { label: 'all', en: ['', 'overall', 'in ATP history', 'in the Open Era', 'career', 'on tour'], it: ['', 'in carriera', 'ATP', "nell'Era Open", 'assoluto'] },
  { label: 'G', en: ['Grand Slam', 'Grand Slams', 'in Slams', 'at Grand Slams', 'Slam', 'Slams', 'in Majors', 'major', 'at majors'], it: ['Slam', 'negli Slam', 'del Grande Slam', 'nei tornei dello Slam', 'Grand Slam'] },
  { label: 'M', en: ['Masters 1000', 'in Masters 1000', 'at Masters 1000', 'Masters', 'M1000'], it: ['Masters 1000', 'nei Masters 1000', 'Masters'] },
  { label: 'F', en: ['ATP Finals', 'at the ATP Finals', 'Tour Finals', 'year-end Finals', 'Finals'], it: ['ATP Finals', 'alle ATP Finals', 'alle Finals'] },
  { label: '500', en: ['ATP 500', 'at ATP 500', '500 level'], it: ['ATP 500', 'nei 500'] },
  { label: '250', en: ['ATP 250', 'at ATP 250', '250 level'], it: ['ATP 250', 'nei 250'] },
];

const SURFACES = [
  { label: 'all', en: ['', 'on all surfaces'], it: ['', 'su tutte le superfici'] },
  { label: 'Clay', en: ['on clay', 'clay court', 'clay'], it: ['sulla terra', 'su terra battuta', 'su terra'] },
  { label: 'Grass', en: ['on grass', 'grass court', 'grass'], it: ["sull'erba", 'su erba'] },
  { label: 'Hard', en: ['on hard', 'on hard courts', 'hard court', 'hard'], it: ['sul cemento', 'su cemento'] },
  { label: 'Carpet', en: ['on carpet', 'carpet'], it: ['sul sintetico', 'su carpet'] },
];

const ROUNDS = [
  { label: 'F', en: ['finals', 'final', 'title matches', 'championship matches'], it: ['finali', 'finale'] },
  { label: 'SF', en: ['semifinals', 'semi-finals', 'semis', 'SF', 'final four'], it: ['semifinali', 'semifinale', 'SF'] },
  { label: 'QF', en: ['quarterfinals', 'quarter-finals', 'quarters', 'QF', 'last eight'], it: ['quarti di finale', 'quarti', 'QF'] },
  { label: 'R16', en: ['round of 16', 'R16', 'fourth round', '4th round', 'last 16'], it: ['ottavi di finale', 'ottavi', 'R16'] },
  { label: 'R32', en: ['round of 32', 'R32', 'third round', '3rd round'], it: ['terzo turno', 'R32'] },
  { label: 'R64', en: ['round of 64', 'R64', 'second round', '2nd round'], it: ['secondo turno', 'R64'] },
];

const rows = [];
const push = (text, metric, round = 'none', level = 'all', surface = 'all', modifier = 'none') => {
  rows.push({
    text: text.replace(/\s+/g, ' ').trim(),
    metric, round, level, surface, modifier,
  });
};

// 1) rounds_reached (F/SF/QF/R16/R32/R64) — 3500
for (let i = 0; i < 3500; i++) {
  const rd = pick(ROUNDS);
  const lv = pick(LEVELS);
  const sf = pick(SURFACES);
  const isIt = rng() < 0.38;
  const mod = rng() < 0.14 ? 'consecutive' : rng() < 0.08 ? 'single_season' : 'none';
  let t;
  if (mod === 'consecutive') {
    t = isIt
      ? `più ${pick(rd.it)} consecutive ${pick(lv.it)} ${pick(sf.it)}`
      : `most consecutive ${pick(rd.en)} ${pick(lv.en)} ${pick(sf.en)}`;
  } else if (mod === 'single_season') {
    t = isIt
      ? `più ${pick(rd.it)} in una stagione ${pick(lv.it)} ${pick(sf.it)}`
      : `most ${pick(rd.en)} in a single season ${pick(lv.en)} ${pick(sf.en)}`;
  } else {
    t = isIt
      ? pick([
          `più ${pick(rd.it)} ${pick(lv.it)} ${pick(sf.it)}`,
          `maggior numero di ${pick(rd.it)} ${pick(lv.it)} ${pick(sf.it)}`,
          `chi ha raggiunto più ${pick(rd.it)} ${pick(lv.it)} ${pick(sf.it)}?`,
          `record ${pick(rd.it)} ${pick(lv.it)} ${pick(sf.it)}`,
        ])
      : pick([
          `most ${pick(rd.en)} ${pick(lv.en)} ${pick(sf.en)}`,
          `most ${pick(rd.en)} in ${pick(lv.en)} ${pick(sf.en)}`,
          `who reached the most ${pick(lv.en)} ${pick(rd.en)} ${pick(sf.en)}?`,
          `all-time ${pick(lv.en)} ${pick(rd.en)} leader ${pick(sf.en)}`,
          `record for ${pick(rd.en)} ${pick(lv.en)} ${pick(sf.en)}`,
        ]);
  }
  push(maybeTypo(t, 0.28), 'rounds_reached', rd.label, lv.label, sf.label, mod);
}

// 2) titles — 2000
for (let i = 0; i < 2000; i++) {
  const lv = pick(LEVELS);
  const sf = pick(SURFACES);
  const isIt = rng() < 0.38;
  const mod = pick(['none', 'none', 'none', 'single_season', 'same_tournament', 'without_being_broken', 'higher_ranked', 'consecutive']);
  let t;
  if (mod === 'without_being_broken') {
    t = isIt
      ? `più titoli ${pick(lv.it)} vinti senza subire break ${pick(sf.it)}`
      : `most ${pick(lv.en)} titles won without being broken ${pick(sf.en)}`;
  } else if (mod === 'higher_ranked') {
    t = isIt
      ? `più titoli ${pick(lv.it)} battendo solo avversari meglio classificati`
      : `most ${pick(lv.en)} titles beating only higher-ranked opponents`;
  } else if (mod === 'single_season') {
    t = isIt
      ? `più titoli ${pick(lv.it)} in una singola stagione ${pick(sf.it)}`
      : `most ${pick(lv.en)} titles in a single season ${pick(sf.en)}`;
  } else if (mod === 'same_tournament') {
    t = isIt
      ? `più titoli nello stesso torneo ${pick(lv.it)} ${pick(sf.it)}`
      : `most titles at the same tournament ${pick(lv.en)} ${pick(sf.en)}`;
  } else if (mod === 'consecutive') {
    t = isIt
      ? `più titoli consecutivi ${pick(lv.it)} ${pick(sf.it)}`
      : `most consecutive ${pick(lv.en)} titles ${pick(sf.en)}`;
  } else {
    t = isIt
      ? pick([`più titoli ${pick(lv.it)} ${pick(sf.it)}`, `chi ha vinto più titoli ${pick(lv.it)} ${pick(sf.it)}?`])
      : pick([`most ${pick(lv.en)} titles ${pick(sf.en)}`, `who has won the most ${pick(lv.en)} titles ${pick(sf.en)}?`, `most tournaments won ${pick(lv.en)} ${pick(sf.en)}`]);
  }
  push(maybeTypo(t, 0.25), 'titles', 'none', lv.label, sf.label, mod);
}

// 3) wins — 2000
for (let i = 0; i < 2000; i++) {
  const lv = pick(LEVELS);
  const sf = pick(SURFACES);
  const isIt = rng() < 0.38;
  const mod = pick(['none', 'none', 'none', 'consecutive', 'never_top_n', 'single_season']);
  let t;
  if (mod === 'never_top_n') {
    t = isIt
      ? `più vittorie contro ${pick(['numero 1', 'numeri 1', 'Top 5', 'Top 10'])} senza mai entrare in Top ${pick([10, 20, 50])}`
      : `most wins vs ${pick(['World No. 1', '#1', 'Top 5', 'Top 10'])} without ever entering Top ${pick([10, 20, 50])}`;
  } else if (mod === 'consecutive') {
    t = isIt
      ? `più vittorie consecutive ${pick(lv.it)} ${pick(sf.it)}`
      : `longest winning streak ${pick(lv.en)} ${pick(sf.en)}`;
  } else if (mod === 'single_season') {
    t = isIt
      ? `più vittorie in una stagione ${pick(lv.it)} ${pick(sf.it)}`
      : `most match wins in a single season ${pick(lv.en)} ${pick(sf.en)}`;
  } else {
    t = isIt
      ? pick([`più vittorie ${pick(lv.it)} ${pick(sf.it)}`, `chi ha vinto più partite ${pick(lv.it)} ${pick(sf.it)}?`])
      : pick([`most ${pick(lv.en)} wins ${pick(sf.en)}`, `most match wins ${pick(lv.en)} ${pick(sf.en)}`, `who has the most ${pick(lv.en)} victories ${pick(sf.en)}?`]);
  }
  push(maybeTypo(t, 0.25), 'wins', 'none', lv.label, sf.label, mod);
}

// 4) win_pct — 1200
for (let i = 0; i < 1200; i++) {
  const lv = pick(LEVELS);
  const sf = pick(SURFACES);
  const isIt = rng() < 0.38;
  const t = isIt
    ? pick([`migliore percentuale vittorie ${pick(lv.it)} ${pick(sf.it)}`, `win rate più alto ${pick(lv.it)} ${pick(sf.it)}`])
    : pick([`highest win percentage ${pick(lv.en)} ${pick(sf.en)}`, `best win % ${pick(lv.en)} ${pick(sf.en)}`, `top win rate ${pick(lv.en)} ${pick(sf.en)}`]);
  push(maybeTypo(t, 0.25), 'win_pct', 'none', lv.label, sf.label, 'none');
}

// 5) tiebreaks — 1000
for (let i = 0; i < 1000; i++) {
  const isIt = rng() < 0.38;
  const mod = pick(['consecutive', 'deciding_set', 'none']);
  const t = mod === 'consecutive'
    ? (isIt ? `più vittorie consecutive nei tie-break decisivi` : `most consecutive wins in deciding-set tiebreaks`)
    : mod === 'deciding_set'
      ? (isIt ? `migliore percentuale nei tie-break del set decisivo` : `highest win rate in deciding-set tiebreaks`)
      : (isIt ? `più tie-break vinti in carriera` : `most tiebreaks won in career`);
  push(maybeTypo(t, 0.28), 'tiebreaks', 'none', pick(LEVELS).label, pick(SURFACES).label, mod);
}

// 6) gap — 1000
for (let i = 0; i < 1000; i++) {
  const isIt = rng() < 0.38;
  const mod = pick(['consecutive', 'none']);
  const t = mod === 'consecutive'
    ? (isIt ? `maggiore intervallo temporale tra due titoli ATP consecutivi` : `longest time gap between two consecutive ATP titles`)
    : (isIt ? `maggiore intervallo tra prima e ultima apparizione` : `longest timespan between first and last title`);
  push(maybeTypo(t, 0.28), 'gap', 'none', pick(LEVELS).label, pick(SURFACES).label, mod);
}

// 7) age records (oldest/youngest) & weeks_at_rank — 1800
for (let i = 0; i < 900; i++) {
  const isIt = rng() < 0.38;
  const metric = rng() < 0.6 ? 'oldest' : 'youngest';
  const n = pick([1, 5, 10, 20, 50, 100]);
  const t = metric === 'oldest'
    ? (isIt ? pick([`giocatore più vecchio nella Top ${n} ranking`, `più anziano in Top ${n}`]) : pick([`oldest player in Top ${n} rankings`, `oldest Top ${n} player`]))
    : (isIt ? pick([`giocatore più giovane a vincere uno Slam`, `più giovane nella Top ${n}`]) : pick([`youngest Grand Slam champion`, `youngest player in Top ${n} rankings`]));
  push(maybeTypo(t, 0.25), metric, 'none', 'all', 'all', 'ranking_top_n');
}
for (let i = 0; i < 900; i++) {
  const isIt = rng() < 0.38;
  const d = pick(['teens', '20s', '30s', '40s']);
  const di = pick(['20 anni', '30 anni', '40 anni']);
  const t = isIt
    ? pick([`più settimane al numero 1 nei suoi ${di}`, `settimane al n. 1 nei ${di}`])
    : pick([`most weeks at World No. 1 in his ${d}`, `most weeks at #1 in his ${d}`]);
  push(maybeTypo(t, 0.25), 'weeks_at_rank', 'none', 'all', 'all', 'age_decade');
}

// 8) serve stats (aces / df / bagels / h2h) + unknown — 2500
const extraMap = [
  ['aces', ['most aces in career', 'most aces in a best-of-3 match', 'più ace in carriera', 'maggior numero di ace in una partita']],
  ['df', ['most double faults in career', 'most double faults in a season', 'più doppi falli in carriera']],
  ['bagels', ['most double bagels 6-0 6-0', 'most bagels won in career', 'più bagel 6-0 vinti']],
  ['h2h', ['Djokovic vs Nadal H2H', 'Federer vs Djokovic head to head', 'bilancio tra Sinner e Alcaraz']],
  ['unknown', ['weather in Paris today', 'tell me a joke', 'who is Alcaraz coach', 'che tempo fa a Roma', 'most Davis Cup wins', 'hello world']],
];
for (let i = 0; i < 2500; i++) {
  const [m, arr] = pick(extraMap);
  push(maybeTypo(pick(arr), 0.2), m);
}

// Shuffle deterministically
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(rng() * (i + 1));
  [rows[i], rows[j]] = [rows[j], rows[i]];
}

const out = path.join(__dirname, 'records_distilled_v2.jsonl');
fs.writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(`Generated ${rows.length} distilled rows -> ${out}`);
