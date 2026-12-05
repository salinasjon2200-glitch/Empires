import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel } from '@/lib/db';
import { TerritoryMap, Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';
import { extractGMToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot change map colors while a turn is processing.' }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const empire = typeof body?.empire === 'string' ? body.empire.trim() : '';
  const color = typeof body?.color === 'string' ? body.color : '';
  if (!empire) return NextResponse.json({ error: 'A valid empire name is required.' }, { status: 400 });
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return NextResponse.json({ error: 'Invalid color (must be #rrggbb)' }, { status: 400 });

  const [previousTerritories, previousPlayers] = await Promise.all([
    dbGet<TerritoryMap>(k('map:territories')),
    dbGet<Player[]>(k('game:players')),
  ]);
  const resolvedTerritories = previousTerritories ?? {};
  const resolvedPlayers = previousPlayers ?? [];

  let updated = 0;
  const newTerritories: TerritoryMap = {};
  for (const [country, t] of Object.entries(resolvedTerritories)) {
    if (t.empire === empire) {
      newTerritories[country] = { ...t, color };
      updated++;
    } else {
      newTerritories[country] = t;
    }
  }

  const newPlayers = resolvedPlayers.map(p => p.empire === empire ? { ...p, color } : p);
  if (updated === 0 && !resolvedPlayers.some(player => player.empire === empire)) {
    return NextResponse.json({ error: 'Empire not found in this game.' }, { status: 404 });
  }

  try {
    await dbSet(k('map:territories'), newTerritories);
    await dbSet(k('game:players'), newPlayers);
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
    console.error('Map color update failed; rollback status:', { error, rollback });
    return NextResponse.json({
      error: rollbackFailed
        ? 'Color update failed and automatic rollback was incomplete. Inspect the game before retrying.'
        : 'Color update failed. No changes were kept; please try again.',
    }, { status: 500 });
  }

  return NextResponse.json({ ok: true, updated });
}
