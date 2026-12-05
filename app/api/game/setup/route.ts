import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet, dbDel } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { extractGMToken } from '@/lib/auth';
import { Player, GameState, TerritoryMap } from '@/lib/types';
import { PLAYER_COLORS } from '@/lib/constants';
import { BLOC_FACTIONS } from '@/lib/game-data/factions';
import { getGameId, gk } from '@/lib/game';
import Anthropic from '@anthropic-ai/sdk';
import { COLD_WAR_1949_SCENARIO, COLD_WAR_LEADERS } from '@/lib/game-data/cold-war-1949';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';

export const dynamic = 'force-dynamic';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function generateColdWarStartingInfluence(): Promise<Record<string, { USA: number; USSR: number }>> {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 3500,
    system: `You are initializing the 1949 Cold War influence map for a historical grand-strategy simulation.
Return ONLY valid JSON in this shape:
{"influence":{"Finland":{"USA":50,"USSR":50}}}
For every territory supplied, assign separate USA and USSR influence scores from 0 to 100, reflecting the historical geopolitical situation in 1949. Scores are independent influence levels, not percentages that must sum to 100. Do not invent additional territories. Include every supplied territory exactly once. Starting leaders listed in the user-provided rules must already have a meaningful influence advantage in their assigned territory; account for Syngman Rhee in South Korea, Rafael Trujillo in Dominican Republic/Haiti, and Kim Il Sung in North Korea. Do not invent a numeric fixed leader bonus; reflect their local political influence in the initial scores.`,
    messages: [{
      role: 'user',
      content: `Generate the starting influence map for 1949 for these territories:\n${JSON.stringify(COLD_WAR_1949_SCENARIO.territories)}\n\nStarting leaders: ${JSON.stringify(COLD_WAR_LEADERS.filter((leader) => leader.startsInGame && leader.startYear <= 1949 && leader.endYear >= 1949))}\n\nUse the historical balance of power as of 1949. Return only the JSON object.`,
    }],
  });
  const raw = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first < 0 || last <= first) throw new Error('AI did not return a valid influence JSON object.');
  const parsed = JSON.parse(raw.slice(first, last + 1)) as {
    influence?: Record<string, { USA?: unknown; USSR?: unknown }>;
  };
  if (!parsed.influence || typeof parsed.influence !== 'object') {
    throw new Error('AI influence response is missing the influence map.');
  }

  const result: Record<string, { USA: number; USSR: number }> = {};
  for (const territory of COLD_WAR_1949_SCENARIO.territories) {
    const values = parsed.influence[territory];
    if (
      !values ||
      typeof values.USA !== 'number' ||
      typeof values.USSR !== 'number' ||
      !Number.isFinite(values.USA) ||
      !Number.isFinite(values.USSR) ||
      values.USA < 0 || values.USA > 100 ||
      values.USSR < 0 || values.USSR > 100
    ) {
      throw new Error(`AI returned invalid starting influence for ${territory}.`);
    }
    result[territory] = { USA: values.USA, USSR: values.USSR };
  }
  // The PRC begins strongly aligned with the USSR: 75% of China's 10 points awards 7 VP.
  result.China = { USA: 0, USSR: 75 };
  return result;
}

