import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { Player, TerritoryMap } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

// POST – perform random assignment and save
export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot randomly assign territories while a turn is processing.' }, { status: 409 });
  }

  const { assignments, confirm } = await req.json();
  // assignments: Array<{ playerName: string; empire: string; color: string; country: string }>

  if (!assignments || !Array.isArray(assignments)) {
    return NextResponse.json({ error: 'assignments array required' }, { status: 400 });
  }

  const gameState = await dbGet<{ scenarioId?: string; currentYear?: number }>(k('game:state'));
  if (gameState?.scenarioId && gameState.scenarioId !== 'main') {
    return NextResponse.json({ error: 'Random territory assignment is only available in the main scenario.' }, { status: 409 });
  }

  if (confirm !== true) {
    // Just return preview — don't save
    return NextResponse.json({ ok: true, assignments, confirmed: false });
  }

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const territories: TerritoryMap = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const previousTerritories = { ...territories };
  const simulationYear = gameState?.currentYear ?? 2032;
  const assignedCountries = new Set<string>();

  for (const assignment of assignments) {
    if (
      !assignment ||
      typeof assignment.playerName !== 'string' ||
      typeof assignment.country !== 'string' ||
      !assignment.country.trim()
    ) {
      return NextResponse.json({ error: 'Every assignment must include a valid playerName and country.' }, { status: 400 });
    }
    if (assignedCountries.has(assignment.country)) {
      return NextResponse.json({ error: `Country assigned more than once: ${assignment.country}` }, { status: 400 });
    }
    assignedCountries.add(assignment.country);
    const player = players.find(p => p.name === assignment.playerName && p.status === 'active');
    if (!player) {
      return NextResponse.json({ error: `Player is missing or eliminated: ${assignment.playerName}` }, { status: 400 });
    }
    if (!Object.prototype.hasOwnProperty.call(territories, assignment.country)) {
      return NextResponse.json({ error: `Unknown map territory: ${assignment.country}` }, { status: 400 });
    }
    territories[assignment.country] = {
      empire: player.empire,
      leader: player.name,
      color: player.color,
      status: 'active',
      since: simulationYear,
    };
  }

  // Update active players from the resulting map; eliminated players stay empty.
  const updatedPlayers = players.map(p => ({
    ...p,
    territories: p.status === 'active'
      ? Object.entries(territories)
          .filter(([, territory]) => territory.empire === p.empire && territory.status === 'active')
          .map(([country]) => country)
      : [],
  }));
  try {
    await dbSet(k('map:territories'), territories);
    await dbSet(k('game:players'), updatedPlayers);
  } catch (writeError) {
    const rollbackErrors: unknown[] = [];
    try { await dbSet(k('map:territories'), previousTerritories); } catch (error) { rollbackErrors.push(error); }
    // The map snapshot is captured before mutation below; restore both records
    // to their original values if either half of the assignment fails.
    try { await dbSet(k('game:players'), players); } catch (error) { rollbackErrors.push(error); }
    console.error('Random assignment failed; rollback errors:', { writeError, rollbackErrors });
    return NextResponse.json({
      error: rollbackErrors.length
        ? 'Random assignment failed and automatic cleanup was incomplete. Ask the GM to inspect the game.'
        : 'Random assignment failed. The previous player records were restored.',
    }, { status: 500 });
  }

  return NextResponse.json({ ok: true, territories, confirmed: true });
}
