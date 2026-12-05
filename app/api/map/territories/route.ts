import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { TerritoryMap, Player, GameState } from '@/lib/types';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const territories = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const state = await dbGet<GameState>(k('game:state'));
  const processing = await dbGet(k('turn:process-lock'));
  // One-time-compatible migration for WWII games created before Neutral was
  // represented as its own territory category. Never write during turn processing.
  if (!processing && state?.scenarioId === 'wwii-1941') {
    let changed = false;
    // Only the scenario's explicit neutral roster (and the legacy
    // "Neutral Nation" placeholder) should be migrated. Do not convert every
    // ungoverned territory: elimination and collapse deliberately create
    // ungoverned land, which must remain ungoverned.
    const neutralNames = new Set([
      ...WWII_1941_SCENARIO.neutralTerritories,
      ...Object.keys(territories).filter(country => territories[country]?.empire === 'Neutral Nation'),
    ]);
    for (const country of neutralNames) {
      const current = territories[country];
      if (!current || current.status === 'ungoverned' || current.empire === 'Neutral Nation') {
        territories[country] = {
          empire: 'Neutral',
          leader: 'Sovereign Government',
          color: WWII_1941_SCENARIO.neutralColor,
          status: 'neutral',
          since: current?.since ?? 1941,
        };
        changed = true;
      }
    }
    if (changed) await dbSet(k('map:territories'), territories);
  }
  return NextResponse.json({ territories });
}

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const auth = req.headers.get('Authorization')?.replace('Bearer ', '');
  if (!auth || auth !== process.env.GM_PASSWORD) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot edit territories while a turn is processing.' }, { status: 409 });
  }

  const { country, empire, leader, color, status } = await req.json();
  if (!country) return NextResponse.json({ error: 'Missing country' }, { status: 400 });

  const gameState = await dbGet<GameState>(k('game:state'));
  const simulationYear = gameState?.currentYear ?? new Date().getFullYear();
  const territories = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  if (status === 'active' && players.some(player => player.empire === empire && player.status === 'eliminated')) {
    return NextResponse.json({ error: 'Cannot assign territory to an eliminated empire.' }, { status: 400 });
  }

  if (status === 'remove') {
    delete territories[country];
  } else if (status === 'neutral') {
    territories[country] = {
      empire: 'Neutral',
      leader: 'Sovereign Government',
      color: '#c5a24a',
      status: 'neutral',
      since: simulationYear,
    };
  } else {
    territories[country] = { empire: empire ?? '', leader: leader ?? '', color: color ?? '#6b7280', status: status ?? 'active', since: simulationYear };
  }

  await dbSet(k('map:territories'), territories);

  // Keep player territory lists in sync
  const updated = players.map(p => {
    const terrs = p.territories.filter(t => t !== country);
    if (p.status === 'active' && status === 'active' && p.empire === empire) terrs.push(country);
    return { ...p, territories: p.status === 'eliminated' ? [] : terrs };
  });
  await dbSet(k('game:players'), updated);

  return NextResponse.json({ ok: true, territories });
}
