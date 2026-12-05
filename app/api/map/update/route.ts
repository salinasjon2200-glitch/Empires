import { NextRequest, NextResponse } from 'next/server';
import { dbGet, dbSet } from '@/lib/db';
import { TerritoryMap, Player } from '@/lib/types';
import { getGameId, gk } from '@/lib/game';
import Anthropic from '@anthropic-ai/sdk';

export const dynamic = 'force-dynamic';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export async function POST(req: NextRequest) {
  const auth = req.headers.get('Authorization')?.replace('Bearer ', '');
  if (!auth || auth !== process.env.GM_PASSWORD) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const gameId = getGameId(req);
  const k = gk(gameId);
  if (await dbGet(k('turn:process-lock'))) {
    return NextResponse.json({ error: 'Cannot regenerate the map while a turn is processing.' }, { status: 409 });
  }

  const body = await req.json().catch(() => null);
  const description = body?.description;
  if (typeof description !== 'string' || !description.trim()) {
    return NextResponse.json({ error: 'Missing description' }, { status: 400 });
  }

  const currentTerritories = await dbGet<TerritoryMap>(k('map:territories')) ?? {};
  const players = await dbGet<Player[]>(k('game:players')) ?? [];
  const activePlayers = players.filter(p => p.status === 'active');

  const playerList = activePlayers.map(p => `- ${p.empire} (${p.name}, color: ${p.color})`).join('\n');
  const currentMapJson = JSON.stringify(currentTerritories, null, 2);

  const prompt = `You are updating the territory map for a grand strategy game. The GM has given you an instruction — apply it and output the result as JSON. You MUST always output a JSON block, no matter what.

Active empires and their current colors:
${playerList}

Current territory map (JSON):
\`\`\`json
${currentMapJson}
\`\`\`

GM instruction:
"${description}"

Apply the instruction. If the instruction is vague (e.g. "make it brighter", "a cooler color", "something green"), make a specific creative choice and use it — do NOT ask for clarification, do NOT explain your choice outside the JSON block. Just pick a concrete hex value and apply it.

Examples of changes you might make:
- Territorial transfer: update the "empire" and "leader" fields for affected countries
- Color change: update the "color" hex for ALL territories belonging to the named empire. If asked for "brighter", pick a visibly brighter variant of the current color. If asked for a general color (e.g. "green"), pick a vivid appropriate hex.
- Status change: set "status" to "contested" or "ungoverned"
- Leader change: update the "leader" field for the affected empire; never change the empire name

Output ONLY a \`\`\`json ... \`\`\` block containing the COMPLETE updated territory map with ALL existing territories included (modified or not):
\`\`\`json
{
  "territories": {
    "France": { "empire": "Ice Melters", "leader": "Daniel", "color": "#eab308", "status": "active", "since": 2032 },
    "Germany": { "empire": "Contested", "leader": "", "color": "#6b7280", "status": "contested" }
  }
}
\`\`\`

Rules:
- status values: "active", "neutral", "contested", or "ungoverned"
- Never omit an existing country. Do not rename an empire.
- Keep the "since" year unchanged unless the GM explicitly changes it.
- CRITICAL: Output ONLY the JSON block — zero prose, zero explanation outside the fenced block`;

  const message = await client.messages.create({
    model: 'claude-opus-4-6',
    max_tokens: 16000,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  // Try fenced block first, then bare JSON object as fallback
  const fenceMatch = text.match(/```json\s*([\s\S]*?)```/);
  const rawJson = fenceMatch ? fenceMatch[1] : text.match(/\{[\s\S]*/)?.[0] ?? '';
  if (!rawJson) {
    return NextResponse.json({ error: 'AI did not return valid JSON', raw: text.slice(0, 500) }, { status: 500 });
  }

  // Repair truncated JSON: strip trailing garbage, then close any unclosed braces/brackets
  function repairJson(s: string): string {
    // Remove trailing stray characters after the last valid value char
    s = s.replace(/[,\s"]+$/, '');
    // Balance braces and brackets
    const opens: string[] = [];
    let inString = false;
    let escape = false;
    for (const ch of s) {
      if (escape) { escape = false; continue; }
      if (ch === '\\' && inString) { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{' || ch === '[') opens.push(ch);
      if (ch === '}' && opens[opens.length - 1] === '{') opens.pop();
      if (ch === ']' && opens[opens.length - 1] === '[') opens.pop();
    }
    for (let i = opens.length - 1; i >= 0; i--) {
      s += opens[i] === '{' ? '}' : ']';
    }
    return s;
  }

  let parsed: { territories: TerritoryMap };
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    try {
      parsed = JSON.parse(repairJson(rawJson));
    } catch {
      return NextResponse.json({ error: 'Failed to parse AI JSON', raw: rawJson.slice(0, 500) }, { status: 500 });
    }
  }

  if (!parsed || !parsed.territories || typeof parsed.territories !== 'object' || Array.isArray(parsed.territories)) {
    return NextResponse.json({ error: 'AI response did not contain a territory map.' }, { status: 500 });
  }

  // Merge AI changes into the existing map. A partial/truncated AI response
  // must never erase countries that were not included in its output.
  const mergedTerritories: TerritoryMap = { ...currentTerritories };
  const eliminatedEmpires = new Set(players.filter(player => player.status === 'eliminated').map(player => player.empire));
  const allowedEmpires = new Set([
    ...players.filter(player => player.status === 'active').map(player => player.empire),
    ...Object.values(currentTerritories)
      .map(territory => territory.empire)
      .filter(empire => !eliminatedEmpires.has(empire)),
    'Neutral', 'Neutral Nation', 'Contested', 'Ungoverned',
  ]);
  const allowedStatuses = new Set(['active', 'neutral', 'contested', 'ungoverned', 'eliminated']);
  for (const [country, rawTerritory] of Object.entries(parsed.territories)) {
    // This endpoint edits existing map entries; new countries must be added
    // through an explicit scenario/map setup path, not invented by the AI.
    if (!Object.prototype.hasOwnProperty.call(currentTerritories, country)) {
      return NextResponse.json({ error: `Unknown territory "${country}". No map changes were saved.` }, { status: 400 });
    }
    if (!country.trim() || !rawTerritory || typeof rawTerritory !== 'object' || Array.isArray(rawTerritory)) {
      return NextResponse.json({ error: `Invalid territory entry for "${country}". No map changes were saved.` }, { status: 400 });
    }
    const territory = rawTerritory as Partial<TerritoryMap[string]>;
    if (typeof territory.empire !== 'string' || !allowedEmpires.has(territory.empire) || typeof territory.leader !== 'string' ||
        typeof territory.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(territory.color) ||
        typeof territory.status !== 'string' || !allowedStatuses.has(territory.status)) {
      return NextResponse.json({ error: `Invalid territory data for "${country}". No map changes were saved.` }, { status: 400 });
    }
    const previous = currentTerritories[country];
    const countryMentioned = description.toLowerCase().includes(country.toLowerCase());
    const explicitSovereigntyInstruction = countryMentioned &&
      /(transfer|assign|control|occup|annex|invad|conquer|liberat|independ|neutral|active|sovereignty|join the war|under|belong|owned by)/i.test(description);
    // A broad color/map instruction must not accidentally turn neutral
    // countries into owned territory just because the model rewrote the map.
    if (previous?.status === 'neutral' && territory.status !== 'neutral' && !explicitSovereigntyInstruction) {
      mergedTerritories[country] = previous;
      continue;
    }
    mergedTerritories[country] = {
      empire: territory.empire,
      leader: territory.leader,
      color: territory.color,
      status: territory.status as TerritoryMap[string]['status'],
      since: typeof territory.since === 'number' ? territory.since : previous?.since,
    };
  }

  // Keep player territory lists synchronized with active ownership only.
  const updatedPlayers = players.map(p => ({
    ...p,
    territories: p.status === 'active'
      ? Object.entries(mergedTerritories)
          .filter(([, t]) => t.empire === p.empire && t.status === 'active')
          .map(([country]) => country)
      : [],
  }));
  try {
    await dbSet(k('map:territories'), mergedTerritories);
    await dbSet(k('game:players'), updatedPlayers);
  } catch (writeError) {
    const rollbackErrors: unknown[] = [];
    try { await dbSet(k('map:territories'), currentTerritories); } catch (error) { rollbackErrors.push(error); }
    try { await dbSet(k('game:players'), players); } catch (error) { rollbackErrors.push(error); }
    console.error('AI map update failed; rollback errors:', { writeError, rollbackErrors });
    return NextResponse.json({
      error: rollbackErrors.length
        ? 'Map update failed and automatic cleanup was incomplete. Ask the GM to inspect the game.'
        : 'Map update failed. The previous map and player records were restored.',
    }, { status: 500 });
  }

  return NextResponse.json({ ok: true, territories: mergedTerritories });
}
