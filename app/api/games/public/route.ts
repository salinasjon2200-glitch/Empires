import { NextResponse } from 'next/server';
import { dbGet } from '@/lib/db';
import { Player, GameState } from '@/lib/types';
import { GameInstance } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const index = await dbGet<GameInstance[]>('games:index') ?? [];

  const games = await Promise.all(index.filter(game => game.status === 'active').map(async game => {
    const players = await dbGet<Player[]>(`${game.id}:game:players`) ?? [];
    return { id: game.id, name: game.name, startYear: game.startYear, contentMode: game.contentMode, setupMode: 'random' as const, scenarioId: game.scenarioId ?? 'main', playersJoined: players.length, availableFactions: (game.scenarioId === 'cold-war-1949' ? ['USA', 'USSR'] : game.scenarioId === 'wwii-1941' ? ['USA', 'UK', 'USSR', 'Germany', 'Japan', 'Italy'] : []).filter(faction => !players.some(player => player.empire === faction)) };
  }));

  // S2 is the original game and its data uses legacy, unprefixed keys.
  // Read its actual state instead of advertising hard-coded main-game metadata.
  if (!games.some(game => game.id === 's2')) {
    const [legacyState, legacyPlayers] = await Promise.all([
      dbGet<GameState>('game:state'),
      dbGet<Player[]>('game:players'),
    ]);
    if (legacyState) {
      const scenarioId = legacyState.scenarioId ?? 'main';
      const players = legacyPlayers ?? [];
      const factionRoster = scenarioId === 'cold-war-1949'
        ? ['USA', 'USSR']
        : scenarioId === 'wwii-1941'
          ? ['USA', 'UK', 'USSR', 'Germany', 'Japan', 'Italy']
          : [];
      games.unshift({
        id: 's2',
        name: 'S2 — Current Game',
        startYear: legacyState.startYear ?? legacyState.currentYear ?? 2032,
        contentMode: legacyState.contentMode ?? 'unrestricted',
        setupMode: 'random',
        scenarioId,
        playersJoined: players.length,
        availableFactions: factionRoster.filter(faction => !players.some(player => player.empire === faction)),
      });
    }
  }

  return NextResponse.json({ games });
}
