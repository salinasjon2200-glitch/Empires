import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'node:crypto';
import { dbGet, dbSet, dbDel, dbSetNX } from '@/lib/db';
import { hashPassword, createSession } from '@/lib/auth';
import { Player, GameState, TerritoryMap } from '@/lib/types';
import { PLAYER_COLORS } from '@/lib/constants';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';
import { COLD_WAR_1949_SCENARIO } from '@/lib/game-data/cold-war-1949';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'This game is not accepting new players while a turn is processing.' }, { status: 409 });
  }

  // Serialize registrations so simultaneous requests cannot claim the same
  // faction or overwrite one another's player/map updates.
  const registrationLockKey = k('join:registration-lock');
  const registrationLockAcquired = await dbSetNX(registrationLockKey, { startedAt: Date.now() }, 30);
  if (!registrationLockAcquired) {
    return NextResponse.json({ error: 'Another player is joining this game. Please try again in a moment.' }, { status: 409 });
  }
  // Recheck after acquiring the registration lock: turn processing may have
  // started between the initial check and this lock acquisition.
  if (await dbGet(k('turn:process-lock'))) {
    await dbDel(registrationLockKey);
    return NextResponse.json({ error: 'This game is not accepting new players while a turn is processing.' }, { status: 409 });
  }

  try {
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
  const assignedPlayers = players;
  const coldWar = state.scenarioId === 'cold-war-1949';
  const wwii = state.scenarioId === 'wwii-1941';
  const limit = coldWar ? 2 : wwii ? 6 : 5;
  if (players.length >= limit) {
    await dbSet(k('game:state'), { ...state, joinPassword: undefined });
    return NextResponse.json({ error: `This game is full. The maximum is ${limit} players.` }, { status: 409 });
  }
  if (players.some(player => player.name.toLowerCase() === name.trim().toLowerCase())) {
    return NextResponse.json({ error: 'Player name already taken.' }, { status: 409 });
  }

  let empire: string;
  if (wwii) {
    const remaining = WWII_1941_SCENARIO.factions.filter(faction => !assignedPlayers.some(player => player.empire === faction));
    if (!remaining.length) return NextResponse.json({ error: 'All six WWII nations have been assigned.' }, { status: 409 });
    empire = remaining[0];
  } else if (coldWar) {
    const remaining = (['USA', 'USSR'] as const).filter(faction => !assignedPlayers.some(player => player.empire === faction));
    if (players.length === 0) {
      if (requestedFaction !== 'USA' && requestedFaction !== 'USSR') return NextResponse.json({ error: 'Choose USA or USSR to join the Cold War scenario.' }, { status: 400 });
      empire = requestedFaction;
    } else empire = remaining[0];
  } else {
    const available = Object.keys(BLOC_FACTIONS).filter(faction => !assignedPlayers.some(player => player.empire === faction));
    if (!available.length) return NextResponse.json({ error: 'All five blocs have already been assigned.' }, { status: 409 });
    empire = available[randomInt(available.length)];
  }

  const existingMap = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const previousPlayers = [...players];
  const previousMap = { ...existingMap };
  const factionTerritories = coldWar ? [empire] : wwii ? (WWII_1941_SCENARIO.startingTerritories[empire as keyof typeof WWII_1941_SCENARIO.startingTerritories] ?? []) : Array.from(new Set([...(BLOC_FACTIONS[empire]?.memberStates ?? []), ...Object.entries(existingMap).filter(([, territory]) => territory.empire === empire && territory.status === 'active').map(([country]) => country)]));
  const factionColor = factionTerritories.map(country => existingMap[country]?.color).find(Boolean);
  const color = (coldWar ? COLD_WAR_1949_SCENARIO.colors[empire as 'USA' | 'USSR'] : wwii ? WWII_1941_SCENARIO.colors[empire] : factionColor) ?? PLAYER_COLORS[players.length % PLAYER_COLORS.length];
  const player: Player = { name: name.trim(), empire, email: typeof email === 'string' && email.trim() ? email.trim() : undefined, passwordHash: await hashPassword(password), color, status: 'active', joinedYear: state.currentYear ?? (coldWar ? 1949 : 2029), territories: factionTerritories };
  players.push(player);
  const joinedCount = players.length;
  const gameFull = joinedCount >= limit;
  let sessionToken: string | null = null;
  try {
    await dbSet(k('game:players'), players);
    if (coldWar) {
      existingMap[empire] = { empire, leader: player.name, color, status: 'active', since: 1949 };
    } else {
      for (const country of factionTerritories) {
        existingMap[country] = {
          ...(existingMap[country] ?? { empire, color, status: 'active' as const, since: state.currentYear ?? 2029 }),
          empire,
          leader: player.name,
          color,
          status: 'active',
        };
      }
    }
    await dbSet(k('map:territories'), existingMap);
    if (gameFull) await dbSet(k('game:state'), { ...state, joinPassword: undefined });
    sessionToken = await createSession(player.name, empire, color, { gameId });
  } catch (error) {
    // Registration spans several independent storage writes. If any step
    // fails, compensate by restoring the pre-registration records so a
    // failed request cannot consume a faction or leave an unloginable player.
    const rollbackErrors: unknown[] = [];
    try { await dbSet(k('game:players'), previousPlayers); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    try { await dbSet(k('map:territories'), previousMap); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    if (gameFull) {
      try { await dbSet(k('game:state'), state); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    }
    if (sessionToken) {
      try { await dbDel(`session:${sessionToken}`); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    }
    console.error('Player registration failed; rollback errors:', { error, rollbackErrors });
    return NextResponse.json({
      error: rollbackErrors.length
        ? 'Registration failed and automatic cleanup was incomplete. Ask the GM to inspect this game before retrying.'
        : 'Registration failed. No player was added; please try again.',
    }, { status: 500 });
  }

  if (process.env.RESEND_API_KEY) {
    const html = `New player joined.<br><b>Player:</b> ${player.name}<br><b>Faction:</b> ${empire}${player.email ? `<br><b>Email:</b> ${player.email}` : ''}`;
    fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Empires <onboarding@resend.dev>', to: ['stanleyloomis451@gmail.com'], subject: `New Empires Player: ${empire} (${player.name})`, html }) }).catch(error => console.error('Email notification failed:', error));
  }
  return NextResponse.json({ success: true, sessionToken, name: player.name, empire, color, playersJoined: joinedCount, maxPlayers: limit, gameFull });
  } finally {
    await dbDel(registrationLockKey).catch(error => {
      console.error('Could not release player-registration lock:', error);
    });
  }
}
