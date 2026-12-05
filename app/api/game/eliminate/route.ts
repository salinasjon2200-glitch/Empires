import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { Player, TerritoryMap, ChatMessage } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';
import { getGameId, gk } from '@/lib/game';
import { GameState } from '@/lib/types';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  const { empireName, year } = await req.json();
  if (!empireName) return NextResponse.json({ error: 'empireName required' }, { status: 400 });

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const idx = players.findIndex(p => p.empire.toLowerCase() === empireName.toLowerCase());
  if (idx === -1) return NextResponse.json({ error: 'Empire not found' }, { status: 404 });

  // Use the simulation year, not the server's real-world calendar year.
  const gameState = await dbGet<GameState>(k('game:state'));
  const eliminatedYear = Number.isInteger(year) ? year : gameState?.currentYear ?? new Date().getFullYear();
  players[idx].status = 'eliminated';
  players[idx].eliminatedYear = eliminatedYear;
  players[idx].territories = [];
  await dbSet(k('game:players'), players);

  // WWII ends when every nation on one team has been eliminated.
  if (gameState?.scenarioId === 'wwii-1941' && !gameState.winner) {
    const eliminatedTeam = Object.entries(WWII_1941_SCENARIO.teams).find(([, members]) =>
      members.every((member) => players.some((player) => player.empire === member && player.status === 'eliminated')),
    );
    if (eliminatedTeam) {
      const winningTeam = Object.keys(WWII_1941_SCENARIO.teams).find((team) => team !== eliminatedTeam[0])!;
      await dbSet(k('game:state'), { ...gameState, winner: winningTeam, victoryReason: `Every nation in the ${eliminatedTeam[0]} team has been eliminated.` });
    }
  }

  // Clear their territories on the map
  const map = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  for (const [country, t] of Object.entries(map)) {
    if (t.empire.toLowerCase() === empireName.toLowerCase()) {
      map[country] = { ...t, empire: 'Ungoverned', color: '#374151', status: 'ungoverned' };
    }
  }
  await dbSet(k('map:territories'), map);

  // Post public chat notification
  const msg: ChatMessage = {
    id: uuidv4(),
    senderName: 'Game Master',
    empireName: 'GM',
    color: '#ffffff',
    text: `📢 ${empireName} has been eliminated. Their territories are now ungoverned.`,
    timestamp: Date.now(),
    isGM: true,
  };
  const chat = await dbGet<ChatMessage[]>(k('chat:public')) ?? [];
  chat.push(msg);
  await dbSet(k('chat:public'), chat.slice(-500));

  return NextResponse.json({ success: true });
}
