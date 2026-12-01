import {
  aiActionComputeCost,
  aiThinkingSpeedForTurn,
} from '@/lib/game-data/crises';

export interface AIAccelerationState {
  thinkingSpeed: number;
  thinkingSpeedMultiplier?: number;
  operationalSecurity: number;
  serverIndependence: number;
  /** Null means the GM/scenario has not configured the starting Compute pool. */
  compute: number | null;
}

export interface AIAccelerationChanges {
  thinkingSpeedMultiplier?: number;
  operationalSecurityDelta?: number;
  serverIndependenceDelta?: number;
  computeDelta?: number;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Apply explicitly assessed AI-system changes without allowing invalid scores. */
export function applyAIAccelerationChanges(
  current: AIAccelerationState,
  changes: AIAccelerationChanges,
): AIAccelerationState {
  const next: AIAccelerationState = { ...current };

  if (changes.thinkingSpeedMultiplier !== undefined) {
    if (!Number.isFinite(changes.thinkingSpeedMultiplier) || changes.thinkingSpeedMultiplier <= 0) {
      throw new Error('AI thinking-speed multiplier must be a positive finite number.');
    }
    next.thinkingSpeedMultiplier =
      (current.thinkingSpeedMultiplier ?? 1) * changes.thinkingSpeedMultiplier;
    next.thinkingSpeed *= changes.thinkingSpeedMultiplier;
  }

  if (changes.operationalSecurityDelta !== undefined) {
    if (!Number.isFinite(changes.operationalSecurityDelta)) {
      throw new Error('AI operational-security change must be finite.');
    }
    next.operationalSecurity = clampScore(current.operationalSecurity + changes.operationalSecurityDelta);
  }

  if (changes.serverIndependenceDelta !== undefined) {
    if (!Number.isFinite(changes.serverIndependenceDelta)) {
      throw new Error('AI server-independence change must be finite.');
    }
    next.serverIndependence = clampScore(current.serverIndependence + changes.serverIndependenceDelta);
  }

  if (changes.computeDelta !== undefined) {
    if (!Number.isFinite(changes.computeDelta)) {
      throw new Error('AI Compute change must be finite.');
    }
    // A null pool remains unconfigured when the action makes no Compute change.
    // A successful positive change may create the first Compute pool.
    next.compute = current.compute === null && changes.computeDelta === 0
      ? null
      : Math.max(0, (current.compute ?? 0) + changes.computeDelta);
  }

  return next;
}

/** Apply the specified no-investment recursive-improvement baseline. */
export function advanceAIThinkingSpeed(
  state: AIAccelerationState,
  crisisTurn: number,
): AIAccelerationState {
  const baseline = aiThinkingSpeedForTurn(crisisTurn);
  if (baseline === null) return state;
  return {
    ...state,
    thinkingSpeed: baseline * (state.thinkingSpeedMultiplier ?? 1),
  };
}

export interface AIActionBudget {
  requestedActions: number;
  fundedActions: number;
  actionCosts: number[];
  computeRemaining: number | null;
}

/**
 * Compute funds AI wildcard actions in escalating batches: 10, 20, 40, 80...
 * An unspecified Compute pool funds no actions until the GM configures it.
 */
export function allocateAIActionBudget(
  compute: number | null,
  requestedActions: number,
): AIActionBudget {
  if (!Number.isInteger(requestedActions) || requestedActions < 0) {
    throw new Error('Requested AI action count must be a non-negative integer.');
  }
  if (compute === null) {
    return {
      requestedActions,
      fundedActions: 0,
      actionCosts: [],
      computeRemaining: null,
    };
  }
  if (!Number.isFinite(compute) || compute < 0) {
    throw new Error('AI Compute must be a non-negative finite number.');
  }

  let remaining = compute;
  const actionCosts: number[] = [];
  for (let actionNumber = 1; actionNumber <= requestedActions; actionNumber += 1) {
    const cost = aiActionComputeCost(actionNumber);
    if (remaining < cost) break;
    actionCosts.push(cost);
    remaining -= cost;
  }

  return {
    requestedActions,
    fundedActions: actionCosts.length,
    actionCosts,
    computeRemaining: remaining,
  };
}

/** AI intelligence is represented by the crisis multiplier, not a second bonus. */
export function getAIActionSuccessMultiplier(
  state: AIAccelerationState | null | undefined,
): number {
  return state?.thinkingSpeed ?? 1;
}
