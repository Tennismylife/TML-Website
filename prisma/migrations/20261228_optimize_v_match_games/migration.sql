-- Rewrite v_match_games using CROSS JOIN LATERAL so PostgreSQL pushes WHERE
-- predicates directly onto "Match" before parsing score strings.

CREATE OR REPLACE VIEW "public"."v_match_games" AS
SELECT
  m.id,
  m.event_id,
  m.tourney_id,
  m.tourney_name,
  m.tourney_level,
  m.surface,
  m.year,
  m.round,
  m.tourney_date,
  m.status,
  m.team_event,
  m.winner_id,
  m.winner_name,
  m.winner_rank,
  m.winner_age,
  m.loser_id,
  m.loser_name,
  m.loser_rank,
  m.loser_age,
  m.score,
  p.w_games,
  p.l_games,
  (p.w_games + p.l_games) AS total_games,
  p.sets_played,
  p.w_sets,
  p.l_sets,
  p.w_tb,
  p.l_tb,
  p.down_2_0_win
FROM "public"."Match" m
CROSS JOIN LATERAL (
  SELECT
    regexp_split_to_array(
      TRIM(BOTH FROM regexp_replace(
        regexp_replace(COALESCE(m.score, ''), '\([0-9]+\)', '', 'g'),
        '\s*(RET|W/O|DEF|ABD|In progress).*$', '', 'i'
      )),
      '\s+'
    ) AS toks,
    (COALESCE(m.score, '') ~* '(RET|W/O|DEF|ABD|In progress)') AS is_incomplete
) c
CROSS JOIN LATERAL (
  SELECT
    COALESCE(SUM(split_part(tok, '-', 1)::int), 0)::int AS w_games,
    COALESCE(SUM(split_part(tok, '-', 2)::int), 0)::int AS l_games,
    COALESCE(SUM(CASE WHEN split_part(tok, '-', 1)::int > split_part(tok, '-', 2)::int THEN 1 ELSE 0 END), 0)::int AS w_sets,
    COALESCE(SUM(CASE WHEN split_part(tok, '-', 2)::int > split_part(tok, '-', 1)::int THEN 1 ELSE 0 END), 0)::int AS l_sets,
    COALESCE(SUM(CASE WHEN tok = '7-6' THEN 1 ELSE 0 END), 0)::int AS w_tb,
    COALESCE(SUM(CASE WHEN tok = '6-7' THEN 1 ELSE 0 END), 0)::int AS l_tb,
    GREATEST(COUNT(*)::int, 1) AS sets_played,
    (
      NOT c.is_incomplete
      AND COUNT(*) = 5
      AND c.toks[1] ~ '^[0-9]+-[0-9]+$'
      AND c.toks[2] ~ '^[0-9]+-[0-9]+$'
      AND split_part(c.toks[1], '-', 1)::int < split_part(c.toks[1], '-', 2)::int
      AND split_part(c.toks[2], '-', 1)::int < split_part(c.toks[2], '-', 2)::int
    ) AS down_2_0_win
  FROM unnest(c.toks) AS tok
  WHERE tok ~ '^[0-9]+-[0-9]+$'
) p;

CREATE OR REPLACE VIEW "wta"."v_match_games" AS
SELECT
  m.id,
  m.event_id,
  m.tourney_id,
  m.tourney_name,
  m.tourney_level,
  m.surface,
  m.year,
  m.round,
  m.tourney_date,
  m.status,
  m.team_event,
  m.winner_id,
  m.winner_name,
  m.winner_rank,
  m.winner_age,
  m.loser_id,
  m.loser_name,
  m.loser_rank,
  m.loser_age,
  m.score,
  p.w_games,
  p.l_games,
  (p.w_games + p.l_games) AS total_games,
  p.sets_played,
  p.w_sets,
  p.l_sets,
  p.w_tb,
  p.l_tb,
  p.down_2_0_win
FROM "wta"."Match" m
CROSS JOIN LATERAL (
  SELECT
    regexp_split_to_array(
      TRIM(BOTH FROM regexp_replace(
        regexp_replace(COALESCE(m.score, ''), '\([0-9]+\)', '', 'g'),
        '\s*(RET|W/O|DEF|ABD|In progress).*$', '', 'i'
      )),
      '\s+'
    ) AS toks,
    (COALESCE(m.score, '') ~* '(RET|W/O|DEF|ABD|In progress)') AS is_incomplete
) c
CROSS JOIN LATERAL (
  SELECT
    COALESCE(SUM(split_part(tok, '-', 1)::int), 0)::int AS w_games,
    COALESCE(SUM(split_part(tok, '-', 2)::int), 0)::int AS l_games,
    COALESCE(SUM(CASE WHEN split_part(tok, '-', 1)::int > split_part(tok, '-', 2)::int THEN 1 ELSE 0 END), 0)::int AS w_sets,
    COALESCE(SUM(CASE WHEN split_part(tok, '-', 2)::int > split_part(tok, '-', 1)::int THEN 1 ELSE 0 END), 0)::int AS l_sets,
    COALESCE(SUM(CASE WHEN tok = '7-6' THEN 1 ELSE 0 END), 0)::int AS w_tb,
    COALESCE(SUM(CASE WHEN tok = '6-7' THEN 1 ELSE 0 END), 0)::int AS l_tb,
    GREATEST(COUNT(*)::int, 1) AS sets_played,
    (
      NOT c.is_incomplete
      AND COUNT(*) = 5
      AND c.toks[1] ~ '^[0-9]+-[0-9]+$'
      AND c.toks[2] ~ '^[0-9]+-[0-9]+$'
      AND split_part(c.toks[1], '-', 1)::int < split_part(c.toks[1], '-', 2)::int
      AND split_part(c.toks[2], '-', 1)::int < split_part(c.toks[2], '-', 2)::int
    ) AS down_2_0_win
  FROM unnest(c.toks) AS tok
  WHERE tok ~ '^[0-9]+-[0-9]+$'
) p;
