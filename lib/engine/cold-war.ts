import { applyBlocCapabilityChanges, economicCapability } from '@/lib/game-data/victory';
import type { BlocCapability, BlocCapabilityChange, BlocCapabilitySubstats } from '@/lib/game-data/victory';
import {
  COLD_WAR_1949_SCENARIO,
  COLD_WAR_LEADERS,
  ColdWarLeader,
} from '@/lib/game-data/cold-war-1949';

export type ColdWarFaction = 'USA' | 'USSR';

export interface ColdWarFactionStats {
  military: number;
  economic: number;
  militarySubstats: BlocCapabilitySubstats['military'];
  economicSubstats: BlocCapabilitySubstats['economic'];
}
export type ColdWarStats = Record<ColdWarFaction, ColdWarFactionStats>;
export type ColdWarStatChange = Omit<BlocCapabilityChange, 'bloc'> & { faction: ColdWarFaction };

export function normalizeColdWarStats(saved?: Record<string, unknown> | null): ColdWarStats {
  const starting = COLD_WAR_1949_SCENARIO.startingStats as unknown as ColdWarStats;
  const factions: ColdWarFaction[] = ['USA', 'USSR'];
  const result = {} as ColdWarStats;
  const group = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const safe = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;

  for (const faction of factions) {
    const stored = group(saved?.[faction]);
    const base = starting[faction];
    const military = group(stored.militarySubstats);
    const economic = group(stored.economicSubstats);
    const militarySubstats = {
      groundStrength: safe(military.groundStrength, base.militarySubstats.groundStrength),
      navalCapability: safe(military.navalCapability, base.militarySubstats.navalCapability),
      airCapability: safe(military.airCapability, base.militarySubstats.airCapability),
      nuclearCapability: safe(military.nuclearCapability, base.militarySubstats.nuclearCapability),
      spaceCapability: safe(military.spaceCapability, base.militarySubstats.spaceCapability),
    };
    const economicSubstats = {
      currencyStability: safe(economic.currencyStability, base.economicSubstats.currencyStability),
      wages: safe(economic.wages, base.economicSubstats.wages),
      industrialProductivity: safe(economic.industrialProductivity, base.economicSubstats.industrialProductivity),
      financialProductivity: safe(economic.financialProductivity, base.economicSubstats.financialProductivity),
      naturalResources: safe(economic.naturalResources, base.economicSubstats.naturalResources),
    };
    result[faction] = {
      military: safe(stored.military, base.military),
      economic: economicCapability(economicSubstats),
      militarySubstats,
      economicSubstats,
    };
  }
  return result;
}

export function applyColdWarStatChanges(current: ColdWarStats, changes: ColdWarStatChange[]): ColdWarStats {
  const capabilities: Record<string, BlocCapability> = {
    USA: { military: current.USA.military, economic: current.USA.economic },
    USSR: { military: current.USSR.military, economic: current.USSR.economic },
  };
  const substats: Record<string, BlocCapabilitySubstats> = {
    USA: { military: { ...current.USA.militarySubstats }, economic: { ...current.USA.economicSubstats } },
    USSR: { military: { ...current.USSR.militarySubstats }, economic: { ...current.USSR.economicSubstats } },
  };
  const normalized: BlocCapabilityChange[] = changes.map(({ faction, ...change }) => ({ bloc: faction, ...change }));
  const updated = applyBlocCapabilityChanges(capabilities, substats, normalized);
  return {
    USA: { military: updated.capabilities.USA.military, economic: updated.capabilities.USA.economic, militarySubstats: updated.substats.USA.military, economicSubstats: updated.substats.USA.economic },
    USSR: { military: updated.capabilities.USSR.military, economic: updated.capabilities.USSR.economic, militarySubstats: updated.substats.USSR.military, economicSubstats: updated.substats.USSR.economic },
  };
}
export type ColdWarSpaceRaceMilestone =
  | 'satellite'
  | 'humanOrbit'
  | 'lunarRover'
  | 'humanMoonLanding';

export interface ColdWarState {
  defcon: number;
  consecutiveActionsWithoutDefconDrop: number;
  victoryPoints: Record<ColdWarFaction, number>;
  territoryControl: Record<string, ColdWarFaction>;
  spaceRaceMilestones: Partial<Record<ColdWarSpaceRaceMilestone, ColdWarFaction>>;
  activeLeaders: ColdWarLeader[];
  /** Set when a faction loses by triggering DEFCON 1 or reaches 100 points. */
  winner?: ColdWarFaction;
  lossReason?: string;
}

export interface DefconResolution {
  state: ColdWarState;
  roll: number;
  change: 'lowered' | 'raised' | 'unchanged';
  losingFaction?: ColdWarFaction;
}

