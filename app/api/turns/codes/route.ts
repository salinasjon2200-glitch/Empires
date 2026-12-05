import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'node:crypto';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { GameState, TurnCodes, Player } from '@/lib/types';
import { getGameId, gk, getTurnStorageId } from '@/lib/game';

export const dynamic = 'force-dynamic';

function randomCode(prefix: string): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = prefix.toUpperCase().slice(0, 5) + '-';
  for (let i = 0; i < 4; i++) code += chars[randomInt(chars.length)];
  return code;
}

async function getCurrentTurn(req: NextRequest) {
  const k = gk(getGameId(req));
  const state = await dbGet<GameState>(k('game:state'));
  const year = state?.currentYear ?? 2032;
  const turnId = state ? getTurnStorageId(state) : year;
  return { k, year, turnId };
}

export async function GET(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  const { k, year, turnId } = await getCurrentTurn(req);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Turn codes cannot be changed while a turn is processing.' }, { status: 409 });
  }
  const codes = await dbGet<TurnCodes>(k(`turn:${turnId}:codes`)) ?? {};
  return NextResponse.json({ codes, year, turnId });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ error: 'Invalid code-management request.' }, { status: 400 });
  }

  const { k, year, turnId } = await getCurrentTurn(req);
  const codes = await dbGet<TurnCodes>(k(`turn:${turnId}:codes`)) ?? {};

  if (body.action === 'add') {
    if (typeof body.player !== 'string' || !body.player.trim() || typeof body.code !== 'string' || !body.code.trim()) {
      return NextResponse.json({ error: 'player and code are required.' }, { status: 400 });
    }
    const code = body.code.trim().toUpperCase();
    codes[code] = { used: false, player: body.player.trim() };
    await dbSet(k(`turn:${turnId}:codes`), codes);
    return NextResponse.json({ success: true, codes, year, turnId });
  }

  if (body.action === 'auto-generate') {
    const players = await dbGet<Player[]>(k('game:players')) ?? [];
    const activePlayers = players.filter(player => player.status === 'active');
    for (const player of activePlayers) {
      let code = randomCode(player.name);
      let attempts = 0;
      while (codes[code] && attempts < 20) {
        code = randomCode(player.name);
        attempts++;
      }
      if (codes[code]) {
        return NextResponse.json({ error: 'Could not generate a unique code. Please retry.' }, { status: 503 });
      }
      codes[code] = { used: false, player: player.name };
    }
    await dbSet(k(`turn:${turnId}:codes`), codes);
    return NextResponse.json({ success: true, codes, year, turnId });
  }

  if (body.action === 'reset') {
    for (const code of Object.keys(codes)) codes[code].used = false;
    await dbSet(k(`turn:${turnId}:codes`), codes);
    return NextResponse.json({ success: true, codes, year, turnId });
  }

  if (body.action === 'delete') {
    if (typeof body.code === 'string') {
      delete codes[body.code.trim().toUpperCase()];
      await dbSet(k(`turn:${turnId}:codes`), codes);
    }
    return NextResponse.json({ success: true, codes, year, turnId });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
