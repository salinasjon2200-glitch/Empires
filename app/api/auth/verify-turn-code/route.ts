import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { getSession, extractToken } from '@/lib/auth';
import { GameState, TurnCodes, Player } from '@/lib/types';
import { getGameId, gk, getTurnStorageId } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { turnCode } = await req.json();
    const token = extractToken(req);
    if (!token) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

    const session = await getSession(token);
    if (!session) return NextResponse.json({ error: 'Invalid session' }, { status: 401 });

    const gameId = getGameId(req);
    if (session.gameId ? session.gameId !== gameId : gameId !== 's2') {
      return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
    }
    const players = await dbGet<Player[]>(gk(gameId)('game:players')) ?? [];
    const registeredPlayer = players.find(player =>
      player.name === session.playerName && player.empire === session.empireName,
    );
    if (!registeredPlayer || registeredPlayer.status !== 'active') {
      return NextResponse.json({ error: 'Only active registered players can redeem turn codes.' }, { status: 403 });
    }
    if (typeof turnCode !== 'string' || !turnCode.trim()) {
      return NextResponse.json({ valid: false, error: 'Enter a valid turn code.' }, { status: 400 });
    }

    const k = gk(gameId);
    if (await dbGet(k('turn:process-lock'))) {
      return NextResponse.json({ valid: false, error: 'Turn codes cannot be redeemed while a turn is processing.' }, { status: 409 });
    }
    const gameState = await dbGet<GameState>(k('game:state'));
    const year = gameState?.currentYear ?? parseInt(process.env.NEXT_PUBLIC_STARTING_YEAR ?? '2032');
    const turnId = gameState ? getTurnStorageId(gameState) : year;

    const codes = await dbGet<TurnCodes>(k(`turn:${turnId}:codes`)) ?? {};
    const normalizedCode = turnCode.trim().toUpperCase();
    const code = codes[normalizedCode];

    if (!code) return NextResponse.json({ valid: false, error: 'Invalid code' }, { status: 400 });
    if (code.used) return NextResponse.json({ valid: false, error: 'Code already used' }, { status: 400 });
    if (code.player.toLowerCase() !== session.playerName.toLowerCase()) {
      return NextResponse.json({ valid: false, error: 'Code belongs to a different empire' }, { status: 400 });
    }

    codes[normalizedCode] = { ...code, used: true, usedAt: Date.now() };
    await dbSet(k(`turn:${turnId}:codes`), codes);

    return NextResponse.json({ valid: true, burned: true, year, turnId });
  } catch (e) {
    console.error('verify-turn-code error:', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
