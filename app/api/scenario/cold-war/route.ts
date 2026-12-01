import { NextRequest, NextResponse } from 'next/server';
import { dbGet } from '@/lib/db';
import { extractGMToken, extractToken, getSession } from '@/lib/auth';
import { GameState } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';
import { COLD_WAR_1949_SCENARIO, COLD_WAR_LEADERS } from '@/lib/game-data/cold-war-1949';

export const dynamic = 'force-dynamic';

/** Read-only Cold War scenario state for authenticated players and the GM. */
export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);
  const isGM = !!extractGMToken(req);

  if (!isGM) {
    const token = extractToken(req);
    if (!token) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const session = await getSession(token);
    if (!session) return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
    if (session.gameId && session.gameId !== gameId) {
      return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
    }
  }

  const gameState = await dbGet<GameState>(k('game:state'));
  if (gameState?.scenarioId !== 'cold-war-1949') {
    return NextResponse.json({ error: 'This game is not using the Cold War scenario.' }, { status: 404 });
  }

  const [scenarioState, influence, leaders] = await Promise.all([
    dbGet<Record<string, unknown>>(k('scenario:state')),
    dbGet<Record<string, { USA: number; USSR: number }>>(k('scenario:influence')),
    dbGet<typeof COLD_WAR_LEADERS>(k('scenario:leaders')),
  ]);

  return NextResponse.json({
    scenario: COLD_WAR_1949_SCENARIO,
    year: gameState.currentYear,
    state: scenarioState ?? null,
    influence: influence ?? {},
    leaders: leaders ?? COLD_WAR_LEADERS,
  });
}
