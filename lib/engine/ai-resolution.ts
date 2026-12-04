import {
  ActionRoll,
  OutcomeProbabilities,
  rollActionOutcome,
  validateOutcomeProbabilities,
} from './resolution';

export interface EngineAction {
  id: string;
  priority: number;
  /** Maximum allowed priority for this action's submitting bloc. */
  priorityLimit?: number;
}

export interface ResolvedEngineAction<TAction, TResult> {
  action: TAction;
  probabilities: OutcomeProbabilities;
  roll: ActionRoll;
  result: TResult;
}

export interface ActionResolutionAdapter<TState, TAction extends EngineAction, TResult> {
  /**
   * Called only for equal-priority actions, after all higher-priority actions
   * have already changed the state. Must return every tied action exactly once.
   */
  orderTie: (
    tied: TAction[],
    state: TState,
  ) => Promise<TAction[]>;

  /** Re-evaluated immediately before each action using the latest state. */
  evaluate: (
    action: TAction,
    state: TState,
    priorResults: ResolvedEngineAction<TAction, TResult>[],
  ) => Promise<OutcomeProbabilities>;

  /** Applies the rolled outcome and returns the updated state. */
  apply: (
    action: TAction,
    roll: ActionRoll,
    probabilities: OutcomeProbabilities,
    state: TState,
  ) => Promise<{ state: TState; result: TResult }>;
  /** Optional terminal condition for scenarios that end mid-turn. */
  shouldStop?: (state: TState) => boolean;
}

function assertValidTieOrder<TAction extends EngineAction>(
  tied: TAction[],
  ordered: TAction[],
): void {
  const expected = new Set(tied.map(action => action.id));
  const actual = new Set(ordered.map(action => action.id));
  if (
    ordered.length !== tied.length ||
    expected.size !== tied.length ||
    actual.size !== tied.length ||
    [...actual].some(id => !expected.has(id))
  ) {
    throw new Error('Tie-break evaluator must return every tied action exactly once.');
  }
}

/**
 * Resolves all supplied actions in priority order. The caller validates each bloc's total budget; each action carries its bloc's priority ceiling. Equal-priority order is
 * delegated to the contextual evaluator; no submission-order fallback exists.
 *
 * Each action's probabilities are calculated after earlier actions have been
 * rolled and applied, so earlier outcomes can affect later chances.
 */
export async function resolveActionsInPriorityOrder<
  TState,
  TAction extends EngineAction,
  TResult,
>(
  initialState: TState,
  actions: TAction[],
  adapter: ActionResolutionAdapter<TState, TAction, TResult>,
  random: () => number = Math.random,
): Promise<{
  finalState: TState;
  orderedActions: TAction[];
  results: ResolvedEngineAction<TAction, TResult>[];
}> {
  const ids = new Set(actions.map(action => action.id));
  if (ids.size !== actions.length) {
    throw new Error('Action IDs must be unique within a bloc turn.');
  }
  if (actions.some(action =>
    !Number.isInteger(action.priority) ||
    (action.priority !== 0 && (action.priority < 10 || action.priority > (action.priorityLimit ?? 100)))
  )) {
    throw new Error('Each action priority must be 0 or a whole number from 10 up to its bloc\'s priority ceiling.');
  }

  const active = actions.filter(action => action.priority > 0);

  const groups = new Map<number, TAction[]>();
  for (const action of active) {
    const group = groups.get(action.priority) ?? [];
    group.push(action);
    groups.set(action.priority, group);
  }

  const priorities = [...groups.keys()].sort((a, b) => b - a);
  let state = initialState;
  const orderedActions: TAction[] = [];
  const results: ResolvedEngineAction<TAction, TResult>[] = [];

  for (const priority of priorities) {
    const tied = groups.get(priority)!;
    const ordered = tied.length === 1 ? tied : await adapter.orderTie(tied, state);
    assertValidTieOrder(tied, ordered);

    for (const action of ordered) {
      const probabilities = await adapter.evaluate(action, state, results);
      validateOutcomeProbabilities(probabilities);
      const roll = rollActionOutcome(probabilities, random);
      const applied = await adapter.apply(action, roll, probabilities, state);
      state = applied.state;
      orderedActions.push(action);
      results.push({ action, probabilities, roll, result: applied.result });
      if (adapter.shouldStop?.(state)) {
        return { finalState: state, orderedActions, results };
      }
    }
  }

  return { finalState: state, orderedActions, results };
}
