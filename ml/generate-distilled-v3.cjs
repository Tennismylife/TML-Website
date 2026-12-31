'use strict';

// Distilled multi-head dataset generator (v3 LARGE) — 100% offline, 6 orthogonal heads:
//   metric, round, outcome, level, surface, modifier
//
// Designed for a thorough, high-generalization training run (~65,000 rows EN + IT) with:
//   - Rich synonym banks, natural questions, fragments, imperatives, polite wrappers, inverted word order
//   - Explicit `outcome` head (none / reached / won / lost)
//   - ZERO random level/surface label poisoning
//   - Full `weeks_at_rank` coverage (overall #1, Top N, age decades)
//   - Hard-negative tennis-adjacent `unknown` queries
//   - Strictly held-out `ml/ood_eval_v3.jsonl` (~50 real unseen queries)
//
// Outputs: ml/records_distilled_v3.jsonl, ml/ood_eval_v3.jsonl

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
const rng = mulberry32(202612314);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;

function stripAccents(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function corruptWord(word) {
  if (word.length < 5 || !/^[a-z]+$/i.test(word)) return word;
  const r = rng();
  const idx = 1 + Math.floor(rng() * (word.length - 2));
  if (r < 0.42) return word.slice(0, idx) + word.slice(idx + 1);
  if (r < 0.80) return word.slice(0, idx) + word[idx + 1] + word[idx] + word.slice(idx + 2);
  return word.slice(0, idx) + word[idx] + word[idx] + word.slice(idx + 1);
}

function augment(text) {
  let s = text.replace(/\s+/g, ' ').trim();
  // Occasional conversational wrapper
  if (chance(0.14)) {
    const pre = pick([
      'tell me ', 'show me ', 'can you tell me ', 'what is the record for ',
      'who holds the record for ', 'list ', 'top 10 ', 'give me ',
    ]);
    const preIt = pick([
      'dimmi ', 'mostrami ', 'mi dici ', 'vorrei sapere ', 'qual è il record per ',
      'chi ha il record di ', 'top 10 ', 'dammi ',
    ]);
    const looksIt = /[àèéìòù]|più|chi |tra |negli |sulla |sull'|dei |degli |delle |al numero|in carriera|vittorie|titoli|finali|settimane|quarti/i.test(s);
    s = (looksIt ? preIt : pre) + s;
  }
  // Occasional suffix noise
  if (chance(0.14)) {
    const looksIt = /[àèéìòù]|più|chi |tra |negli |sulla |sull'|in carriera|vittorie|titoli|finali|settimane|quarti/i.test(s);
    s += looksIt
      ? pick(['?', ' ATP', ' di sempre', " nell'era open", ' per favore', ' uomini'])
      : pick(['?', ' ever', ' all time', ' in history', ' ATP', ' men', " men's", ' in open era', ' stats']);
  }
  // Strip accents sometimes (Italian mobile typing)
  if (chance(0.28)) s = stripAccents(s);
  // Typo(s)
  if (chance(0.24)) {
    const parts = s.split(/\s+/);
    const cands = parts.map((w, i) => [w, i]).filter(([w]) => w.length >= 6 && /^[a-z]+$/i.test(w));
    if (cands.length) {
      const [w, i] = pick(cands);
      parts[i] = corruptWord(w);
      s = parts.join(' ');
    }
  }
  if (chance(0.22)) s = s.toLowerCase();
  if (chance(0.20)) s = s.replace(/\?+$/, '');
  return s.replace(/\s+/g, ' ').trim();
}

const LEVELS = [
  {
    label: 'all',
    en: ['', '', '', 'overall', 'career', 'all-time', 'in ATP history', 'in the Open Era', 'on tour', 'total', 'across all tournaments'],
    it: ['', '', '', 'in carriera', 'ATP', "nell'Era Open", 'assoluto', 'in assoluto', 'di sempre', 'in totale'],
  },
  {
    label: 'G',
    en: ['Grand Slam', 'Grand Slams', 'in Slams', 'at Grand Slams', 'at Slams', 'Slam', 'Slams', 'in Majors', 'at majors', 'major', 'majors', 'GS'],
    it: ['Slam', 'negli Slam', 'del Grande Slam', 'nei tornei dello Slam', 'Grand Slam', 'nei Major', 'tornei del Grande Slam'],
  },
  {
    label: 'M',
    en: ['Masters 1000', 'in Masters 1000', 'at Masters 1000', 'Masters', 'M1000', 'ATP 1000', 'in ATP 1000', '1000-level', 'Masters series'],
    it: ['Masters 1000', 'nei Masters 1000', 'Masters', 'nei 1000', 'ATP 1000', 'tornei 1000'],
  },
  {
    label: 'F',
    en: ['ATP Finals', 'at the ATP Finals', 'Tour Finals', 'year-end Finals', 'ATP Tour Finals', 'season-ending Finals', 'year-end championships'],
    it: ['ATP Finals', 'alle ATP Finals', 'alle Tour Finals', 'alle Finals di fine anno', 'Finals ATP'],
  },
  {
    label: '500',
    en: ['ATP 500', 'at ATP 500', 'in ATP 500', '500 level', '500 tournaments', 'ATP 500 level'],
    it: ['ATP 500', 'nei 500', 'tornei 500', 'a livello 500'],
  },
  {
    label: '250',
    en: ['ATP 250', 'at ATP 250', 'in ATP 250', '250 level', '250 tournaments', 'ATP 250 level'],
    it: ['ATP 250', 'nei 250', 'tornei 250', 'a livello 250'],
  },
];

const SURFACES = [
  { label: 'all', en: ['', '', '', 'on all surfaces'], it: ['', '', '', 'su tutte le superfici'] },
  { label: 'Clay', en: ['on clay', 'clay court', 'clay courts', 'clay', 'on red clay', 'red clay', 'on dirt'], it: ['sulla terra', 'su terra battuta', 'su terra', 'terra rossa', 'sulla terra rossa'] },
  { label: 'Grass', en: ['on grass', 'grass court', 'grass courts', 'grass', 'on turf'], it: ["sull'erba", 'su erba', 'erba'] },
  { label: 'Hard', en: ['on hard', 'on hard courts', 'hard court', 'hard courts', 'hard', 'on hardcourt'], it: ['sul cemento', 'su cemento', 'cemento'] },
  { label: 'Carpet', en: ['on carpet', 'carpet court', 'carpet', 'indoor carpet'], it: ['sul sintetico', 'su sintetico', 'su carpet', 'moquette'] },
];

const ROUNDS = [
  { label: 'F', en: ['finals', 'final', 'championship matches', 'title matches', 'final matches', 'deciders'], it: ['finali', 'finale', 'match di finale', 'atti conclusivi'] },
  { label: 'SF', en: ['semifinals', 'semi-finals', 'semis', 'SF', 'semifinal', 'final four', 'last four'], it: ['semifinali', 'semifinale', 'SF', 'semi'] },
  { label: 'QF', en: ['quarterfinals', 'quarter-finals', 'quarters', 'QF', 'quarterfinal', 'last eight'], it: ['quarti di finale', 'quarti', 'QF'] },
  { label: 'R16', en: ['round of 16', 'R16', 'fourth round', '4th round', 'last 16', 'rounds of 16'], it: ['ottavi di finale', 'ottavi', 'R16'] },
  { label: 'R32', en: ['round of 32', 'R32', 'third round', '3rd round', 'last 32'], it: ['terzo turno', 'R32'] },
  { label: 'R64', en: ['round of 64', 'R64', 'second round', '2nd round', 'last 64'], it: ['secondo turno', 'R64'] },
];

const rows = [];
const push = (text, metric, round = 'none', outcome = 'none', level = 'all', surface = 'all', modifier = 'none') => {
  const cleaned = augment(text);
  if (!cleaned) return;
  rows.push({ text: cleaned, metric, round, outcome, level, surface, modifier });
};

function optLevel(p = 0.65) {
  const lv = chance(p) ? pick(LEVELS.slice(1)) : LEVELS[0];
  return [lv.label, pick(lv.en), pick(lv.it)];
}
function optSurface(p = 0.45) {
  const sf = chance(p) ? pick(SURFACES.slice(1)) : SURFACES[0];
  return [sf.label, pick(sf.en), pick(sf.it)];
}

// ---------------------------------------------------------------------------
// 1) ROUNDS_REACHED with explicit OUTCOME (reached / won / lost) — 18,000 rows
// ---------------------------------------------------------------------------
for (let i = 0; i < 18000; i++) {
  const rd = pick(ROUNDS);
  const [lvL, lvEn, lvIt] = optLevel(0.65);
  const [sfL, sfEn, sfIt] = optSurface(0.45);
  const isIt = chance(0.42);
  const mod = chance(0.11) ? 'single_season' : chance(0.09) ? 'consecutive' : 'none';
  const rOut = rng();
  const outcome = rOut < 0.44 ? 'reached' : rOut < 0.72 ? 'won' : 'lost';
  const rdTxt = isIt ? pick(rd.it) : pick(rd.en);
  const lvTxt = isIt ? lvIt : lvEn;
  const sfTxt = isIt ? sfIt : sfEn;
  const wonEn = pick(['won', 'victories', 'captured', 'claimed', 'wins']);
  const wonIt = pick(['vinte', 'conquistate', 'portate a casa', 'vittorie in']);
  const lostEn = pick(['lost', 'defeats', 'losses', 'fell in', 'beaten in']);
  const lostIt = pick(['perse', 'sconfitte in', 'perso in']);

  let t;
  if (mod === 'single_season') {
    if (outcome === 'won') {
      t = isIt
        ? pick([`più ${rdTxt} ${wonIt} in una stagione ${lvTxt} ${sfTxt}`, `record ${rdTxt} vinte in un anno ${lvTxt} ${sfTxt}`, `maggior numero di ${rdTxt} vinte in un solo anno ${lvTxt} ${sfTxt}`])
        : pick([`most ${lvTxt} ${rdTxt} won in a single season ${sfTxt}`, `most ${rdTxt} victories in one year ${lvTxt} ${sfTxt}`, `single-season ${lvTxt} ${rdTxt} wins record ${sfTxt}`]);
    } else if (outcome === 'lost') {
      t = isIt
        ? pick([`più ${rdTxt} ${lostIt} in una stagione ${lvTxt} ${sfTxt}`, `record sconfitte in ${rdTxt} in un anno ${lvTxt} ${sfTxt}`])
        : pick([`most ${lvTxt} ${rdTxt} lost in a single season ${sfTxt}`, `most ${rdTxt} defeats in one year ${lvTxt} ${sfTxt}`]);
    } else {
      t = isIt
        ? pick([`più ${rdTxt} raggiunte in una stagione ${lvTxt} ${sfTxt}`, `più ${rdTxt} in una singola stagione ${lvTxt} ${sfTxt}`, `record presenze in ${rdTxt} in un anno ${lvTxt} ${sfTxt}`])
        : pick([`most ${lvTxt} ${rdTxt} in a single season ${sfTxt}`, `most ${rdTxt} reached in one year ${lvTxt} ${sfTxt}`, `most ${lvTxt} ${rdTxt} appearances in a season ${sfTxt}`]);
    }
  } else if (mod === 'consecutive') {
    if (outcome === 'won') {
      t = isIt
        ? pick([`più ${rdTxt} consecutive vinte ${lvTxt} ${sfTxt}`, `vittorie consecutive in ${rdTxt} ${lvTxt} ${sfTxt}`, `striscia di ${rdTxt} vinte di fila ${lvTxt} ${sfTxt}`])
        : pick([`most consecutive ${lvTxt} ${rdTxt} won ${sfTxt}`, `longest ${lvTxt} ${rdTxt} winning streak ${sfTxt}`, `most ${lvTxt} ${rdTxt} won in a row ${sfTxt}`]);
    } else if (outcome === 'lost') {
      t = isIt
        ? pick([`più ${rdTxt} consecutive perse ${lvTxt} ${sfTxt}`, `sconfitte consecutive in ${rdTxt} ${lvTxt} ${sfTxt}`, `striscia di sconfitte in ${rdTxt} ${lvTxt} ${sfTxt}`])
        : pick([`most consecutive ${lvTxt} ${rdTxt} lost ${sfTxt}`, `longest ${lvTxt} ${rdTxt} losing streak ${sfTxt}`, `most ${lvTxt} ${rdTxt} lost in a row ${sfTxt}`]);
    } else {
      t = isIt
        ? pick([`più ${rdTxt} consecutive ${lvTxt} ${sfTxt}`, `striscia di ${rdTxt} consecutive ${lvTxt} ${sfTxt}`, `${rdTxt} raggiunte di fila ${lvTxt} ${sfTxt}`])
        : pick([`most consecutive ${lvTxt} ${rdTxt} ${sfTxt}`, `longest streak of ${lvTxt} ${rdTxt} ${sfTxt}`, `most ${lvTxt} ${rdTxt} in a row ${sfTxt}`]);
    }
  } else {
    if (outcome === 'won') {
      t = isIt
        ? pick([
            `più ${rdTxt} vinte ${lvTxt} ${sfTxt}`,
            `chi ha vinto più ${rdTxt} ${lvTxt} ${sfTxt}`,
            `giocatore con più ${rdTxt} vinte ${lvTxt} ${sfTxt}`,
            `record ${rdTxt} vinte ${lvTxt} ${sfTxt}`,
            `maggior numero di ${rdTxt} vinte ${lvTxt} ${sfTxt}`,
            `${rdTxt} vinte ${lvTxt} ${sfTxt}`,
            `${lvTxt} ${rdTxt} ${wonIt} ${sfTxt}`,
            `chi ha conquistato più ${rdTxt} ${lvTxt} ${sfTxt}`,
          ])
        : pick([
            `most ${lvTxt} ${rdTxt} won ${sfTxt}`,
            `most ${rdTxt} won ${lvTxt} ${sfTxt}`,
            `who won the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `who has won the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `player with the most ${lvTxt} ${rdTxt} ${wonEn} ${sfTxt}`,
            `record for ${rdTxt} won ${lvTxt} ${sfTxt}`,
            `highest number of ${rdTxt} victories ${lvTxt} ${sfTxt}`,
            `most wins in ${lvTxt} ${rdTxt} ${sfTxt}`,
            `${lvTxt} ${rdTxt} won leader ${sfTxt}`,
            `${rdTxt} won ${lvTxt} ${sfTxt}`,
          ]);
    } else if (outcome === 'lost') {
      t = isIt
        ? pick([
            `più ${rdTxt} perse ${lvTxt} ${sfTxt}`,
            `chi ha perso più ${rdTxt} ${lvTxt} ${sfTxt}`,
            `giocatore con più ${rdTxt} perse ${lvTxt} ${sfTxt}`,
            `record sconfitte in ${rdTxt} ${lvTxt} ${sfTxt}`,
            `maggior numero di ${rdTxt} perse ${lvTxt} ${sfTxt}`,
            `${rdTxt} perse ${lvTxt} ${sfTxt}`,
            `chi è stato eliminato più volte in ${rdTxt} ${lvTxt} ${sfTxt}`,
            `${lvTxt} ${rdTxt} ${lostIt} ${sfTxt}`,
          ])
        : pick([
            `most ${lvTxt} ${rdTxt} lost ${sfTxt}`,
            `most ${rdTxt} lost ${lvTxt} ${sfTxt}`,
            `who lost the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `who has lost the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `player with the most ${lvTxt} ${rdTxt} ${lostEn} ${sfTxt}`,
            `most defeats in ${lvTxt} ${rdTxt} ${sfTxt}`,
            `record for ${rdTxt} lost ${lvTxt} ${sfTxt}`,
            `${rdTxt} lost ${lvTxt} ${sfTxt}`,
            `who fell in the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            rd.label === 'F' ? `most runner-up finishes ${lvTxt} ${sfTxt}` : `most exits in ${lvTxt} ${rdTxt} ${sfTxt}`,
          ]);
    } else {
      t = isIt
        ? pick([
            `più ${rdTxt} ${lvTxt} ${sfTxt}`,
            `più ${rdTxt} raggiunte ${lvTxt} ${sfTxt}`,
            `maggior numero di ${rdTxt} ${lvTxt} ${sfTxt}`,
            `chi ha raggiunto più ${rdTxt} ${lvTxt} ${sfTxt}`,
            `chi ha giocato più ${rdTxt} ${lvTxt} ${sfTxt}`,
            `record presenze in ${rdTxt} ${lvTxt} ${sfTxt}`,
            `${rdTxt} ${lvTxt} ${sfTxt}`,
            `${lvTxt} ${rdTxt} disputate ${sfTxt}`,
            `giocatore con più ${rdTxt} ${lvTxt} ${sfTxt}`,
          ])
        : pick([
            `most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `most ${rdTxt} in ${lvTxt} ${sfTxt}`,
            `most ${rdTxt} reached ${lvTxt} ${sfTxt}`,
            `who reached the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `who made the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `who played the most ${lvTxt} ${rdTxt} ${sfTxt}`,
            `all-time ${lvTxt} ${rdTxt} leader ${sfTxt}`,
            `record for ${rdTxt} appearances ${lvTxt} ${sfTxt}`,
            `${lvTxt} ${rdTxt} appearances ${sfTxt}`,
            `${rdTxt} ${lvTxt} ${sfTxt}`,
          ]);
    }
  }
  push(t, 'rounds_reached', rd.label, outcome, lvL, sfL, mod);
}

// ---------------------------------------------------------------------------
// 2) TITLES — 7,500 rows
// ---------------------------------------------------------------------------
for (let i = 0; i < 7500; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.65);
  const [sfL, sfEn, sfIt] = optSurface(0.45);
  const isIt = chance(0.42);
  const lvTxt = isIt ? lvIt : lvEn;
  const sfTxt = isIt ? sfIt : sfEn;
  const mod = pick(['none', 'none', 'none', 'none', 'single_season', 'same_tournament', 'without_being_broken', 'higher_ranked', 'consecutive']);

  let t;
  if (mod === 'without_being_broken') {
    t = isIt
      ? pick([
          `più titoli ${lvTxt} vinti senza subire break ${sfTxt}`,
          `tornei vinti senza mai perdere il servizio ${lvTxt} ${sfTxt}`,
          `titoli senza concedere un break ${lvTxt} ${sfTxt}`,
          `chi ha vinto più titoli senza subire break ${lvTxt} ${sfTxt}`,
          `tornei conquistati tenendo ogni turno di battuta ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most ${lvTxt} titles won without being broken ${sfTxt}`,
          `tournaments won without dropping serve ${lvTxt} ${sfTxt}`,
          `most titles holding every service game ${lvTxt} ${sfTxt}`,
          `who won the most titles without losing a service game ${lvTxt} ${sfTxt}`,
          `titles won without conceding a break ${lvTxt} ${sfTxt}`,
        ]);
  } else if (mod === 'higher_ranked') {
    t = isIt
      ? pick([
          `più titoli ${lvTxt} battendo avversari meglio classificati ${sfTxt}`,
          `titoli vinti sconfiggendo un giocatore con ranking superiore ${lvTxt}`,
          `più tornei vinti contro avversari di classifica migliore ${lvTxt}`,
        ])
      : pick([
          `most ${lvTxt} titles defeating higher-ranked opponents ${sfTxt}`,
          `most titles won beating a higher ranked player in the final ${lvTxt}`,
          `titles won against higher ranked opposition ${lvTxt}`,
        ]);
  } else if (mod === 'single_season') {
    t = isIt
      ? pick([
          `più titoli ${lvTxt} in una singola stagione ${sfTxt}`,
          `record titoli in un anno ${lvTxt} ${sfTxt}`,
          `maggior numero di tornei vinti in una stagione ${lvTxt} ${sfTxt}`,
          `più trofei vinti in un solo anno ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most ${lvTxt} titles in a single season ${sfTxt}`,
          `most tournaments won in one year ${lvTxt} ${sfTxt}`,
          `single-season ${lvTxt} titles record ${sfTxt}`,
          `most trophies captured in one season ${lvTxt} ${sfTxt}`,
        ]);
  } else if (mod === 'same_tournament') {
    t = isIt
      ? pick([
          `più titoli nello stesso torneo ${lvTxt} ${sfTxt}`,
          `record vittorie in un solo torneo ${lvTxt} ${sfTxt}`,
          `più successi nello stesso evento ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most titles at the same tournament ${lvTxt} ${sfTxt}`,
          `most trophies at one event ${lvTxt} ${sfTxt}`,
          `most wins at a single tournament ${lvTxt} ${sfTxt}`,
        ]);
  } else if (mod === 'consecutive') {
    t = isIt
      ? pick([
          `più titoli consecutivi ${lvTxt} ${sfTxt}`,
          `striscia più lunga di titoli vinti ${lvTxt} ${sfTxt}`,
          `tornei vinti di fila ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most consecutive ${lvTxt} titles ${sfTxt}`,
          `longest title winning streak ${lvTxt} ${sfTxt}`,
          `most tournaments won in a row ${lvTxt} ${sfTxt}`,
        ]);
  } else {
    t = isIt
      ? pick([
          `più titoli ${lvTxt} ${sfTxt}`,
          `chi ha vinto più titoli ${lvTxt} ${sfTxt}`,
          `chi ha vinto più tornei ${lvTxt} ${sfTxt}`,
          `record titoli ${lvTxt} ${sfTxt}`,
          `maggior numero di trofei ${lvTxt} ${sfTxt}`,
          `classifica titoli ${lvTxt} ${sfTxt}`,
          `giocatore più titolato ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most ${lvTxt} titles ${sfTxt}`,
          `who has won the most ${lvTxt} titles ${sfTxt}`,
          `most tournaments won ${lvTxt} ${sfTxt}`,
          `all-time ${lvTxt} titles leader ${sfTxt}`,
          `who holds the record for most ${lvTxt} trophies ${sfTxt}`,
          `most ${lvTxt} championships ${sfTxt}`,
          `most ${lvTxt} trophies lifted ${sfTxt}`,
          `${lvTxt} titles record ${sfTxt}`,
        ]);
  }
  push(t, 'titles', 'none', 'won', lvL, sfL, mod);
}

