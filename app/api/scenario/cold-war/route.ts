import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken, extractToken, getSession } from '@/lib/auth';
import { GameState, Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';
import { COLD_WAR_1949_SCENARIO, COLD_WAR_LEADERS } from '@/lib/game-data/cold-war-1949';
import { getAvailableColdWarLeaders, normalizeColdWarInfluenceMap, normalizeColdWarStats, reconcileColdWarInfluenceState } from '@/lib/engine/cold-war';

export const dynamic = 'force-dynamic';

/** Read-only Cold War scenario state for authenticated players and the GM. */
export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);
  const isGM = !!extractGMToken(req);
  let playerFaction: 'USA' | 'USSR' | null = null;

  if (!isGM) {
    const token = extractToken(req);
    if (!token) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const session = await getSession(token);
    if (!session) return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
    if (session.gameId ? session.gameId !== gameId : gameId !== 's2') {
      return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
    }
    const players = await dbGet<Player[]>(k('game:players')) ?? [];
    const registered = players.some(player =>
      player.empire === session.empireName &&
      (player.name === session.playerName ||
        (session.isMergedLeader && player.leaders?.some(leader => leader.name === session.playerName))),
    );
    if (!registered) {
      return NextResponse.json({ error: 'This player is no longer registered in the selected game.' }, { status: 403 });
    }
    if (session.empireName !== 'USA' && session.empireName !== 'USSR') {
      return NextResponse.json({ error: 'Only USA and USSR players can access the Cold War scenario.' }, { status: 403 });
    }
    playerFaction = session.empireName;
  }

  const gameState = await dbGet<GameState>(k('game:state'));
  if (gameState?.scenarioId !== 'cold-war-1949') {
    return NextResponse.json({ error: 'This game is not using the Cold War scenario.' }, { status: 404 });
  }

  const [scenarioState, influence, leaders, storedStats] = await Promise.all([
    dbGet<Record<string, unknown>>(k('scenario:state')),
    dbGet<import('@/lib/engine/cold-war').ColdWarInfluenceMap>(k('scenario:influence')),
    dbGet<typeof COLD_WAR_LEADERS>(k('scenario:leaders')),
    dbGet<Record<string, unknown>>(k('scenario:stats')),
  ]);

  const effectiveInfluence = normalizeColdWarInfluenceMap(influence);
  const effectiveStats = normalizeColdWarStats(storedStats);
  if (JSON.stringify(effectiveStats) !== JSON.stringify(storedStats ?? null)) await dbSet(k('scenario:stats'), effectiveStats);
  if (JSON.stringify(effectiveInfluence) !== JSON.stringify(influence ?? null)) {
    await dbSet(k('scenario:influence'), effectiveInfluence);
  }
  const effectiveState = scenarioState
    ? reconcileColdWarInfluenceState(scenarioState as unknown as import('@/lib/engine/cold-war').ColdWarState, effectiveInfluence)
    : scenarioState;
  if (effectiveState) await dbSet(k('scenario:state'), effectiveState);

  return NextResponse.json({
    scenario: COLD_WAR_1949_SCENARIO,
    year: gameState.currentYear,
    state: effectiveState ?? null,
    influence: effectiveInfluence,
    stats: effectiveStats,
    // The GM can inspect both historical rosters. Players can see only
    // their own faction's roster; availableLeaders narrows that to this year's
    // playable, not-yet-active leaders.
    leaders: isGM
      ? leaders ?? COLD_WAR_LEADERS
      : playerFaction
        ? (leaders ?? COLD_WAR_LEADERS).filter(leader => leader.faction === playerFaction)
        : [],
    availableLeaders: (isGM ? COLD_WAR_LEADERS.filter(leader => leader.startYear <= gameState.currentYear && leader.endYear >= gameState.currentYear) : playerFaction ? getAvailableColdWarLeaders(playerFaction, gameState.currentYear) : [])
      .filter(leader => leader.territory && !effectiveState?.activeLeaders?.some(active => active.name === leader.name)),
  });
}