/** Point value for a listed territory, preserving the scenario's exceptions. */
export function coldWarTerritoryPointValue(territory: string): number {
  return COLD_WAR_1949_SCENARIO.territoryPoints[
    territory as keyof typeof COLD_WAR_1949_SCENARIO.territoryPoints
  ] ?? COLD_WAR_1949_SCENARIO.territoryPoints.default;
}

/**
 * Apply the action's d100 DEFCON check. The caller supplies the AI-assessed
 * probabilities; the engine performs the roll and enforces DEFCON 1 loss.
 */
export function resolveColdWarDefconAction(
  state: ColdWarState,
  actingFaction: ColdWarFaction,
  lowerChance: number,
  raiseChance: number,
  roll: number,
): DefconResolution {
  if (
    !Number.isFinite(lowerChance) || !Number.isFinite(raiseChance) ||
    lowerChance < 0 || raiseChance < 0 ||
    lowerChance + raiseChance > 100
  ) {
    throw new Error('DEFCON probabilities must be non-negative and total no more than 100%.');
  }
  if (!Number.isInteger(roll) || roll < 1 || roll > 100) {
    throw new Error('DEFCON roll must be an integer from 1 to 100.');
  }
  if (
    !Number.isInteger(state.defcon) ||
    state.defcon < COLD_WAR_1949_SCENARIO.minimumDefcon ||
    state.defcon > COLD_WAR_1949_SCENARIO.maximumDefcon
  ) {
    throw new Error('DEFCON state is outside the scenario limits.');
  }

  if (roll <= lowerChance) {
    const defcon = Math.max(
      COLD_WAR_1949_SCENARIO.minimumDefcon,
      state.defcon - 1,
    );
    return {
      state: { ...state, defcon, consecutiveActionsWithoutDefconDrop: 0 },
      roll,
      change: 'lowered',
      losingFaction: defcon === 1 ? actingFaction : undefined,
    };
  }

  const wasRaised = roll <= lowerChance + raiseChance;
  let defcon = wasRaised
    ? Math.min(COLD_WAR_1949_SCENARIO.maximumDefcon, state.defcon + 1)
    : state.defcon;
  let safeCount = state.consecutiveActionsWithoutDefconDrop + 1;

  if (safeCount >= COLD_WAR_1949_SCENARIO.raiseDefconAfterConsecutiveSafeActions) {
    // The streak rule guarantees one increase after three safe actions. If
    // this action already raised DEFCON on its own roll, do not raise it twice.
    if (!wasRaised) {
      defcon = Math.min(COLD_WAR_1949_SCENARIO.maximumDefcon, defcon + 1);
    }
    safeCount = 0;
  }

  return {
    state: { ...state, defcon, consecutiveActionsWithoutDefconDrop: safeCount },
    roll,
    change: wasRaised || defcon > state.defcon ? 'raised' : 'unchanged',
  };
}

/** Award a territory's points to the faction that has established its control. */
export function awardColdWarTerritoryPoints(
  state: ColdWarState,
  faction: ColdWarFaction,
  territory: string,
): ColdWarState {
  if (!(COLD_WAR_1949_SCENARIO.territories as readonly string[]).includes(territory)) {
    throw new Error(`Unknown Cold War territory: ${territory}`);
  }
  const territoryControl = state.territoryControl ?? {};
  const previousController = territoryControl[territory];
  if (previousController === faction) return state;

  const points = coldWarTerritoryPointValue(territory);
  const victoryPoints = { ...state.victoryPoints };
  if (previousController) {
    victoryPoints[previousController] = Math.max(0, victoryPoints[previousController] - points);
  }
  victoryPoints[faction] += points;
  const winner = state.winner ??
    (victoryPoints.USA >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
      ? 'USA'
      : victoryPoints.USSR >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
        ? 'USSR'
        : undefined);

  return {
    ...state,
    victoryPoints,
    territoryControl: { ...territoryControl, [territory]: faction },
    ...(winner ? { winner } : {}),
  };
}

/** Remove a territory's points when influence becomes tied and it is contested. */
export function removeColdWarTerritoryControl(
  state: ColdWarState,
  territory: string,
): ColdWarState {
  if (!(COLD_WAR_1949_SCENARIO.territories as readonly string[]).includes(territory)) {
    throw new Error(`Unknown Cold War territory: ${territory}`);
  }
  const previousController = state.territoryControl[territory];
  if (!previousController) return state;

  const victoryPoints = { ...state.victoryPoints };
  const points = coldWarTerritoryPointValue(territory);
  victoryPoints[previousController] = Math.max(0, victoryPoints[previousController] - points);
  const territoryControl = { ...state.territoryControl };
  delete territoryControl[territory];

  return { ...state, victoryPoints, territoryControl };
}