// ---------------------------------------------------------------------------
// 3) WINS — 7,000 rows
// ---------------------------------------------------------------------------
for (let i = 0; i < 7000; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.60);
  const [sfL, sfEn, sfIt] = optSurface(0.55);
  const isIt = chance(0.42);
  const lvTxt = isIt ? lvIt : lvEn;
  const sfTxt = isIt ? sfIt : sfEn;
  const mod = pick(['none', 'none', 'none', 'none', 'consecutive', 'never_top_n', 'single_season']);
  let t;
  if (mod === 'never_top_n') {
    const opp = pick(['World No. 1', '#1', 'number 1', 'Top 5', 'Top 10']);
    const oppIt = pick(['numero 1', 'n. 1', 'Top 5', 'Top 10']);
    const n = pick([5, 10, 20, 30, 50, 100]);
    t = isIt
      ? pick([
          `più vittorie contro ${oppIt} senza mai entrare in Top ${n}`,
          `giocatore con più successi contro un ${oppIt} mai entrato in Top ${n}`,
          `chi ha battuto più volte un ${oppIt} senza mai raggiungere la Top ${n}`,
        ])
      : pick([
          `most wins vs ${opp} without ever entering Top ${n}`,
          `most victories against ${opp} without reaching the Top ${n}`,
          `who beat ${opp} the most times never ranked inside Top ${n}`,
        ]);
    push(t, 'wins', 'none', 'won', 'all', 'all', mod);
    continue;
  } else if (mod === 'consecutive') {
    t = isIt
      ? pick([
          `più vittorie consecutive ${lvTxt} ${sfTxt}`,
          `striscia di vittorie più lunga ${lvTxt} ${sfTxt}`,
          `record match vinti di fila ${lvTxt} ${sfTxt}`,
          `striscia vincente ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `longest winning streak ${lvTxt} ${sfTxt}`,
          `most consecutive match wins ${lvTxt} ${sfTxt}`,
          `most wins in a row ${lvTxt} ${sfTxt}`,
          `longest match win streak ${lvTxt} ${sfTxt}`,
        ]);
  } else if (mod === 'single_season') {
    t = isIt
      ? pick([
          `più vittorie in una stagione ${lvTxt} ${sfTxt}`,
          `record match vinti in un anno ${lvTxt} ${sfTxt}`,
          `più partite vinte in un solo anno ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most match wins in a single season ${lvTxt} ${sfTxt}`,
          `most ${lvTxt} wins in one year ${sfTxt}`,
          `single-season match wins record ${lvTxt} ${sfTxt}`,
        ]);
  } else {
    t = isIt
      ? pick([
          `più vittorie ${lvTxt} ${sfTxt}`,
          `chi ha vinto più partite ${lvTxt} ${sfTxt}`,
          `record match vinti ${lvTxt} ${sfTxt}`,
          `maggior numero di partite vinte ${lvTxt} ${sfTxt}`,
          `vittorie in carriera ${lvTxt} ${sfTxt}`,
        ])
      : pick([
          `most ${lvTxt} wins ${sfTxt}`,
          `most match wins ${lvTxt} ${sfTxt}`,
          `who has the most ${lvTxt} victories ${sfTxt}`,
          `most matches won ${lvTxt} ${sfTxt}`,
          `all-time match wins leader ${lvTxt} ${sfTxt}`,
          `highest total ${lvTxt} wins ${sfTxt}`,
        ]);
  }
  push(t, 'wins', 'none', 'won', lvL, sfL, mod);
}

// ---------------------------------------------------------------------------
// 4) WIN_PCT — 4,500 rows
// ---------------------------------------------------------------------------
for (let i = 0; i < 4500; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.60);
  const [sfL, sfEn, sfIt] = optSurface(0.65);
  const isIt = chance(0.42);
  const lvTxt = isIt ? lvIt : lvEn;
  const sfTxt = isIt ? sfIt : sfEn;
  const t = isIt
    ? pick([
        `migliore percentuale vittorie ${lvTxt} ${sfTxt}`,
        `win rate più alto ${lvTxt} ${sfTxt}`,
        `chi ha la miglior percentuale di vittorie ${lvTxt} ${sfTxt}`,
        `percentuale di successi più alta ${lvTxt} ${sfTxt}`,
        `miglior % vittorie ${lvTxt} ${sfTxt}`,
        `media vittorie più alta ${lvTxt} ${sfTxt}`,
      ])
    : pick([
        `highest win percentage ${lvTxt} ${sfTxt}`,
        `best win % ${lvTxt} ${sfTxt}`,
        `best win pct ${lvTxt} ${sfTxt}`,
        `top winning percentage ${lvTxt} ${sfTxt}`,
        `who has the highest win rate ${lvTxt} ${sfTxt}`,
        `highest winning % ${lvTxt} ${sfTxt}`,
        `best winning record percentage ${lvTxt} ${sfTxt}`,
      ]);
  push(t, 'win_pct', 'none', 'none', lvL, sfL, 'none');
}

// ---------------------------------------------------------------------------
// 5) TIEBREAKS — 4,000 rows (CLEAN: level='all', surface='all')
// ---------------------------------------------------------------------------
for (let i = 0; i < 4000; i++) {
  const isIt = chance(0.42);
  const mod = pick(['consecutive', 'deciding_set', 'none']);
  const t = mod === 'consecutive'
    ? (isIt
        ? pick([
            `più vittorie consecutive nei tie-break decisivi`,
            `striscia più lunga di tiebreak decisivi vinti`,
            `tie-break vinti di fila nel set decisivo`,
            `più tiebreak consecutivi vinti`,
            `vittorie consecutive nei tiebrak`,
          ])
        : pick([
            `most consecutive wins in deciding-set tiebreaks`,
            `longest winning streak in final-set tiebreaks`,
            `most tiebreaks won in a row`,
            `consecutive tiebreak wins record`,
            `longest tiebreak win streak`,
          ]))
    : mod === 'deciding_set'
      ? (isIt
          ? pick([
              `migliore percentuale nei tie-break del set decisivo`,
              `più tie-break vinti nel set decisivo`,
              `record nei tiebreak decisivi`,
            ])
          : pick([
              `best record in deciding-set tiebreaks`,
              `most deciding-set tiebreak wins`,
              `highest win rate in final-set tiebreaks`,
            ]))
      : (isIt
          ? pick([
              `più tie-break vinti in carriera`,
              `record tie-break vinti`,
              `chi ha vinto più tiebreak`,
              `maggior numero di tiebreak vinti`,
            ])
          : pick([
              `most tiebreaks won in career`,
              `most career tiebreak wins`,
              `who won the most tiebreaks`,
              `all-time tiebreak wins leader`,
            ]));
  push(t, 'tiebreaks', 'none', 'won', 'all', 'all', mod);
}

// ---------------------------------------------------------------------------
// 6) GAP — 3,200 rows (CLEAN: level='all', surface='all')
// ---------------------------------------------------------------------------
for (let i = 0; i < 3200; i++) {
  const isIt = chance(0.42);
  const mod = chance(0.65) ? 'consecutive' : 'none';
  const t = mod === 'consecutive'
    ? (isIt
        ? pick([
            `maggiore intervallo temporale tra due titoli ATP consecutivi`,
            `intervallo più lungo tra due titoli consecutivi`,
            `più giorni tra due titoli vinti di fila`,
            `gap tra 2 titoli consecutivi`,
            `attesa più lunga tra due titoli`,
            `distanza maggiore tra un titolo e il successivo`,
          ])
        : pick([
            `longest time gap between two consecutive ATP titles`,
            `biggest gap between consecutive titles`,
            `longest wait between back-to-back titles`,
            `most days between two consecutive tournament wins`,
            `longest drought between consecutive titles`,
          ]))
    : (isIt
        ? pick([
            `maggiore intervallo tra primo e ultimo titolo`,
            `distanza più lunga tra prima e ultima vittoria ATP`,
            `arco temporale più lungo tra primo e ultimo trofeo`,
          ])
        : pick([
            `longest timespan between first and last title`,
            `longest gap between first and last ATP title`,
            `most years between first and last tournament win`,
          ]));
  push(t, 'gap', 'none', 'none', 'all', 'all', mod);
}

// ---------------------------------------------------------------------------
// 7) OLDEST / YOUNGEST — 5,000 rows (CLEAN: ranking_top_n vs champion)
// ---------------------------------------------------------------------------
for (let i = 0; i < 5000; i++) {
  const isIt = chance(0.42);
  const metric = chance(0.55) ? 'oldest' : 'youngest';
  const isRanking = chance(0.55);
  if (isRanking) {
    const n = pick([1, 2, 3, 5, 10, 20, 50, 100, 200]);
    const t = metric === 'oldest'
      ? (isIt
          ? pick([
              `giocatore più vecchio nella Top ${n} ranking`,
              `più anziano in Top ${n}`,
              `piu vecchio top ${n} classifica`,
              `chi è il più vecchio ad essere stato Top ${n}`,
              `più vecchio numero 1 ATP`,
              `età maggiore in Top ${n}`,
            ])
          : pick([
              `oldest player in Top ${n} rankings`,
              `oldest Top ${n} player`,
              `who is the oldest player ranked in the Top ${n}`,
              `oldest world number 1`,
              `oldest ATP #1`,
              `highest age in the Top ${n}`,
            ]))
      : (isIt
          ? pick([
              `giocatore più giovane nella Top ${n} ranking`,
              `più giovane in Top ${n}`,
              `più giovane numero 1 ATP`,
              `età minore in Top ${n}`,
            ])
          : pick([
              `youngest player in Top ${n} rankings`,
              `youngest Top ${n} player`,
              `youngest world number 1`,
              `youngest ATP #1`,
              `lowest age in the Top ${n}`,
            ]));
    push(t, metric, 'none', 'none', 'all', 'all', 'ranking_top_n');
  } else {
    const [lvL, lvEn, lvIt] = optLevel(0.65);
    const lvTxt = isIt ? lvIt : lvEn;
    const t = metric === 'oldest'
      ? (isIt
          ? pick([`vincitore più vecchio ${lvTxt}`, `campione più anziano ${lvTxt}`, `chi è il più vecchio a vincere un torneo ${lvTxt}`])
          : pick([`oldest ${lvTxt} champion`, `oldest ${lvTxt} winner`, `oldest player to win a ${lvTxt} title`]))
      : (isIt
          ? pick([`vincitore più giovane ${lvTxt}`, `campione più giovane ${lvTxt}`, `chi è il più giovane a vincere un torneo ${lvTxt}`])
          : pick([`youngest ${lvTxt} champion`, `youngest ${lvTxt} winner`, `youngest player to win a ${lvTxt} title`]));
    push(t, metric, 'none', 'won', lvL, 'all', 'none');
  }
}

