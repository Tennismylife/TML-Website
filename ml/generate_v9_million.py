#!/usr/bin/env python3
"""
v9 Live-Feedback Tennis Statistical Language Generator (1,000,000 rows EN + IT).
Builds on v8 with targeted fixes for every failure/abstention found across the 60 live tests:
  - Adds Davis Cup (level=D) to match-level queries.
  - Adds new implemented metrics: wins_vs_top_10, wins_vs_no1, consecutive_seasons_with_title,
    consecutive_weeks_no1, oldest_main_draw, timespan_titles.
  - Adds hard-negative disambiguation:
      * "best win percentage ... minimum 50/100 matches" -> win_pct (NEVER first_n!)
      * "lost the most Grand Slam finals" -> rounds_reached (round=F, outcome=lost)
      * "best winning percentage in Grand Slam finals" -> win_pct (round=F, level=G)
      * "most wins vs world No. 1 / Top 10" -> wins_vs_no1 / wins_vs_top_10 (NEVER most_wins!)
      * "oldest/youngest player to be ranked world No. 1" -> oldest/youngest ranking_top_n
      * "youngest title winner in the Open Era" -> youngest (outcome=won)
      * "at what age did X reach/win Nth final/title" -> age_of_nth
      * "youngest player to reach 300 career wins" -> age_of_nth
      * "fewest matches to reach 500 career wins" -> needed_to
      * "longest timespan between first and last career title" -> timespan_titles
      * "most wins at Wimbledon / Roland Garros / US Open / Australian Open" -> wins (tourney filter)
  - Keeps ~14% rich `unknown` hard negatives ONLY for genuinely unimplemented queries.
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
    ("D", ["Davis Cup", "at the Davis Cup", "in Davis Cup"],
          ["Coppa Davis", "in Coppa Davis", "Davis Cup"]),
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

TOURNAMENTS = [
    "Wimbledon", "Roland Garros", "French Open", "US Open", "Australian Open",
    "Indian Wells", "Miami", "Monte Carlo", "Madrid", "Rome", "Cincinnati",
    "Shanghai", "Paris Masters", "Barcelona", "Halle", "Basel",
]

EN_WRAPPERS = ["", "", "", "", "tell me ", "show me ", "give me ", "top 10 ", "list ", "who holds the record for ", "what is the record for ", "which player ", "who has "]
IT_WRAPPERS = ["", "", "", "", "dimmi ", "mostrami ", "dammi ", "top 10 ", "mi dici ", "qual è il record per ", "chi ha il record di ", "quale giocatore ", "chi ha "]
EN_SUFFIX = ["", "", "", "", "?", " ever", " all time", " in history", " ATP", " men", " in the Open Era"]
IT_SUFFIX = ["", "", "", "", "?", " di sempre", " ATP", " nell'era open", " per favore", " uomini"]
ACCENT_MAP = str.maketrans("àèéìòùÀÈÉÌÒÙ", "aeeiouAEEIOU")

UNKNOWN_HARD_NEGATIVES = [
    # Prize money / off-court
    "most prize money earned in career", "who won the most prize money in ATP history",
    "richest tennis player ever", "who made the most prize money",
    "highest career earnings ATP", "chi ha guadagnato di più in carriera", "montepremi totale più alto",
    "who is Alcaraz coach", "how tall is Djokovic", "shortest player to win a grand slam",
    "tallest player on tour", "who has the fastest serve ever recorded", "fastest serve speed kmh",
    "net worth of Federer", "ATP live score right now", "is Sinner playing today",
    "when does Wimbledon start", "what racket does Nadal use", "Wimbledon prize money 2025",
    "quanto guadagna Sinner", "che racchetta usa Alcaraz", "orario partita Sinner oggi",
    "chi è l'allenatore di Djokovic", "servizio più veloce della storia", "giocatore più basso a vincere uno slam",
    "biglietti ATP Finals Torino", "previsioni meteo Milano", "ricetta carbonara", "latest tennis news",
    "weather in Paris today", "what's the weather like in London", "tell me a joke", "che tempo fa a Roma",
    # Genuinely unimplemented stats/filters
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
    "youngest player to reach an ATP ranking", "youngest player ever ranked", "più giovane nel ranking ATP",
    "most career Grand Slams achieved", "who won the career grand slam", "chi ha fatto il career grand slam",
    "most Calendar Year Grand Slams", "calendar year grand slam winners", "grande slam nello stesso anno",
    "most titles defended in a row", "più titoli difesi consecutivamente",
    "most indoor hard titles", "most indoor titles", "most outdoor clay wins", "most outdoor wins", "più titoli indoor", "vittorie outdoor",
    "most titles won as a left-hander", "most wins as a lefty", "più titoli da mancino", "vittorie contro mancini",
    "most wins against left-handed players",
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
    if rng.random() < 0.16:
        parts = s.split()
        cands = [idx for idx, tok in enumerate(parts) if len(tok) >= 6 and tok.isalpha()]
        if cands:
            idx = rng.choice(cands)
            parts[idx] = corrupt_word(parts[idx], rng)
            s = " ".join(parts)
    if rng.random() < 0.25:
        s = s.lower()
    return s.strip()


def opt_level(rng: random.Random, p: float = 0.65, include_davis: bool = False):
    pool = LEVELS[1:] if include_davis else [x for x in LEVELS[1:] if x[0] != "D"]
    return rng.choice(pool) if rng.random() < p else LEVELS[0]


def opt_surface(rng: random.Random, p: float = 0.48):
    return rng.choice(SURFACES[1:]) if rng.random() < p else SURFACES[0]


def gen_row(rng: random.Random) -> dict:
    is_it = rng.random() < 0.40
    r = rng.random()

    # 1) rounds_reached (14%) — strong coverage for "lost the most Grand Slam finals"
    if r < 0.14:
        rd_l, rd_en, rd_it = rng.choice(ROUNDS)
        lv_l, lv_en, lv_it = opt_level(rng, 0.68, include_davis=False)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.40)
        rd_t = rng.choice(rd_it if is_it else rd_en)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        ro = rng.random()
        outcome = "reached" if ro < 0.38 else ("won" if ro < 0.62 else "lost")
        mod = "single_season" if rng.random() < 0.09 else ("consecutive" if rng.random() < 0.09 else "none")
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
            if rd_l == "F":
                t = rng.choice([f"più finali {lv_t} perse {sf_t}", f"chi ha perso più finali {lv_t} {sf_t}", f"chi è arrivato secondo più volte {lv_t}"]) if is_it else \
                    rng.choice([f"who has lost the most {lv_t} finals {sf_t}", f"most {lv_t} finals lost {sf_t}", f"most runner-up finishes {lv_t} {sf_t}", f"lost the most {lv_t} finals"])
            else:
                t = rng.choice([f"più {rd_t} perse {lv_t} {sf_t}", f"chi ha perso più {rd_t} {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} {rd_t} lost {sf_t}", f"who lost the most {lv_t} {rd_t} {sf_t}"])
        else:
            t = rng.choice([f"più {rd_t} {lv_t} {sf_t}", f"più {rd_t} raggiunte {lv_t} {sf_t}", f"chi ha raggiunto più {rd_t} {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} {rd_t} {sf_t}", f"who has reached the most {lv_t} {rd_t} {sf_t}", f"who made the most {lv_t} {rd_t} {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "rounds_reached", "round": rd_l, "outcome": outcome, "level": lv_l, "surface": sf_l, "modifier": mod}

    # 2) titles (9%)
    if r < 0.23:
        lv_l, lv_en, lv_it = opt_level(rng, 0.65, include_davis=False)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.45)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)
        mod = rng.choice(["none", "none", "none", "single_season", "same_tournament", "same_tournament", "without_being_broken", "without_losing_set", "higher_ranked", "consecutive"])
        if mod == "without_being_broken":
            t = rng.choice([f"più titoli {lv_t} senza subire break {sf_t}", f"tornei vinti senza perdere il servizio {lv_t} {sf_t}"]) if is_it else \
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
            t = rng.choice([f"più titoli {lv_t} {sf_t}", f"chi ha più trofei {lv_t} {sf_t}", f"chi ha vinto più {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} titles {sf_t}", f"who has won the most {lv_t} titles {sf_t}", f"who won the most {lv_t} {sf_t}"])
        return {"text": augment(t, is_it, rng), "metric": "titles", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}

    # 3) wins (incl. Davis Cup, tournament-specific, wins_vs_top_10, wins_vs_no1), losses, matches_played, entries, win_pct (incl. min N & round=F!) (21%)
    if r < 0.44:
        sub = rng.random()
        if sub < 0.08:
            t = rng.choice(["più vittorie contro Top 10", "chi ha battuto più giocatori top 10"]) if is_it else \
                rng.choice(["most wins against top-10 opponents", "who has the most wins vs top 10", "most victories over top 10 players", "most top 10 wins"])
            return {"text": augment(t, is_it, rng), "metric": "wins_vs_top_10", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": "none"}
        if sub < 0.16:
            t = rng.choice(["più vittorie contro il numero 1 al mondo", "chi ha battuto più volte il numero 1"]) if is_it else \
                rng.choice(["which player has beaten the world No. 1 most often", "most wins against world number 1", "most wins vs #1", "who has beaten #1 most times"])
            return {"text": augment(t, is_it, rng), "metric": "wins_vs_no1", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": "none"}
        if sub < 0.25:
            tn = rng.choice(TOURNAMENTS)
            t = f"più vittorie a {tn}" if is_it else rng.choice([f"who has won the most matches at {tn}", f"most match wins at {tn}", f"most wins at {tn}"])
            return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": "same_tournament"}

        lv_l, lv_en, lv_it = opt_level(rng, 0.58, include_davis=True)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.55)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        sf_t = rng.choice(sf_it if is_it else sf_en)

        if sub < 0.56:
            mod = rng.choice(["none", "none", "consecutive", "consecutive", "single_season", "never_top_n", "same_tournament"])
            if mod == "never_top_n":
                n = rng.choice([10, 20, 30, 50, 100])
                t = f"più vittorie contro numero 1 senza mai entrare in Top {n}" if is_it else f"most wins vs World No. 1 without ever entering Top {n}"
                return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": "all", "surface": "all", "modifier": mod}
            if mod == "consecutive":
                t = rng.choice([f"più vittorie consecutive {lv_t} {sf_t}", f"striscia di vittorie più lunga {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"longest winning streak {lv_t} {sf_t}", f"longest unbeaten streak {lv_t} {sf_t}"])
            elif mod == "single_season":
                t = f"più vittorie in una stagione {lv_t} {sf_t}" if is_it else f"most match wins in a single season {lv_t} {sf_t}"
            elif mod == "same_tournament":
                t = rng.choice([f"più vittorie nello stesso torneo {lv_t} {sf_t}", f"più match vinti in un singolo torneo {lv_t}"]) if is_it else \
                    rng.choice([f"most matches won at a single {lv_t} tournament {sf_t}", f"most wins at a single {lv_t} tournament {sf_t}"])
            else:
                t = rng.choice([f"più vittorie {lv_t} {sf_t}", f"chi ha vinto più partite {lv_t} {sf_t}"]) if is_it else \
                    rng.choice([f"most {lv_t} wins {sf_t}", f"who has won the most {lv_t} matches {sf_t}", f"most match wins {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "wins", "round": "none", "outcome": "won", "level": lv_l, "surface": sf_l, "modifier": mod}
        if sub < 0.67:
            t = rng.choice([f"più sconfitte {lv_t} {sf_t}", f"chi ha perso più partite {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most {lv_t} losses {sf_t}", f"most career match losses {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "losses", "round": "none", "outcome": "lost", "level": lv_l, "surface": sf_l, "modifier": "none"}
        if sub < 0.77:
            t = rng.choice([f"più partite giocate {lv_t} {sf_t}", f"chi ha giocato più match {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most matches played {lv_t} {sf_t}", f"who has played the most matches {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "matches_played", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        if sub < 0.85:
            t = rng.choice([f"più partecipazioni a tornei {lv_t} {sf_t}", f"chi ha partecipato a più tornei {lv_t} {sf_t}"]) if is_it else \
                rng.choice([f"most tournament entries {lv_t} {sf_t}", f"who has entered the most tournaments {lv_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "entries", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        # Strong win_pct coverage: incl. "minimum 50/100 matches" AND "in Grand Slam finals"!
        if rng.random() < 0.35:
            rd_l, rd_en, rd_it = rng.choice(ROUNDS[:3])
            rd_t = rng.choice(rd_it if is_it else rd_en)
            t = f"migliore percentuale vittorie in {rd_t} {lv_t} {sf_t}" if is_it else \
                rng.choice([f"best winning percentage in {lv_t} {rd_t} {sf_t}", f"highest win percentage in {lv_t} {rd_t} {sf_t}"])
            return {"text": augment(t, is_it, rng), "metric": "win_pct", "round": rd_l, "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}
        min_m = rng.choice([25, 50, 75, 100, 150])
        min_txt_en = rng.choice(["", f", minimum {min_m} matches", f" (min {min_m} matches)", f" with at least {min_m} matches"])
        min_txt_it = rng.choice(["", f", minimo {min_m} partite", f" (min {min_m} match)"])
        t = f"migliore percentuale vittorie {lv_t} {sf_t}{min_txt_it}" if is_it else \
            rng.choice([f"best career win percentage {lv_t} {sf_t}{min_txt_en}", f"highest win percentage {lv_t} {sf_t}{min_txt_en}"])
        return {"text": augment(t, is_it, rng), "metric": "win_pct", "round": "none", "outcome": "none", "level": lv_l, "surface": sf_l, "modifier": "none"}

    # 4) ranking & ages (incl. consecutive_weeks_no1, oldest_main_draw, ATP 250 champion, ranked world #1) (13%)
    if r < 0.57:
        sub = rng.random()
        if sub < 0.16:
            t = rng.choice(["settimane consecutive al numero 1", "chi ha il record di settimane consecutive al numero 1"]) if is_it else \
                rng.choice(["most consecutive weeks at number 1", "longest streak of consecutive weeks at #1", "consecutive weeks at world No. 1"])
            return {"text": augment(t, is_it, rng), "metric": "consecutive_weeks_no1", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "consecutive"}
        if sub < 0.28:
            lv_l, lv_en, lv_it = opt_level(rng, 0.70, include_davis=False)
            lv_t = rng.choice(lv_it if is_it else lv_en)
            t = f"giocatore più anziano a vincere un match nel tabellone principale {lv_t}" if is_it else \
                rng.choice([f"oldest player to win a main-draw match {lv_t}", f"oldest player to win a main draw match {lv_t}"])
            return {"text": augment(t, is_it, rng), "metric": "oldest_main_draw", "round": "none", "outcome": "won", "level": lv_l, "surface": "all", "modifier": "none"}
        if sub < 0.50:
            mod = rng.choice(["none", "none", "ranking_top_n", "age_decade"])
            if mod == "age_decade":
                d = rng.choice(["teens", "20s", "30s", "40s"])
                di = rng.choice(["20 anni", "30 anni", "40 anni"])
                t = f"più settimane al numero 1 nei {di}" if is_it else f"most weeks at world number 1 in his {d}"
            elif mod == "ranking_top_n":
                n = rng.choice([2, 3, 5, 10, 20, 50, 100])
                t = f"più settimane in Top {n}" if is_it else f"most weeks in the Top {n}"
            else:
                t = rng.choice(["più settimane al numero 1", "settimane da numero uno"]) if is_it else \
                    rng.choice(["most weeks at number 1", "who has spent the most weeks at world number 1", "most weeks as world no 1"])
            return {"text": augment(t, is_it, rng), "metric": "weeks_at_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": mod}
        if sub < 0.58:
            t = "più anni chiusi al numero 1" if is_it else rng.choice(["most year-end number 1 finishes", "most year-end #1"])
            return {"text": augment(t, is_it, rng), "metric": "year_end_rank", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}
        m_age = "oldest" if rng.random() < 0.55 else "youngest"
        if rng.random() < 0.50:
            n = rng.choice([1, 1, 5, 10, 20, 50, 100])
            t = (f"giocatore più {'vecchio' if m_age == 'oldest' else 'giovane'} nella Top {n} ranking" if is_it else f"{m_age} player to be ranked in the Top {n}") if n > 1 else \
                (f"più {'vecchio' if m_age == 'oldest' else 'giovane'} numero 1 ATP" if is_it else rng.choice([f"{m_age} player to be ranked world number 1", f"{m_age} world number 1", f"{m_age} player ranked #1"]))
            return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "ranking_top_n"}
        lv_l, lv_en, lv_it = opt_level(rng, 0.78, include_davis=False)
        lv_t = rng.choice(lv_it if is_it else lv_en)
        t = (f"vincitore più {'anziano' if m_age == 'oldest' else 'giovane'} {lv_t}" if is_it else \
             rng.choice([f"{m_age} {lv_t} title winner", f"{m_age} {lv_t} champion", f"who is the {m_age} {lv_t} title winner in the Open Era"]))
        return {"text": augment(t, is_it, rng), "metric": m_age, "round": "none", "outcome": "won", "level": lv_l, "surface": "all", "modifier": "none"}

    # 5) Official /records advanced tabs (incl. consecutive_seasons_with_title, timespan_titles, age_of_nth, needed_to) (16%)
    if r < 0.73:
        m_tab, en_l, it_l, outc, mod_d = rng.choice([
            ("consecutive_seasons_with_title", ["longest streak of consecutive seasons with at least one title", "most consecutive seasons with a title"], ["più stagioni consecutive con almeno un titolo"], "won", "consecutive"),
            ("timespan_titles", ["longest timespan between first and last career title", "longest span between a player's first and last title"], ["intervallo più lungo tra primo e ultimo titolo in carriera"], "won", "none"),
            ("gap", ["longest gap between two consecutive titles by the same player", "longest time gap between two consecutive titles"], ["intervallo più lungo tra due titoli consecutivi"], "none", "consecutive"),
            ("age_of_nth", ["youngest player to win 10 titles", "youngest player to reach 300 career wins", "at what age did Djokovic reach his 100th final", "at what age did Federer win his 100th title", "oldest player to reach 100 titles"], ["più giovane a vincere 10 titoli", "a che età ha raggiunto la 100ª finale"], "none", "none"),
            ("needed_to", ["fewest matches needed to win 10 titles", "fewest matches to reach 500 career wins", "fewest tournaments to win 50 titles"], ["meno match serviti per arrivare a 500 vittorie", "meno tornei per vincere 50 titoli"], "none", "none"),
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
            ("first_n", ["best record in first 50 matches", "best start in first 100 matches"], ["miglior bilancio nei primi 50 match"], "won", "none"),
            ("h2h_records", ["most played rivalry in ATP history", "which pair of players has met most often in their careers"], ["rivalità più giocata della storia"], "none", "none"),
        ])
        lv_l, lv_en, lv_it = opt_level(rng, 0.20 if m_tab not in ("gap", "h2h_records", "timespan_titles", "consecutive_seasons_with_title") else 0.0, include_davis=False)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.20 if m_tab not in ("gap", "h2h_records", "timespan_titles", "consecutive_seasons_with_title") else 0.0)
        return {"text": augment(f"{rng.choice(it_l if is_it else en_l)} {rng.choice(lv_it if is_it else lv_en)} {rng.choice(sf_it if is_it else sf_en)}".strip(), is_it, rng), "metric": m_tab, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod_d}

    # 6) serve / return / scoreline / duration / retirements / upsets (12%)
    if r < 0.85:
        m_st, en_l, it_l, outc, mod_d = rng.choice([
            ("aces", ["most aces career", "most career aces"], ["più ace in carriera"], "none", "none"),
            ("df", ["most double faults career", "most career double faults"], ["più doppi falli in carriera"], "none", "none"),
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
            ("upsets", ["biggest ranking upset in ATP history", "biggest upset vs top 10"], ["più grande upset della storia"], "won", "higher_ranked"),
            ("tiebreaks", ["most tiebreaks won career"], ["più tiebreak vinti"], "won", "none"),
            ("tiebreaks", ["most consecutive tiebreak wins", "most consecutive deciding-set tiebreak wins"], ["tie break vinti di fila"], "won", "consecutive"),
            ("duration", ["longest match in minutes", "shortest ATP match in minutes"], ["match più lungo in ore", "partita più corta in minuti"], "none", "none"),
        ])
        lv_l, lv_en, lv_it = opt_level(rng, 0.25 if m_st not in ("duration", "upsets") else 0.0, include_davis=False)
        sf_l, sf_en, sf_it = opt_surface(rng, 0.25 if m_st not in ("duration", "upsets") else 0.0)
        return {"text": augment(f"{rng.choice(it_l if is_it else en_l)} {rng.choice(lv_it if is_it else lv_en)} {rng.choice(sf_it if is_it else sf_en)}".strip(), is_it, rng), "metric": m_st, "round": "none", "outcome": outc, "level": lv_l, "surface": sf_l, "modifier": mod_d}

    # 7) specific pair h2h (2%)
    if r < 0.87:
        players = ["Djokovic", "Federer", "Nadal", "Sinner", "Alcaraz", "Sampras", "Agassi", "Murray", "Medvedev", "Zverev"]
        p1, p2 = rng.sample(players, 2)
        t = f"{p1} vs {p2} H2H" if rng.random() < 0.6 else (f"scontri diretti tra {p1} e {p2}" if is_it else f"{p1} vs {p2} head to head")
        return {"text": augment(t, is_it, rng), "metric": "h2h", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}

    # 8) unknown / honest-abstention class (13% — only genuinely unimplemented queries!)
    unk = rng.choice(UNKNOWN_HARD_NEGATIVES)
    return {"text": augment(unk, is_it, rng), "metric": "unknown", "round": "none", "outcome": "none", "level": "all", "surface": "all", "modifier": "none"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=1_000_000)
    ap.add_argument("--out", default="records_distilled_v9_1m.jsonl")
    ap.add_argument("--seed", type=int, default=202701029)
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
