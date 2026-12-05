import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel, dbKeys } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { getGameId, gk } from '@/lib/game';
import { GameState, Group, Player, TerritoryMap, WarChest } from '@/lib/types';
import { COLD_WAR_1949_SCENARIO, COLD_WAR_LEADERS } from '@/lib/game-data/cold-war-1949';
import { getStartingCapabilities, getStartingCapabilitySubstats } from '@/lib/game-data/victory';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { MAIN_NEUTRAL_STARTING_INFLUENCE, getDominantNeutralInfluence } from '@/lib/game-data/main-game-influence';
import { NEUTRAL_NATIONS } from '@/lib/game-data/neutral-nations';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';
import { createStartingColdWarInfluence, reconcileColdWarInfluenceState } from '@/lib/engine/cold-war';
import { getTurnStorageId } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot reset while a turn is processing. Wait for processing to finish.' }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'A valid reset request is required.' }, { status: 400 });
  }
  const confirm = body.confirm;
  const startYear = body.startYear ?? 2032;
  const openBidding = body.openBidding ?? false;
  const biddingClosesAt = body.biddingClosesAt; // optional Unix millisecond timestamp
  const keepSettings = body.keepSettings ?? true;

  if (confirm !== 'RESET') {
    return NextResponse.json({ error: 'Confirmation string must be exactly "RESET"' }, { status: 400 });
  }
  if (!Number.isInteger(startYear) || startYear < 1) {
    return NextResponse.json({ error: 'Starting year must be a positive whole number.' }, { status: 400 });
  }
  if (typeof openBidding !== 'boolean' || typeof keepSettings !== 'boolean') {
    return NextResponse.json({ error: 'openBidding and keepSettings must be true or false.' }, { status: 400 });
  }
  if (biddingClosesAt !== undefined && (
    typeof biddingClosesAt !== 'number' || !Number.isFinite(biddingClosesAt) || biddingClosesAt <= Date.now()
  )) {
    return NextResponse.json({ error: 'biddingClosesAt must be a future Unix millisecond timestamp.' }, { status: 400 });
  }

  // ── Collect existing data needed to build the full delete list ───────────
  const [archive, players, groups, currentState] = await Promise.all([
    dbGet<number[]>(k('turn:archive')) ?? Promise.resolve([] as number[]),
    dbGet<Player[]>(k('game:players')) ?? Promise.resolve([] as Player[]),
    dbGet<Group[]>(k('chat:groups')) ?? Promise.resolve([] as Group[]),
    dbGet<GameState>(k('game:state')) ?? Promise.resolve(null),
  ]);

  // ── Build exhaustive delete list from known structured data ──────────────
  const knownKeys: string[] = [
    'game:players',
    'game:state',
    'map:territories',
    'turn:archive',
    'war:chest',
    'chat:public',
    'chat:groups',
    'vote:theme',
    'bidding:bids',
    'bidding:points',
    'scenario:config',
    'scenario:state',
    'scenario:influence',
    'scenario:leaders',
    'scenario:stats',
    'scenario:main-influence',
  ];

  const archiveYears = (archive ?? []) as number[];
  const playerList = (players ?? []) as Player[];
  const currentYear = currentState?.currentYear ?? startYear;
  const currentTurnId = currentState ? getTurnStorageId(currentState) : currentYear;
  knownKeys.push(
    `turn:${currentTurnId}:actions`,
    `turn:${currentTurnId}:structured-actions`,
    `turn:${currentTurnId}:action-resolution`,
    `turn:${currentTurnId}:summary`,
    `turn:${currentTurnId}:advisors`,
    `turn:${currentTurnId}:processing`,
    `turn:${currentTurnId}:codes`,
    `turn:${currentTurnId}:stats`,
  );
  for (const player of playerList) {
    if (player.isMerged || player.leaders) {
      knownKeys.push(`turn:${currentTurnId}:leader-actions:${player.empire}`);
    }
  }
  const groupList = (groups ?? []) as Group[];

  for (const year of archiveYears) {
    knownKeys.push(
      `turn:${year}:actions`,
      `turn:${year}:structured-actions`,
      `turn:${year}:action-resolution`,
      `turn:${year}:summary`,
      `turn:${year}:advisors`,
      `turn:${year}:processing`,
      `turn:${year}:codes`,
      `map:history:${year}`,
    );
    for (const p of playerList) {
      knownKeys.push(`turn:${year}:advisor:${p.name}`);
      if (p.isMerged || p.leaders) knownKeys.push(`turn:${year}:leader-actions:${p.empire}`);
    }
  }

  for (const g of groupList) {
    knownKeys.push(`chat:group:${g.id}`);
  }

  // ── Also sweep wildcards in KV to catch any stragglers ──────────────────
  // (dbKeys with patterns works in KV mode; returns raw keys already including prefix)
  const rawWildcardKeys: string[] = [];
  try {
    const results = await Promise.all([
      dbKeys(k('turn:*:advisor:*')),
      dbKeys(k('turn:*:leader-actions:*')),
      dbKeys(k('turn:*:stats')),
      dbKeys(k('turn:*:structured-actions')),
      dbKeys(k('turn:*:action-resolution')),
      dbKeys(k('turn:*')),
      dbKeys(k('map:history:*')),
      dbKeys(k('chat:private:*')),
      dbKeys(k('chat:group:*')),
      dbKeys('session:*'),
    ]);
    for (const keys of results.slice(0, -1)) rawWildcardKeys.push(...keys);

    // A reset must invalidate the old players' login tokens too. Otherwise,
    // a player whose empire was removed by the reset can remain authenticated
    // and potentially act in the freshly initialized game.
    for (const sessionKey of results[results.length - 1]) {
      const session = await dbGet<{ gameId?: string }>(sessionKey);
      if (session?.gameId === gameId || (gameId === 's2' && !session?.gameId)) {
        rawWildcardKeys.push(sessionKey);
      }
    }
  } catch (error) {
    console.error('Game reset could not enumerate all turn history keys:', error);
    return NextResponse.json({ error: 'Could not safely inspect all turn history. Nothing was reset; please try again.' }, { status: 500 });
  }

  // ── Delete everything ────────────────────────────────────────────────────
  try {
    await Promise.all([
      ...Array.from(new Set(knownKeys)).map(key => dbDel(k(key))),
      ...Array.from(new Set(rawWildcardKeys)).map(key => dbDel(key)), // dbKeys returns fully-qualified keys
    ]);
  } catch (error) {
    console.error('Game reset data deletion failed:', error);
    return NextResponse.json({ error: 'Some old game data could not be cleared. The reset did not finish; inspect the game before trying again.' }, { status: 500 });
  }

  // ── Write fresh game state ───────────────────────────────────────────────
  const scenarioId = currentState?.scenarioId ?? 'main';
  const effectiveStartYear = scenarioId === 'cold-war-1949' ? 1949 : scenarioId === 'wwii-1941' ? 1941 : startYear;
  const crisesEnabled = currentState?.crisesEnabled ?? true;
  const freshState: GameState = {
    phase: openBidding ? 1 : 0,
    currentYear: effectiveStartYear,
    startYear: effectiveStartYear,
    ...(scenarioId === 'wwii-1941' ? { currentSeason: 'Spring' as const } : {}),
    scenarioId,
    crisesEnabled,
    crisisConfig: currentState?.crisisConfig ?? { initialAICompute: null },
    activeCrisis: null,
    ...(scenarioId === 'main'
      ? {
          blocCapabilities: getStartingCapabilities(),
          blocCapabilitySubstats: getStartingCapabilitySubstats(),
        }
      : scenarioId === 'wwii-1941'
        ? {
            blocCapabilities: WWII_1941_SCENARIO.startingCapabilities,
            blocCapabilitySubstats: WWII_1941_SCENARIO.startingCapabilitySubstats,
          }
        : {}),
    theme: keepSettings ? (currentState?.theme ?? 'dark-military') : 'dark-military',
    biddingOpen: openBidding,
    ...(openBidding && biddingClosesAt ? { biddingClosesAt } : {}),
    turnOpen: false,
    processingComplete: false,
    ...(keepSettings && currentState?.contentMode ? { contentMode: currentState.contentMode } : {}),
    ...(keepSettings && currentState?.joinPassword ? { joinPassword: currentState.joinPassword } : {}),
  };

  await dbSet(k('game:state'), freshState);

  // Restore scenario starting data as well as deleting the previous turn.
  // Without this, a reset left the game with an empty map and WWII without a season.
  const startingTerritories: TerritoryMap = {};
  if (scenarioId === 'main') {
    const blocColors: Record<string, string> = {
      'Pax Americana': '#2563eb',
      'Sino-Russian Axis': '#dc2626',
      'European Union': '#eab308',
      'Meridian Axis': '#16a34a',
      'Monsoon Pact': '#9333ea',
    };
    for (const [bloc, definition] of Object.entries(BLOC_FACTIONS)) {
      for (const country of definition.memberStates ?? []) {
        startingTerritories[country] = { empire: bloc, leader: '', color: blocColors[bloc] ?? '#6b7280', status: 'active', since: effectiveStartYear };
      }
    }
    for (const nation of NEUTRAL_NATIONS) {
      const dominant = getDominantNeutralInfluence(MAIN_NEUTRAL_STARTING_INFLUENCE[nation.name]);
      const neutralColor = dominant ? (blocColors[dominant] ?? '#64748b') : '#64748b';
      startingTerritories[nation.name] = {
        empire: dominant ?? 'Neutral Nation',
        leader: '',
        color: neutralColor,
        status: dominant ? 'active' : 'ungoverned',
        since: effectiveStartYear,
      };
    }
    await dbSet(k('scenario:main-influence'), MAIN_NEUTRAL_STARTING_INFLUENCE);
  } else if (scenarioId === 'wwii-1941') {
    await dbSet(k('scenario:config'), WWII_1941_SCENARIO);
    for (const [faction, countries] of Object.entries(WWII_1941_SCENARIO.startingTerritories)) {
      for (const country of countries) {
        startingTerritories[country] = { empire: faction, leader: '', color: WWII_1941_SCENARIO.colors[faction], status: 'active', since: 1941 };
      }
    }
    for (const country of WWII_1941_SCENARIO.neutralTerritories) {
      startingTerritories[country] = {
        empire: 'Neutral',
        leader: 'Sovereign Government',
        color: WWII_1941_SCENARIO.neutralColor,
        status: 'neutral',
        since: 1941,
      };
    }
    await dbSet(k('scenario:state'), { teams: WWII_1941_SCENARIO.teams, surrender: {}, neutralCountries: [...WWII_1941_SCENARIO.neutralTerritories], winner: null });
  } else if (scenarioId === 'cold-war-1949') {
    await dbSet(k('scenario:config'), COLD_WAR_1949_SCENARIO);
    await dbSet(k('scenario:leaders'), COLD_WAR_LEADERS);
    await dbSet(k('scenario:stats'), COLD_WAR_1949_SCENARIO.startingStats);
    const startingInfluence = createStartingColdWarInfluence();
    await dbSet(k('scenario:influence'), startingInfluence);
    const startingState = {
      defcon: COLD_WAR_1949_SCENARIO.startingDefcon,
      consecutiveActionsWithoutDefconDrop: 0,
      victoryPoints: { USA: 0, USSR: 0 },
      territoryControl: {},
      spaceRaceMilestones: {},
      activeLeaders: COLD_WAR_LEADERS.filter((leader) => leader.startsInGame && leader.startYear <= 1949 && leader.endYear >= 1949),
    };
    await dbSet(k('scenario:state'), reconcileColdWarInfluenceState(startingState, startingInfluence));
  }

  await dbSet(k('map:territories'), startingTerritories);
  await dbSet(k('war:chest'), {
    balance: 0,
    threshold: 0,
    contributions: [],
    lastTurnCost: 0,
    lastUpdated: Date.now(),
  } satisfies WarChest);

  return NextResponse.json({
    success: true,
    deletedKnownKeys: knownKeys.length,
    deletedWildcardKeys: rawWildcardKeys.length,
    freshState,
  });
}