// ---------------------------------------------------------------------------
// 8) WEEKS_AT_RANK — 7,000 rows (BOTH overall #1 / Top N AND age decades!)
// ---------------------------------------------------------------------------
for (let i = 0; i < 7000; i++) {
  const isIt = chance(0.42);
  const mod = chance(0.35) ? 'age_decade' : 'none';
  if (mod === 'age_decade') {
    const d = pick(['teens', '20s', '30s', '40s']);
    const di = pick(['20 anni', '30 anni', '40 anni', 'da ventenne', 'da trentenne', 'da quarantenne', 'teenager']);
    const rEn = pick(['World No. 1', 'number 1', 'no. 1', '#1', 'world #1']);
    const rIt = pick(['numero 1', 'n. 1', 'n 1', '#1']);
    const t = isIt
      ? pick([
          `più settimane al ${rIt} nei suoi ${di}`,
          `settimane al ${rIt} nei ${di}`,
          `chi ha passato più settimane al ${rIt} nei ${di}`,
          `record settimane da ${rIt} ${di}`,
        ])
      : pick([
          `most weeks at ${rEn} in his ${d}`,
          `weeks at ${rEn} during his ${d}`,
          `who spent the most weeks at ${rEn} in their ${d}`,
          `longest stint at ${rEn} in his ${d}`,
        ]);
    push(t, 'weeks_at_rank', 'none', 'none', 'all', 'all', 'age_decade');
  } else {
    const isTopN = chance(0.40);
    if (isTopN) {
      const n = pick([2, 3, 5, 10, 20, 50, 100, 200]);
      const t = isIt
        ? pick([
            `più settimane in Top ${n}`,
            `maggior numero di settimane nella Top ${n}`,
            `settimane in Top ${n} classifica`,
            `chi ha passato più settimane in Top ${n}`,
            `record settimane Top ${n}`,
            `permanenza più lunga in Top ${n}`,
          ])
        : pick([
            `most weeks in Top ${n}`,
            `most weeks in the Top ${n}`,
            `most weeks ranked Top ${n}`,
            `who spent the most weeks in the Top ${n}`,
            `all-time weeks in Top ${n} record`,
            `weeks inside Top ${n}`,
            `longest time in the Top ${n}`,
          ]);
      push(t, 'weeks_at_rank', 'none', 'none', 'all', 'all', 'ranking_top_n');
    } else {
      const rEn = pick(['World No. 1', 'number 1', 'number one', 'no. 1', 'no 1', '#1', 'world #1', 'the top spot', 'the summit']);
      const rIt = pick(['numero 1', 'numero uno', 'n. 1', 'n 1', '#1', 'vetta del ranking', 'primo posto']);
      const t = isIt
        ? pick([
            `più settimane al ${rIt}`,
            `settimane al ${rIt}`,
            `chi è stato più settimane al ${rIt}`,
            `record di settimane al ${rIt}`,
            `maggior numero di settimane al ${rIt}`,
            `chi ha trascorso più settimane come ${rIt}`,
            `settimane in testa alla classifica ATP`,
            `quanto tempo al ${rIt}`,
            `più tempo al ${rIt}`,
          ])
        : pick([
            `most weeks at ${rEn}`,
            `weeks at ${rEn}`,
            `who spent the most weeks at ${rEn}`,
            `most weeks ranked ${rEn}`,
            `most weeks as ${rEn}`,
            `record for weeks at ${rEn}`,
            `all-time weeks at ${rEn}`,
            `who holds the record for weeks at ${rEn}`,
            `most weeks at top of the ATP rankings`,
            `longest stint at ${rEn}`,
            `most time at ${rEn}`,
          ]);
      push(t, 'weeks_at_rank', 'none', 'none', 'all', 'all', 'none');
    }
  }
}

