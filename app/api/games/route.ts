import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel, dbKeys } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { gk } from '@/lib/game';
import { GameInstance, GameState, WarChest, TerritoryMap } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';
import { COLD_WAR_1949_SCENARIO, COLD_WAR_LEADERS } from '@/lib/game-data/cold-war-1949';
import { getStartingCapabilities, getStartingCapabilitySubstats } from '@/lib/game-data/victory';
import { createStartingColdWarInfluence, reconcileColdWarInfluenceState } from '@/lib/engine/cold-war';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { MAIN_NEUTRAL_STARTING_INFLUENCE, getDominantNeutralInfluence } from '@/lib/game-data/main-game-influence';
import { NEUTRAL_NATIONS } from '@/lib/game-data/neutral-nations';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  const index = await dbGet<GameInstance[]>('games:index') ?? [];
  // S2 is the original unprefixed game. Include it in the same management list
  // as newer games while its legacy state still exists.
  const legacyState = await dbGet<GameState>('game:state');
  const legacyGame: GameInstance | null = legacyState ? {
    id: 's2',
    name: 'S2 — Legacy Game',
    startYear: legacyState.startYear ?? legacyState.currentYear ?? 2032,
    scenarioId: legacyState.scenarioId ?? 'main',
    crisesEnabled: legacyState.crisesEnabled,
    contentMode: legacyState.contentMode ?? 'unrestricted',
    setupMode: 'random',
    warChestPerPlayer: 0.25,
    createdAt: 0,
    status: 'active',
  } : null;
  const games = [
    ...index.filter((game) => game.id !== 's2'),
    ...(legacyGame ? [legacyGame] : []),
  ];
  return NextResponse.json({ games });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  let createdGameId: string | null = null;
  try {
  let body;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 }
    );
  }

  const {
    name,
    startYear,
    contentMode,
    setupMode,
    warChestPerPlayer,
    scenarioId,
    crisesEnabled,
    initialAICompute,
  } = body;

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    (startYear !== undefined && !Number.isInteger(startYear))
  ) {
    return NextResponse.json(
      { error: 'A valid game name and starting year are required.' },
      { status: 400 }
    );
  }

  if (
    scenarioId !== undefined &&
    !['main', 'cold-war-1949', 'wwii-1941'].includes(scenarioId)
  ) {
    return NextResponse.json({ error: 'Unsupported game scenario.' }, { status: 400 });
  }
  if (setupMode !== undefined && setupMode !== 'bidding' && setupMode !== 'random') {
    return NextResponse.json({ error: 'Setup mode must be bidding or random.' }, { status: 400 });
  }
  if (contentMode !== undefined && contentMode !== 'unrestricted' && contentMode !== 'school') {
    return NextResponse.json({ error: 'Content mode must be unrestricted or school.' }, { status: 400 });
  }
  if (
    warChestPerPlayer !== undefined &&
    (typeof warChestPerPlayer !== 'number' || !Number.isFinite(warChestPerPlayer) || warChestPerPlayer < 0)
  ) {
    return NextResponse.json({ error: 'War Chest contribution per player must be a non-negative number.' }, { status: 400 });
  }

  const normalizedName = name.trim();
  const existingIndex = await dbGet<GameInstance[]>('games:index') ?? [];
  if (existingIndex.some(game => game.name.trim().toLowerCase() === normalizedName.toLowerCase())) {
    return NextResponse.json({ error: 'A game with that name already exists.' }, { status: 409 });
  }

  const normalizedScenario: 'main' | 'cold-war-1949' | 'wwii-1941' =
    scenarioId === 'cold-war-1949' ? 'cold-war-1949' : scenarioId === 'wwii-1941' ? 'wwii-1941' : 'main';
  const effectiveStartYear = normalizedScenario === 'cold-war-1949' ? 1949 : normalizedScenario === 'wwii-1941' ? 1941 : (startYear ?? 2029);
  const effectiveCrisesEnabled = typeof crisesEnabled === 'boolean' ? crisesEnabled : true;
  if (
    initialAICompute !== undefined &&
    initialAICompute !== null &&
    (!Number.isInteger(initialAICompute) || initialAICompute < 0 || initialAICompute > 1000000000)
  ) {
    return NextResponse.json({ error: 'Initial AI Compute must be a non-negative whole number.' }, { status: 400 });
  }
  const effectiveInitialAICompute =
    typeof initialAICompute === 'number' ? initialAICompute : null;
  let id = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = uuidv4().slice(0, 8);
    if (existingIndex.some(game => game.id === candidate)) continue;
    // Also protect orphaned namespaces that are not present in games:index.
    const candidateKeys = await dbKeys(`${candidate}:*`);
    if (candidateKeys.length === 0) {
      id = candidate;
      break;
    }
  }
  if (!id) {
    return NextResponse.json({ error: 'Could not allocate a unique game ID. Please try again.' }, { status: 503 });
  }
  createdGameId = id;

  const instance: GameInstance = {
    id,
    name: normalizedName,
    startYear: effectiveStartYear,
    scenarioId: normalizedScenario,
    crisesEnabled: effectiveCrisesEnabled,
    contentMode: contentMode ?? 'unrestricted',
    setupMode: setupMode === 'bidding' ? 'bidding' : 'random',
    warChestPerPlayer: warChestPerPlayer ?? 0.25,
    createdAt: Date.now(),
    status: 'active',
  };

  const initialState: GameState = {
    phase: 0,
    currentYear: effectiveStartYear,
    startYear: effectiveStartYear,
    ...(normalizedScenario === 'wwii-1941' ? { currentSeason: 'Spring' as const } : {}),
    scenarioId: normalizedScenario,
    crisesEnabled: effectiveCrisesEnabled,
    crisisConfig: { initialAICompute: effectiveInitialAICompute },
    activeCrisis: null,
    blocCapabilities: normalizedScenario === 'main' ? getStartingCapabilities() : normalizedScenario === 'wwii-1941' ? WWII_1941_SCENARIO.startingCapabilities : undefined,
    blocCapabilitySubstats: normalizedScenario === 'wwii-1941' ? WWII_1941_SCENARIO.startingCapabilitySubstats : normalizedScenario === 'main' ? getStartingCapabilitySubstats() : undefined,
    theme: 'dark-military',
    biddingOpen: false,
    turnOpen: true,
    processingComplete: false,
    contentMode: contentMode ?? 'unrestricted',
  };

  const initialWarChest: WarChest = {
    balance: 0,
    threshold: 0,
    contributions: [],
    lastTurnCost: 0,
    lastUpdated: Date.now(),
  };

  await dbSet(`${id}:game:state`, initialState);
  await dbSet(`${id}:game:players`, []);
  await dbSet(`${id}:war:chest`, initialWarChest);

  if (normalizedScenario === 'main') {
    const blocColors: Record<string, string> = {
      'Pax Americana': '#2563eb',
      'Sino-Russian Axis': '#dc2626',
      'European Union': '#eab308',
      'Meridian Axis': '#16a34a',
      'Monsoon Pact': '#9333ea',
    };
    const startingTerritories: TerritoryMap = Object.fromEntries(
      Object.entries(BLOC_FACTIONS).flatMap(([bloc, definition]) =>
        (definition.memberStates ?? []).map((country) => [country, {
          empire: bloc,
          leader: '',
          color: blocColors[bloc] ?? '#6b7280',
          status: 'active' as const,
          since: effectiveStartYear,
        }]),
      ),
    );
    for (const nation of NEUTRAL_NATIONS) {
      const dominant = getDominantNeutralInfluence(MAIN_NEUTRAL_STARTING_INFLUENCE[nation.name]);
      const neutralColor: Record<string, string> = {
        'Pax Americana': '#2563eb',
        'Sino-Russian Axis': '#dc2626',
        'European Union': '#eab308',
        'Meridian Axis': '#16a34a',
        'Monsoon Pact': '#9333ea',
      };
      startingTerritories[nation.name] = {
        empire: dominant ?? 'Neutral Nation',
        leader: '',
        color: dominant ? neutralColor[dominant] : '#64748b',
        status: dominant ? 'active' : 'ungoverned',
        since: effectiveStartYear,
      };
    }
    await dbSet(`${id}:map:territories`, startingTerritories);
    await dbSet(`${id}:scenario:main-influence`, MAIN_NEUTRAL_STARTING_INFLUENCE);
  }

  if (normalizedScenario === 'wwii-1941') {
    await dbSet(`${id}:scenario:config`, WWII_1941_SCENARIO);
    const startingTerritories: TerritoryMap = {};
    for (const [faction, countries] of Object.entries(WWII_1941_SCENARIO.startingTerritories)) {
      for (const country of countries) startingTerritories[country] = { empire: faction, leader: '', color: WWII_1941_SCENARIO.colors[faction], status: 'active', since: 1941 };
    }
    const neutralCountries = [...WWII_1941_SCENARIO.neutralTerritories];
    for (const country of neutralCountries) startingTerritories[country] = {
      empire: 'Neutral',
      leader: 'Sovereign Government',
      color: WWII_1941_SCENARIO.neutralColor,
      status: 'neutral',
      since: 1941,
    };
    await dbSet(`${id}:map:territories`, startingTerritories);
    await dbSet(`${id}:scenario:state`, { teams: WWII_1941_SCENARIO.teams, surrender: {}, neutralCountries, winner: null });
  }

  if (normalizedScenario === 'cold-war-1949') {
    // Keep the scenario rules and historical leader roster in the game namespace.
    // Regional starting influence is intentionally not fabricated here; it is a
    // separate scenario initialization step because the rules assign it to AI.
    await dbSet(`${id}:scenario:config`, COLD_WAR_1949_SCENARIO);
    await dbSet(`${id}:scenario:leaders`, COLD_WAR_LEADERS);
    await dbSet(`${id}:scenario:stats`, COLD_WAR_1949_SCENARIO.startingStats);
    const startingInfluence = createStartingColdWarInfluence();
    const startingState = {
      defcon: COLD_WAR_1949_SCENARIO.startingDefcon,
      consecutiveActionsWithoutDefconDrop: 0,
      victoryPoints: { USA: 0, USSR: 0 },
      territoryControl: {},
      spaceRaceMilestones: {},
      activeLeaders: COLD_WAR_LEADERS.filter(
        (leader) => leader.startsInGame && leader.startYear <= 1949 && leader.endYear >= 1949,
      ),
    };
    await dbSet(`${id}:scenario:influence`, startingInfluence);
    await dbSet(`${id}:scenario:state`, reconcileColdWarInfluenceState(startingState, startingInfluence));
  }
  await dbSet(`${id}:turn:archive`, []);
  await dbSet(`${id}:chat:public`, []);

  const index = existingIndex;
  index.push(instance);
  await dbSet('games:index', index);

  return NextResponse.json({ ok: true, id, instance });
  } catch (error) {
    console.error('Game creation failed:', error);

    // Game setup writes many namespace records before publishing the game in
    // games:index. If one write fails, clean up the partial namespace so it
    // cannot become an invisible orphan that cannot be selected or deleted.
    if (createdGameId) {
      try {
        const partialKeys = await dbKeys(`${createdGameId}:*`);
        await Promise.all(partialKeys.map((key) => dbDel(key)));
        const currentIndex = await dbGet<GameInstance[]>('games:index') ?? [];
        const published = currentIndex.some((entry) => entry.id === createdGameId);
        if (published) {
          await dbSet('games:index', currentIndex.filter((entry) => entry.id !== createdGameId));
        }
      } catch (cleanupError) {
        console.error('Partial game creation cleanup failed:', cleanupError);
      }
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown game creation error.' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  const { id, status, name } = await req.json();
  if (status !== undefined && status !== 'active' && status !== 'archived') {
    return NextResponse.json({ error: 'Game status must be active or archived.' }, { status: 400 });
  }
  if (status !== undefined && typeof id === 'string' && await dbGet(gk(id)('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot archive or reactivate a game while a turn is processing.' }, { status: 409 });
  }

  const index = await dbGet<GameInstance[]>('games:index') ?? [];
  const i = index.findIndex(g => g.id === id);

  if (i === -1) {
    return NextResponse.json({ error: 'Game not found' }, { status: 404 });
  }

  // Rename the game
  if (name !== undefined) {
    const trimmedName = String(name).trim();

    if (!trimmedName) {
      return NextResponse.json(
        { error: 'Game name cannot be empty' },
        { status: 400 }
      );
    }

    // Don't allow two games to have the same name.
    const duplicate = index.some(
      (g, indexNumber) =>
        indexNumber !== i &&
        g.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );

    if (duplicate) {
      return NextResponse.json(
        { error: 'A game with that name already exists' },
        { status: 409 }
      );
    }

    index[i] = {
      ...index[i],
      name: trimmedName,
    };
  }

  // Preserve the existing status functionality.
  if (status !== undefined) {
    index[i] = {
      ...index[i],
      status,
    };
  }

  await dbSet('games:index', index);

  return NextResponse.json({
    ok: true,
    game: index[i],
  });
}
export async function DELETE(req: NextRequest) {
  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  let body: { id?: unknown; confirm?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ error: 'A valid game ID is required.' }, { status: 400 });
  }
  if (await dbGet(gk(id)('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot delete a game while a turn is processing. Wait for processing to finish.' }, { status: 409 });
  }
  if (body.confirm !== 'DELETE') {
    return NextResponse.json(
      { error: 'Confirmation string must be exactly "DELETE"' },
      { status: 400 }
    );
  }

  const index = await dbGet<GameInstance[]>('games:index') ?? [];
  const game = id === 's2'
    ? (await dbGet<GameState>('game:state') ? {
        id: 's2',
        name: 'S2 — Legacy Game',
      } : null)
    : index.find((entry) => entry.id === id);

  if (!game) {
    return NextResponse.json({ error: 'Game not found' }, { status: 404 });
  }

  // Never leave the application with no game to select. S2 is included in
  // this count only while its legacy state still exists.
  const legacyStateExists = id === 's2'
    ? false
    : !!(await dbGet<GameState>('game:state'));
  const remainingGames = index.filter((entry) => entry.id !== id).length +
    (legacyStateExists ? 1 : 0);
  if (remainingGames === 0) {
    return NextResponse.json(
      { error: 'Create another game before deleting the last remaining game.' },
      { status: 409 }
    );
  }

  let gameKeys: string[] = [];
  try {
    if (id === 's2') {
      // S2 uses unprefixed keys. Preserve the shared index, player sessions
      // (handled separately), and every other game's ID-prefixed namespace.
      const allKeys = await dbKeys('*');
      const otherGameIds = index.map((entry) => entry.id).filter((otherId) => otherId !== 's2');
      gameKeys = allKeys.filter((key) =>
        key !== 'games:index' && key !== 'games_index' &&
        !key.startsWith('session:') && !key.startsWith('session_') &&
        // Generated game IDs are the first eight hex characters of a UUID.
        // File-backed storage sanitizes colons to underscores, so protect both
        // representations and every namespace, including orphaned game IDs.
        !/^[a-f0-9]{8}[_:]/i.test(key) &&
        !otherGameIds.some((otherId) => key.startsWith(`${otherId}:`) || key.startsWith(`${otherId}_`))
      );
    } else {
      gameKeys = await dbKeys(`${id}:*`);
    }
  } catch {
    return NextResponse.json(
      { error: 'Could not safely inspect the game data. The game was NOT deleted.' },
      { status: 500 }
    );
  }

  let sessionKeys: string[] = [];
  try {
    const allSessionKeys = await dbKeys('session:*');
    const matchingSessions: string[] = [];
    for (const key of allSessionKeys) {
      const session = await dbGet<{ gameId?: string }>(key);
      // Sessions created before multi-game support have no gameId and belong
      // to the legacy S2 game. Newer sessions always carry their gameId.
      if (session?.gameId === id || (id === 's2' && !session?.gameId)) {
        matchingSessions.push(key);
      }
    }
    sessionKeys = matchingSessions;
  } catch {
    return NextResponse.json(
      { error: 'Could not safely inspect player sessions. The game was NOT deleted.' },
      { status: 500 }
    );
  }

  const keysToDelete = Array.from(new Set([...gameKeys, ...sessionKeys]));
  try {
    await Promise.all(keysToDelete.map((key) => dbDel(key)));
  } catch {
    return NextResponse.json(
      { error: 'Some game data could not be deleted. The game remains listed so the incomplete deletion can be investigated.' },
      { status: 500 }
    );
  }

  if (id !== 's2') {
    await dbSet('games:index', index.filter((entry) => entry.id !== id));
  }

  return NextResponse.json({
    ok: true,
    deletedGame: game,
    deletedKeys: keysToDelete.length,
  });
}
