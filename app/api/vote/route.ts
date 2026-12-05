import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { verifyGMPassword, getSession } from '@/lib/auth';
import { ThemeVote, GameState, Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

function sessionMatchesGame(session: { gameId?: string }, gameId: string): boolean {
  return session.gameId ? session.gameId === gameId : gameId === 's2';
}

export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Theme voting cannot be finalized while a turn is processing.' }, { status: 409 });
  }
  const votes = await dbGet<ThemeVote>(k('vote:theme')) ?? {};
  const tally = { 'dark-military': 0, 'clean-modern': 0 };
  for (const v of Object.values(votes)) {
    if (v === 'dark-military' || v === 'clean-modern') tally[v]++;
  }
  return NextResponse.json({ votes, tally });
}

export async function POST(req: NextRequest) {
  const { sessionToken, theme } = await req.json();
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!sessionToken || !['dark-military', 'clean-modern'].includes(theme)) {
    return NextResponse.json({ error: 'Invalid vote' }, { status: 400 });
  }

  const session = await getSession(sessionToken);
  if (!session) {
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 401 });
  }
  if (!sessionMatchesGame(session, gameId)) {
    return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Theme voting is closed while a turn is processing.' }, { status: 409 });
  }

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const player = players.find(p => p.name === session.playerName && p.empire === session.empireName);

  if (!player) {
    return NextResponse.json({ error: 'Player not found in this game' }, { status: 404 });
  }
  if (player.status !== 'active') {
    return NextResponse.json({ error: 'Eliminated players cannot vote' }, { status: 403 });
  }

  const votes = await dbGet<ThemeVote>(k('vote:theme')) ?? {};
  votes[player.empire] = theme as 'dark-military' | 'clean-modern';
  await dbSet(k('vote:theme'), votes);

  return NextResponse.json({ success: true, empire: player.empire, theme });
}

export async function PUT(req: NextRequest) {
  const { gmPassword } = await req.json();
  if (!verifyGMPassword(gmPassword)) {
    return NextResponse.json({ error: 'Invalid GM password' }, { status: 401 });
  }

  const k = gk(getGameId(req));
  const votes = await dbGet<ThemeVote>(k('vote:theme')) ?? {};
  const tally = { 'dark-military': 0, 'clean-modern': 0 };
  for (const v of Object.values(votes)) {
    if (v === 'dark-military' || v === 'clean-modern') tally[v]++;
  }
  const winner: 'dark-military' | 'clean-modern' =
    tally['dark-military'] >= tally['clean-modern'] ? 'dark-military' : 'clean-modern';

  const state = await dbGet<GameState>(k('game:state')) ?? {} as GameState;
  await dbSet(k('game:state'), { ...state, theme: winner, phase: 1 });

  return NextResponse.json({ success: true, theme: winner });
}
