#!/usr/bin/env python3
"""
Ultra-large tennis statistical language dataset generator (v4 — 1,000,000+ rows).
Designed to run directly on Google Colab (zero GitHub 100MB file limit).

7 orthogonal heads:
  metric, round, outcome, level, surface, modifier, stat_scope

Covers the full ATP/WTA statistical tennis language (English + Italian, fragments,
questions, imperatives, polite wrappers, inverted word order, accent-stripping, typos).
"""
import argparse
import json
import random
from pathlib import Path

LEVELS = [
    ("all", ["", "", "", "overall", "career", "all-time", "in ATP history", "in the Open Era", "on tour", "total"],
            ["", "", "", "in carriera", "ATP", "nell'Era Open", "assoluto", "di sempre", "in totale"]),
    ("G", ["Grand Slam", "Grand Slams", "in Slams", "at Grand Slams", "at Slams", "Slam", "Slams", "in Majors", "at majors", "GS"],
          ["Slam", "negli Slam", "del Grande Slam", "nei tornei dello Slam", "Grand Slam", "nei Major"]),
    ("M", ["Masters 1000", "in Masters 1000", "at Masters 1000", "Masters", "M1000", "ATP 1000", "1000-level"],
          ["Masters 1000", "nei Masters 1000", "Masters", "nei 1000", "ATP 1000"]),
    ("F", ["ATP Finals", "at the ATP Finals", "Tour Finals", "year-end Finals", "season-ending Finals"],
          ["ATP Finals", "alle ATP Finals", "alle Tour Finals", "alle Finals di fine anno"]),
    ("500", ["ATP 500", "at ATP 500", "500 level", "500 tournaments"],
            ["ATP 500", "nei 500", "tornei 500"]),
    ("250", ["ATP 250", "at ATP 250", "250 level", "250 tournaments"],
            ["ATP 250", "nei 250", "tornei 250"]),
    ("O", ["Olympics", "at the Olympics", "Olympic Games", "in Olympic tennis"],
          ["alle Olimpiadi", "Olimpiadi", "Giochi Olimpici"]),
]

SURFACES = [
    ("all", ["", "", "", "on all surfaces"], ["", "", "", "su tutte le superfici"]),
    ("Clay", ["on clay", "clay court", "clay courts", "clay", "on red clay"],
             ["sulla terra", "su terra battuta", "su terra", "terra rossa"]),
    ("Grass", ["on grass", "grass court", "grass courts", "grass", "on turf"],
              ["sull'erba", "su erba", "erba"]),
    ("Hard", ["on hard", "on hard courts", "hard court", "hard courts", "hard"],
             ["sul cemento", "su cemento", "cemento"]),
    ("Carpet", ["on carpet", "carpet court", "carpet", "indoor carpet"],
               ["sul sintetico", "su sintetico", "moquette", "carpet"]),
]

ROUNDS = [
    ("F", ["finals", "final", "championship matches", "title matches", "deciders"],
          ["finali", "finale", "match di finale"]),
    ("SF", ["semifinals", "semi-finals", "semis", "SF", "semifinal", "last four", "final four"],
           ["semifinali", "semifinale", "SF", "semi"]),
    ("QF", ["quarterfinals", "quarter-finals", "quarters", "QF", "quarterfinal", "last eight"],
           ["quarti di finale", "quarti", "QF"]),
    ("R16", ["round of 16", "R16", "fourth round", "4th round", "last 16"],
            ["ottavi di finale", "ottavi", "R16"]),
    ("R32", ["round of 32", "R32", "third round", "3rd round", "last 32"],
            ["terzo turno", "R32"]),
    ("R64", ["round of 64", "R64", "second round", "2nd round", "last 64"],
            ["secondo turno", "R64"]),
    ("R128", ["round of 128", "R128", "first round", "1st round", "opening round"],
             ["primo turno", "R128"]),
    ("RR", ["round robin", "RR", "group stage"], ["girone", "round robin", "fase a gironi"]),
]

MOD_EXTRAS = [
    ("left_handed", ["against left-handers", "vs lefties", "left-handed players"],
                    ["contro mancini", "giocatori mancini", "da mancino"]),
    ("right_handed", ["against right-handers", "vs righties", "right-handed players"],
                     ["contro destri", "giocatori destri", "da destro"]),
    ("indoor", ["indoors", "indoor"], ["indoor", "al coperto"]),
    ("outdoor", ["outdoors", "outdoor"], ["outdoor", "all'aperto"]),
    ("best_of_3", ["in best-of-3", "best of 3 matches"], ["al meglio dei 3 set", "in match 2 su 3"]),
    ("best_of_5", ["in best-of-5", "best of 5 matches", "five-setters"], ["al meglio dei 5 set", "in match 3 su 5"]),
    ("qualifier", ["as a qualifier", "from qualifying"], ["da qualificato", "partendo dalle qualificazioni"]),
    ("wildcard", ["as a wildcard", "with a wild card"], ["da wildcard", "con wild card"]),
]

