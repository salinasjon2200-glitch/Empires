import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { getGameId, gk } from '@/lib/game';
import {
  getDominantNeutralInfluence,
  MAIN_NEUTRAL_STARTING_INFLUENCE,
  normalizeMainNeutralInfluence,
  MainBlocName,
} from '@/lib/game-data/main-game-influence';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const k = gk(getGameId(req));
  const stored = await dbGet<Record<string, Partial<Record<MainBlocName, number>>>>(k('scenario:main-influence'));
  const influence = normalizeMainNeutralInfluence(stored);
  const dominance = Object.fromEntries(
    Object.entries(influence).map(([nation, shares]) => [nation, getDominantNeutralInfluence(shares)]),
  );
  return NextResponse.json({ influence, dominance, startingInfluence: MAIN_NEUTRAL_STARTING_INFLUENCE });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.influence !== 'object' || Array.isArray(body.influence)) {
    return NextResponse.json({ error: 'A complete neutral influence map is required.' }, { status: 400 });
  }

  const influence = body.influence as Record<string, Record<string, unknown>>;
  const blocs: MainBlocName[] = ['Pax Americana', 'Sino-Russian Axis', 'European Union', 'Meridian Axis', 'Monsoon Pact'];
  for (const nation of Object.keys(MAIN_NEUTRAL_STARTING_INFLUENCE)) {
    const shares = influence[nation];
    if (!shares || blocs.some((bloc) => typeof shares[bloc] !== 'number' || !Number.isFinite(shares[bloc]) || shares[bloc] < 0 || shares[bloc] > 100)) {
      return NextResponse.json({ error: 'Each neutral nation must have five valid influence percentages from 0 to 100.' }, { status: 400 });
    }
    const total = blocs.reduce((sum, bloc) => sum + (shares[bloc] as number), 0);
    if (Math.abs(total - 100) > 0.01) {
      return NextResponse.json({ error: nation + ' influence must total exactly 100%.' }, { status: 400 });
    }
  }

  const k = gk(getGameId(req));
  const normalized = normalizeMainNeutralInfluence(influence as Record<string, Partial<Record<MainBlocName, number>>>);
  await dbSet(k('scenario:main-influence'), normalized);
  const dominance = Object.fromEntries(
    Object.entries(normalized).map(([nation, shares]) => [nation, getDominantNeutralInfluence(shares)]),
  );
  return NextResponse.json({ ok: true, influence: normalized, dominance });
}
