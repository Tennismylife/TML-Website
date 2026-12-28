import { RecordAnchor } from "@/app/records/RecordLink";
import React from 'react';
import { keyFromParamLabel } from '@/lib/levels';
import { buildRecordFilters, resolveRecordHref } from './record-links';
import { getTour } from '@/lib/tour';
import { recordTourLabel } from './tour-labels';

interface Props {
  activeTab: string | null | undefined;
  activeSubTab?: string | null | undefined;
  currentPath?: string;
  searchParams?: Record<string, string | string[] | undefined>;
}

const SURFACE_LIST = ["Hard", "Clay", "Grass", "Carpet"];
const ROUND_LIST = ["R128", "R64", "R32", "R16", "QF", "SF", "F"];
const BEST_OF_LIST = [3, 5, 1];

function buildRecordHref(
  tab: string | null | undefined,
  sub: string | null | undefined,
  selectedSurfaces: string[],
  selectedLevels: string[],
  selectedRounds?: string,
  selectedBestOf?: number | null,
  currentPath?: string,
) {
  const filters = buildRecordFilters(selectedSurfaces, selectedLevels, selectedRounds, selectedBestOf);
  const slug = tab ? [tab, ...(sub ? [sub] : [])] : [];
  return resolveRecordHref(slug, filters, { currentPath });
}

function getLinkRel(href: string) {
  return href.includes('?') ? 'nofollow' : undefined;
}