EN_WRAPPERS = ["", "", "", "", "tell me ", "show me ", "give me ", "top 10 ", "list ", "who holds the record for ", "what is the record for ", "can you find "]
IT_WRAPPERS = ["", "", "", "", "dimmi ", "mostrami ", "dammi ", "top 10 ", "mi dici ", "qual e il record per ", "chi ha il record di ", "vorrei sapere "]
EN_SUFFIX = ["", "", "", "", "?", " ever", " all time", " in history", " ATP", " men", " stats", " in open era"]
IT_SUFFIX = ["", "", "", "", "?", " di sempre", " ATP", " nell'era open", " per favore", " uomini", " statistiche"]

ACCENT_MAP = str.maketrans("àèéìòùÀÈÉÌÒÙ", "aeeiouAEEIOU")


def corrupt_word(w: str, rng: random.Random) -> str:
    if len(w) < 5 or not w.isalpha():
        return w
    r = rng.random()
    i = rng.randint(1, len(w) - 2)
    if r < 0.42:
        return w[:i] + w[i + 1:]
    if r < 0.80:
        return w[:i] + w[i + 1] + w[i] + w[i + 2:]
    return w[:i] + w[i] + w[i] + w[i + 1:]


def augment(text: str, is_it: bool, rng: random.Random) -> str:
    w_pre = rng.choice(IT_WRAPPERS if is_it else EN_WRAPPERS)
    w_suf = rng.choice(IT_SUFFIX if is_it else EN_SUFFIX)
    s = " ".join((w_pre + text + w_suf).split())
    if is_it and rng.random() < 0.30:
        s = s.translate(ACCENT_MAP)
    if rng.random() < 0.22:
        parts = s.split()
        cands = [idx for idx, tok in enumerate(parts) if len(tok) >= 6 and tok.isalpha()]
        if cands:
            idx = rng.choice(cands)
            parts[idx] = corrupt_word(parts[idx], rng)
            s = " ".join(parts)
    if rng.random() < 0.25:
        s = s.lower()
    return s.strip()


def opt_level(rng: random.Random, p: float = 0.62):
    return rng.choice(LEVELS[1:]) if rng.random() < p else LEVELS[0]


def opt_surface(rng: random.Random, p: float = 0.45):
    return rng.choice(SURFACES[1:]) if rng.random() < p else SURFACES[0]