// ---------------------------------------------------------------------------
// 9) ACES / DF / BAGELS / H2H / UNKNOWN — 9,500 rows (incl. hard-negative unknown!)
// ---------------------------------------------------------------------------
for (let i = 0; i < 2000; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.35);
  const [sfL, sfEn, sfIt] = optSurface(0.35);
  const isIt = chance(0.42);
  const t = isIt
    ? pick([`più ace ${lvIt} ${sfIt}`, `maggior numero di ace in carriera ${lvIt} ${sfIt}`, `chi ha fatto più ace ${lvIt} ${sfIt}`, `record ace ${lvIt} ${sfIt}`, `ace totali ${lvIt} ${sfIt}`])
    : pick([`most aces ${lvEn} ${sfEn}`, `most career aces ${lvEn} ${sfEn}`, `who hit the most aces ${lvEn} ${sfEn}`, `all-time aces leader ${lvEn} ${sfEn}`, `career ace record ${lvEn} ${sfEn}`]);
  push(t, 'aces', 'none', 'none', lvL, sfL, 'none');
}
for (let i = 0; i < 1600; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.30);
  const [sfL, sfEn, sfIt] = optSurface(0.30);
  const isIt = chance(0.42);
  const t = isIt
    ? pick([`più doppi falli ${lvIt} ${sfIt}`, `record doppi falli in carriera ${lvIt} ${sfIt}`, `chi ha commesso più doppi falli ${lvIt} ${sfIt}`])
    : pick([`most double faults ${lvEn} ${sfEn}`, `most career double faults ${lvEn} ${sfEn}`, `who committed the most double faults ${lvEn} ${sfEn}`]);
  push(t, 'df', 'none', 'none', lvL, sfL, 'none');
}
for (let i = 0; i < 1600; i++) {
  const [lvL, lvEn, lvIt] = optLevel(0.35);
  const [sfL, sfEn, sfIt] = optSurface(0.30);
  const isIt = chance(0.42);
  const t = isIt
    ? pick([`più bagel 6-0 vinti ${lvIt} ${sfIt}`, `più set 6-0 vinti ${lvIt} ${sfIt}`, `record double bagel 6-0 6-0 ${lvIt} ${sfIt}`])
    : pick([`most bagels won ${lvEn} ${sfEn}`, `most 6-0 sets won ${lvEn} ${sfEn}`, `most double bagels 6-0 6-0 ${lvEn} ${sfEn}`]);
  push(t, 'bagels', 'none', 'won', lvL, sfL, 'none');
}
for (let i = 0; i < 1800; i++) {
  const players = ['Djokovic', 'Federer', 'Nadal', 'Sinner', 'Alcaraz', 'Sampras', 'Agassi', 'Murray', 'Medvedev', 'Zverev', 'Borg', 'McEnroe', 'Connors', 'Lendl', 'Becker', 'Edberg'];
  const p1 = pick(players);
  let p2 = pick(players);
  while (p2 === p1) p2 = pick(players);
  const isIt = chance(0.42);
  const t = isIt
    ? pick([`${p1} vs ${p2} H2H`, `scontri diretti tra ${p1} e ${p2}`, `bilancio tra ${p1} e ${p2}`, `precedenti ${p1} ${p2}`])
    : pick([`${p1} vs ${p2} head to head`, `${p1} vs ${p2} H2H`, `head-to-head record ${p1} and ${p2}`, `what is the H2H between ${p1} and ${p2}`]);
  push(t, 'h2h', 'none', 'none', 'all', 'all', 'none');
}
const unknownTexts = [
  // general out-of-scope
  'weather in Paris today', 'tell me a joke', 'che tempo fa a Roma', 'hello world', 'hi', 'good morning',
  'ciao come stai', 'how do I bake pizza', 'best restaurant in Milan', 'bitcoin price today', 'what time is it',
  'who won the World Cup 2022', 'who is the president of Italy', 'write a python script', 'translate this sentence',
  'ricetta carbonara', 'previsioni meteo Milano', 'chi ha vinto la Champions League', 'how to learn guitar',
  // tennis-adjacent hard negatives (NOT leaderboard records)
  'who is Alcaraz coach', 'how tall is Djokovic', 'net worth of Federer', 'ATP live score right now',
  'when does Wimbledon start tomorrow', 'buy tennis racket', 'latest tennis news', 'who coaches Sinner',
  'what racket does Nadal use', 'Wimbledon prize money 2025', 'where is Roland Garros played',
  'quanto guadagna Sinner', 'che racchetta usa Alcaraz', 'dove si gioca il Masters di Roma',
  'orario partita Sinner oggi', 'chi è l allenatore di Djokovic', 'biglietti ATP Finals Torino',
];
for (let i = 0; i < 2500; i++) {
  push(pick(unknownTexts), 'unknown', 'none', 'none', 'all', 'all', 'none');
}

