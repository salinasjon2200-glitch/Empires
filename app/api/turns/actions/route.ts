import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbSetNX, dbDel } from '@/lib/db';
import { getSession, extractToken, extractGMToken } from '@/lib/auth';
import { GameState, Player, TerritoryMap } from '@/lib/types';
import { getGameId, gk, getTurnStorageId } from '@/lib/game';
import { ACTION_MAX_LENGTH, formatStructuredActions, getActionSlotsForBloc, validateActionSubmission } from '@/lib/engine/actions';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';

export const dynamic = 'force-dynamic';

// GET – GM views all submitted actions; player views only their own
export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const state = await dbGet<GameState>(k('game:state'));
  const year = state?.currentYear ?? 2032;
  const turnId = state ? getTurnStorageId(state) : year;
  const actions = await dbGet<Record<string, string>>(k(`turn:${turnId}:actions`)) ?? {};

  if (extractGMToken(req)) {
    const structuredActions = await dbGet<Record<string, unknown>>(k(`turn:${turnId}:structured-actions`)) ?? {};
    return NextResponse.json({ actions, structuredActions, year, turnId, season: state?.currentSeason ?? null });
  }

  const token = extractToken(req);
  if (!token) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const session = await getSession(token);
  if (!session) return NextResponse.json({ error: 'Invalid session' }, { status: 401 });

  if (session.gameId ? session.gameId !== gameId : gameId !== 's2') {
    return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
  }
  const registeredPlayer = await dbGet<Player[]>(k('game:players')) ?? [];
  const sessionPlayerExists = registeredPlayer.some(player =>
    player.empire === session.empireName &&
    (player.name === session.playerName ||
      (session.isMergedLeader && player.leaders?.some(leader => leader.name === session.playerName))),
  );
  if (!sessionPlayerExists) {
    return NextResponse.json({ error: 'This player is no longer registered in the selected game.' }, { status: 403 });
  }

  if (session.isMergedLeader) {
    const leaderActions = await dbGet<Record<string, string>>(k(`turn:${turnId}:leader-actions:${session.empireName}`)) ?? {};
    return NextResponse.json({ action: leaderActions[session.playerName] ?? null, year, turnId, season: state?.currentSeason ?? null });
  }

  const structuredActions = await dbGet<Record<string, unknown>>(k(`turn:${turnId}:structured-actions`)) ?? {};
  return NextResponse.json({
    action: actions[session.playerName] ?? null,
    structuredAction: structuredActions[session.empireName] ?? null,
    year,
    turnId,
    season: state?.currentSeason ?? null,
  });
}

