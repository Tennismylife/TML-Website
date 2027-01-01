#!/usr/bin/env python3
"""
v8 Honest-Abstention Tennis Statistical Language Generator (1,000,000+ rows EN + IT).
Builds on v7 (ALL 35+ implemented metrics & 20 official /records sections) with two major upgrades:
  1) Fixes "at a single Grand Slam tournament" -> modifier=same_tournament (NOT single_season).
  2) Expands `unknown` to ~16% with rich TENNIS-DOMAIN hard negatives (EN + IT + typos) so the
     neural model itself learns to ABSTAIN instead of forcing unsupported tennis queries into
     wrong leaderboards (prize money, walkovers, defaults, match points, total points/games won,
     return/service games %, Calendar/Career Grand Slam, title defenses, finals without a title,
     Davis Cup ties, left/right-hand, indoor/outdoor, consecutive weeks at #1, losing streaks,
     consecutive sets lost, tiebreaks lost, single-match/season aces & DF, wins vs Top 10,
     losses to #1, shortest/tallest, fastest serve, coach, weather, live scores).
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
    ("O", ["Olympics", "at the Olympics", "Olympic Games"],
          ["alle Olimpiadi", "Olimpiadi", "Giochi Olimpici"]),
]

SURFACES = [
    ("all", ["", "", "", "on all surfaces"], ["", "", "", "su tutte le superfici"]),
    ("Clay", ["on clay", "clay court", "clay", "on red clay", "on red dirt"],
             ["sulla terra", "su terra battuta", "su terra", "terra rossa"]),
    ("Grass", ["on grass", "grass court", "grass", "on green grass", "on turf"],
              ["sull'erba", "su erba", "erba"]),
    ("Hard", ["on hard", "on hard courts", "hard court", "hard"],
             ["sul cemento", "su cemento", "cemento"]),
    ("Carpet", ["on carpet", "carpet court", "carpet"],
               ["sul sintetico", "su sintetico", "moquette", "carpet"]),
]

ROUNDS = [
    ("F", ["finals", "final", "championship matches", "title matches", "deciders"],
          ["finali", "finale", "match di finale"]),
    ("SF", ["semifinals", "semi-finals", "semis", "SF", "semifinal", "last four"],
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
    ("RR", ["round robin", "RR", "group stage"], ["girone", "round robin"]),
]

EN_WRAPPERS = ["", "", "", "", "tell me ", "show me ", "give me ", "top 10 ", "list ", "who holds the record for ", "what is the record for ", "which player "]
IT_WRAPPERS = ["", "", "", "", "dimmi ", "mostrami ", "dammi ", "top 10 ", "mi dici ", "qual e il record per ", "chi ha il record di ", "quale giocatore "]
EN_SUFFIX = ["", "", "", "", "?", " ever", " all time", " in history", " ATP", " men", " stats", " in open era"]
IT_SUFFIX = ["", "", "", "", "?", " di sempre", " ATP", " nell'era open", " per favore", " uomini"]
ACCENT_MAP = str.maketrans("àèéìòùÀÈÉÌÒÙ", "aeeiouAEEIOU")

UNKNOWN_HARD_NEGATIVES = [
    # Prize money / off-court
    "most prize money earned in career", "richest tennis player ever", "who made the most prize money",
    "highest career earnings ATP", "chi ha guadagnato di più in carriera", "montepremi totale più alto",
    "who is Alcaraz coach", "how tall is Djokovic", "shortest player to win a grand slam",
    "tallest player on tour", "who has the fastest serve ever recorded", "fastest serve speed kmh",
    "net worth of Federer", "ATP live score right now", "is Sinner playing today",
    "when does Wimbledon start", "what racket does Nadal use", "Wimbledon prize money 2025",
    "quanto guadagna Sinner", "che racchetta usa Alcaraz", "orario partita Sinner oggi",
    "chi è l'allenatore di Djokovic", "servizio più veloce della storia", "giocatore più basso a vincere uno slam",
    "biglietti ATP Finals Torino", "previsioni meteo Milano", "ricetta carbonara", "latest tennis news",
    "weather in Paris today", "what's the weather like in London", "tell me a joke", "che tempo fa a Roma",
    # Unimplemented match/serve/return stats
    "most double faults in a single match", "most double faults in a single season", "most df in one match",
    "most aces in a single match", "most aces in a single season", "most aces in one match", "record ace in una partita",
    "most games won in a career", "most total points won in a career", "più game vinti in carriera", "più punti totali vinti",
    "highest return games won percentage", "highest service games won percentage", "best hold percentage",
    "percentuale game vinti in risposta", "percentuale game vinti al servizio",
    "most tiebreaks lost in a career", "più tiebreak persi in carriera", "most tie-breaks lost",
    "longest losing streak in ATP history", "most consecutive losses", "striscia di sconfitte più lunga", "più sconfitte consecutive",
    "most consecutive sets lost", "più set persi consecutivi", "longest set losing streak",
    "most walkovers received in a career", "most walkovers given", "più walkover ricevuti", "vittorie per walkover",
    "most defaults disqualifications", "most times disqualified ATP", "più squalifiche in carriera",
    "most matches saved match point", "most matches won after saving match points", "più match point annullati",
    "most finals played without winning a title", "most finals reached without a title", "più finali giocate senza vincere un titolo",
    # Unimplemented ranking / age / slam concepts
    "most consecutive weeks at number 1", "longest consecutive streak at #1", "più settimane consecutive al numero 1",
    "youngest player to reach an ATP ranking", "youngest player ever ranked", "più giovane nel ranking ATP",
    "oldest player to win a match in a Grand Slam", "oldest player to win a match", "più vecchio a vincere una partita slam",
    "most career Grand Slams achieved", "who won the career grand slam", "chi ha fatto il career grand slam",
    "most Calendar Year Grand Slams", "calendar year grand slam winners", "grande slam nello stesso anno",
    "most Davis Cup ties won", "più incontri di Coppa Davis vinti", "most titles defended in a row", "più titoli difesi consecutivamente",
    # Unimplemented filters (indoor/outdoor, left/right-handed, vs Top 10, losses to #1, opponent-specific)
    "most indoor hard titles", "most indoor titles", "most outdoor clay wins", "most outdoor wins", "più titoli indoor", "vittorie outdoor",
    "most titles won as a left-hander", "most wins as a lefty", "più titoli da mancino", "vittorie contro mancini",
    "most wins against left-handed players", "most wins against top 10 players", "più vittorie contro top 10",
    "most losses to world number 1", "most losses to #1", "most defeats against world number 1", "più sconfitte contro numero 1",
    "who beat Nadal the most times on clay", "who defeated Federer most times", "chi ha battuto Nadal più volte sulla terra",
]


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
    s = " ".join((rng.choice(IT_WRAPPERS if is_it else EN_WRAPPERS) + text + rng.choice(IT_SUFFIX if is_it else EN_SUFFIX)).split())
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


def opt_surface(rng: random.Random, p: float = 0.45):
    return rng.choice(SURFACES[1:]) if rng.random() < p else SURFACES[0]


def gen_row(rng: random.Random) -> dict:
    is_it = rng.random() < 0.44
    r = rng.random()

    # 1) rounds_reached (15%)
    if r < 0.15:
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
        elif outcome == "won":
            t = rng.choice([f"più {rd_t} vinte {lv_t} {sf_t}", f"chi ha vinto più {rd_t} {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} {rd_t} won {sf_t}", f"who won the most {lv_t} {rd_t} {sf_t}"])
        elif outcome == "lost":
            if rd_l == "F" and rng.random() < 0.45:
                t = rng.choice([f"più finali perse {lv_t} {sf_t}", f"chi è arrivato secondo più volte {lv_t}", "finali perse federer djokovic nadal"]) if is_it else \
                    rng.choice([f"most runner-up finishes {lv_t} {sf_t}", f"who ended up runner up the most times {lv_t}", f"who choked in the most finals {lv_t}", f"most {lv_t} finals lost {sf_t}"])
            else:
                t = rng.choice([f"più {rd_t} perse {lv_t} {sf_t}", f"chi ha perso più {rd_t} {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} lost {sf_t}", f"who lost the most {lv_t} {rd_t} {sf_t}"])
        else:
            t = rng.choice([f"più {rd_t} {lv_t} {sf_t}", f"più {rd_t} raggiunte {lv_t} {sf_t}", f"chi ha raggiunto più {rd_t} {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} {rd_t} {sf_t}", f"who made the most {lv_t} {rd_t} {sf_t}", f"{lv_t} {rd_t} appearances {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "rounds_reached", "round": rd_l, "outcome": outcome, "level": lv_l, "surface": sf_l, "modifier": mod}

    # 2) titles (10%)
    if r < 0.25:
        lv_l, lv_en, lv_it = opt_level(rng, 0.65)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.45)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = rng.choice(["none", "none", "none", "none", "single_season", "same_tournament", "same_tournament", "without_being_broken", "without_being_broken", "without_losing_set", "higher_ranked", "consecutive"])
        if mod == "without_being_broken":
            t = rng.choice([f"più titoli {lv_t} senza subire break {sf_t}", f"tornei vinti senza mai perdere il turno di battuta {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"titles won without dropping serve {lv_t} {sf_t}", f"most {lv_t} titles won without being broken {sf_t}"])
        elif mod == "without_losing_set":
            t = f"più titoli {lv_t} senza perdere un set {sf_t}" if is_it else f"most {lv_t} titles won without dropping a set {sf_t}"
        elif mod == "higher_ranked":
            t = f"più titoli {lv_t} battendo avversari meglio classificati" if is_it else f"most {lv_t} titles beating higher-ranked opponents"
        elif mod == "single_season":
            t = f"più titoli {lv_t} in una stagione {sf_t}" if is_it else f"most {lv_t} titles in a single season {sf_t}"
        elif mod == "same_tournament":
            t = f"più titoli nello stesso torneo {lv_t} {sf_t}" if is_it else rng.choice([f"most titles at the same tournament {lv_t} {sf_t}", f"most titles at a single {lv_t} tournament {sf_t}"])
        elif mod == "consecutive":
            t = f"più titoli consecutivi {lv_t} {sf_t}" if is_it else f"most consecutive {lv_t} titles {sf_t}"
        else:
            t = rng.choice([
                f"più titoli {lv_t} {sf_t}", f"chi ha più trofei {lv_t} {sf_t}",
                f"chi ha vinto più {lv_t}" if lv_l in ("G", "M", "F") else f"chi ha vinto più tornei {lv_t} {sf_t}",
                f"quanti {lv_t} ha vinto il recordman" if lv_l == "G" else f"record trofei {lv_t} {sf_t}",
            ]) if is_it else rng.choice([
                f"most {lv_t} titles {sf_t}",
                f"who has won the most {lv_t}" if lv_l in ("G", "M", "F") else f"who won the most {lv_t} titles {sf_t}",
                f"most tournaments won {lv_t} {sf_t}",
            ])
        return {"text": augment(t, is_it, rng), "metric": "titles", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}

    # 3) wins / losses / matches_played / entries / win_pct (17%)
    if r < 0.42:
        lv_l, lv_en, lv_it = opt_level(rng, 0.55)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.58)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        sub = rng.random()
        if sub < 0.42:
            mod = rng.choice(["none", "none", "consecutive", "consecutive", "single_season", "never_top_n", "same_tournament", "same_tournament"])
            if mod == "never_top_n":
                n = rng.choice([10, 20, 30, 50, 100])
                t = f"più vittorie contro numero 1 senza mai entrare in Top {n}" if is_it else f"most wins vs World No. 1 without ever entering Top {n}"
                return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": mod}
            if mod == "consecutive":
                t = rng.choice([f"più vittorie consecutive {lv_t} {sf_t}", f"striscia di imbattibilità {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"longest winning streak {lv_t} {sf_t}", f"unbeaten streak record {lv_t} {sf_t}", f"longest undefeated run {lv_t} {sf_t}"])
            elif mod == "single_season":
                t = f"più vittorie in una stagione {lv_t} {sf_t}" if is_it else f"most match wins in a single season {lv_t} {sf_t}"
            elif mod == "same_tournament":
                t = rng.choice([f"più vittorie nello stesso torneo {lv_t} {sf_t}", f"più match vinti in un singolo torneo {lv_t}"]) if is_it else \
                    rng.choice([f"most matches won at a single {lv_t} tournament {sf_t}", f"who has won the most matches at a single {lv_t} tournament", f"most match wins at the same {lv_t} event {sf_t}"])
            else:
                t = rng.choice([f"più vittorie {lv_t} {sf_t}", f"match vinti {lv_t} {sf_t}", f"partite vinte {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} wins {sf_t}", f"most victories {lv_t} {sf_t}", f"most match wins {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}
        if sub < 0.56:
            t = rng.choice([f"più sconfitte {lv_t} {sf_t}", f"chi ha perso più partite {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} losses {sf_t}", f"career match losses record {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "losses", "round": "none", "outcome": "lost", "level": lv_l, "surface": sf_l, "modifier": "none"}
        if sub < 0.70:
            t = rng.choice([f"più partite giocate {lv_t} {sf_t}", f"giocatore con più match all'attivo {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most matches played {lv_t} {sf_t}", f"most career matches {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "matches_played", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        if sub < 0.84:
            t = rng.choice([f"più partecipazioni a tornei {lv_t} {sf_t}", f"maggior numero di tabelloni giocati {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most tournament entries {lv_t} {sf_t}", f"most {lv_t} entries {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "entries", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        t = rng.choice([f"migliore percentuale vittorie {lv_t} {sf_t}", f"win rate più alto {lv_t} {sf_t}"]) if is_it else \
            rng.choice([f"highest win percentage {lv_t} {sf_t}", f"best win pct {lv_t} {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "win_pct", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}

    # 4) ranking & ages (12%)
    if r < 0.54:
        sub = rng.random()
        if sub < 0.45:
            mod = rng.choice(["none", "none", "none", "ranking_top_n", "age_decade"])
            if mod == "age_decade":
                d = rng.choice(["teens", "20s", "30s", "40s"])
                di = rng.choice(["20 anni", "30 anni", "40 anni", "trentenne", "ventenne"])
                t = f"più settimane al numero 1 nei {di}" if is_it else f"most weeks at world number 1 in his {d}"
            elif mod == "ranking_top_n":
                n = rng.choice([2, 3, 5, 10, 20, 50, 100, 200])
                t = f"più settimane in Top {n}" if is_it else f"most weeks in the Top {n}"
            else:
                t = rng.choice(["più settimane al numero 1", "chi e stato piu settimane al primo posto", "settimane da numero uno", "record di longevità al numero uno"]) if is_it else \
                    rng.choice(["most weeks at number 1", "most weeks at #1", "longest reign at the top of tennis", "most weeks as world no 1"])
            return {"text": augment(t, is_it, rng), "metric": "weeks_at_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": mod}
        if sub < 0.56:
            t = "più anni chiusi al numero 1" if is_it else rng.choice(["most year-end number 1 finishes", "most year-end #1"])
            return {"text": augment(t, is_it, rng), "metric": "year_end_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}
        m_age = "oldest" if rng.random() < 0.55 else "youngest"
        if rng.random() < 0.45:
            n = rng.choice([1, 5, 10, 20, 50, 100])
            t = (f"giocatore più {'vecchio' if m_age == 'oldest' else 'giovane'} nella Top {n} ranking" if is_it else f"{m_age} player in Top {n} rankings") if n > 1 else \
                (f"più {'vecchio' if m_age == 'oldest' else 'giovane'} numero 1 ATP" if is_it else f"{m_age} world number 1")
            return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "ranking_top_n"}
        lv_l, lv_en, lv_it = opt_level(rng, 0.70)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        t = (f"giocatore più {'anziano' if m_age == 'oldest' else 'giovane'} a vincere uno {lv_t}" if lv_l == "G" else f"vincitore più {'anziano' if m_age == 'oldest' else 'giovane'} {lv_t}") if is_it else \
            f"{m_age} {lv_t} champion"
        return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "won", "level": lv_l, "surface": "all", "modifier": "none"}

    # 5) Official /records advanced tabs (15%)
    if r < 0.69:
        m_tab, en_l, it_l, outc, mod_d = rng.choice([
            ("least_bp_faced", ["titles won with fewest break points faced"], ["titoli vinti concedendo meno palle break"], "won", "none"),
            ("least_breaks", ["titles won with fewest times broken"], ["titoli vinti subendo meno break"], "won", "none"),
            ("least_games_lost", ["titles won with fewest games lost"], ["titoli vinti perdendo meno game"], "won", "none"),
            ("least_minutes", ["titles won in fewest minutes"], ["titoli vinti in meno minuti"], "won", "none"),
            ("least_sets_lost", ["titles won with fewest sets lost"], ["titoli vinti perdendo meno set"], "won", "none"),
            ("sets_straights", ["most straight-set wins"], ["più vittorie in set consecutivi"], "won", "none"),
            ("deciding_set", ["most deciding sets won", "best deciding-set win %"], ["più set decisivi vinti"], "won", "deciding_set"),
            ("comebacks", ["most comebacks from two sets down", "most 0-2 comebacks"], ["rimonte da due set di svantaggio"], "won", "best_of_5"),
            ("five_setters", ["most five-set matches won"], ["partite finite al quinto set vinte"], "won", "best_of_5"),
            ("rounds_on_entries", ["best titles per tournament ratio"], ["miglior rapporto titoli su tornei giocati"], "none", "none"),
            ("counter_seasons", ["most seasons with at least 10 titles"], ["più stagioni con almeno un titolo"], "none", "none"),
            ("at_age", ["most titles won before turning 23"], ["più titoli vinti prima dei 23 anni"], "won", "none"),
            ("age_of_nth", ["youngest player to win 10 titles"], ["più giovane a vincere 10 titoli"], "none", "none"),
            ("needed_to", ["fewest matches needed to win 10 titles"], ["meno match serviti per vincere 10 titoli"], "none", "none"),
            ("first_n", ["best record in first 50 matches"], ["miglior bilancio nei primi 50 match"], "won", "none"),
            ("gap", ["longest time gap between two consecutive titles"], ["intervallo tra due titoli consecutivi"], "none", "consecutive"),
            ("h2h_records", ["most played rivalry in ATP history", "most head-to-head meetings"], ["rivalità più giocata della storia"], "none", "none"),
        ])
        lv_l, lv_en, lv_it = opt_level(rng, 0.25 if m_tab not in ("gap", "h2h_records") else 0.0)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.25 if m_tab not in ("gap", "h2h_records") else 0.0)
        return {"text": augment(f"{rng.choice(it_l if is_it else en_l)} {rng.choice(lv_it if is_it else lv_en)} {rng.choice(sf_it if is_it else sf_en)}".strip(), is_it, rng), "metric": m_tab, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod_d}

    # 6) serve / return / scoreline / duration / retirements / upsets (13%)
    if r < 0.82:
        m_st, en_l, it_l, outc, mod_d = rng.choice([
            ("aces", ["most aces career", "most career aces"], ["più ace in carriera", "ace sparati in carriera"], "none", "none"),
            ("df", ["most double faults career", "most career double faults"], ["più doppi falli in carriera", "doppi falli totali"], "none", "none"),
            ("bagels", ["most bagels won", "most 6-0 sets won"], ["più bagel 6-0 vinti"], "won", "none"),
            ("breadsticks", ["most 6-1 sets won", "most breadsticks won"], ["più set 6-1 vinti"], "won", "none"),
            ("bp_saved", ["most break points saved"], ["palle break annullate in carriera"], "none", "none"),
            ("bp_converted", ["most break points converted"], ["più palle break convertite"], "none", "none"),
            ("first_serve_pct", ["highest first serve percentage", "best 1st serve %"], ["miglior percentuale di prima"], "none", "none"),
            ("first_serve_won", ["highest first serve points won %"], ["percentuale punti vinti con la prima"], "none", "none"),
            ("second_serve_won", ["highest second serve points won %"], ["percentuale punti vinti con la seconda"], "none", "none"),
            ("sets_won", ["most sets won career"], ["più set vinti in carriera"], "won", "none"),
            ("retirements", ["most retirements career"], ["più ritiri in carriera"], "lost", "none"),
            ("retirements", ["most wins by retirement"], ["più vittorie per ritiro"], "won", "none"),
            ("upsets", ["biggest upset vs top 10"], ["più grande upset della storia"], "won", "higher_ranked"),
            ("tiebreaks", ["most tiebreaks won career"], ["più tiebreak vinti"], "won", "none"),
            ("tiebreaks", ["most consecutive tiebreak wins", "most consecutive deciding-set tiebreak wins"], ["tie break vinti di fila", "vittorie consecutive nei tiebreak decisivi"], "won", "consecutive"),
            ("duration", ["longest match in minutes", "shortest ATP match in minutes"], ["match più lungo in ore", "partita più corta in minuti"], "none", "none"),
        ])
        lv_l, lv_en, lv_it = opt_level(rng, 0.25 if m_st not in ("duration", "upsets") else 0.0)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.25 if m_st not in ("duration", "upsets") else 0.0)
        return {"text": augment(f"{rng.choice(it_l if is_it else en_l)} {rng.choice(lv_it if is_it else lv_en)} {rng.choice(sf_it if is_it else sf_en)}".strip(), is_it, rng), "metric": m_st, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod_d}

    # 7) specific pair h2h (2%)
    if r < 0.84:
        players = ["Djokovic", "Federer", "Nadal", "Sinner", "Alcaraz", "Sampras", "Agassi", "Murray", "Medvedev", "Zverev"]
        p1, p2 = rng.sample(players, 2)
        t = f"{p1} vs {p2} H2H" if rng.random() < 0.6 else (f"scontri diretti tra {p1} e {p2}" if is_it else f"{p1} vs {p2} head to head")
        return {"text": augment(t, is_it, rng), "metric": "h2h", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}

    # 8) HUGE unknown / honest-abstention class (16% — rich tennis-domain hard negatives!)
    unk = rng.choice(UNKNOWN_HARD_NEGATIVES)
    return {"text": augment(unk, is_it, rng), "metric": "unknown", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=1_000_000)
    ap.add_argument("--out", default="records_distilled_v8_1m.jsonl")
    ap.add_argument("--seed", type=int, default=202701018)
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
