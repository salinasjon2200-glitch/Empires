import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'node:crypto';
import { dbGet, dbSet } from '@/lib/db';
import { hashPassword, createSession } from '@/lib/auth';
import { Player, GameState, TerritoryMap } from '@/lib/types';
import { PLAYER_COLORS } from '@/lib/constants';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);
  const body = await req.json().catch(() => null);
  if (!body || body.action !== 'register') return NextResponse.json({ error: 'Invalid registration request.' }, { status: 400 });
  const { name, password, email, joinCode } = body;
  const requestedFaction = typeof body.empire === 'string' ? body.empire : '';
  if (typeof name !== 'string' || !name.trim() || typeof password !== 'string' || !password.trim() || typeof joinCode !== 'string' || !joinCode.trim()) {
    return NextResponse.json({ error: 'Please provide your name, password, and join code.' }, { status: 400 });
  }
  const state = await dbGet<GameState>(k('game:state'));
  if (!state?.joinPassword) return NextResponse.json({ error: 'This game is no longer accepting registrations.' }, { status: 403 });
  if (joinCode !== state.joinPassword) return NextResponse.json({ error: 'Invalid join code.' }, { status: 401 });

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const active = players.filter(player => player.status === 'active');
  const coldWar = state.scenarioId === 'cold-war-1949';
  const limit = coldWar ? 2 : 5;
  if (active.length >= limit) {
    await dbSet(k('game:state'), { ...state, joinPassword: undefined });
    return NextResponse.json({ error: `This game is full. The maximum is ${limit} players.` }, { status: 409 });
  }
  if (active.some(player => player.name.toLowerCase() === name.trim().toLowerCase())) {
    return NextResponse.json({ error: 'Player name already taken.' }, { status: 409 });
  }

  let empire: string;
  if (coldWar) {
    const remaining = (['USA', 'USSR'] as const).filter(faction => !active.some(player => player.empire === faction));
    if (active.length === 0) {
      if (requestedFaction !== 'USA' && requestedFaction !== 'USSR') return NextResponse.json({ error: 'Choose USA or USSR to join the Cold War scenario.' }, { status: 400 });
      empire = requestedFaction;
    } else empire = remaining[0];
  } else {
    const available = Object.keys(BLOC_FACTIONS).filter(faction => !active.some(player => player.empire === faction));
    if (!available.length) return NextResponse.json({ error: 'All five blocs have already been assigned.' }, { status: 409 });
    empire = available[randomInt(available.length)];
  }

  const color = PLAYER_COLORS[players.length % PLAYER_COLORS.length];
  const player: Player = { name: name.trim(), empire, email: typeof email === 'string' && email.trim() ? email.trim() : undefined, passwordHash: await hashPassword(password), color, status: 'active', joinedYear: state.currentYear ?? (coldWar ? 1949 : 2032), territories: coldWar ? [empire] : [] };
  players.push(player);
  await dbSet(k('game:players'), players);
  if (coldWar) {
    const map = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
    map[empire] = { empire, leader: player.name, color, status: 'active', since: 1949 };
    await dbSet(k('map:territories'), map);
  }
  const joinedCount = players.filter(p => p.status === 'active').length;
  const gameFull = joinedCount >= limit;
  if (gameFull) await dbSet(k('game:state'), { ...state, joinPassword: undefined });
  const sessionToken = await createSession(player.name, empire, color, { gameId });

  if (process.env.RESEND_API_KEY) {
    const html = `New player joined.<br><b>Player:</b> ${player.name}<br><b>Faction:</b> ${empire}${player.email ? `<br><b>Email:</b> ${player.email}` : ''}`;
    fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Empires <onboarding@resend.dev>', to: ['stanleyloomis451@gmail.com'], subject: `New Empires Player: ${empire} (${player.name})`, html }) }).catch(error => console.error('Email notification failed:', error));
  }
  return NextResponse.json({ success: true, sessionToken, name: player.name, empire, color, playersJoined: joinedCount, maxPlayers: limit, gameFull });
}
