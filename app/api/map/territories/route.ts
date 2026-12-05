import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel } from '@/lib/db';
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

  const body = await req.json().catch(() => null);
  const country = typeof body?.country === 'string' ? body.country.trim() : '';
  const empire = typeof body?.empire === 'string' ? body.empire.trim() : '';
  const leader = typeof body?.leader === 'string' ? body.leader.trim() : '';
  const color = typeof body?.color === 'string' ? body.color : '';
  const status = body?.status;
  const allowedStatuses = new Set(['active', 'neutral', 'contested', 'ungoverned', 'remove']);
  if (!country) return NextResponse.json({ error: 'A valid country name is required.' }, { status: 400 });
  if (typeof status !== 'string' || !allowedStatuses.has(status)) {
    return NextResponse.json({ error: 'Invalid territory status.' }, { status: 400 });
  }
  if (status === 'active' && (!empire || !/^#[0-9a-fA-F]{6}$/.test(color))) {
    return NextResponse.json({ error: 'An active territory needs an assigned empire and valid color.' }, { status: 400 });
  }

  const gameState = await dbGet<GameState>(k('game:state'));
  const simulationYear = gameState?.currentYear ?? new Date().getFullYear();
  const [previousTerritories, previousPlayers] = await Promise.all([
    dbGet<TerritoryMap>(k('map:territories')),
    dbGet<Player[]>(k('game:players')),
  ]);
  const territories = previousTerritories ?? {};
  const players = previousPlayers ?? [];
  if (status === 'active' && !players.some(player => player.empire === empire && player.status === 'active')) {
    return NextResponse.json({ error: 'Choose an active empire registered in this game.' }, { status: 400 });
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
  } else if (status === 'contested') {
    territories[country] = {
      empire: 'Contested',
      leader: '',
      color: '#6b7280',
      status: 'contested',
      since: simulationYear,
    };
  } else if (status === 'ungoverned') {
    territories[country] = {
      empire: 'Ungoverned',
      leader: '',
      color: '#374151',
      status: 'ungoverned',
      since: simulationYear,
    };
  } else {
    territories[country] = { empire, leader, color, status: 'active', since: simulationYear };
  }

  // Keep player territory lists synchronized with the authoritative map.
  const updated = players.map(player => ({
    ...player,
    territories: player.status === 'active'
      ? Object.entries(territories)
          .filter(([, territory]) => territory.empire === player.empire && territory.status === 'active')
          .map(([name]) => name)
      : [],
  }));

  try {
    await dbSet(k('map:territories'), territories);
    await dbSet(k('game:players'), updated);
  } catch (error) {
    const rollback = await Promise.allSettled([
      previousTerritories
        ? dbSet(k('map:territories'), previousTerritories)
        : dbDel(k('map:territories')),
      previousPlayers
        ? dbSet(k('game:players'), previousPlayers)
        : dbDel(k('game:players')),
    ]);
    const rollbackFailed = rollback.some(result => result.status === 'rejected');
    console.error('Territory update failed; rollback status:', { error, rollback });
    return NextResponse.json({
      error: rollbackFailed
        ? 'Territory update failed and automatic rollback was incomplete. Inspect the game before retrying.'
        : 'Territory update failed. No changes were kept; please try again.',
    }, { status: 500 });
  }

  return NextResponse.json({ ok: true, territories });
}