// POST – accepts the new structured format while preserving the legacy format.
export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  const token = extractToken(req);
  if (!token) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const session = await getSession(token);
  if (!session) return NextResponse.json({ error: 'Invalid session' }, { status: 401 });

  if (session.gameId ? session.gameId !== gameId : gameId !== 's2') {
    return NextResponse.json({ error: 'Session belongs to another game' }, { status: 403 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Turn processing has started. Your actions can no longer be changed for this turn.' }, { status: 409 });
  }

  // Serialize submissions so concurrent edits cannot overwrite each other,
  // and coordinate with the turn processor before changing action records.
  const submissionLockKey = k('turn:submission-lock');
  if (!(await dbSetNX(submissionLockKey, { startedAt: Date.now() }, 60))) {
    return NextResponse.json({ error: 'Another action submission is being saved. Please retry in a moment.' }, { status: 409 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    await dbDel(submissionLockKey);
    return NextResponse.json({ error: 'Turn processing has started. Your actions can no longer be changed for this turn.' }, { status: 409 });
  }

  try {
  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const empire = players.find((p) =>
    p.empire === session.empireName &&
    (p.name === session.playerName ||
      (session.isMergedLeader && p.leaders?.some(leader => leader.name === session.playerName))),
  );
  if (!empire) {
    return NextResponse.json({ error: 'Your empire is not registered in this game.' }, { status: 403 });
  }
  if (empire.status === 'eliminated') {
    return NextResponse.json({ error: 'Your empire has been eliminated' }, { status: 403 });
  }

  const state = await dbGet<GameState>(k('game:state'));
  if (state?.turnOpen === false) {
    return NextResponse.json({ error: 'The GM has closed action submissions for this turn.' }, { status: 403 });
  }
  if (state?.winner) {
    return NextResponse.json(
      { error: `The game has ended. ${state.winner} won. ${state.victoryReason ?? ''}`.trim() },
      { status: 403 },
    );
  }
  if (state?.scenarioId === 'cold-war-1949') {
    const scenarioState = await dbGet<{ winner?: string }>(k('scenario:state'));
    if (scenarioState?.winner) {
      return NextResponse.json(
        { error: `The Cold War scenario has ended. ${scenarioState.winner} won.` },
        { status: 403 },
      );
    }
  }
  const year = state?.currentYear ?? 2032;
  const turnId = state ? getTurnStorageId(state) : year;

  let body: { action?: unknown; slots?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (Array.isArray(body.slots)) {
    if (session.isMergedLeader) {
      return NextResponse.json({
        error: 'Structured action slots are not enabled for merged-leader submissions yet.',
      }, { status: 400 });
    }

    const territoryMap = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
    const controlledTerritories = Object.entries(territoryMap)
      .filter(([, territory]) => territory.empire === session.empireName && territory.status === 'active')
      .map(([territory]) => territory);
    const slotDefinitions = getActionSlotsForBloc(session.empireName, controlledTerritories, state?.scenarioId ?? 'main');
    const validation = validateActionSubmission(body, slotDefinitions, session.empireName);
    if (!validation.valid || !validation.submission) {
      return NextResponse.json({ error: validation.error ?? 'Invalid action submission.' }, { status: 400 });
    }

    const structuredActions =
      await dbGet<Record<string, unknown>>(k(`turn:${turnId}:structured-actions`)) ?? {};
    structuredActions[session.empireName] = validation.submission;
    await dbSet(k(`turn:${turnId}:structured-actions`), structuredActions);

    if (state?.scenarioId === 'wwii-1941') {
      const diplomaticDeclaration = validation.submission.slots.find((slot) => slot.slotId === 'diplomatic-1')?.text ?? '';
      if (/^(?:we|i|our nation)\s+(?:unconditionally\s+)?surrender\b/i.test(diplomaticDeclaration)) {
        const scenarioState = await dbGet<{ surrenderedEmpires?: string[] }>(k('scenario:state')) ?? {};
        const surrenderedEmpires = Array.from(new Set([...(scenarioState.surrenderedEmpires ?? []), session.empireName]));
        await dbSet(k('scenario:state'), { ...scenarioState, surrenderedEmpires });
        const surrenderedTeam = Object.entries(WWII_1941_SCENARIO.teams).find(([, members]) => members.every((member) => surrenderedEmpires.includes(member)));
        if (surrenderedTeam) {
          const winningTeam = Object.keys(WWII_1941_SCENARIO.teams).find((team) => team !== surrenderedTeam[0])!;
          await dbSet(k('game:state'), { ...state, winner: winningTeam, victoryReason: `Every nation in the ${surrenderedTeam[0]} team has surrendered.` });
        }
      }
    }

    const actions = await dbGet<Record<string, string>>(k(`turn:${turnId}:actions`)) ?? {};
    const formatted = formatStructuredActions(validation.submission, slotDefinitions, session.empireName);
    actions[session.playerName] = formatted || '(No actions submitted.)';
    await dbSet(k(`turn:${turnId}:actions`), actions);

    return NextResponse.json({ success: true, structured: true });
  }

  // Only merged-leader accounts retain the legacy free-text path. Every ordinary bloc must use validated action slots.
  if (!session.isMergedLeader) {
    return NextResponse.json({ error: 'Structured action slots are required. Refresh the action page and submit through the seven-slot form.' }, { status: 400 });
  }

  const action = typeof body.action === 'string' ? body.action : '';
  if (!action.trim()) {
    return NextResponse.json({ error: 'Action cannot be empty' }, { status: 400 });
  }
  if (action.trim().length > ACTION_MAX_LENGTH) {
    return NextResponse.json({ error: `Each action is limited to ${ACTION_MAX_LENGTH} characters.` }, { status: 400 });
  }

  const actions = await dbGet<Record<string, string>>(k(`turn:${turnId}:actions`)) ?? {};

  if (session.isMergedLeader && empire?.isMerged && empire.leaders) {
    const leaderActions = await dbGet<Record<string, string>>(k(`turn:${turnId}:leader-actions:${session.empireName}`)) ?? {};
    leaderActions[session.playerName] = action.trim();
    await dbSet(k(`turn:${turnId}:leader-actions:${session.empireName}`), leaderActions);

    const lines: string[] = [`[MERGED EMPIRE: ${session.empireName}]`, ''];
    for (const leader of empire.leaders) {
      const leaderText = leaderActions[leader.name];
      lines.push(`[${leader.name} — Action Weight: ${leader.weight}/100]`);
      lines.push(leaderText ?? '(not yet submitted)');
      lines.push('');
    }
    lines.push('NOTE: Where actions contradict, higher-weighted leader\'s actions take precedence.');
    const combined = lines.join('\n').trim();

    const isEdit = !!actions[session.empireName];
    actions[session.empireName] = combined;
    await dbSet(k(`turn:${turnId}:actions`), actions);
    return NextResponse.json({ success: true, updated: isEdit });
  }

  const isEdit = !!actions[session.playerName];
  actions[session.playerName] = action.trim();
  await dbSet(k(`turn:${turnId}:actions`), actions);
  return NextResponse.json({ success: true, updated: isEdit });
  } finally {
    await dbDel(submissionLockKey).catch(error => {
      console.error('Could not release action-submission lock:', error);
    });
  }
}
