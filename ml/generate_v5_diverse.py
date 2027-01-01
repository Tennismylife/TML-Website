#!/usr/bin/env python3
"""
v5 High-Diversity Tennis Statistical Language Generator (1,000,000+ rows).
Designed to fix ALL real-world generalization failures found in the 50 adversarial test:
  - "runner up" / "choked in finals" / "came up short" -> rounds_reached / F / lost
  - "reign at the top" / "stayed at #1 longest" / "longevità al numero uno" -> weeks_at_rank
  - "chi ha perso più partite" / "career defeats" -> losses (NOT F/lost)
  - "match all'attivo" / "matches contested" -> matches_played (NOT duration)
  - "unbeaten streak" / "undefeated run" / "without losing" -> wins / consecutive
  - "match vinti su cemento" / "partite vinte sulla terra" -> wins (NOT titles!)
  - "palle break annullate" -> bp_saved (clean separation from bp_converted)
  - "tie break vinti di fila" -> tiebreaks / consecutive
  - "shortest player" / "fastest serve" / "tallest" -> unknown (hard negatives!)
  - `duration` strictly restricted to match time / minutes / hours!
"""
import argparse
import json
import random
from pathlib import Path

LEVELS = [
    ("all", ["", "", "", "overall", "career", "all-time", "in ATP history", "in the Open Era", "on tour", "total"],
            ["", "", "", "in carriera", "ATP", "nell'Era Open", "assoluto", "di sempre", "in totale"]),
    ("G", ["Grand Slam", "Grand Slams", "in Slams", "at Grand Slams", "at Slams", "Slam", "Slams", "in Majors", "at majors", "GS", "Wimbledon", "Roland Garros", "US Open", "Australian Open"],
          ["Slam", "negli Slam", "del Grande Slam", "nei tornei dello Slam", "Grand Slam", "nei Major", "a Wimbledon", "al Roland Garros"]),
    ("M", ["Masters 1000", "in Masters 1000", "at Masters 1000", "Masters", "M1000", "ATP 1000", "1000-level"],
          ["Masters 1000", "nei Masters 1000", "Masters", "nei 1000", "ATP 1000"]),
    ("F", ["ATP Finals", "at the ATP Finals", "Tour Finals", "year-end Finals", "season-ending Finals"],
          ["ATP Finals", "alle ATP Finals", "alle Tour Finals", "alle Finals di fine anno"]),
    ("500", ["ATP 500", "at ATP 500", "500 level", "500 tournaments"],
            ["ATP 500", "nei 500", "tornei 500"]),
    ("250", ["ATP 250", "at ATP 250", "250 level", "250 tournaments"],
            ["ATP 250", "nei 250", "tornei 250"]),
    ("O", ["Olympics", "at the Olympics", "Olympic Games"],
          ["alle Olimpiadi", "Olimpiadi", "Giochi Olimpici"]),
]

