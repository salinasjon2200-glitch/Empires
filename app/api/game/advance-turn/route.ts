import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { GameState } from '@/lib/types';
import { getGameId, gk, getTurnStorageId } from '@/lib/game';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot advance the turn while processing is active.' }, { status: 409 });
  }

  const state = await dbGet<GameState>(k('game:state')) ?? {
    phase: 2, currentYear: 2031, theme: 'dark-military',
    biddingOpen: false, turnOpen: false, processingComplete: false,
  } as GameState;

  const completedTurnId = getTurnStorageId(state);
  const archive = await dbGet<number[]>(k('turn:archive')) ?? [];
  if (!archive.includes(completedTurnId)) {
    archive.push(completedTurnId);
    await dbSet(k('turn:archive'), archive);
  }

  let newYear = state.currentYear;
  let newSeason = state.currentSeason;
  if (state.scenarioId === 'wwii-1941') {
    const seasons = ['Spring', 'Summer', 'Fall', 'Winter'] as const;
    const currentIndex = seasons.indexOf((state.currentSeason ?? 'Spring') as typeof seasons[number]);
    const nextIndex = (currentIndex + 1) % seasons.length;
    newSeason = seasons[nextIndex];
    if (nextIndex === 0) newYear += 1;
  } else {
    newYear += 1;
  }

  const newState: GameState = {
    ...state,
    currentYear: newYear,
    ...(state.scenarioId === 'wwii-1941' ? { currentSeason: newSeason } : {}),
    lastCompletedTurnId: completedTurnId,
    turnOpen: true,
    processingComplete: false,
  };

  await dbSet(k('game:state'), newState);
  return NextResponse.json({
    success: true,
    year: newYear,
    season: newSeason ?? null,
    completedTurnId,
  });
}
