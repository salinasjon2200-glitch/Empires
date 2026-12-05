import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { GameState } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const state = await dbGet<GameState>(k('game:state')) ?? {
    phase: 0, currentYear: 2032, theme: 'dark-military',
    biddingOpen: false, turnOpen: false, processingComplete: false,
  } as GameState;
  // The join password is an access credential, not public game metadata.
  // Keep it available to the GM dashboard but never expose it to anonymous
  // visitors or ordinary players through this public state endpoint.
  if (extractGMToken(req)) return NextResponse.json(state);
  const { joinPassword: _privateJoinPassword, ...publicState } = state;
  return NextResponse.json(publicState);
}

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot manually change the game year while a turn is processing.' }, { status: 409 });
  }

  const updates = await req.json().catch(() => null);
  if (
    !updates ||
    Object.keys(updates).length !== 1 ||
    !Number.isInteger(updates.currentYear) ||
    updates.currentYear < 1
  ) {
    return NextResponse.json({ error: 'A valid currentYear is required.' }, { status: 400 });
  }

  const current = await dbGet<GameState>(k('game:state')) ?? {} as GameState;
  await dbSet(k('game:state'), { ...current, currentYear: updates.currentYear });
  return NextResponse.json({ success: true });
}