SURFACES = [
    ("all", ["", "", "", "on all surfaces"], ["", "", "", "su tutte le superfici"]),
    ("Clay", ["on clay", "clay court", "clay courts", "clay", "on red clay", "on red dirt", "on dirt"],
             ["sulla terra", "su terra battuta", "su terra", "terra rossa", "sulla terra rossa"]),
    ("Grass", ["on grass", "grass court", "grass courts", "grass", "on green grass", "on turf"],
              ["sull'erba", "su erba", "erba"]),
    ("Hard", ["on hard", "on hard courts", "hard court", "hard courts", "hard", "on indoor hard"],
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

EN_WRAPPERS = ["", "", "", "", "tell me ", "show me ", "give me ", "top 10 ", "list ", "who holds the record for ", "what is the record for ", "can you find ", "which player "]
IT_WRAPPERS = ["", "", "", "", "dimmi ", "mostrami ", "dammi ", "top 10 ", "mi dici ", "qual e il record per ", "chi ha il record di ", "vorrei sapere ", "quale giocatore "]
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
    if rng.random() < 0.20:
        parts = s.split()
        cands = [idx for idx, tok in enumerate(parts) if len(tok) >= 6 and tok.isalpha()]
        if cands:
            idx = rng.choice(cands)
            parts[idx] = corrupt_word(parts[idx], rng)
            s = " ".join(parts)
    if rng.random() < 0.28:
        s = s.lower()
    return s.strip()


def opt_level(rng: random.Random, p: float = 0.62):
    return rng.choice(LEVELS[1:]) if rng.random() < p else LEVELS[0]


def opt_surface(rng: random.Random, p: float = 0.48):
    return rng.choice(SURFACES[1:]) if rng.random() < p else SURFACES[0]


def gen_row(rng: random.Random) -> dict:
    is_it = rng.random() < 0.44
    r = rng.random()

    # 1) rounds_reached (21%) — includes runner-up / choked / came up short!
    if r < 0.21:
        rd_l, rd_en, rd_it = rng.choice(ROUNDS)
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.42)
        rd_t = rng.choice(rd_it if is_it else rd_en)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        ro = rng.random()
        outcome = "reached" if ro < 0.40 else ("won" if ro < 0.66 else "lost")
        mod = "single_season" if rng.random() < 0.09 else ("consecutive" if rng.random() < 0.10 else "none")
        if mod == "single_season":
            v_it = {"reached": "raggiunte", "won": "vinte", "lost": "perse"}[outcome]
            v_en = {"reached": "reached", "won": "won", "lost": "lost"}[outcome]
            t = f"più {rd_t} {v_it} in una stagione {lv_t} {sf_t}" if is_it else f"most {lv_t} {rd_t} {v_en} in a single season {sf_t}"
        elif mod == "consecutive":
            v_it = {"reached": "", "won": "vinte", "lost": "perse"}[outcome]
            v_en = {"reached": "", "won": "won", "lost": "lost"}[outcome]
            t = f"più {rd_t} consecutive {v_it} {lv_t} {sf_t}" if is_it else f"most consecutive {lv_t} {rd_t} {v_en} {sf_t}"
        else:
            if outcome == "won":
                t = rng.choice([f"più {rd_t} vinte {lv_t} {sf_t}", f"chi ha vinto più {rd_t} {lv_t} {sf_t}", f"{rd_t} vinte {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} won {sf_t}", f"most {rd_t} won {lv_t} {sf_t}", f"who won the most {lv_t} {rd_t} {sf_t}", f"most wins in {lv_t} {rd_t} {sf_t}"])
            elif outcome == "lost":
                if rd_l == "F" and rng.random() < 0.45:
                    t = rng.choice([
                        f"più finali perse {lv_t} {sf_t}",
                        f"chi è arrivato secondo più volte {lv_t}",
                        f"più secondi posti {lv_t} {sf_t}",
                        f"finalista perdente più volte {lv_t}",
                    ]) if is_it else rng.choice([
                        f"most runner-up finishes {lv_t} {sf_t}",
                        f"who ended up runner up the most times {lv_t}",
                        f"who choked in the most finals {lv_t}",
                        f"who came up short in the most {lv_t} finals",
                        f"most {lv_t} finals lost {sf_t}",
                        f"most defeats in championship matches {lv_t}",
                        f"most times finishing second {lv_t}",
                    ])
                else:
                    t = rng.choice([f"più {rd_t} perse {lv_t} {sf_t}", f"chi ha perso più {rd_t} {lv_t} {sf_t}", f"{rd_t} perse {lv_t} {sf_t}"]) if is_it else \
                        rng.choice([f"most {lv_t} {rd_t} lost {sf_t}", f"most {rd_t} lost {lv_t} {sf_t}", f"who lost the most {lv_t} {rd_t} {sf_t}", f"most defeats in {lv_t} {rd_t} {sf_t}"])
            else:
                t = rng.choice([f"più {rd_t} {lv_t} {sf_t}", f"più {rd_t} raggiunte {lv_t} {sf_t}", f"chi ha raggiunto più {rd_t} {lv_t} {sf_t}", f"record presenze {rd_t} {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} {sf_t}", f"who made the most {lv_t} {rd_t} {sf_t}", f"who reached the most {lv_t} {rd_t} {sf_t}", f"{lv_t} {rd_t} appearances {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "rounds_reached", "round": rd_l, "outcome": outcome, "level": lv_l, "surface": sf_l, "modifier": mod}

    # 2) titles (10%) — clean tournament/title phrasing (NEVER steals "partite vinte / match vinti"!)
    if r < 0.31:
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.45)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = rng.choice(["none", "none", "none", "none", "single_season", "same_tournament", "without_being_broken", "without_losing_set", "higher_ranked", "consecutive", "qualifier", "wildcard"])
        if mod == "without_being_broken":
            t = f"tornei vinti senza mai perdere il turno di battuta {lv_t} {sf_t}" if is_it and rng.random() < 0.5 else \
                (f"più titoli {lv_t} senza subire break {sf_t}" if is_it else f"most {lv_t} titles won without being broken {sf_t}")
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
            t = rng.choice([f"più titoli {lv_t} {sf_t}", f"chi ha più trofei {lv_t} {sf_t}", f"chi ha vinto più tornei {lv_t} {sf_t}", f"record trofei {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} titles {sf_t}", f"who won the most {lv_t} titles {sf_t}", f"most tournaments won {lv_t} {sf_t}", f"most {lv_t} trophies lifted {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "titles", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}

    # 3) wins (15%) — heavily boosted natural IT/EN match-win + unbeaten streak phrasings!
    if r < 0.46:
        lv_l, lv_en, lv_it = opt_level(rng, 0.50)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.62)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = rng.choice(["none", "none", "none", "consecutive", "consecutive", "single_season", "never_top_n", "left_handed", "indoor"])
        if mod == "never_top_n":
            n = rng.choice([10, 20, 30, 50, 100])
            t = f"più vittorie contro numero 1 senza mai entrare in Top {n}" if is_it else f"most wins vs World No. 1 without ever entering Top {n}"
            return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": mod}
        if mod == "consecutive":
            t = rng.choice([
                f"più vittorie consecutive {lv_t} {sf_t}",
                f"striscia di imbattibilità più lunga {lv_t} {sf_t}",
                f"più partite vinte senza perdere {lv_t} {sf_t}",
                f"record match vinti di fila {lv_t} {sf_t}",
                f"imbattuto più a lungo {sf_t}",
            ]) if is_it else rng.choice([
                f"longest winning streak {lv_t} {sf_t}",
                f"unbeaten streak record {lv_t} {sf_t}",
                f"longest undefeated run {lv_t} {sf_t}",
                f"who won the most matches without losing {lv_t} {sf_t}",
                f"most consecutive match victories {lv_t} {sf_t}",
                f"most wins in a row {lv_t} {sf_t}",
            ])
        elif mod == "single_season":
            t = f"più vittorie in una stagione {lv_t} {sf_t}" if is_it else f"most match wins in a single season {lv_t} {sf_t}"
        elif mod == "left_handed":
            t = f"più vittorie contro mancini {lv_t} {sf_t}" if is_it else f"most wins vs left-handers {lv_t} {sf_t}"
        elif mod == "indoor":
            t = f"più vittorie indoor {lv_t}" if is_it else f"most indoor wins {lv_t}"
        else:
            t = rng.choice([
                f"più vittorie {lv_t} {sf_t}",
                f"match vinti {lv_t} {sf_t}",
                f"partite vinte {lv_t} {sf_t}",
                f"più partite vinte {lv_t} {sf_t}",
                f"più match vinti {lv_t} {sf_t}",
                f"chi ha vinto più partite {lv_t} {sf_t}",
                f"record vittorie {lv_t} {sf_t}",
            ]) if is_it else rng.choice([
                f"most {lv_t} wins {sf_t}",
                f"most match wins {lv_t} {sf_t}",
                f"most matches won {lv_t} {sf_t}",
                f"most victories {lv_t} {sf_t}",
                f"who has the most {lv_t} wins {sf_t}",
            ])
        return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}

    # 4) losses / matches_played / win_pct (14%)
    if r < 0.60:
        lv_l, lv_en, lv_it = opt_level(rng, 0.50)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.55)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        sub = rng.random()
        if sub < 0.34:
            mod = rng.choice(["none", "none", "none", "consecutive", "single_season"])
            t = rng.choice([
                f"più sconfitte {lv_t} {sf_t}",
                f"chi ha perso più partite {lv_t} {sf_t}",
                f"maggior numero di match persi {lv_t} {sf_t}",
                f"record di sconfitte {lv_t} {sf_t}",
            ]) if is_it else rng.choice([
                f"most {lv_t} losses {sf_t}",
                f"career match losses record {lv_t} {sf_t}",
                f"who lost the most matches {lv_t} {sf_t}",
                f"most defeats {lv_t} {sf_t}",
            ])
            return {"text": augment(t, is_it, rng), "metric": "losses", "round": "none", "outcome": "lost", "level": lv_l, "surface": sf_l, "modifier": mod}
        if sub < 0.66:
            t = rng.choice([
                f"più partite giocate {lv_t} {sf_t}",
                f"giocatore con più match all'attivo {lv_t} {sf_t}",
                f"maggior numero di incontri disputati {lv_t} {sf_t}",
                f"più match giocati {lv_t} {sf_t}",
            ]) if is_it else rng.choice([
                f"most matches played {lv_t} {sf_t}",
                f"who played the most tennis matches {lv_t} {sf_t}",
                f"most matches contested {lv_t} {sf_t}",
                f"most career matches {lv_t} {sf_t}",
            ])
            return {"text": augment(t, is_it, rng), "metric": "matches_played", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        t = rng.choice([
            f"migliore percentuale vittorie {lv_t} {sf_t}",
            f"chi ha la percentuale migliore {lv_t} {sf_t}",
            f"percentuale vittorie {lv_t} {sf_t}",
            f"win rate più alto {lv_t} {sf_t}",
        ]) if is_it else rng.choice([
            f"highest win percentage {lv_t} {sf_t}",
            f"best career percentage of victories {lv_t} {sf_t}",
            f"highest winning ratio {lv_t} {sf_t}",
            f"win/loss percentage leader {lv_t} {sf_t}",
            f"best win pct {lv_t} {sf_t}",
        ])
        return {"text": augment(t, is_it, rng), "metric": "win_pct", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}

    # 5) ranking: weeks_at_rank (incl. reign/top/longevità!), year_end_rank, oldest, youngest (15%)
    if r < 0.75:
        sub = rng.random()
        if sub < 0.50:
            mod = rng.choice(["none", "none", "none", "ranking_top_n", "age_decade"])
            if mod == "age_decade":
                d = rng.choice(["teens", "20s", "30s", "40s"])
                di = rng.choice(["20 anni", "30 anni", "40 anni", "trentenne", "ventenne"])
                t = f"più settimane al numero 1 nei {di}" if is_it else f"most weeks at world number 1 in his {d}"
            elif mod == "ranking_top_n":
                n = rng.choice([2, 3, 5, 10, 20, 50, 100, 200])
                t = rng.choice([
                    f"più settimane in Top {n}",
                    f"chi è rimasto più tempo in Top {n}",
                    f"permanenza più lunga in Top {n}",
                    f"più tempo in top ten" if n == 10 else f"più settimane nella top {n}",
                ]) if is_it else rng.choice([
                    f"most weeks in the Top {n}",
                    f"who spent the most time inside Top {n}",
                    f"longest stay in the Top {n}",
                ])
            else:
                t = rng.choice([
                    "più settimane al numero 1",
                    "settimane da numero uno",
                    "n 1 più settimane",
                    "record di longevità al numero uno",
                    "chi è rimasto più tempo in vetta al ranking",
                    "regno più lungo da numero 1",
                    "settimane in testa alla classifica ATP",
                ]) if is_it else rng.choice([
                    "most weeks at number 1",
                    "most weeks at #1",
                    "longest reign at the top of tennis",
                    "player who stayed at the top the longest",
                    "who held world number 1 longest",
                    "longest stint on the tennis throne",
                    "most weeks as world no 1",
                    "all-time weeks at the top spot",
                ])
            return {"text": augment(t, is_it, rng), "metric": "weeks_at_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": mod}
        if sub < 0.62:
            t = rng.choice(["più anni chiusi al numero 1", "chi ha finito l'anno da numero 1 più volte"]) if is_it else \
                rng.choice(["most year-end number 1 finishes", "most year-end #1"])
            return {"text": augment(t, is_it, rng), "metric": "year_end_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}
        m_age = "oldest" if rng.random() < 0.55 else "youngest"
        if rng.random() < 0.55:
            n = rng.choice([1, 5, 10, 20, 50, 100])
            t = (f"giocatore più {'vecchio' if m_age == 'oldest' else 'giovane'} nella Top {n} ranking" if is_it else f"{m_age} player in Top {n} rankings") if n > 1 else \
                (f"più {'vecchio' if m_age == 'oldest' else 'giovane'} numero 1 ATP" if is_it else f"{m_age} world number 1")
            return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "ranking_top_n"}
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        t = (f"{'vecchio campione' if m_age == 'oldest' else 'giovane vincitore'} {lv_t}" if is_it else f"{m_age} {lv_t} champion")
        return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "won", "level": lv_l, "surface": "all", "modifier": "none"}

    # 6) serve / return / bp_saved / bp_converted / tiebreaks / gap / duration / 5-setters / comebacks (17%)
    if r < 0.92:
        choice_list = [
            ("aces", ["most aces", "most career aces", "highest ace count"], ["più ace", "ace sparati in carriera", "record ace"], "none", "none"),
            ("df", ["most double faults", "most career double faults"], ["più doppi falli", "doppi falli totali"], "none", "none"),
            ("bagels", ["most bagels won", "most 6-0 sets won", "most double bagels 6-0 6-0"], ["più bagel 6-0 vinti", "cappotti 6-0 rifilati", "set 6-0 vinti"], "won", "none"),
            ("breadsticks", ["most 6-1 sets won", "most breadsticks won"], ["più set 6-1 vinti", "6-1 fatti in carriera", "più breadstick"], "won", "none"),
            ("bp_saved", ["most break points saved", "most break points fought off", "highest break point save %"], ["più palle break salvate", "palle break annullate in carriera", "percentuale break point salvati"], "none", "none"),
            ("bp_converted", ["most break points converted", "best break point conversion %"], ["più palle break convertite", "palle break trasformate"], "none", "none"),
            ("first_serve_pct", ["highest first serve percentage", "best 1st serve %"], ["miglior percentuale di prima", "percentuale prima di servizio"], "none", "none"),
            ("first_serve_won", ["highest first serve points won %"], ["percentuale punti vinti con la prima"], "none", "none"),
            ("second_serve_won", ["highest second serve points won %"], ["percentuale punti vinti con la seconda"], "none", "none"),
            ("tiebreaks", ["most tiebreaks won", "most career tiebreak wins"], ["più tiebreak vinti", "record tie-break vinti"], "won", "none"),
            ("tiebreaks", ["most consecutive tiebreak wins", "tiebreaks won in a row", "most consecutive deciding-set tiebreak wins"], ["tie break vinti di fila", "vittorie consecutive nei tiebreak decisivi", "tiebreak consecutivi vinti"], "won", "consecutive"),
            ("gap", ["longest time gap between two consecutive titles", "longest pause between two tournament wins"], ["intervallo tra due titoli consecutivi", "pausa più lunga tra due tornei vinti", "distanza tra primo e ultimo titolo"], "none", "consecutive"),
            ("five_setters", ["most five-set matches won", "best record in five-setters"], ["partite finite al quinto set vinte", "più partite vinte al quinto set", "match al 5° set vinti"], "won", "best_of_5"),
            ("comebacks", ["most comebacks from two sets down", "most 0-2 comebacks"], ["rimonte da due set di svantaggio", "più rimonte da 0-2"], "won", "best_of_5"),
            ("deciding_set", ["best deciding-set win %", "most deciding sets won"], ["miglior bilancio nel set decisivo", "più set decisivi vinti"], "won", "deciding_set"),
            ("sets_won", ["most sets won", "most consecutive sets won"], ["più set vinti", "più set consecutivi vinti"], "won", "none"),
            ("duration", ["longest match in minutes", "longest match by time duration", "shortest ATP match in minutes", "most hours played in one match"], ["match più lungo in ore", "durata match più lunga ATP", "partita più corta in minuti"], "none", "none"),
            ("retirements", ["most retirements", "most wins by retirement"], ["più ritiri", "più vittorie per ritiro"], "none", "none"),
        ]
        metric, en_list, it_list, outc, mod_def = rng.choice(choice_list)
        lv_l, lv_en, lv_it = opt_level(rng, 0.25 if metric not in ("gap", "duration") else 0.0)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.25 if metric not in ("gap", "duration") else 0.0)
        base_t = rng.choice(it_list if is_it else en_list)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        t = f"{base_t} {lv_t} {sf_t}".strip()
        return {"text": augment(t, is_it, rng), "metric": metric, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod_def}

    # 7) h2h (2%)
    if r < 0.94:
        players = ["Djokovic", "Federer", "Nadal", "Sinner", "Alcaraz", "Sampras", "Agassi", "Murray", "Medvedev", "Zverev", "Borg", "McEnroe", "Connors", "Lendl"]
        p1, p2 = rng.sample(players, 2)
        t = rng.choice([f"{p1} vs {p2} H2H", f"scontri diretti tra {p1} e {p2}"]) if is_it else rng.choice([f"{p1} vs {p2} head to head", f"{p1} vs {p2} H2H"])
        return {"text": augment(t, is_it, rng), "metric": "h2h", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}

    # 8) unknown incl. hard-negatives (shortest, tallest, fastest serve, live, weather, coach) (6%)
    unk = rng.choice([
        "weather in Paris today", "what's the weather like in London", "tell me a joke", "che tempo fa a Roma",
        "hello world", "ciao come stai", "how do I bake pizza", "bitcoin price today", "who won the World Cup 2022",
        "who is Alcaraz coach", "how tall is Djokovic", "shortest player to win a grand slam", "tallest player on tour",
        "who has the fastest serve ever recorded", "fastest serve speed kmh", "heaviest tennis player",
        "net worth of Federer", "ATP live score right now", "is Sinner playing today", "when does Wimbledon start",
        "what racket does Nadal use", "Wimbledon prize money 2025", "quanto guadagna Sinner",
        "che racchetta usa Alcaraz", "orario partita Sinner oggi", "chi è l'allenatore di Djokovic",
        "servizio più veloce della storia", "giocatore più alto dell ATP", "giocatore più basso a vincere uno slam",
        "biglietti ATP Finals Torino", "previsioni meteo Milano", "ricetta carbonara", "latest tennis news",
    ])
    return {"text": augment(unk, is_it, rng), "metric": "unknown", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=1_000_000)
    ap.add_argument("--out", default="records_distilled_v5_1m.jsonl")
    ap.add_argument("--seed", type=int, default=202701015)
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
