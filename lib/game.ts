import { NextRequest } from 'next/server';

const DEFAULT_GAME_ID = 's2';

function validGameId(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(value)) return null;
  return value;
}

export function getGameId(req: NextRequest): string {
  const headerGame = validGameId(req.headers.get('X-Game-ID'));
  if (headerGame) return headerGame;

  const queryGame = validGameId(req.nextUrl.searchParams.get('game'));
  if (queryGame) return queryGame;

  const cookieGame = validGameId(req.cookies.get('empires-game')?.value);
  if (cookieGame) return cookieGame;

  return DEFAULT_GAME_ID;
}

// The 's2' game uses unprefixed keys for backward compatibility
// with the existing S2 database data.
// Every other game gets its own database namespace.
export function gk(gameId: string): (key: string) => string {
  return (key: string) =>
    (!gameId || gameId === DEFAULT_GAME_ID)
      ? key
      : `${gameId}:${key}`;
}


// WWII stores each season under a unique numeric turn key while keeping the
// calendar year separate for historical rules and display.
export function getTurnStorageId(state: { scenarioId?: string; currentYear?: number; currentSeason?: string }): number {
  const year = state.currentYear ?? 2032;
  if (state.scenarioId !== 'wwii-1941') return year;
  const seasonIndex = (['Spring', 'Summer', 'Fall', 'Winter'] as const).indexOf(
    (state.currentSeason ?? 'Spring') as 'Spring' | 'Summer' | 'Fall' | 'Winter',
  );
  return year * 10 + (seasonIndex < 0 ? 1 : seasonIndex + 1);
}

export function getLastCompletedTurnStorageId(state: { scenarioId?: string; currentYear?: number; currentSeason?: string; lastCompletedTurnId?: number }): number {
  if (typeof state.lastCompletedTurnId === 'number') return state.lastCompletedTurnId;
  const year = state.currentYear ?? 2032;
  if (state.scenarioId !== 'wwii-1941') return year - 1;
  const seasonIndex = (['Spring', 'Summer', 'Fall', 'Winter'] as const).indexOf(
    (state.currentSeason ?? 'Spring') as 'Spring' | 'Summer' | 'Fall' | 'Winter',
  );
  if (seasonIndex > 0) return year * 10 + seasonIndex;
  return (year - 1) * 10 + 4;
}

export function getTurnLabel(state: { scenarioId?: string; currentYear?: number; currentSeason?: string }): string {
  return state.scenarioId === 'wwii-1941'
    ? `${state.currentSeason ?? 'Spring'} ${state.currentYear ?? 1941}`
    : String(state.currentYear ?? 2032);
}
