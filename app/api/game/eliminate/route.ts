import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { Player, TerritoryMap, ChatMessage } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';
import { getGameId, gk } from '@/lib/game';
import { GameState } from '@/lib/types';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';
import { getStartingCapabilities, hasWonByCapability } from '@/lib/game-data/victory';
import { getDominantNeutralInfluence, normalizeMainNeutralInfluence, MainBlocName } from '@/lib/game-data/main-game-influence';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot eliminate an empire while a turn is processing.' }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const empireName = typeof body?.empireName === 'string' ? body.empireName.trim() : '';
  const year = body?.year;
  if (!empireName) return NextResponse.json({ error: 'A valid empireName is required.' }, { status: 400 });

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const idx = players.findIndex(p => p.empire.toLowerCase() === empireName.toLowerCase());
  if (idx === -1) return NextResponse.json({ error: 'Empire not found' }, { status: 404 });
  if (players[idx].status === 'eliminated') {
    return NextResponse.json({ error: 'This empire has already been eliminated.' }, { status: 409 });
  }

  // Use the simulation year, not the server's real-world calendar year.
  const gameState = await dbGet<GameState>(k('game:state'));
  const eliminatedYear = Number.isInteger(year) && year > 0
    ? year
    : gameState?.currentYear ?? new Date().getFullYear();
  players[idx].status = 'eliminated';
  players[idx].eliminatedYear = eliminatedYear;
  players[idx].territories = [];

  // Main-game victory is checked immediately after GM elimination as well as after action resolution.
  if (gameState && (!gameState.scenarioId || gameState.scenarioId === 'main') && !gameState.winner) {
    const capabilities = gameState.blocCapabilities ?? getStartingCapabilities();
    const activeEmpires = new Set(players.filter(player => player.status === 'active').map(player => player.empire));
    const activeCapabilities = Object.fromEntries(
      Object.entries(capabilities).filter(([bloc]) => activeEmpires.has(bloc)),
    );
    const activeBlocNames = Object.keys(activeCapabilities);
    const winner = activeBlocNames.length === 1
      ? activeBlocNames[0]
      : activeBlocNames.find(bloc => hasWonByCapability(bloc, activeCapabilities)) ?? null;
    if (winner) {
      const victoryReason = activeBlocNames.length === 1
        ? 'All opposing empires have been eliminated.'
        : 'The winning bloc exceeds every remaining bloc combined in Military or Economic Capability.';
      await dbSet(k('game:state'), { ...gameState, winner, victoryReason });
    }
  }

  // WWII ends when every nation on one team has been eliminated.
  if (gameState?.scenarioId === 'wwii-1941' && !gameState.winner) {
    const eliminatedTeam = Object.entries(WWII_1941_SCENARIO.teams).find(([, members]) =>
      members.every((member) => players.some((player) => player.empire === member && player.status === 'eliminated')),
    );
    if (eliminatedTeam) {
      const winningTeam = Object.keys(WWII_1941_SCENARIO.teams).find((team) => team !== eliminatedTeam[0])!;
      await dbSet(k('game:state'), { ...gameState, winner: winningTeam, victoryReason: `Every nation in the ${eliminatedTeam[0]} team has been eliminated.` });
    }
  }

  // Clear their territories on the map.
  const map = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  for (const [country, territory] of Object.entries(map)) {
    if (territory.empire.toLowerCase() === empireName.toLowerCase()) {
      map[country] = { ...territory, empire: 'Ungoverned', color: '#374151', status: 'ungoverned' };
    }
  }

  // Neutral countries must immediately stop showing an eliminated bloc as
  // their influence leader. Preserve the recorded percentages, but exclude
  // eliminated empires when determining who can actually hold influence.
  if (!gameState?.scenarioId || gameState.scenarioId === 'main') {
    const storedInfluence = await dbGet<Record<string, Partial<Record<MainBlocName, number>>>>(k('scenario:main-influence'));
    const influence = normalizeMainNeutralInfluence(storedInfluence);
    const eliminatedEmpires = new Set(players.filter(player => player.status === 'eliminated').map(player => player.empire));
    const blocColors: Record<string, string> = {
      'Pax Americana': '#2563eb',
      'Sino-Russian Axis': '#dc2626',
      'European Union': '#eab308',
      'Meridian Axis': '#16a34a',
      'Monsoon Pact': '#9333ea',
    };
    for (const [nation, shares] of Object.entries(influence)) {
      const eligibleShares = Object.fromEntries(
        Object.entries(shares).map(([bloc, percentage]) => [
          bloc,
          eliminatedEmpires.has(bloc) ? 0 : percentage,
        ]),
      ) as Partial<Record<MainBlocName, number>>;
      const dominant = getDominantNeutralInfluence(eligibleShares);
      const existing = map[nation];
      if (dominant) {
        const owner = players.find(player => player.empire === dominant && player.status === 'active');
        map[nation] = {
          empire: dominant,
          leader: owner?.name ?? existing?.leader ?? '',
          color: blocColors[dominant] ?? '#64748b',
          status: 'active',
          since: existing?.empire === dominant ? existing.since : eliminatedYear,
        };
      } else {
        map[nation] = {
          empire: 'Neutral Nation',
          leader: 'Influence competition',
          color: '#64748b',
          status: 'ungoverned',
          since: existing?.since ?? eliminatedYear,
        };
      }
    }
  }

  // Keep every active player's territory list synchronized with the map.
  const updatedPlayers = players.map(player => ({
    ...player,
    territories: player.status === 'active'
      ? Object.entries(map)
          .filter(([, territory]) => territory.empire === player.empire && territory.status === 'active')
          .map(([country]) => country)
      : [],
  }));
  await Promise.all([
    dbSet(k('game:players'), updatedPlayers),
    dbSet(k('map:territories'), map),
  ]);

  // Post public chat notification
  const msg: ChatMessage = {
    id: uuidv4(),
    senderName: 'Game Master',
    empireName: 'GM',
    color: '#ffffff',
    text: `📢 ${empireName} has been eliminated. Their territories are now ungoverned.`,
    timestamp: Date.now(),
    isGM: true,
  };
  const chat = await dbGet<ChatMessage[]>(k('chat:public')) ?? [];
  chat.push(msg);
  await dbSet(k('chat:public'), chat.slice(-500));

  return NextResponse.json({ success: true });
}
