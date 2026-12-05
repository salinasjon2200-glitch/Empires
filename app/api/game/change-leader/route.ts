import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbKeys, dbDel } from '@/lib/db';
import { extractGMToken, hashPassword } from '@/lib/auth';
import { getGameId, gk, getTurnStorageId } from '@/lib/game';
import { GameState, Player, TerritoryMap } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const oldEmpireName = typeof body.oldEmpireName === 'string' ? body.oldEmpireName.trim() : '';
    const newLeaderName = typeof body.newLeaderName === 'string' ? body.newLeaderName.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!oldEmpireName || !newLeaderName) {
      return NextResponse.json({ error: 'Select an empire and provide the new leader name.' }, { status: 400 });
    }

    const gameId = getGameId(req);
    const k = gk(gameId);
    if (await dbGet(k('turn:process-lock'))) {
      return NextResponse.json({ error: 'Cannot change a leader while a turn is processing.' }, { status: 409 });
    }
    const players = await dbGet<Player[]>(k('game:players')) ?? [];
    const playerIndex = players.findIndex(player => player.empire === oldEmpireName);
    if (playerIndex < 0) {
      return NextResponse.json({ error: `Empire "${oldEmpireName}" not found.` }, { status: 404 });
    }
    if (players.some((player, index) =>
      index !== playerIndex && player.name.trim().toLowerCase() === newLeaderName.toLowerCase()
    )) {
      return NextResponse.json({ error: 'That leader name is already used by another empire.' }, { status: 409 });
    }

    const oldLeaderName = players[playerIndex].name;
    const previousPlayers = [...players];
    const territories = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
    const previousTerritories = { ...territories };
    const updatedPlayer: Player = {
      ...players[playerIndex],
      name: newLeaderName,
      ...(newPassword.trim() ? { passwordHash: await hashPassword(newPassword.trim()) } : {}),
    };
    players[playerIndex] = updatedPlayer;
    let territoriesUpdated = 0;
    for (const [country, territory] of Object.entries(territories)) {
      if (territory.empire === oldEmpireName) {
        territories[country] = { ...territory, leader: newLeaderName };
        territoriesUpdated += 1;
      }
    }
    try {
      await dbSet(k('game:players'), players);
      await dbSet(k('map:territories'), territories);
    } catch (writeError) {
      const rollbackErrors: unknown[] = [];
      try { await dbSet(k('game:players'), previousPlayers); } catch (error) { rollbackErrors.push(error); }
      try { await dbSet(k('map:territories'), previousTerritories); } catch (error) { rollbackErrors.push(error); }
      console.error('Leader change failed; rollback errors:', { writeError, rollbackErrors });
      return NextResponse.json({
        error: rollbackErrors.length
          ? 'Leader change failed and automatic cleanup was incomplete. Ask the GM to inspect this game.'
          : 'Leader change failed. The previous player and map records were restored.',
      }, { status: 500 });
    }

    // Keep active, non-merged login sessions in sync with the changed leader
    // name so subsequent submissions are attributed to the current player.
    try {
      const sessionKeys = await dbKeys('session:*');
      for (const sessionKey of sessionKeys) {
        const session = await dbGet<{ playerName: string; empireName: string; gameId?: string; isMergedLeader?: boolean }>(sessionKey);
        const belongsToGame = session?.gameId === gameId || (gameId === 's2' && !session?.gameId);
        if (session && belongsToGame && session.empireName === oldEmpireName && !session.isMergedLeader) {
          if (newPassword.trim()) {
            await dbDel(sessionKey);
          } else {
            await dbSet(sessionKey, { ...session, playerName: newLeaderName });
          }
        }
      }
    } catch (sessionError) {
      // The leader/password change is already saved; an old session can still
      // log out and back in if session enumeration is unavailable.
      console.error('Could not refresh existing leader sessions:', sessionError);
    }

    // Legacy free-text submissions are keyed by leader name. Preserve a
    // submission already made this turn when the GM changes the leader.
    const state = await dbGet<GameState>(k('game:state'));
    const turnId = state ? getTurnStorageId(state) : 2032;
    if (oldLeaderName !== newLeaderName) {
      try {
        const actions = await dbGet<Record<string, string>>(k(`turn:${turnId}:actions`)) ?? {};
        if (actions[oldLeaderName] !== undefined && actions[newLeaderName] === undefined) {
          actions[newLeaderName] = actions[oldLeaderName];
          delete actions[oldLeaderName];
          await dbSet(k(`turn:${turnId}:actions`), actions);
        }
      } catch (actionMigrationError) {
        // Player and map records are already consistent. Keep the leader change
        // successful even if preserving a legacy submission needs GM attention.
        console.error('Could not migrate the previous leader action:', actionMigrationError);
      }
    }

    return NextResponse.json({
      success: true,
      empire: oldEmpireName,
      oldLeaderName,
      newLeaderName,
      passwordChanged: !!newPassword.trim(),
      territoriesUpdated,
    });
  } catch (error) {
    console.error('change-leader error:', error);
    return NextResponse.json({ error: 'Could not update the empire leader.' }, { status: 500 });
  }
}
