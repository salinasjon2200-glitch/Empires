import { NextResponse } from 'next/server';
import { dbGet } from '@/lib/db';
import { Player } from '@/lib/types';
import { GameInstance } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const index = await dbGet<GameInstance[]>('games:index') ?? [];

  const games = await Promise.all(index.filter(game => game.status === 'active').map(async game => {
    const players = await dbGet<Player[]>(`${game.id}:game:players`) ?? [];
    return { id: game.id, name: game.name, startYear: game.startYear, contentMode: game.contentMode, setupMode: 'random' as const, scenarioId: game.scenarioId ?? 'main', activePlayers: players.filter(player => player.status === 'active').length, availableFactions: (game.scenarioId === 'cold-war-1949' ? ['USA', 'USSR'] : []).filter(faction => !players.some(player => player.status === 'active' && player.empire === faction)) };
  }));

  // S2 is the original game and its data uses the legacy, unprefixed
  // database keys. Make sure it is always available to players even if
  // it has not been added to games:index.
  if (!games.some(game => game.id === 's2')) {
    games.unshift({
      id: 's2',
      name: 'S2 — Current Game',
      startYear: 2032,
      contentMode: 'unrestricted',
      setupMode: 'random',
      scenarioId: 'main',
      activePlayers: (await dbGet<Player[]>('game:players') ?? []).filter(player => player.status === 'active').length,
      availableFactions: [],
    });
  }

  return NextResponse.json({ games });
}
