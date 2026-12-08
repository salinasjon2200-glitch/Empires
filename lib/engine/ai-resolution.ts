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

export interface ActionResolutionCheckpoint<TState, TAction, TResult> {
  state: TState;
  orderedActions: TAction[];
  results: ResolvedEngineAction<TAction, TResult>[];
  remainingActions: TAction[];
  currentTieOrder: TAction[];
  totalActions: number;
}

export interface ActionResolutionBatchOptions<TState, TAction, TResult> {
  maxActions?: number;
  resume?: ActionResolutionCheckpoint<TState, TAction, TResult>;
  onCheckpoint?: (checkpoint: ActionResolutionCheckpoint<TState, TAction, TResult>) => Promise<void>;
  /** Reuse authoritative probabilities and server rolls prepared in earlier GM-controlled stages. */
  precomputed?: Record<string, { probabilities: OutcomeProbabilities; roll: ActionRoll }>;
  /** Probability-only preparation must not consume randomness or create a real roll. */
  skipRoll?: boolean;
  /** Optional previously judged execution order, used after the GM advances between stages. */
  fixedOrder?: TAction[];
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
  batchOptions: ActionResolutionBatchOptions<TState, TAction, TResult> = {},
): Promise<{
  finalState: TState;
  orderedActions: TAction[];
  results: ResolvedEngineAction<TAction, TResult>[];
  complete: boolean;
  checkpoint: ActionResolutionCheckpoint<TState, TAction, TResult>;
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
  const resume = batchOptions.resume;
  let state = resume?.state ?? initialState;
  const orderedActions = resume?.orderedActions ? [...resume.orderedActions] : [];
  const results = resume?.results ? [...resume.results] : [];
  let remainingActions = resume?.remainingActions ? [...resume.remainingActions] : [...active];
  let currentTieOrder = resume?.currentTieOrder ? [...resume.currentTieOrder] : [];
  const totalActions = resume?.totalActions ?? active.length;
  const maxActions = batchOptions.maxActions ?? Number.POSITIVE_INFINITY;
  let processedThisBatch = 0;

  // Checkpoint IDs and action membership are validated before resuming. This
  // prevents a stale checkpoint from being applied to a different action set.
  const actionIds = new Set(actions.map(action => action.id));
  const checkpointActions = [...orderedActions, ...remainingActions, ...currentTieOrder];
  if (checkpointActions.some(action => !actionIds.has(action.id))) {
    throw new Error('Saved action-resolution checkpoint does not match the submitted actions.');
  }
  if (new Set(checkpointActions.map(action => action.id)).size !== checkpointActions.length) {
    throw new Error('Saved action-resolution checkpoint contains duplicate actions.');
  }

  let stoppedByVictory = false;
  while (remainingActions.length > 0 || currentTieOrder.length > 0) {
    if (processedThisBatch >= maxActions) break;

    if (currentTieOrder.length === 0 && batchOptions.fixedOrder?.length) {
      currentTieOrder = [...batchOptions.fixedOrder];
      batchOptions.fixedOrder = undefined;
    }

    if (currentTieOrder.length === 0) {
      const nextPriority = Math.max(...remainingActions.map(action => action.priority));
      const tied = remainingActions.filter(action => action.priority === nextPriority);
      remainingActions = remainingActions.filter(action => action.priority !== nextPriority);
      const ordered = tied.length === 1 ? tied : await adapter.orderTie(tied, state);
      assertValidTieOrder(tied, ordered);
      currentTieOrder = [...ordered];
    }

    const action = currentTieOrder.shift()!;
    const prepared = batchOptions.precomputed?.[action.id];
    const probabilities = prepared?.probabilities ?? await adapter.evaluate(action, state, results);
    validateOutcomeProbabilities(probabilities);
    const roll = prepared?.roll ?? (batchOptions.skipRoll ? { roll: 1, outcome: 'critical-failure' as const } : rollActionOutcome(probabilities, random));
    const applied = await adapter.apply(action, roll, probabilities, state);
    state = applied.state;
    orderedActions.push(action);
    results.push({ action, probabilities, roll, result: applied.result });
    processedThisBatch += 1;

    const checkpoint: ActionResolutionCheckpoint<TState, TAction, TResult> = {
      state,
      orderedActions: [...orderedActions],
      results: [...results],
      remainingActions: [...remainingActions],
      currentTieOrder: [...currentTieOrder],
      totalActions,
    };
    await batchOptions.onCheckpoint?.(checkpoint);

    if (adapter.shouldStop?.(state)) {
      stoppedByVictory = true;
      remainingActions = [];
      currentTieOrder = [];
      break;
    }
  }

  const checkpoint: ActionResolutionCheckpoint<TState, TAction, TResult> = {
    state,
    orderedActions,
    results,
    remainingActions,
    currentTieOrder,
    totalActions,
  };
  const complete = stoppedByVictory || (remainingActions.length === 0 && currentTieOrder.length === 0);
  return { finalState: state, orderedActions, results, complete, checkpoint };
}