def gen_row(rng: random.Random) -> dict:
    is_it = rng.random() < 0.42
    r = rng.random()

    # 1) rounds_reached (24%)
    if r < 0.24:
        rd_l, rd_en, rd_it = rng.choice(ROUNDS)
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.45)
        rd_t = rng.choice(rd_it if is_it else rd_en)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        ro = rng.random()
        outcome = "reached" if ro < 0.44 else ("won" if ro < 0.72 else "lost")
        rm = rng.random()
        mod = "single_season" if rm < 0.11 else ("consecutive" if rm < 0.21 else "none")
        if mod == "single_season":
            verb_it = {"reached": "raggiunte", "won": "vinte", "lost": "perse"}[outcome]
            verb_en = {"reached": "reached", "won": "won", "lost": "lost"}[outcome]
            t = f"più {rd_t} {verb_it} in una stagione {lv_t} {sf_t}" if is_it else f"most {lv_t} {rd_t} {verb_en} in a single season {sf_t}"
        elif mod == "consecutive":
            verb_it = {"reached": "", "won": "vinte", "lost": "perse"}[outcome]
            verb_en = {"reached": "", "won": "won", "lost": "lost"}[outcome]
            t = f"più {rd_t} consecutive {verb_it} {lv_t} {sf_t}" if is_it else f"most consecutive {lv_t} {rd_t} {verb_en} {sf_t}"
        else:
            if outcome == "won":
                t = rng.choice([f"più {rd_t} vinte {lv_t} {sf_t}", f"chi ha vinto più {rd_t} {lv_t} {sf_t}", f"{rd_t} vinte {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} won {sf_t}", f"most {rd_t} won {lv_t} {sf_t}", f"who won the most {lv_t} {rd_t} {sf_t}", f"most wins in {lv_t} {rd_t} {sf_t}"])
            elif outcome == "lost":
                t = rng.choice([f"più {rd_t} perse {lv_t} {sf_t}", f"chi ha perso più {rd_t} {lv_t} {sf_t}", f"{rd_t} perse {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} lost {sf_t}", f"most {rd_t} lost {lv_t} {sf_t}", f"who lost the most {lv_t} {rd_t} {sf_t}", f"most defeats in {lv_t} {rd_t} {sf_t}"])
            else:
                t = rng.choice([f"più {rd_t} {lv_t} {sf_t}", f"più {rd_t} raggiunte {lv_t} {sf_t}", f"chi ha raggiunto più {rd_t} {lv_t} {sf_t}", f"record presenze {rd_t} {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} {sf_t}", f"most {rd_t} in {lv_t} {sf_t}", f"who reached the most {lv_t} {rd_t} {sf_t}", f"{lv_t} {rd_t} appearances {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "rounds_reached", "round": rd_l, "outcome": outcome, "level": lv_l, "surface": sf_l, "modifier": mod}

    # 2) titles (12%)
    if r < 0.36:
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.45)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = rng.choice(["none", "none", "none", "none", "single_season", "same_tournament", "without_being_broken", "without_losing_set", "higher_ranked", "consecutive", "qualifier", "wildcard"])
        if mod == "without_being_broken":
            t = f"più titoli {lv_t} senza subire break {sf_t}" if is_it else f"most {lv_t} titles won without being broken {sf_t}"
        elif mod == "without_losing_set":
            t = f"più titoli {lv_t} senza perdere un set {sf_t}" if is_it else f"most {lv_t} titles won without dropping a set {sf_t}"
        elif mod == "higher_ranked":
            t = f"più titoli {lv_t} battendo avversari meglio classificati" if is_it else f"most {lv_t} titles beating higher-ranked opponents"
        elif mod == "single_season":
            t = f"più titoli {lv_t} in una stagione {sf_t}" if is_it else f"most {lv_t} titles in a single season {sf_t}"
        elif mod == "same_tournament":
            t = f"più titoli nello stesso torneo {lv_t} {sf_t}" if is_it else f"most titles at the same tournament {lv_t} {sf_t}"
        elif mod == "consecutive":
            t = f"più titoli consecutivi {lv_t} {sf_t}" if is_it else f"most consecutive {lv_t} titles {sf_t}"
        elif mod in ("qualifier", "wildcard"):
            t = f"più titoli da {mod} {lv_t}" if is_it else f"most {lv_t} titles as a {mod}"
        else:
            t = rng.choice([f"più titoli {lv_t} {sf_t}", f"chi ha vinto più tornei {lv_t} {sf_t}", f"record trofei {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} titles {sf_t}", f"who won the most {lv_t} titles {sf_t}", f"most tournaments won {lv_t} {sf_t}", f"most {lv_t} trophies {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "titles", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}

    # 3) wins / losses / matches_played / win_pct (22%)
    if r < 0.58:
        lv_l, lv_en, lv_it = opt_level(rng, 0.60)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.55)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        sub = rng.random()
        if sub < 0.45:
            mod = rng.choice(["none", "none", "none", "consecutive", "single_season", "never_top_n", "left_handed", "indoor"])
            if mod == "never_top_n":
                n = rng.choice([10, 20, 30, 50, 100])
                t = f"più vittorie contro numero 1 senza mai entrare in Top {n}" if is_it else f"most wins vs World No. 1 without ever entering Top {n}"
                return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": mod}
            if mod == "consecutive":
                t = f"più vittorie consecutive {lv_t} {sf_t}" if is_it else f"longest winning streak {lv_t} {sf_t}"
            elif mod == "single_season":
                t = f"più vittorie in una stagione {lv_t} {sf_t}" if is_it else f"most match wins in a single season {lv_t} {sf_t}"
            elif mod == "left_handed":
                t = f"più vittorie contro mancini {lv_t} {sf_t}" if is_it else f"most wins vs left-handers {lv_t} {sf_t}"
            elif mod == "indoor":
                t = f"più vittorie indoor {lv_t}" if is_it else f"most indoor wins {lv_t}"
            else:
                t = f"più vittorie {lv_t} {sf_t}" if is_it else rng.choice([f"most {lv_t} wins {sf_t}", f"most match wins {lv_t} {sf_t}", f"who has the most {lv_t} victories {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}
        if sub < 0.60:
            mod = rng.choice(["none", "none", "consecutive", "single_season"])
            t = (f"più sconfitte {'consecutive ' if mod == 'consecutive' else ''}{lv_t} {sf_t}" if is_it else f"most {'consecutive ' if mod == 'consecutive' else ''}{lv_t} losses {sf_t}")
            return {"text": augment(t, is_it, rng), "metric": "losses", "round": "none", "outcome": "lost", "level": lv_l, "surface": sf_l, "modifier": mod}
        if sub < 0.74:
            t = f"più partite giocate {lv_t} {sf_t}" if is_it else rng.choice([f"most matches played {lv_t} {sf_t}", f"most {lv_t} appearances {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "matches_played", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        t = rng.choice([f"migliore percentuale vittorie {lv_t} {sf_t}", f"win rate più alto {lv_t} {sf_t}"]) if is_it else \
            rng.choice([f"highest win percentage {lv_t} {sf_t}", f"best win pct {lv_t} {sf_t}", f"best win % {lv_t} {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "win_pct", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}

    # 4) ranking: weeks_at_rank, year_end_rank, oldest, youngest (14%)
    if r < 0.72:
        sub = rng.random()
        if sub < 0.45:
            mod = rng.choice(["none", "none", "ranking_top_n", "age_decade"])
            if mod == "age_decade":
                d = rng.choice(["teens", "20s", "30s", "40s"])
                di = rng.choice(["20 anni", "30 anni", "40 anni", "trentenne", "ventenne"])
                t = f"più settimane al numero 1 nei {di}" if is_it else f"most weeks at world number 1 in his {d}"
            elif mod == "ranking_top_n":
                n = rng.choice([2, 3, 5, 10, 20, 50, 100, 200])
                t = f"più settimane in Top {n}" if is_it else f"most weeks in the Top {n}"
            else:
                re_ = rng.choice(["number 1", "World No. 1", "#1", "no. 1", "the top spot"])
                ri_ = rng.choice(["numero 1", "n. 1", "#1", "vetta del ranking"])
                t = f"più settimane al {ri_}" if is_it else f"most weeks at {re_}"
            return {"text": augment(t, is_it, rng), "metric": "weeks_at_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": mod}
        if sub < 0.58:
            t = "più anni chiusi al numero 1" if is_it else rng.choice(["most year-end number 1 finishes", "most year-end #1"])
            return {"text": augment(t, is_it, rng), "metric": "year_end_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}
        m_age = "oldest" if rng.random() < 0.55 else "youngest"
        if rng.random() < 0.55:
            n = rng.choice([1, 5, 10, 20, 50, 100])
            t = (f"giocatore più {'vecchio' if m_age == 'oldest' else 'giovane'} nella Top {n} ranking" if is_it else f"{m_age} player in Top {n} rankings")
            return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "ranking_top_n"}
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        t = f"{'vincitore' if is_it else ''} {'più vecchio' if m_age == 'oldest' else 'più giovane'} {lv_t}" if is_it else f"{m_age} {lv_t} champion"
        return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "won", "level": lv_l, "surface": "all", "modifier": "none"}

    # 5) serve / return / break-point / scoreline stats (18%)
    if r < 0.90:
        metric, en_list, it_list, outc, mod_def = rng.choice([
            ("aces", ["most aces", "most career aces", "highest ace count"], ["più ace", "record ace in carriera"], "none", "none"),
            ("df", ["most double faults", "most career double faults"], ["più doppi falli", "record doppi falli"], "none", "none"),
            ("bagels", ["most bagels won", "most 6-0 sets won", "most double bagels 6-0 6-0"], ["più bagel 6-0 vinti", "più set 6-0 vinti"], "won", "none"),
            ("breadsticks", ["most 6-1 sets won", "most breadsticks won"], ["più set 6-1 vinti", "più breadstick vinti"], "won", "none"),
            ("bp_saved", ["most break points saved", "highest break point save %"], ["più palle break salvate", "percentuale break point salvati"], "none", "none"),
            ("bp_converted", ["most break points converted", "best break point conversion %"], ["più palle break convertite", "miglior conversione palle break"], "none", "none"),
            ("first_serve_pct", ["highest first serve percentage", "best 1st serve %"], ["miglior percentuale di prima", "percentuale prima di servizio"], "none", "none"),
            ("first_serve_won", ["highest first serve points won %"], ["percentuale punti vinti con la prima"], "none", "none"),
            ("second_serve_won", ["highest second serve points won %"], ["percentuale punti vinti con la seconda"], "none", "none"),
            ("tiebreaks", ["most tiebreaks won", "most consecutive tiebreak wins", "most deciding-set tiebreak wins"], ["più tiebreak vinti", "vittorie consecutive nei tiebreak decisivi"], "won", "none"),
            ("gap", ["longest time gap between two consecutive titles", "longest span between first and last title"], ["intervallo tra due titoli consecutivi", "distanza tra primo e ultimo titolo"], "none", "consecutive"),
            ("five_setters", ["most five-set matches won", "most 5-setters played", "best record in five-setters"], ["più partite vinte al quinto set", "più match al 5° set"], "won", "best_of_5"),
            ("comebacks", ["most comebacks from two sets down", "most 0-2 comebacks"], ["più rimonte da 0-2", "rimonte da due set sotto"], "won", "best_of_5"),
            ("deciding_set", ["best deciding-set win %", "most deciding sets won"], ["miglior bilancio nel set decisivo", "più set decisivi vinti"], "won", "deciding_set"),
            ("sets_won", ["most sets won", "most consecutive sets won"], ["più set vinti", "più set consecutivi vinti"], "won", "none"),
            ("duration", ["longest match in ATP history", "shortest ATP match"], ["match più lungo della storia ATP", "partita più corta ATP"], "none", "none"),
            ("retirements", ["most retirements", "most wins by retirement"], ["più ritiri", "più vittorie per ritiro"], "none", "none"),
            ("upsets", ["biggest upset by ranking", "most upsets against top 10"], ["più grandi upset di ranking", "più vittorie contro top 10"], "won", "higher_ranked"),
        ])
        lv_l, lv_en, lv_it = opt_level(rng, 0.30 if metric not in ("gap", "duration") else 0.0)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.30 if metric not in ("gap", "duration") else 0.0)
        base_t = rng.choice(it_list if is_it else en_list)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = "consecutive" if ("consecutive" in base_t or "consecutiv" in base_t) else mod_def
        t = f"{base_t} {lv_t} {sf_t}".strip()
        return {"text": augment(t, is_it, rng), "metric": metric, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod}

    # 6) h2h (4%)
    if r < 0.94:
        players = ["Djokovic", "Federer", "Nadal", "Sinner", "Alcaraz", "Sampras", "Agassi", "Murray", "Medvedev", "Zverev", "Borg", "McEnroe", "Connors", "Lendl", "Becker", "Edberg", "Wilander", "Courier", "Roddick", "Del Potro", "Wawrinka", "Thiem", "Rublev", "Tsitsipas"]
        p1, p2 = rng.sample(players, 2)
        t = rng.choice([f"{p1} vs {p2} H2H", f"scontri diretti tra {p1} e {p2}", f"bilancio {p1} {p2}"]) if is_it else \
            rng.choice([f"{p1} vs {p2} head to head", f"{p1} vs {p2} H2H", f"head-to-head between {p1} and {p2}"])
        return {"text": augment(t, is_it, rng), "metric": "h2h", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}

    # 7) unknown incl. hard negatives (6%)
    unk = rng.choice([
        "weather in Paris today", "tell me a joke", "che tempo fa a Roma", "hello world", "ciao come stai",
        "how do I bake pizza", "bitcoin price today", "who won the World Cup 2022", "who is Alcaraz coach",
        "how tall is Djokovic", "net worth of Federer", "ATP live score right now", "when does Wimbledon start",
        "what racket does Nadal use", "Wimbledon prize money 2025", "quanto guadagna Sinner",
        "che racchetta usa Alcaraz", "orario partita Sinner oggi", "chi è l'allenatore di Djokovic",
        "biglietti ATP Finals Torino", "previsioni meteo Milano", "ricetta carbonara", "latest tennis news",
    ])
    return {"text": augment(unk, is_it, rng), "metric": "unknown", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=1_000_000)
    ap.add_argument("--out", default="records_distilled_v4_1m.jsonl")
    ap.add_argument("--seed", type=int, default=202612315)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    out = Path(args.out)
    with out.open("w", encoding="utf-8") as f:
        for i in range(args.count):
            f.write(json.dumps(gen_row(rng), ensure_ascii=False) + "\n")
            if (i + 1) % 200_000 == 0:
                print(f"Generated {i+1:,}/{args.count:,} rows...", flush=True)
    print(f"DONE -> {out} ({out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
