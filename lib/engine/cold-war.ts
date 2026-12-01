import {
  COLD_WAR_1949_SCENARIO,
  COLD_WAR_LEADERS,
  ColdWarLeader,
} from '@/lib/game-data/cold-war-1949';

export type ColdWarFaction = 'USA' | 'USSR';
export type ColdWarSpaceRaceMilestone =
  | 'satellite'
  | 'humanOrbit'
  | 'lunarRover'
  | 'humanMoonLanding';

export interface ColdWarState {
  defcon: number;
  consecutiveActionsWithoutDefconDrop: number;
  victoryPoints: Record<ColdWarFaction, number>;
  spaceRaceMilestones: Partial<Record<ColdWarSpaceRaceMilestone, ColdWarFaction>>;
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
    defcon = Math.min(COLD_WAR_1949_SCENARIO.maximumDefcon, defcon + 1);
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
  const points = coldWarTerritoryPointValue(territory);
  return {
    ...state,
    victoryPoints: {
      ...state.victoryPoints,
      [faction]: state.victoryPoints[faction] + points,
    },
  };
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
  return {
    state: {
      ...state,
      victoryPoints: {
        ...state.victoryPoints,
        [faction]: state.victoryPoints[faction] + points,
      },
      spaceRaceMilestones: {
        ...state.spaceRaceMilestones,
        [milestone]: faction,
      },
    },
    awarded: true,
    points,
  };
}

export function getColdWarWinner(
  state: ColdWarState,
): ColdWarFaction | null {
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
