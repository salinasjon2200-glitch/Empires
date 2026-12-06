import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel, dbSetNX } from '@/lib/db';
import { extractGMToken } from '@/lib/auth';
import { WarChest, Player, GameInstance } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';

export const dynamic = 'force-dynamic';

async function getWarChestThreshold(gameId: string, k: (key: string) => string): Promise<number> {
  const [players, games] = await Promise.all([
    dbGet<Player[]>(k('game:players')),
    dbGet<GameInstance[]>('games:index'),
  ]);
  const game = (games ?? []).find(entry => entry.id === gameId);
  const perPlayer = typeof game?.warChestPerPlayer === 'number' &&
    Number.isFinite(game.warChestPerPlayer) && game.warChestPerPlayer >= 0
    ? game.warChestPerPlayer
    : 0.25;
  return (players ?? []).filter(player => player.status === 'active').length * perPlayer;
}

export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const threshold = await getWarChestThreshold(gameId, k);

  const chest = await dbGet<WarChest>(k('war:chest')) ?? {
    balance: 0,
    threshold,
    contributions: [],
    lastTurnCost: 0,
    lastUpdated: Date.now(),
  };

  // GET must remain read-only. Persisting a recalculated threshold here could
  // overwrite a simultaneous contribution or turn-cost deduction because the
  // chest is stored as one read/modify/write record.
  const displayedChest = chest.threshold === threshold
    ? chest
    : { ...chest, threshold };

  return NextResponse.json({ warChest: displayedChest });
}

export async function POST(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  // Contributions and deductions are read/modify/write operations on one
  // record. Serialize them so concurrent GM requests cannot erase each other.
  const chestLockKey = k('war:chest:write-lock');
  if (!(await dbSetNX(chestLockKey, { startedAt: Date.now() }, 30))) {
    return NextResponse.json({ error: 'Another War Chest update is in progress. Please retry.' }, { status: 409 });
  }
  try {
  // Close the race where turn processing starts after the initial check but
  // before this request acquires the War Chest lock.
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  const { amount, contributorName, method } = await req.json();
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return NextResponse.json({ error: 'Amount must be a finite number greater than zero.' }, { status: 400 });
  }

  const threshold = await getWarChestThreshold(gameId, k);

  const chest = await dbGet<WarChest>(k('war:chest')) ?? {
    balance: 0,
    threshold,
    contributions: [],
    lastTurnCost: 0,
    lastUpdated: Date.now(),
  };

  chest.balance = Math.round((chest.balance + numericAmount) * 100) / 100;
  chest.threshold = threshold;
  chest.contributions.push({
    name: contributorName || 'Anonymous',
    amount: numericAmount,
    method: method ?? 'manual',
    timestamp: Date.now(),
  });
  chest.lastUpdated = Date.now();

  await dbSet(k('war:chest'), chest);
  return NextResponse.json({ ok: true, warChest: chest });
  } finally {
    await dbDel(chestLockKey).catch(error => {
      console.error('Could not release War Chest write lock:', error);
    });
  }
}

// GM manual deduction (negative contribution — logged in history)
export async function DELETE(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  // Contributions and deductions are read/modify/write operations on one
  // record. Serialize them so concurrent GM requests cannot erase each other.
  const chestLockKey = k('war:chest:write-lock');
  if (!(await dbSetNX(chestLockKey, { startedAt: Date.now() }, 30))) {
    return NextResponse.json({ error: 'Another War Chest update is in progress. Please retry.' }, { status: 409 });
  }
  try {
  // Close the race where turn processing starts after the initial check but
  // before this request acquires the War Chest lock.
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  const { amount, reason } = await req.json();
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return NextResponse.json({ error: 'Amount must be a finite number greater than zero.' }, { status: 400 });
  }

  const threshold = await getWarChestThreshold(gameId, k);

  const chest = await dbGet<WarChest>(k('war:chest')) ?? {
    balance: 0, threshold, contributions: [], lastTurnCost: 0, lastUpdated: Date.now(),
  };

  chest.balance = Math.max(0, Math.round((chest.balance - numericAmount) * 100) / 100);
  chest.threshold = threshold;
  chest.contributions.push({
    name: reason || 'GM Deduction',
    amount: -numericAmount,
    method: 'deduction',
    timestamp: Date.now(),
  });
  chest.lastUpdated = Date.now();

  await dbSet(k('war:chest'), chest);
  return NextResponse.json({ ok: true, warChest: chest });
  } finally {
    await dbDel(chestLockKey).catch(error => {
      console.error('Could not release War Chest write lock:', error);
    });
  }
}

// Called after processing to deduct actual API cost
export async function PATCH(req: NextRequest) {
  if (!extractGMToken(req)) return NextResponse.json({ error: 'GM auth required' }, { status: 401 });

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  // Contributions and deductions are read/modify/write operations on one
  // record. Serialize them so concurrent GM requests cannot erase each other.
  const chestLockKey = k('war:chest:write-lock');
  if (!(await dbSetNX(chestLockKey, { startedAt: Date.now() }, 30))) {
    return NextResponse.json({ error: 'Another War Chest update is in progress. Please retry.' }, { status: 409 });
  }
  try {
  // Close the race where turn processing starts after the initial check but
  // before this request acquires the War Chest lock.
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'War Chest changes are locked while a turn is processing.' }, { status: 409 });
  }

  const { cost } = await req.json();
  const numericCost = Number(cost);
  if (cost === undefined || !Number.isFinite(numericCost) || numericCost < 0) {
    return NextResponse.json({ error: 'Cost must be a finite, non-negative number.' }, { status: 400 });
  }

  const threshold = await getWarChestThreshold(gameId, k);

  const chest = await dbGet<WarChest>(k('war:chest')) ?? {
    balance: 0, threshold, contributions: [], lastTurnCost: 0, lastUpdated: Date.now(),
  };

  chest.balance = Math.max(0, Math.round((chest.balance - numericCost) * 100) / 100);
  chest.lastTurnCost = numericCost;
  chest.threshold = threshold;
  chest.lastUpdated = Date.now();

  await dbSet(k('war:chest'), chest);
  return NextResponse.json({ ok: true, warChest: chest });
  } finally {
    await dbDel(chestLockKey).catch(error => {
      console.error('Could not release War Chest write lock:', error);
    });
  }
}

