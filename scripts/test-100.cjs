// 100+ automated test suite for TML-Website (routing, utils, DB integrity, v_match_games,
// RAG SQL golden examples on ATP & WTA, SQL safety validator, and complex router guard).
// Runs in ~30-60s with zero Gemini API quota used.

const fs = require('fs');
const path = require('path');
const { PrismaClient } = require(path.join(process.cwd(), 'node_modules', '@prisma', 'client'));

let passed = 0;
let failed = 0;
const failures = [];

function check(name, actual, expectedOrFn) {
  const ok = typeof expectedOrFn === 'function' ? expectedOrFn(actual) : actual === expectedOrFn;
  if (ok) {
    passed++;
  } else {
    failed++;
    const msg = `FAIL  ${name} => got ${JSON.stringify(actual)}, expected ${typeof expectedOrFn === 'function' ? 'predicate' : JSON.stringify(expectedOrFn)}`;
    failures.push(msg);
    console.log(msg);
  }
}

async function scalar(prisma, sql) {
  const rows = await prisma.$queryRawUnsafe(sql);
  const v = rows[0] ? Object.values(rows[0])[0] : null;
  return typeof v === 'bigint' ? Number(v) : v;
}

// Mirror exact sanitizeReadOnlySql & hasComplexSqlCondition from app/api/records/chat/route.ts
const routeSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'api', 'records', 'chat', 'route.ts'), 'utf8');
const routerRegexMatch = routeSrc.match(/const hasComplexSqlCondition =\s*\n\s*(\/.+\/i)\.test\(question\);/);
if (!routerRegexMatch) throw new Error('Could not extract hasComplexSqlCondition regex from route.ts');
const complexRegex = eval(routerRegexMatch[1]);

