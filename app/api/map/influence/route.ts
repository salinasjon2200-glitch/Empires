import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel } from '@/lib/db';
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
  const gameState = await dbGet<{ scenarioId?: string }>(k('game:state'));
  if (gameState?.scenarioId && gameState.scenarioId !== 'main') {
    return NextResponse.json({ error: 'Neutral influence editing is only available in the main scenario.' }, { status: 409 });
  }
  const [stored, players] = await Promise.all([
    dbGet<Record<string, Partial<Record<MainBlocName, number>>>>(k('scenario:main-influence')),
    dbGet<Player[]>(k('game:players')),
  ]);
  const influence = normalizeMainNeutralInfluence(stored);
  const eliminatedEmpires = new Set((players ?? []).filter(player => player.status === 'eliminated').map(player => player.empire));
  const dominance = Object.fromEntries(
    Object.entries(influence).map(([nation, shares]) => [
      nation,
      getDominantNeutralInfluence(Object.fromEntries(
        Object.entries(shares).map(([bloc, percentage]) => [
          bloc,
          eliminatedEmpires.has(bloc) ? 0 : percentage,
        ]),
      ) as Partial<Record<MainBlocName, number>>),
    ]),
  );
  return NextResponse.json({ influence, dominance, startingInfluence: MAIN_NEUTRAL_STARTING_INFLUENCE });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || !body.influence || typeof body.influence !== 'object' || Array.isArray(body.influence)) {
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
  const [previousInfluence, previousTerritories, players, currentState] = await Promise.all([
    dbGet<Record<string, Partial<Record<MainBlocName, number>>>>(k('scenario:main-influence')),
    dbGet<TerritoryMap>(k('map:territories')),
    dbGet<Player[]>(k('game:players')),
    dbGet<{ currentYear?: number }>(k('game:state')),
  ]);
  const territoryMap: TerritoryMap = { ...(previousTerritories ?? {}) };
  const currentPlayers = players ?? [];
  const eliminatedEmpires = new Set(currentPlayers.filter(player => player.status === 'eliminated').map(player => player.empire));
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
  const currentYear = currentState?.currentYear ?? 2029;
  for (const [nation, bloc] of Object.entries(dominance)) {
    if (bloc) {
      const owner = currentPlayers.find(player => player.empire === bloc);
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
  const updatedPlayers = currentPlayers.map(player => ({
    ...player,
    territories: player.status === 'active'
      ? Object.entries(territoryMap)
          .filter(([, territory]) => territory.empire === player.empire && territory.status === 'active')
          .map(([country]) => country)
      : [],
  }));

  // These three records form one logical map update. Restore the previous
  // versions if any write fails so influence, ownership, and player rosters
  // cannot silently diverge.
  try {
    await dbSet(k('scenario:main-influence'), normalized);
    await dbSet(k('map:territories'), territoryMap);
    await dbSet(k('game:players'), updatedPlayers);
  } catch (error) {
    const rollback = await Promise.allSettled([
      previousInfluence
        ? dbSet(k('scenario:main-influence'), previousInfluence)
        : dbDel(k('scenario:main-influence')),
      dbSet(k('map:territories'), previousTerritories ?? {}),
      dbSet(k('game:players'), currentPlayers),
    ]);
    const rollbackFailed = rollback.some(result => result.status === 'rejected');
    console.error('Neutral influence update failed; rollback status:', { error, rollback });
    return NextResponse.json({
      error: rollbackFailed
        ? 'Neutral influence update failed and automatic rollback was incomplete. Ask the GM to inspect this game before retrying.'
        : 'Neutral influence update failed. No changes were kept; please try again.',
    }, { status: 500 });
  }

  return NextResponse.json({ ok: true, influence: normalized, dominance });
}