export default async function RecordsFilters({ activeTab, activeSubTab, currentPath, searchParams = {} }: Props) {
  const tour = await getTour();
  // Temporary debug to see what values are being passed
  console.log('[RecordsFilters] activeTab:', activeTab, 'activeSubTab:', activeSubTab, 'searchParams:', searchParams);
  const toArray = (v?: string | string[]) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]));

  // Normalize subtab: accept prop (camelCase) or fallback to query param (kebab-case -> camelCase)
  const kebabToKey = (s: string | undefined) => {
    if (!s) return s;
    if (s.includes('-')) {
      const normalized = s.split('-').map((part, idx) => idx === 0 ? part : (part.charAt(0).toUpperCase() + part.slice(1))).join('');
      if (normalized === 'oldestMainDraw') return 'oldest';
      if (normalized === 'youngestMainDraw') return 'youngest';
      if (normalized === 'oldestTitleWinners') return 'oldestWinners';
      if (normalized === 'youngestTitleWinners') return 'youngestWinners';
      return normalized;
    }
    const suffixMap: Record<string, string> = { winners: 'Winners', maindraw: 'MainDraw' };
    const lower = s.toLowerCase();
    for (const [suffix, camel] of Object.entries(suffixMap)) {
      if (lower.endsWith(suffix)) {
        const prefix = s.slice(0, s.length - suffix.length);
        const normalized = prefix + camel;
        if (normalized === 'oldestMainDraw') return 'oldest';
        if (normalized === 'youngestMainDraw') return 'youngest';
        if (normalized === 'oldestTitleWinners') return 'oldestWinners';
        if (normalized === 'youngestTitleWinners') return 'youngestWinners';
        return normalized;
      }
    }
    if (s === 'oldestMainDraw') return 'oldest';
    if (s === 'youngestMainDraw') return 'youngest';
    if (s === 'oldestTitleWinners') return 'oldestWinners';
    if (s === 'youngestTitleWinners') return 'youngestWinners';
    return s;
  };
  const effectiveSub = activeSubTab || (typeof searchParams.subtab === 'string' ? kebabToKey(String(searchParams.subtab)) : undefined);

  // Normalize incoming surface params to Title Case so they match UI labels (e.g., 'clay' -> 'Clay')
  const selectedSurfaces = new Set(toArray(searchParams.surface ?? searchParams['surface[]']).map(s => typeof s === 'string' ? (s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()) : s));
  const rawLevels = toArray(searchParams.level ?? searchParams['level[]']);
  const selectedLevels = new Set(rawLevels.map(l => { const k = keyFromParamLabel(String(l)); return k || String(l).toUpperCase(); }));
  const selectedRounds = typeof searchParams.round === 'string' ? String(searchParams.round) : '';
  const selectedBestOf = searchParams.bestOf ? Number(searchParams.bestOf as string) : null;

  // When activeTab is counterseasons/streak/rounds and effectiveSub is 'round', default round for display to 'F' (Finals)
  const effectiveRoundForDisplay = selectedRounds || (
    ((activeTab === 'counterseasons' || activeTab === 'streak') && effectiveSub === 'round') ||
    (activeTab === 'timespan' && effectiveSub === 'rounds') ||
    activeTab === 'rounds'
      ? 'F' : '');

  const surfaceEmojis: Record<string, string> = {
    Hard: "🟦",
    Clay: "🟧",
    Grass: "🟩",
    Carpet: "🟪",
  };

  const levelList = ['G','M','F','250','500','D'];
  const levelNames: Record<string, string> = {
    G: 'Grand Slam',
    M: recordTourLabel('Masters 1000', tour),
    F: recordTourLabel('ATP Finals', tour),
    500: '500',
    250: '250',
    D: recordTourLabel('Davis Cup', tour),
  };

  const isSeasonsOrSame = activeTab === 'same' || activeTab === 'seasons';
  const isAtAgeLike = activeTab === 'atage' || activeTab === 'ageofnth';
  const hideRoundAndBestOfSubtabs = ['oldest','youngest','oldestWinners','youngestWinners','oldestTitleWinners','youngestTitleWinners','oldestMainDraw','youngestMainDraw','oldest-winners','youngest-winners','oldest-title-winners','youngest-title-winners'];

  const shouldShowFilter = (filter: 'levels' | 'rounds' | 'bestOf' | 'surfaces') => {
    // Percentage → tutti i filtri attivi
    if (activeTab === 'percentage') return true;

    // H2H Count → tutti i filtri attivi
    if (activeTab === 'h2h' && activeSubTab === 'count') return true;

    // Ages → disable bestOf filter in all Ages subtabs
    if (activeTab === 'ages' && filter === 'bestOf') return false;

    // Streak → wins
    if (activeTab === 'streak' && activeSubTab === 'wins') return true;

    // Streak → round
    if (activeTab === 'streak' && activeSubTab === 'round') {
      return ['levels', 'surfaces', 'rounds'].includes(filter);
    }

    // Ages → oldest / youngest
    if (activeTab === 'ages' && (activeSubTab === 'oldest' || activeSubTab === 'youngest' || activeSubTab === 'oldestMainDraw' || activeSubTab === 'youngestMainDraw')) {
      return ['levels', 'surfaces', 'rounds'].includes(filter);
    }

    // Wins, Played, Ages, Percentage → tutti i filtri visibili (eccetto subtab che nascondono round/bestOf)
    if (
      ['wins','played'].includes(activeTab || '') || 
      activeTab === 'ages' || 
      (activeTab === 'seasons' && ['wins','played','percentage'].includes(activeSubTab || '')) ||
      (isAtAgeLike && ['wins','played'].includes(activeSubTab || ''))
    ) {
      if (hideRoundAndBestOfSubtabs.includes(activeSubTab || '') && (filter === 'rounds' || filter === 'bestOf')) return false;
      return true;
    }

    // Entries / Titles → Level e Surface
    if (
      ['entries','titles'].includes(activeTab || '') || 
      (isSeasonsOrSame && ['entries','titles'].includes(activeSubTab || '')) ||
      (isAtAgeLike && ['entries','titles'].includes(activeSubTab || '')) ||
      (activeTab === 'neededto' && activeSubTab === 'titles')
    ) {
      return ['levels','surfaces'].includes(filter);
    }

    // Count / Rounds → Level, Surface, Round
    if (activeTab === 'count' || activeTab === 'rounds') {
      return ['levels','surfaces','rounds'].includes(filter);
    }

    // Timespan
    if (activeTab === 'timespan') {
      if (['entries','titles'].includes(activeSubTab || '')) return ['levels','surfaces'].includes(filter);
      if (activeSubTab === 'rounds') return ['levels','surfaces','rounds'].includes(filter);
    }

    // Roundsonentries
    if (activeTab === 'roundsonentries') {
      if (activeSubTab === 'titles') return ['levels','surfaces'].includes(filter);
      if (activeSubTab === 'round' ) return ['levels','surfaces','rounds'].includes(filter);
    }

    // Same / Seasons
    if (isSeasonsOrSame) {
      if (['wins','played','percentage'].includes(activeSubTab || '')) return true;
      if (['entries','titles'].includes(activeSubTab || '')) return ['levels','surfaces'].includes(filter);
      if (activeSubTab === 'round' ) return ['levels','surfaces','rounds'].includes(filter);
    }

    // ATAge / AgeOfNth
    if (isAtAgeLike) {
      if (['entries','titles'].includes(activeSubTab || '')) return ['levels','surfaces'].includes(filter);
      if (['slam','slams'].includes(activeSubTab || '')) return ['surfaces','rounds'].includes(filter);
      if (activeSubTab === 'round' ) return ['levels','surfaces','rounds'].includes(filter);
    }

    // CounterSeasons → rounds subtab
    if (activeTab === 'counterseasons' && activeSubTab === 'round') {
      return ['levels','surfaces','rounds'].includes(filter);
    }

    // CounterSeasons → titles subtab
    if (activeTab === 'counterseasons' && activeSubTab === 'titles') {
      return ['levels','surfaces'].includes(filter);
    }

    // CounterSeasons → wins subtab
    if (activeTab === 'counterseasons' && activeSubTab === 'wins') {
      return ['levels','surfaces','bestOf','rounds'].includes(filter);
    }

    return false;
  };

  const showLevels = shouldShowFilter('levels');
  const showRounds = shouldShowFilter('rounds');
  const showBestOf = shouldShowFilter('bestOf');
  const showSurfaces = shouldShowFilter('surfaces');

  const showAllRounds = !(
    (isAtAgeLike && activeSubTab === 'round') ||
    (activeTab === 'same' && activeSubTab === 'round') ||
    (activeTab === 'seasons' && activeSubTab === 'round') ||
    (activeTab === 'timespan' && activeSubTab === 'rounds') ||
    (activeTab === 'roundsonentries' && activeSubTab === 'round') ||
    (activeTab === 'counterseasons' && activeSubTab === 'round') ||
    (activeTab === 'streak' && activeSubTab === 'round') ||
    activeTab === 'count' ||
    activeTab === 'rounds'
  );

  const filteredLevelList = levelList.filter(l => {
    if (isAtAgeLike && activeSubTab === 'wins') return true;
    if (['count','entries','titles','timespan','roundsonentries','round','same'].includes(activeTab || '') && l === 'D') return false;
    if (activeTab === 'ages' && l === 'D') return false;
    if (activeTab === 'seasons' && ['entries','titles','round'].includes(effectiveSub || '') && l === 'D') return false;
    if (activeTab === 'seasons' && effectiveSub === 'titles' && l === 'F') return false;
    if (isAtAgeLike && ['entries','titles','round'].includes(effectiveSub || '') && l === 'D') return false;
    if (activeTab === 'neededto' && effectiveSub === 'titles' && l === 'D') return false;
    if (activeTab === 'counterseasons' && ['round','titles'].includes(effectiveSub || '') && l === 'D') return false;
    if (activeTab === 'streak' && effectiveSub === 'round' && l === 'D') return false;
    return true;
  });

  const surfaceColors: Record<string, string> = {
    Hard: '#38bdf8',
    Clay: '#f97316',
    Grass: '#22c55e',
    Carpet: '#a855f7',
  };
  const isWta = (currentPath ?? '').startsWith('/wta/') || tour === 'WTA';
  const activeBg = isWta ? '#db2777' : '#0284c7';
  const activeShadow = isWta
    ? '0 0 14px rgba(219, 39, 119, 0.35)'
    : '0 0 14px rgba(2, 132, 199, 0.35)';
  const pillClass = (active: boolean) =>
    `inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold border transition-all duration-150 ${
      active
        ? 'border-transparent'
        : 'bg-gray-800/75 border-white/10 text-gray-300 hover:bg-white/10 hover:text-white hover:border-white/25'
    }`;
  const pillStyle = (active: boolean) =>
    active
      ? { backgroundColor: activeBg, color: '#FFFFFF', WebkitTextFillColor: '#FFFFFF', boxShadow: activeShadow }
      : undefined;
  const hasAnyActive =
    selectedSurfaces.size > 0 ||
    selectedLevels.size > 0 ||
    selectedRounds !== '' ||
    selectedBestOf !== null;
  const resetHref = buildRecordHref(activeTab, effectiveSub, [], [], undefined, null, currentPath);

  return (
    <div className="mb-5 rounded-2xl border border-white/10 bg-gray-900/80 p-4 shadow-xl backdrop-blur-sm text-gray-100 space-y-3">
      {/* Surfaces */}
      {showSurfaces && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Surface
          </span>
          <div className="flex flex-wrap gap-2">
            {(() => {
              const href = buildRecordHref(activeTab, effectiveSub, [], Array.from(selectedLevels), selectedRounds, selectedBestOf, currentPath);
              const active = selectedSurfaces.size === 0;
              return (
                <RecordAnchor href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  All
                </RecordAnchor>
              );
            })()}
            {SURFACE_LIST.map(surface => {
              const active = selectedSurfaces.has(surface);
              const href = buildRecordHref(activeTab, effectiveSub, active ? [] : [surface], Array.from(selectedLevels), selectedRounds, selectedBestOf, currentPath);
              return (
                <RecordAnchor key={surface} href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: surfaceColors[surface] }} />
                  <span>{surface}</span>
                </RecordAnchor>
              );
            })}
          </div>
        </div>
      )}

      {/* Levels */}
      {showLevels && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Level
          </span>
          <div className="flex flex-wrap gap-2">
            {(() => {
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), [], selectedRounds, selectedBestOf, currentPath);
              const active = selectedLevels.size === 0;
              return (
                <RecordAnchor href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  All
                </RecordAnchor>
              );
            })()}
            {filteredLevelList.map(level => {
              const active = selectedLevels.has(level);
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), active ? [] : [level], selectedRounds, selectedBestOf, currentPath);
              return (
                <RecordAnchor key={level} href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  {levelNames[level] || level}
                </RecordAnchor>
              );
            })}
          </div>
        </div>
      )}

      {/* Rounds */}
      {showRounds && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Rounds
          </span>
          <div className="flex flex-wrap gap-2">
            {showAllRounds && (() => {
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), Array.from(selectedLevels), undefined, selectedBestOf, currentPath);
              const active = selectedRounds === '';
              return (
                <RecordAnchor href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  All
                </RecordAnchor>
              );
            })()}
            {ROUND_LIST.map(r => {
              const active = effectiveRoundForDisplay === r;
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), Array.from(selectedLevels), active ? undefined : r, selectedBestOf, currentPath);
              return (
                <RecordAnchor key={r} href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  {r}
                </RecordAnchor>
              );
            })}
          </div>
        </div>
      )}

      {/* Best of */}
      {showBestOf && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-2 border-t border-white/5 first:pt-0 first:border-t-0">
          <span className="w-20 shrink-0 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
            Best Of
          </span>
          <div className="flex flex-wrap gap-2">
            {(() => {
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), Array.from(selectedLevels), selectedRounds, null, currentPath);
              const active = selectedBestOf === null;
              return (
                <RecordAnchor href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  All
                </RecordAnchor>
              );
            })()}
            {BEST_OF_LIST.map(b => {
              const active = selectedBestOf === b;
              const href = buildRecordHref(activeTab, effectiveSub, Array.from(selectedSurfaces), Array.from(selectedLevels), selectedRounds, active ? null : b, currentPath);
              return (
                <RecordAnchor key={b} href={href} rel={getLinkRel(href)} style={pillStyle(active)} className={pillClass(active)}>
                  {b}
                </RecordAnchor>
              );
            })}
          </div>
        </div>
      )}

      {hasAnyActive && (
        <div className="flex justify-end pt-2 border-t border-white/10">
          <RecordAnchor
            href={resetHref}
            rel={getLinkRel(resetHref)}
            className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-gray-200 hover:bg-white/10 transition-colors"
          >
            Reset filters
          </RecordAnchor>
        </div>
      )}
    </div>
  );
}