function sanitizeReadOnlySql(rawSql) {
  let sql = rawSql
    .trim()
    .replace(/^```(?:sql)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/;\s*$/, '')
    .trim();
  if (!sql) return null;
  if (!/^(SELECT|WITH)\b/i.test(sql)) return null;
  if (sql.includes(';')) return null;
  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|VACUUM|ANALYZE|DO|PREPARE|DEALLOCATE|PG_SLEEP|PG_CATALOG|INFORMATION_SCHEMA)\b/i;
  if (forbidden.test(sql)) return null;
  if (!/\bLIMIT\s+\d+/i.test(sql)) {
    sql = `${sql}\nLIMIT 15`;
  }
  return sql;
}

// Mirror IOC_TO_ISO check directly from lib/utils.ts
const utilsSrc = fs.readFileSync(path.join(process.cwd(), 'lib', 'utils.ts'), 'utf8');
const hasIoc = (ioc, iso) => new RegExp(`\\b${ioc}:\\s*"${iso}"`).test(utilsSrc);

// Mirror tour-path rules directly from lib/tour-path.ts
const tourPathSrc = fs.readFileSync(path.join(process.cwd(), 'lib', 'tour-path.ts'), 'utf8');

(async () => {
  console.log('=== TML-Website 100+ Automated Test Suite ===\n');

  // ── 1. IOC flag mapping checks (10 tests) ──────────────────────────────────
  check('IOC SLO -> SI', hasIoc('SLO', 'SI'), true);
  check('IOC SVN -> SI', hasIoc('SVN', 'SI'), true);
  check('IOC FRG -> DE', hasIoc('FRG', 'DE'), true);
  check('IOC GER -> DE', hasIoc('GER', 'DE'), true);
  check('IOC ITA -> IT', hasIoc('ITA', 'IT'), true);
  check('IOC USA -> US', hasIoc('USA', 'US'), true);
  check('IOC ESP -> ES', hasIoc('ESP', 'ES'), true);
  check('IOC SRB -> RS', hasIoc('SRB', 'RS'), true);
  check('IOC SUI -> CH', hasIoc('SUI', 'CH'), true);
  check('IOC GBR -> GB', hasIoc('GBR', 'GB'), true);

  // ── 2. Shared route & middleware invariants (6 tests) ──────────────────────
  const mwSrc = fs.readFileSync(path.join(process.cwd(), 'middleware.ts'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(process.cwd(), 'components', 'Header.tsx'), 'utf8');
  const rankingSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'ranking', 'page.tsx'), 'utf8');
  const sitemapSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'sitemap.xml', 'route.ts'), 'utf8');

  check('tour-path defines isSharedPath for tennis-match-database', tourPathSrc.includes('tennis-match-database'), true);
  check('middleware checks !isSharedPath(basePath)', mwSrc.includes('!isSharedPath(basePath)'), true);
  check('middleware guards targetPath !== requestPath', mwSrc.includes('targetPath !== requestPath'), true);
  check('Header shows Match Database for WTA', !headerSrc.includes('{tour === "ATP" && <Link href="/tennis-match-database"'), true);
  check('Header shows Rankings for WTA', !headerSrc.includes('{tour === "ATP" && <Link href="/ranking"'), true);
  check('Ranking page uses 4 November 1975 (not 2000)', !rankingSrc.includes('27 November 2000') && rankingSrc.includes('4 November 1975'), true);
  check('sitemap.xml serves static merged index', sitemapSrc.includes('sitemap_index.xml') && sitemapSrc.includes('sitemap-wta-index.xml'), true);

  // ── 3. RAG SQL safety validator (10 tests) ─────────────────────────────────
  check('SQL guard blocks DROP TABLE', sanitizeReadOnlySql('DROP TABLE public."Match"'), null);
  check('SQL guard blocks DELETE', sanitizeReadOnlySql('DELETE FROM public."Match"'), null);
  check('SQL guard blocks UPDATE', sanitizeReadOnlySql('UPDATE public."Match" SET year=2025'), null);
  check('SQL guard blocks INSERT', sanitizeReadOnlySql('INSERT INTO public."Player" VALUES (1)'), null);
  check('SQL guard blocks TRUNCATE', sanitizeReadOnlySql('SELECT 1; TRUNCATE public."Match"'), null);
  check('SQL guard blocks pg_sleep', sanitizeReadOnlySql('SELECT pg_sleep(10)'), null);
  check('SQL guard blocks multi-statement ;', sanitizeReadOnlySql('SELECT 1; SELECT 2'), null);
  check('SQL guard strips markdown fences', sanitizeReadOnlySql('```sql\nSELECT 1\n```'), (v) => v && v.startsWith('SELECT 1') && v.includes('LIMIT 15'));
  check('SQL guard allows WITH CTE', sanitizeReadOnlySql('WITH x AS (SELECT 1) SELECT * FROM x'), (v) => v && v.startsWith('WITH x'));
  check('SQL guard keeps existing LIMIT', sanitizeReadOnlySql('SELECT 1 LIMIT 5'), 'SELECT 1 LIMIT 5');

  // ── 4. RAG complex router guard (10 tests) ─────────────────────────────────
  check('Router catches perdendo più set', complexRegex.test('Chi ha vinto uno Slam perdendo più set lungo il cammino?'), true);
  check('Router catches lungo il cammino', complexRegex.test('Chi ha vinto meno game lungo il cammino?'), true);
  check('Router catches tornei consecutivi', complexRegex.test('Maggior numero di tornei consecutivi in semifinale'), true);
  check('Router catches età attuale', complexRegex.test("Chi ha vinto più Slam all'età attuale di Alcaraz?"), true);
  check('Router catches più giovani di', complexRegex.test('Vittorie contro avversari più giovani di 15 anni'), true);
  check('Router catches sotto di due set', complexRegex.test('Vittorie dopo essere stato sotto di due set'), true);
  check('Router catches tie-break', complexRegex.test('Maggior % di tie-break vinti negli Slam'), true);
  check('Router catches medesimo torneo', complexRegex.test('Maggior gap nel medesimo torneo'), true);
  check('Router catches meglio classificati', complexRegex.test('Vittorie consecutive contro meglio classificati'), true);
  check('Router allows simple "Most Grand Slam titles"', complexRegex.test('Most Grand Slam titles'), false);

  // ── 5. Timi mascot & sitemap XML checks (5 tests) ──────────────────────────
  const mascotSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'records', 'TennisMascot.tsx'), 'utf8');
  const recordsPageSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'records', 'page.tsx'), 'utf8');
  check('Timi bubble is in English', mascotSrc.includes("Hi! I'm Timi, how can I help you?"), true);
  check('Timi badge present', mascotSrc.includes('Timi'), true);
  check('Explore Records by Level & Surface removed', !recordsPageSrc.includes('Explore Records by Level'), true);
  check('route.ts includes CURRENT_DATE age rule', routeSrc.includes('CURRENT_DATE - p.birthdate::date'), true);
  check('route.ts uses 12s AbortSignal timeout', routeSrc.includes('AbortSignal.timeout(12000)'), true);

  // ── 6. Database core integrity & v_match_games (20 tests) ──────────────────
  const prisma = new PrismaClient();
  for (const schema of ['public', 'wta']) {
    check(`${schema}: self-matches = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."Match" WHERE winner_id IS NOT NULL AND winner_id = loser_id`), 0);
    check(`${schema}: negative minutes = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."Match" WHERE minutes < 0`), 0);
    check(`${schema}: future tourney_date > 2027 = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."Match" WHERE tourney_date > '2027-01-01'`), 0);
    check(`${schema}: duplicate Player.slug = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM (SELECT slug FROM "${schema}"."Player" WHERE slug IS NOT NULL GROUP BY slug HAVING COUNT(*) > 1) t`), 0);
    check(`${schema}: level D/WGT leaking with team_event=false = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."Match" WHERE status=true AND team_event=false AND tourney_level IN ('D','WGT')`), 0);
    check(`${schema}: v_match_games negative games = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."v_match_games" WHERE w_games < 0 OR l_games < 0`), 0);
    check(`${schema}: v_match_games total != w+l = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."v_match_games" WHERE total_games != w_games + l_games`), 0);
    check(`${schema}: v_match_games w_sets/l_sets negative = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."v_match_games" WHERE w_sets < 0 OR l_sets < 0`), 0);
    check(`${schema}: v_match_games w_tb/l_tb negative = 0`, await scalar(prisma, `SELECT COUNT(*)::int FROM "${schema}"."v_match_games" WHERE w_tb < 0 OR l_tb < 0`), 0);
    check(`${schema}: v_match_games matches Match count`, await scalar(prisma, `SELECT (SELECT COUNT(*) FROM "${schema}"."v_match_games") - (SELECT COUNT(*) FROM "${schema}"."Match")`), 0);
  }

  // WTA-specific cleanup invariants (3 tests)
  check('wta: non-808 level F = 0', await scalar(prisma, `SELECT COUNT(*)::int FROM wta."Match" WHERE tourney_level='F' AND tourney_id != '808'`), 0);
  check('wta: Wightman Cup in level D = 0', await scalar(prisma, `SELECT COUNT(*)::int FROM wta."Match" WHERE tourney_level='D' AND tourney_name ILIKE '%Wightman%'`), 0);
  check('wta: earliest ranking date = 1975-11-04', await scalar(prisma, `SELECT MIN(date)::date::text FROM wta."RankingDate"`), '1975-11-04');

  // ── 7. Historical DB benchmarks (8 tests) ──────────────────────────────────
  check('ATP: Isner-Mahut 2010 Wimbledon total_games = 183', await scalar(prisma, `SELECT MAX(total_games)::int FROM public.v_match_games WHERE tourney_name='Wimbledon' AND year=2010`), 183);
  check('ATP: Connors career titles = 109', await scalar(prisma, `SELECT COUNT(*)::int FROM public."Match" WHERE status=true AND team_event=false AND (tourney_level IS NULL OR tourney_level NOT IN ('D','WGT')) AND round='F' AND winner_name='Jimmy Connors' AND score NOT LIKE '%WEA%' AND score != 'To play'`), 109);
  check('ATP: Federer career titles = 103', await scalar(prisma, `SELECT COUNT(*)::int FROM public."Match" WHERE status=true AND team_event=false AND (tourney_level IS NULL OR tourney_level NOT IN ('D','WGT')) AND round='F' AND winner_name='Roger Federer' AND score NOT LIKE '%WEA%' AND score != 'To play'`), 103);
  check('ATP: Rotterdam 1984 id=62457 winner_id=L018', await scalar(prisma, `SELECT winner_id FROM public."Match" WHERE id=62457`), 'L018');
  check('WTA: Navratilova career titles = 169', await scalar(prisma, `SELECT COUNT(*)::int FROM wta."Match" WHERE status=true AND team_event=false AND (tourney_level IS NULL OR tourney_level NOT IN ('D','WGT')) AND round='F' AND winner_name='Martina Navratilova' AND score NOT LIKE '%WEA%' AND score != 'To play'`), 169);
  check('WTA: Evert Slam finals lost = 16', await scalar(prisma, `SELECT COUNT(*)::int FROM wta."Match" WHERE status=true AND team_event=false AND tourney_level='G' AND round='F' AND loser_name='Chris Evert'`), 16);
  check('WTA: Graf RG 1988 games_lost = 20', await scalar(prisma, `SELECT SUM(CASE WHEN winner_name='Steffi Graf' THEN l_games ELSE w_games END)::int FROM wta.v_match_games WHERE status=true AND team_event=false AND tourney_level='G' AND tourney_name ILIKE '%Roland Garros%' AND year=1988 AND (winner_name='Steffi Graf' OR loser_name='Steffi Graf')`), 20);
  check('WTA: Clijsters 2002 Finals games_lost = 14', await scalar(prisma, `SELECT SUM(CASE WHEN winner_name='Kim Clijsters' THEN l_games ELSE w_games END)::int FROM wta.v_match_games WHERE status=true AND team_event=false AND tourney_level='F' AND year=2002 AND (winner_name='Kim Clijsters' OR loser_name='Kim Clijsters')`), 14);

  // ── 8. All 26 golden RAG SQL examples × 2 schemas = 52 tests ───────────────
  const examples = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'app', 'api', 'records', 'chat', 'examples.json'), 'utf8'));
  for (const schema of ['public', 'wta']) {
    for (const ex of examples) {
      const sql = ex.sql.replaceAll('{SCHEMA}', schema);
      try {
        const rows = await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
          await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '12000'");
          return tx.$queryRawUnsafe(sql);
        }, { timeout: 15000 });
        check(`RAG ${schema}/${ex.id}`, Array.isArray(rows), true);
      } catch (err) {
        check(`RAG ${schema}/${ex.id}`, err.message, 'no error');
      }
    }
  }

  await prisma.$disconnect();

  const total = passed + failed;
  console.log(`\n=== SUMMARY: ${passed}/${total} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log('\nFailures:');
    for (const f of failures) console.log('  ' + f);
  }
  process.exit(failed > 0 ? 1 : 0);
})();