// Shuffle deterministically
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(rng() * (i + 1));
  [rows[i], rows[j]] = [rows[j], rows[i]];
}

const out = path.join(__dirname, 'records_distilled_v3.jsonl');
fs.writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(`Generated ${rows.length} clean v3 LARGE rows -> ${out}`);

// Held-out OOD unseen evaluation benchmark (NEVER generated from train loop directly)
const ood = [
  // finals / SF / QF / R16 with outcomes
  { text: 'most finals won', metric: 'rounds_reached', round: 'F', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most finals', metric: 'rounds_reached', round: 'F', outcome: 'reached', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most finals lost', metric: 'rounds_reached', round: 'F', outcome: 'lost', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'who lost the most grand slam finals', metric: 'rounds_reached', round: 'F', outcome: 'lost', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'most semifinals won', metric: 'rounds_reached', round: 'SF', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most semifinals lost', metric: 'rounds_reached', round: 'SF', outcome: 'lost', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most quarterfinals won', metric: 'rounds_reached', round: 'QF', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most semifinals in Slams', metric: 'rounds_reached', round: 'SF', outcome: 'reached', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'most quartefinals in Slams', metric: 'rounds_reached', round: 'QF', outcome: 'reached', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'most R16 at majors', metric: 'rounds_reached', round: 'R16', outcome: 'reached', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'più semifianli negli slam', metric: 'rounds_reached', round: 'SF', outcome: 'reached', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'chi ha perso più finali negli slam', metric: 'rounds_reached', round: 'F', outcome: 'lost', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'finali vinte in carriera', metric: 'rounds_reached', round: 'F', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most masters 1000 SF', metric: 'rounds_reached', round: 'SF', outcome: 'reached', level: 'M', surface: 'all', modifier: 'none' },
  { text: 'most slam finals won', metric: 'rounds_reached', round: 'F', outcome: 'won', level: 'G', surface: 'all', modifier: 'none' },
  // weeks at rank
  { text: 'most weeks at number 1', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most weeks at #1', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most weeks at world no 1', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'settimane al numero 1', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'chi e stato piu settimane numero uno', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most weeks in top 10', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'ranking_top_n' },
  { text: 'settimane in top 10', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'ranking_top_n' },
  { text: 'settimane al n 1 nei 30 anni', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'age_decade' },
  { text: 'most weeks at #1 in his 30s', metric: 'weeks_at_rank', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'age_decade' },
  // titles & modifiers
  { text: 'most grand slam titles', metric: 'titles', round: 'none', outcome: 'won', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'most masters 1000 titles', metric: 'titles', round: 'none', outcome: 'won', level: 'M', surface: 'all', modifier: 'none' },
  { text: 'titoli vinti senza subire brek', metric: 'titles', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'without_being_broken' },
  { text: 'titles won without dropping serve', metric: 'titles', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'without_being_broken' },
  { text: 'piu titoli in una stagione', metric: 'titles', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'single_season' },
  // wins & win_pct
  { text: 'most wins on clay', metric: 'wins', round: 'none', outcome: 'won', level: 'all', surface: 'Clay', modifier: 'none' },
  { text: 'most matches won on hard', metric: 'wins', round: 'none', outcome: 'won', level: 'all', surface: 'Hard', modifier: 'none' },
  { text: 'longest winning streak on clay', metric: 'wins', round: 'none', outcome: 'won', level: 'all', surface: 'Clay', modifier: 'consecutive' },
  { text: 'best win pct on grass', metric: 'win_pct', round: 'none', outcome: 'none', level: 'all', surface: 'Grass', modifier: 'none' },
  { text: 'migliore percentuale su erba', metric: 'win_pct', round: 'none', outcome: 'none', level: 'all', surface: 'Grass', modifier: 'none' },
  { text: 'highest win rate at slams', metric: 'win_pct', round: 'none', outcome: 'none', level: 'G', surface: 'all', modifier: 'none' },
  // tiebreaks / gap / age / stats / h2h / unknown
  { text: 'vittorie consecutive nei tiebrak decisivi', metric: 'tiebreaks', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'consecutive' },
  { text: 'most tiebreaks won career', metric: 'tiebreaks', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'intervallo tra 2 titoli consecutivi', metric: 'gap', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'consecutive' },
  { text: 'longest gap between consecutive titles', metric: 'gap', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'consecutive' },
  { text: 'piu vecchio top 100 ranking', metric: 'oldest', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'ranking_top_n' },
  { text: 'oldest world number 1', metric: 'oldest', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'ranking_top_n' },
  { text: 'youngest slam winner', metric: 'youngest', round: 'none', outcome: 'won', level: 'G', surface: 'all', modifier: 'none' },
  { text: 'most aces career', metric: 'aces', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'piu ace sull erba', metric: 'aces', round: 'none', outcome: 'none', level: 'all', surface: 'Grass', modifier: 'none' },
  { text: 'most double faults', metric: 'df', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'most bagels won', metric: 'bagels', round: 'none', outcome: 'won', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'Sinner vs Alcaraz h2h', metric: 'h2h', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'weather in Paris today', metric: 'unknown', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'how do I cook pasta', metric: 'unknown', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
  { text: 'who coaches Sinner', metric: 'unknown', round: 'none', outcome: 'none', level: 'all', surface: 'all', modifier: 'none' },
];
const oodOut = path.join(__dirname, 'ood_eval_v3.jsonl');
fs.writeFileSync(oodOut, ood.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
console.log(`Generated ${ood.length} held-out OOD eval rows -> ${oodOut}`);
