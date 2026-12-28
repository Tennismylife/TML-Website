"""Import WTA player metadata into the local tennis database."""

import argparse
import csv
from datetime import datetime
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unicodedata
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "data" / "wta_players.csv"
FIELDS = {"player_id", "name_first", "name_last", "hand", "dob", "ioc", "height", "wikidata_id"}


def slug(value):
    ascii_name = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")


def load_player_metadata(source):
    rows = []
    ids = set()
    invalid_dates = 0

    with source.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not FIELDS.issubset(reader.fieldnames or ()):
            raise ValueError(f"Unexpected columns in {source}")

        for row in reader:
            player_id = row["player_id"].strip()
            if not player_id or player_id in ids:
                raise ValueError(f"Invalid or duplicate player ID at line {reader.line_num}")
            ids.add(player_id)

            name = " ".join(part.strip() for part in (row["name_first"], row["name_last"]) if part.strip())
            if not name:
                raise ValueError(f"Missing player name at line {reader.line_num}")

            birthdate = None
            dob = row["dob"].strip()
            if dob:
                try:
                    if not re.fullmatch(r"[0-9]{8}", dob):
                        raise ValueError("Expected YYYYMMDD")
                    birthdate = datetime.strptime(dob, "%Y%m%d").date().isoformat()
                except ValueError:
                    invalid_dates += 1

            hand = row["hand"].strip().upper()
            ioc = row["ioc"].strip().upper()
            height = row["height"].strip()
            rows.append((
                player_id,
                name,
                slug(name) or f"player-{player_id}",
                birthdate,
                hand if hand in {"R", "L", "A"} else None,
                ioc if ioc and ioc != "UNK" else None,
                int(height) if height else None,
                row["wikidata_id"].strip() or None,
            ))

    if not rows:
        raise ValueError(f"No players found in {source}")
    print(f"{len(rows)} player records from {source.name}; {invalid_dates} invalid birth dates left unknown.", flush=True)
    return rows


