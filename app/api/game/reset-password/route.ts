import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbKeys, dbDel } from '@/lib/db';
import { hashPassword, extractGMToken } from '@/lib/auth';
import { Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot reset a player password while a turn is processing.' }, { status: 409 });
  }

  const { empireName, newPassword } = await req.json();
  if (!empireName || !newPassword) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  }

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const idx = players.findIndex(p => p.empire.toLowerCase() === empireName.toLowerCase());
  if (idx === -1) return NextResponse.json({ error: 'Empire not found' }, { status: 404 });

  players[idx].passwordHash = await hashPassword(newPassword);
  await dbSet(k('game:players'), players);

  // A password reset is a credential revocation: invalidate every existing
  // session for this empire in this game so an old token cannot bypass it.
  let sessionsInvalidated = true;
  try {
    const sessionKeys = await dbKeys('session:*');
    const matching: string[] = [];
    for (const sessionKey of sessionKeys) {
      const session = await dbGet<{ gameId?: string; empireName?: string }>(sessionKey);
      const belongsToGame = session?.gameId === gameId || (gameId === 's2' && !session?.gameId);
      if (session && belongsToGame && session.empireName === players[idx].empire) {
        matching.push(sessionKey);
      }
    }
    await Promise.all(matching.map(sessionKey => dbDel(sessionKey)));
  } catch (error) {
    sessionsInvalidated = false;
    console.error('Password reset succeeded but existing sessions could not all be invalidated:', error);
  }

  return NextResponse.json({ success: true, sessionsInvalidated });
}
