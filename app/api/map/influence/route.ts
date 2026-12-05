import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { getGameId, gk } from '@/lib/game';
import { Player, TerritoryMap } from '@/lib/types';
import {
  getDominantNeutralInfluence,
  MAIN_NEUTRAL_STARTING_INFLUENCE,
  normalizeMainNeutralInfluence,
  MainBlocName,
} from '@/lib/game-data/main-game-influence';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const k = gk(getGameId(req));
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot edit neutral influence while a turn is processing.' }, { status: 409 });
  }
  const gameState = await dbGet<{ scenarioId?: string }>(k('game:state'));
  if (gameState?.scenarioId && gameState.scenarioId !== 'main') {
    return NextResponse.json({ error: 'Neutral influence editing is only available in the main scenario.' }, { status: 409 });
  }
  const stored = await dbGet<Record<string, Partial<Record<MainBlocName, number>>>>(k('scenario:main-influence'));
  const influence = normalizeMainNeutralInfluence(stored);
  const dominance = Object.fromEntries(
    Object.entries(influence).map(([nation, shares]) => [nation, getDominantNeutralInfluence(shares)]),
  );
  return NextResponse.json({ influence, dominance, startingInfluence: MAIN_NEUTRAL_STARTING_INFLUENCE });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.influence !== 'object' || Array.isArray(body.influence)) {
    return NextResponse.json({ error: 'A complete neutral influence map is required.' }, { status: 400 });
  }

  const influence = body.influence as Record<string, Record<string, unknown>>;
  const blocs: MainBlocName[] = ['Pax Americana', 'Sino-Russian Axis', 'European Union', 'Meridian Axis', 'Monsoon Pact'];
  for (const nation of Object.keys(MAIN_NEUTRAL_STARTING_INFLUENCE)) {
    const shares = influence[nation];
    if (!shares || blocs.some((bloc) => typeof shares[bloc] !== 'number' || !Number.isFinite(shares[bloc]) || shares[bloc] < 0 || shares[bloc] > 100)) {
      return NextResponse.json({ error: 'Each neutral nation must have five valid influence percentages from 0 to 100.' }, { status: 400 });
    }
    const total = blocs.reduce((sum, bloc) => sum + (shares[bloc] as number), 0);
    if (Math.abs(total - 100) > 0.01) {
      return NextResponse.json({ error: nation + ' influence must total exactly 100%.' }, { status: 400 });
    }
  }

  const k = gk(getGameId(req));
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot edit neutral influence while a turn is processing.' }, { status: 409 });
  }
  const gameState = await dbGet<{ scenarioId?: string }>(k('game:state'));
  if (gameState?.scenarioId && gameState.scenarioId !== 'main') {
    return NextResponse.json({ error: 'Neutral influence editing is only available in the main scenario.' }, { status: 409 });
  }
  const normalized = normalizeMainNeutralInfluence(influence as Record<string, Partial<Record<MainBlocName, number>>>);
  await dbSet(k('scenario:main-influence'), normalized);

  const territoryMap = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const eliminatedEmpires = new Set(players.filter(player => player.status === 'eliminated').map(player => player.empire));
  const dominance = Object.fromEntries(
    Object.entries(normalized).map(([nation, shares]) => {
      const eligibleShares = Object.fromEntries(
        Object.entries(shares).map(([bloc, percentage]) => [
          bloc,
          eliminatedEmpires.has(bloc) ? 0 : percentage,
        ]),
      ) as Partial<Record<MainBlocName, number>>;
      return [nation, getDominantNeutralInfluence(eligibleShares)];
    }),
  );
  const currentYear = (await dbGet<{ currentYear?: number }>(k('game:state')))?.currentYear ?? 2029;
  for (const [nation, bloc] of Object.entries(dominance)) {
    if (bloc) {
      const owner = players.find(player => player.empire === bloc);
      const existing = territoryMap[nation];
      territoryMap[nation] = {
        empire: bloc,
        leader: owner?.name ?? existing?.leader ?? '',
        color: bloc === 'Pax Americana' ? '#2563eb' : bloc === 'Sino-Russian Axis' ? '#dc2626' : bloc === 'European Union' ? '#eab308' : bloc === 'Meridian Axis' ? '#16a34a' : '#9333ea',
        status: 'active',
        since: existing?.empire === bloc ? existing.since : currentYear,
      };
    } else {
      territoryMap[nation] = {
        empire: 'Neutral Nation',
        leader: 'Influence competition',
        color: '#64748b',
        status: 'ungoverned',
        since: currentYear,
      };
    }
  }
  await dbSet(k('map:territories'), territoryMap);
  const updatedPlayers = players.map(player => ({
    ...player,
    territories: player.status === 'active'
      ? Object.entries(territoryMap)
          .filter(([, territory]) => territory.empire === player.empire && territory.status === 'active')
          .map(([country]) => country)
      : [],
  }));
  await dbSet(k('game:players'), updatedPlayers);
  return NextResponse.json({ ok: true, influence: normalized, dominance });
}