// POST – register a new player (GM only)
export async function POST(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot add a player while a turn is processing.' }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.name !== 'string' || !body.name.trim() ||
    typeof body.empire !== 'string' || !body.empire.trim() ||
    typeof body.password !== 'string' || !body.password.trim()
  ) {
    return NextResponse.json({ error: 'A valid name, empire, and password are required.' }, { status: 400 });
  }
  const name = body.name.trim();
  const empire = body.empire.trim();
  const password = body.password;
  const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : undefined;

  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  if (players.some(p => p.name.trim().toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: 'Player name already exists in this game.' }, { status: 409 });
  }
  if (players.find(p => p.empire.toLowerCase() === empire.toLowerCase())) {
    return NextResponse.json({ error: 'Empire already exists' }, { status: 409 });
  }

  const state = await dbGet<GameState>(k('game:state'));
  if (state?.scenarioId !== 'wwii-1941' && state?.scenarioId !== 'cold-war-1949') {
    if (!Object.prototype.hasOwnProperty.call(BLOC_FACTIONS, empire)) {
      return NextResponse.json({ error: 'Choose one of the five available blocs.' }, { status: 400 });
    }
    if (players.length >= Object.keys(BLOC_FACTIONS).length) {
      return NextResponse.json({ error: 'All five blocs are already assigned.' }, { status: 409 });
    }
  }

  if (state?.scenarioId === 'wwii-1941') {
    if (!WWII_1941_SCENARIO.factions.includes(empire)) return NextResponse.json({ error: 'Choose one of the six WWII nations: USA, UK, USSR, Germany, Japan, or Italy.' }, { status: 400 });
    if (players.length >= 6) return NextResponse.json({ error: 'The WWII scenario supports exactly six players.' }, { status: 409 });
  }

  if (state?.scenarioId === 'cold-war-1949') {
    if (players.length >= 2) {
      return NextResponse.json({ error: 'The Cold War scenario supports exactly two players: USA and USSR.' }, { status: 409 });
    }
    if (empire !== 'USA' && empire !== 'USSR') {
      return NextResponse.json({ error: 'Cold War players must register as USA or USSR.' }, { status: 400 });
    }
  }

  const map = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const previousPlayers = [...players];
  const previousMap = { ...map };
  const color = state?.scenarioId === 'wwii-1941'
    ? WWII_1941_SCENARIO.colors[empire]
    : state?.scenarioId === 'cold-war-1949'
      ? COLD_WAR_1949_SCENARIO.colors[empire as 'USA' | 'USSR']
      : Object.values(map).find(territory => territory.empire === empire && territory.status === 'active')?.color
        ?? PLAYER_COLORS[players.length % PLAYER_COLORS.length];
  const passwordHash = await hashPassword(password);
  const joinedYear = state?.currentYear ?? 2032;
  let coldWarInfluence: Record<string, { USA: number; USSR: number }> | null = null;
  if (state?.scenarioId === 'cold-war-1949' && players.length === 1) {
    try {
      coldWarInfluence = await generateColdWarStartingInfluence();
    } catch (error) {
      return NextResponse.json({
        error: `Could not initialize the Cold War influence map. The second player was NOT registered. ${error instanceof Error ? error.message : String(error)}`,
      }, { status: 502 });
    }
  }

  const startingTerritories = state?.scenarioId === 'cold-war-1949'
    ? [empire]
    : state?.scenarioId === 'wwii-1941'
      ? (WWII_1941_SCENARIO.startingTerritories[empire as keyof typeof WWII_1941_SCENARIO.startingTerritories] ?? [])
      : Array.from(new Set([
          ...(BLOC_FACTIONS[empire]?.memberStates ?? []),
          ...Object.entries(map)
            .filter(([, territory]) => territory.empire === empire && territory.status === 'active')
            .map(([country]) => country),
        ]));
  const newPlayer: Player = { name, empire, email: email || undefined, passwordHash, color, status: 'active', joinedYear, territories: startingTerritories };
  players.push(newPlayer);

  // Player creation spans multiple independent records. Restore every record
  // if any write fails so a partial setup cannot leave a ghost player or map.
  const previousInfluence = coldWarInfluence
    ? await dbGet<Record<string, { USA: number; USSR: number }>>(k('scenario:influence'))
    : null;
  try {
    await dbSet(k('game:players'), players);

    if (state?.scenarioId === 'wwii-1941') {
      for (const country of startingTerritories) map[country] = { empire, leader: name, color, status: 'active', since: 1941 };
      await dbSet(k('map:territories'), map);
    } else if (state?.scenarioId === 'cold-war-1949') {
      map[empire] = {
        empire,
        leader: name,
        color,
        status: 'active',
        since: 1949,
      };
      await dbSet(k('map:territories'), map);
      if (coldWarInfluence) {
        await dbSet(k('scenario:influence'), coldWarInfluence);
      }
    } else {
      for (const country of startingTerritories) {
        map[country] = {
          ...(map[country] ?? { empire, leader: '', color, status: 'active' as const, since: joinedYear }),
          empire,
          leader: name,
          color,
          status: 'active',
        };
      }
      await dbSet(k('map:territories'), map);
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    try { await dbSet(k('game:players'), previousPlayers); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    try { await dbSet(k('map:territories'), previousMap); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    if (coldWarInfluence) {
      try {
        if (previousInfluence) await dbSet(k('scenario:influence'), previousInfluence);
        else await dbDel(k('scenario:influence'));
      } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    }
    console.error('Manual player setup failed; rollback errors:', { error, rollbackErrors });
    return NextResponse.json({
      error: rollbackErrors.length
        ? 'Player setup failed and automatic cleanup was incomplete. Ask the GM to inspect this game before retrying.'
        : 'Player setup failed. No player was added; please try again.',
    }, { status: 500 });
  }

  // Send notification email
  if (process.env.RESEND_API_KEY) {
    const emailBody = email
      ? `New empire registered.<br><br><b>Player:</b> ${name}<br><b>Empire:</b> ${empire}<br><b>Email:</b> ${email}`
      : `New empire registered.<br><br><b>Player:</b> ${name}<br><b>Empire:</b> ${empire}<br><i>No email provided.</i>`;
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Empires <onboarding@resend.dev>',
        to: ['stanleyloomis451@gmail.com'],
        subject: `New Empire Joined: ${empire} (${name})`,
        html: emailBody,
      }),
    }).catch(e => console.error('Email notification failed:', e));
  }

  return NextResponse.json({ success: true, color, empire, name });
}

// GET – list all players with passwords visible (GM only)
export async function GET(req: NextRequest) {
  const gameId = getGameId(req);
  const k = gk(gameId);

  if (!extractGMToken(req)) {
    return NextResponse.json({ error: 'GM auth required' }, { status: 401 });
  }
  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  return NextResponse.json({ players });
}