/** A space-race milestone awards points only to its first claimant. */
export function awardColdWarSpaceRaceMilestone(
  state: ColdWarState,
  faction: ColdWarFaction,
  milestone: ColdWarSpaceRaceMilestone,
): { state: ColdWarState; awarded: boolean; points: number } {
  if (state.spaceRaceMilestones[milestone]) {
    return { state, awarded: false, points: 0 };
  }
  const points = COLD_WAR_1949_SCENARIO.spaceRacePoints[milestone];
  const victoryPoints = {
    ...state.victoryPoints,
    [faction]: state.victoryPoints[faction] + points,
  };
  const winner = state.winner ??
    (victoryPoints.USA >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
      ? 'USA'
      : victoryPoints.USSR >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
        ? 'USSR'
        : undefined);
  return {
    state: {
      ...state,
      victoryPoints,
      spaceRaceMilestones: {
        ...state.spaceRaceMilestones,
        [milestone]: faction,
      },
      ...(winner ? { winner } : {}),
    },
    awarded: true,
    points,
  };
}

export function getColdWarWinner(
  state: ColdWarState,
): ColdWarFaction | null {
  if (state.winner) return state.winner;
  if (state.victoryPoints.USA >= COLD_WAR_1949_SCENARIO.victoryPointsToWin) return 'USA';
  if (state.victoryPoints.USSR >= COLD_WAR_1949_SCENARIO.victoryPointsToWin) return 'USSR';
  return null;
}

/** Historical leaders are available only within their listed years. */
export function getAvailableColdWarLeaders(
  faction: ColdWarFaction,
  year: number,
): ColdWarLeader[] {
  return COLD_WAR_LEADERS.filter(
    (leader) => leader.faction === faction && leader.startYear <= year && leader.endYear >= year,
  );
}

/** Leaders explicitly marked as present when the 1949 scenario begins. */
export function getStartingColdWarLeaders(year = 1949): ColdWarLeader[] {
  return COLD_WAR_LEADERS.filter(
    (leader) => leader.startsInGame && leader.startYear <= year && leader.endYear >= year,
  );
}

/** Remove leaders whose historical tenure has ended. */
export function expireColdWarLeaders(
  activeLeaders: ColdWarLeader[],
  year: number,
): ColdWarLeader[] {
  return activeLeaders.filter((leader) => leader.endYear >= year);
}

/**
 * Playing a leader places them in their assigned territory. If the territory
 * contains leaders of the opposing superpower, those leaders are displaced.
 */
export function playColdWarLeader(
  activeLeaders: ColdWarLeader[],
  leader: ColdWarLeader,
  year: number,
): ColdWarLeader[] {
  if (!Number.isInteger(year) || year < leader.startYear || year > leader.endYear) {
    throw new Error(`Leader ${leader.name} is not historically available in ${year}.`);
  }
  if (!leader.territory) {
    throw new Error('This leader has no assigned territory and cannot be placed yet.');
  }
  if (activeLeaders.some(existing => existing.name === leader.name)) {
    return activeLeaders;
  }
  const retained = activeLeaders.filter(
    (existing) =>
      existing.territory !== leader.territory ||
      existing.faction === leader.faction,
  );
  return [...retained, leader];
}

/** A leader in a territory grants its faction the local action-success advantage. */
export function hasColdWarLeaderAdvantage(
  activeLeaders: ColdWarLeader[],
  faction: ColdWarFaction,
  territory: string,
): boolean {
  return activeLeaders.some(
    (leader) => leader.faction === faction && leader.territory === territory,
  );
}

/** Assassination removes the named leader from the active roster. */
export function assassinateColdWarLeader(
  activeLeaders: ColdWarLeader[],
  leaderName: string,
): ColdWarLeader[] {
  return activeLeaders.filter((leader) => leader.name !== leaderName);
}

export type ColdWarInfluenceMap = Record<string, { USA: number; USSR: number; native: number }>;

/** A fresh copy of the historical 1949 influence distribution. */
export function createStartingColdWarInfluence(): ColdWarInfluenceMap {
  return Object.fromEntries(
    Object.entries(COLD_WAR_1949_SCENARIO.startingInfluence).map(([territory, scores]) => [
      territory,
      { USA: scores.USA, USSR: scores.USSR, native: scores.native },
    ]),
  ) as ColdWarInfluenceMap;
}

