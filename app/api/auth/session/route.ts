import { NextRequest, NextResponse } from 'next/server';
import { getSession, extractToken } from '@/lib/auth';
import { dbGet } from '@/lib/db';
import { Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const token = extractToken(req);
  if (!token) return NextResponse.json({ error: 'No token' }, { status: 401 });

  const session = await getSession(token);
  if (!session) return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  if (session.gameId ? session.gameId !== gameId : gameId !== 's2') {
    return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
  }

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const player = players.find(p =>
    p.empire === session.empireName &&
    (p.name === session.playerName ||
      (session.isMergedLeader && p.leaders?.some(leader => leader.name === session.playerName))),
  );
  if (!player) {
    return NextResponse.json({ error: 'This player is no longer registered in the selected game.' }, { status: 403 });
  }

  return NextResponse.json({
    ...session,
    status: player.status,
    territories: player.territories ?? [],
    eliminatedYear: player.eliminatedYear,
  });
}
