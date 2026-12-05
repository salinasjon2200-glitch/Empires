import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { hashPassword } from '@/lib/auth';
import { getGameId, gk } from '@/lib/game';
import { Player, GameState, TerritoryMap } from '@/lib/types';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { randomInt } from 'node:crypto';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';
import { COLD_WAR_1949_SCENARIO } from '@/lib/game-data/cold-war-1949';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot add a player while a turn is processing.' }, { status: 409 });
  }

  const { name, empire: requestedEmpire, password, color } = await req.json();

  if (!name || !requestedEmpire || !password) {
    return NextResponse.json({ error: 'name, empire, and password are required' }, { status: 400 });
  }

  const players = await dbGet<Player[]>(k('game:players')) ?? [];

  if (players.find(p => p.name.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: `Player name "${name}" already exists in this game` }, { status: 409 });
  }
  const state = await dbGet<GameState>(k('game:state'));
  const coldWar = state?.scenarioId === 'cold-war-1949';
  const wwii = state?.scenarioId === 'wwii-1941';
  const limit = coldWar ? 2 : wwii ? 6 : 5;
  if (players.length >= limit) return NextResponse.json({ error: `This game already has its maximum of ${limit} players.` }, { status: 409 });

  let empire: string;
  if (coldWar) {
    const remaining = (['USA', 'USSR'] as const).filter(faction => !players.some(player => player.empire === faction));
    if (players.length === 0) {
      if (requestedEmpire !== 'USA' && requestedEmpire !== 'USSR') return NextResponse.json({ error: 'The first Cold War player must choose USA or USSR.' }, { status: 400 });
      empire = requestedEmpire;
    } else empire = remaining[0];
  } else if (wwii) {
    const remaining = WWII_1941_SCENARIO.factions.filter(faction => !players.some(player => player.empire === faction));
    if (!remaining.length) return NextResponse.json({ error: 'All six WWII nations are already assigned.' }, { status: 409 });
    empire = remaining[0];
  } else {
    const available = Object.keys(BLOC_FACTIONS).filter(faction => !players.some(player => player.empire === faction));
    if (!available.length) return NextResponse.json({ error: 'All five blocs are already assigned.' }, { status: 409 });
    empire = available[randomInt(available.length)];
  }
  if (players.some(player => player.empire.toLowerCase() === empire.toLowerCase())) {
    return NextResponse.json({ error: `Faction "${empire}" is already assigned.` }, { status: 409 });
  }

  const passwordHash = await hashPassword(password);
  const map = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const factionTerritories = coldWar ? [empire] : wwii ? (WWII_1941_SCENARIO.startingTerritories[empire as keyof typeof WWII_1941_SCENARIO.startingTerritories] ?? []) : Array.from(new Set([...(BLOC_FACTIONS[empire]?.memberStates ?? []), ...Object.entries(map).filter(([, territory]) => territory.empire === empire && territory.status === 'active').map(([country]) => country)]));
  const factionColor = coldWar ? COLD_WAR_1949_SCENARIO.colors[empire as 'USA' | 'USSR'] : wwii ? WWII_1941_SCENARIO.colors[empire] : factionTerritories.map(country => map[country]?.color).find(Boolean);

  const newPlayer: Player = {
    name,
    empire,
    color: color ?? factionColor ?? '#6366f1',
    passwordHash,
    status: 'active',
    joinedYear: state?.currentYear ?? 2029,
    territories: factionTerritories,
  };

  const previousPlayers = [...players];
  const previousMap = { ...map };
  players.push(newPlayer);
  try {
    await dbSet(k('game:players'), players);
    if (coldWar) {
      map[empire] = { empire, leader: name, color: newPlayer.color, status: 'active', since: 1949 };
    } else {
      for (const country of factionTerritories) {
        map[country] = {
          ...(map[country] ?? { empire, color: newPlayer.color, status: 'active' as const, since: state?.currentYear ?? 2029 }),
          empire,
          leader: name,
          color: newPlayer.color,
          status: 'active',
        };
      }
    }
    await dbSet(k('map:territories'), map);
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    try { await dbSet(k('game:players'), previousPlayers); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    try { await dbSet(k('map:territories'), previousMap); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    console.error('Manual player creation failed; rollback errors:', { error, rollbackErrors });
    return NextResponse.json({
      error: rollbackErrors.length
        ? 'Player creation failed and cleanup was incomplete. Inspect the game before retrying.'
        : 'Player creation failed. No player was added; please try again.',
    }, { status: 500 });
  }

  return NextResponse.json({ success: true, player: { name, empire, color: newPlayer.color } });
}