def write_player_metadata(file, rows):
    file.write("""
ALTER TABLE wta."Player" ADD COLUMN IF NOT EXISTS wikidata_id text;

CREATE TEMP TABLE wta_player_metadata (
    id text PRIMARY KEY,
    name text NOT NULL,
    base_slug text NOT NULL,
    birthdate timestamp,
    hand text,
    ioc text,
    height double precision,
    wikidata_id text,
    slug text
) ON COMMIT DROP;

COPY wta_player_metadata (id, name, base_slug, birthdate, hand, ioc, height, wikidata_id)
FROM STDIN WITH (FORMAT CSV);
""")
    csv.writer(file, lineterminator="\n").writerows(rows)
    file.write("\\.\n")
    file.write("""
-- Reserve existing profile URLs in both circuits. Only new profiles need slugs.
CREATE TEMP TABLE reserved_player_slugs (slug text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO reserved_player_slugs
SELECT slug FROM wta."Player" WHERE slug IS NOT NULL
UNION
SELECT slug FROM public."Player" WHERE slug IS NOT NULL;

ANALYZE wta_player_metadata;
ANALYZE reserved_player_slugs;

-- Assign available slugs in bulk, then resolve the few remaining collisions.
WITH candidates AS (
    SELECT m.id,
           CASE WHEN duplicates.total > 1 THEN m.base_slug || '-' || m.id
                ELSE m.base_slug
           END AS slug
    FROM wta_player_metadata m
    JOIN (
        SELECT base_slug, count(*) AS total
        FROM wta_player_metadata
        GROUP BY base_slug
    ) duplicates USING (base_slug)
    LEFT JOIN wta."Player" p ON p.id = m.id
    WHERE p.slug IS NULL
), available AS (
    SELECT c.id, c.slug, row_number() OVER (PARTITION BY c.slug ORDER BY c.id) AS priority
    FROM candidates c
    WHERE NOT EXISTS (SELECT 1 FROM reserved_player_slugs r WHERE r.slug = c.slug)
)
UPDATE wta_player_metadata m
SET slug = a.slug
FROM available a
WHERE a.priority = 1 AND m.id = a.id;

INSERT INTO reserved_player_slugs
SELECT slug FROM wta_player_metadata WHERE slug IS NOT NULL;

DO $$
DECLARE
    metadata record;
    candidate text;
    suffix integer;
BEGIN
    FOR metadata IN
        SELECT m.id, m.base_slug
        FROM wta_player_metadata m
        LEFT JOIN wta."Player" p ON p.id = m.id
        WHERE p.slug IS NULL AND m.slug IS NULL
        ORDER BY m.id
    LOOP
        candidate := metadata.base_slug || '-' || metadata.id;
        suffix := 1;
        LOOP
            INSERT INTO reserved_player_slugs VALUES (candidate) ON CONFLICT DO NOTHING;
            EXIT WHEN FOUND;
            suffix := suffix + 1;
            candidate := metadata.base_slug || '-' || metadata.id || '-' || suffix;
        END LOOP;
        UPDATE wta_player_metadata SET slug = candidate WHERE id = metadata.id;
    END LOOP;
END $$;

INSERT INTO wta."Player" AS p
    (id, player, atpname, slug, birthdate, hand, ioc, height, wikidata_id)
SELECT m.id, m.name, m.name, COALESCE(existing.slug, m.slug),
       m.birthdate, m.hand, m.ioc, m.height, m.wikidata_id
FROM wta_player_metadata m
LEFT JOIN wta."Player" existing ON existing.id = m.id
ON CONFLICT (id) DO UPDATE SET
    player = EXCLUDED.player,
    atpname = EXCLUDED.atpname,
    slug = COALESCE(p.slug, EXCLUDED.slug),
    birthdate = COALESCE(EXCLUDED.birthdate, p.birthdate),
    hand = COALESCE(EXCLUDED.hand, p.hand),
    ioc = COALESCE(EXCLUDED.ioc, p.ioc),
    height = COALESCE(EXCLUDED.height, p.height),
    wikidata_id = COALESCE(EXCLUDED.wikidata_id, p.wikidata_id);
""")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, nargs="?", default=DEFAULT_SOURCE)
    parser.add_argument("--pg-bin", type=Path, help="Directory containing psql")
    args = parser.parse_args()
    rows = load_player_metadata(args.source)

    url = next(line.split("=", 1)[1] for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines()
               if line.startswith("DATABASE_URL="))
    db = urlsplit(url.strip().strip("\"'"))
    if db.hostname not in {"localhost", "127.0.0.1", "::1"} or db.path != "/tennis":
        raise SystemExit("The importer expects the local tennis database.")
    connection = ["-h", db.hostname, "-p", str(db.port or 5432), "-U", unquote(db.username or ""), "-d", "tennis"]
    env = {**os.environ, "PGPASSWORD": unquote(db.password or ""), "PGCLIENTENCODING": "UTF8"}
    psql = str(args.pg_bin / ("psql.exe" if os.name == "nt" else "psql")) if args.pg_bin else "psql"

    with tempfile.TemporaryDirectory() as tmp:
        sql_path = Path(tmp) / "wta_players.sql"
        with sql_path.open("w", encoding="utf-8", newline="") as file:
            file.write("SELECT pg_advisory_xact_lock(hashtext('tml-wta-import'));\n")
            write_player_metadata(file, rows)
            file.write(r"""
-- Refresh the WTA materialized views that depend directly on player metadata.
SELECT format('REFRESH MATERIALIZED VIEW %I.%I;', schemaname, matviewname)
FROM pg_matviews
WHERE schemaname = 'wta'
  AND definition ILIKE '%"Player"%'
ORDER BY matviewname
\gexec

SELECT count(*) AS total_players, count(birthdate) AS with_birthdate,
       count(height) AS with_height, count(wikidata_id) AS with_wikidata_id
FROM wta."Player";
""")
        subprocess.run([psql, *connection, "-X", "-v", "ON_ERROR_STOP=1",
                        "--single-transaction", "--file", str(sql_path)], env=env, check=True)


if __name__ == "__main__":
    main()