/** Upgrade older saved maps and fill any newly introduced territories. */
export function normalizeColdWarInfluenceMap(
  saved?: Record<string, Partial<{ USA: number; USSR: number; native: number }>> | null,
): ColdWarInfluenceMap {
  const starting = createStartingColdWarInfluence();
  const normalized: ColdWarInfluenceMap = {};
  for (const territory of COLD_WAR_1949_SCENARIO.territories) {
    const previous = saved?.[territory];
    if (!previous) {
      normalized[territory] = starting[territory];
      continue;
    }
    let USA = typeof previous.USA === 'number' && Number.isFinite(previous.USA)
      ? Math.max(0, Math.min(100, previous.USA))
      : starting[territory].USA;
    let USSR = typeof previous.USSR === 'number' && Number.isFinite(previous.USSR)
      ? Math.max(0, Math.min(100, previous.USSR))
      : starting[territory].USSR;
    const foreignTotal = USA + USSR;
    if (foreignTotal > 100) {
      USA = USA / foreignTotal * 100;
      USSR = USSR / foreignTotal * 100;
    }
    const native = Math.max(0, 100 - USA - USSR);
    normalized[territory] = { USA, USSR, native };
  }
  return normalized;
}

/** Each faction receives the floored share of each territory's point value. */
export function calculateColdWarVictoryPoints(
  influence: ColdWarInfluenceMap,
  milestones: Partial<Record<ColdWarSpaceRaceMilestone, ColdWarFaction>> = {},
): Record<ColdWarFaction, number> {
  const points: Record<ColdWarFaction, number> = { USA: 0, USSR: 0 };
  for (const territory of COLD_WAR_1949_SCENARIO.territories) {
    const share = influence[territory];
    if (!share) continue;
    const value = coldWarTerritoryPointValue(territory);
    points.USA += Math.floor(value * share.USA / 100);
    points.USSR += Math.floor(value * share.USSR / 100);
  }
  for (const [milestone, faction] of Object.entries(milestones)) {
    if (faction && milestone in COLD_WAR_1949_SCENARIO.spaceRacePoints) {
      points[faction] += COLD_WAR_1949_SCENARIO.spaceRacePoints[milestone as ColdWarSpaceRaceMilestone];
    }
  }
  return points;
}

/** Rebuild lead/control labels and total VP from the authoritative influence map. */
export function reconcileColdWarInfluenceState(
  state: ColdWarState,
  influence: ColdWarInfluenceMap,
): ColdWarState {
  const territoryControl: Record<string, ColdWarFaction> = {};
  for (const territory of COLD_WAR_1949_SCENARIO.territories) {
    const leader = getColdWarInfluenceLeader(influence, territory);
    if (leader) territoryControl[territory] = leader;
  }
  const victoryPoints = calculateColdWarVictoryPoints(influence, state.spaceRaceMilestones);
  const winner = state.winner ??
    (victoryPoints.USA >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
      ? 'USA'
      : victoryPoints.USSR >= COLD_WAR_1949_SCENARIO.victoryPointsToWin
        ? 'USSR'
        : undefined);
  return { ...state, territoryControl, victoryPoints, ...(winner ? { winner } : {}) };
}

/** Apply a bounded influence change to one of the scenario's listed territories. */
export function applyColdWarInfluenceChange(
  influence: ColdWarInfluenceMap,
  territory: string,
  faction: ColdWarFaction,
  delta: number,
): ColdWarInfluenceMap {
  if (!(COLD_WAR_1949_SCENARIO.territories as readonly string[]).includes(territory)) {
    throw new Error(`Unknown Cold War territory: ${territory}`);
  }
  if (!Number.isFinite(delta)) {
    throw new Error('Influence change must be a finite number.');
  }
  const current = influence[territory];
  if (
    !current ||
    !Number.isFinite(current.USA) ||
    !Number.isFinite(current.USSR) ||
    !Number.isFinite(current.native) ||
    current.USA < 0 || current.USSR < 0 || current.native < 0 ||
    current.USA > 100 || current.USSR > 100 || current.native > 100 ||
    Math.round((current.USA + current.USSR + current.native) * 100) / 100 !== 100
  ) {
    throw new Error(`Starting influence is missing or invalid for ${territory}; USA, USSR, and native shares must total 100%.`);
  }
  // Gaining foreign influence displaces native influence; losing it restores native influence.
  const appliedDelta = delta >= 0
    ? Math.min(delta, current.native)
    : -Math.min(-delta, current[faction]);
  return {
    ...influence,
    [territory]: {
      ...current,
      [faction]: current[faction] + appliedDelta,
      native: current.native - appliedDelta,
    },
  };
}

/** Returns the influence leader; equal scores remain contested. */
export function getColdWarInfluenceLeader(
  influence: ColdWarInfluenceMap,
  territory: string,
): ColdWarFaction | null {
  const scores = influence[territory];
  if (!scores) return null;
  if (scores.USA > scores.USSR) return 'USA';
  if (scores.USSR > scores.USA) return 'USSR';
  return null;
}
