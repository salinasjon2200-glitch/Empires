import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { year: string } }) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  const year = parseInt(params.year);
  if (isNaN(year)) {
    return NextResponse.json({ error: 'Invalid year' }, { status: 400 });
  }

  const summary = await dbGet<{ publicSummary: string; perfectKnowledge: string }>(
    k(`turn:${year}:summary`)
  );
  const draft = await dbGet<{ text?: string; status?: string; updatedAt?: number; error?: string }>(
    k(`turn:${year}:pk-draft`)
  );

  if (!summary?.perfectKnowledge && !draft?.text) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json({
    perfectKnowledge: summary?.perfectKnowledge ?? '',
    draft: draft?.text ?? '',
    draftStatus: draft?.status ?? null,
    draftUpdatedAt: draft?.updatedAt ?? null,
    draftError: draft?.error ?? null,
    isComplete: Boolean(summary?.perfectKnowledge && summary.perfectKnowledge.length > 100),
    year,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { year: string } }
) {
  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot edit archived Perfect Knowledge while a turn is processing.' }, { status: 409 });
  }

  const year = parseInt(params.year);
  if (isNaN(year)) {
    return NextResponse.json({ error: 'Invalid year' }, { status: 400 });
  }

  const body = await req.json();
  const perfectKnowledge = body.perfectKnowledge;

  if (typeof perfectKnowledge !== 'string') {
    return NextResponse.json(
      { error: 'perfectKnowledge required' },
      { status: 400 }
    );
  }

  const existing =
    await dbGet<{ publicSummary?: string; perfectKnowledge?: string }>(
      k(`turn:${year}:summary`)
    ) ?? {};

  await dbSet(k(`turn:${year}:summary`), {
    ...existing,
    perfectKnowledge,
  });

  return NextResponse.json({
    ok: true,
    year,
  });
}
