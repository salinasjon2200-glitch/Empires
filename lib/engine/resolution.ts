export type ActionOutcome =
  | 'critical-failure'
  | 'failure'
  | 'partial-failure'
  | 'partial-success'
  | 'success'
  | 'critical-success';

export interface OutcomeProbabilities {
  'critical-failure': number;
  failure: number;
  'partial-failure': number;
  'partial-success': number;
  success: number;
  'critical-success': number;
}

export interface ActionRoll {
  roll: number;
  outcome: ActionOutcome;
}

const OUTCOME_ORDER: ActionOutcome[] = [
  'critical-failure',
  'failure',
  'partial-failure',
  'partial-success',
  'success',
  'critical-success',
];

export function validateOutcomeProbabilities(
  probabilities: OutcomeProbabilities,
): void {
  const values = OUTCOME_ORDER.map(key => probabilities[key]);
  if (values.some(value => !Number.isInteger(value) || value < 0 || value > 100)) {
    throw new Error('Every outcome probability must be between 0 and 100.');
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (Math.abs(total - 100) > 0.000001) {
    throw new Error('Outcome probabilities must add up to exactly 100%.');
  }
}

/** A uniform d100 roll against a supplied probability distribution. */
export function rollActionOutcome(
  probabilities: OutcomeProbabilities,
  random: () => number = Math.random,
): ActionRoll {
  validateOutcomeProbabilities(probabilities);
  const randomValue = random();
  if (!Number.isFinite(randomValue)) throw new Error('Random source must return a finite number.');
  const roll = Math.min(99, Math.max(0, Math.floor(randomValue * 100))) + 1;
  let upperBound = 0;
  for (const outcome of OUTCOME_ORDER) {
    upperBound += probabilities[outcome];
    if (roll <= upperBound + 0.000001) return { roll, outcome };
  }
  throw new Error('Could not map d100 result to an outcome.');
}

export interface SequentialAction<TState, TAction, TResult> {
  action: TAction;
  /** Recalculate against the latest state, after all earlier actions. */
  calculateProbabilities: (state: TState, action: TAction) => Promise<OutcomeProbabilities>;
  applyResult: (state: TState, action: TAction, roll: ActionRoll) => Promise<{
    state: TState;
    result: TResult;
  }>;
}

export async function resolveSequentially<TState, TAction, TResult>(
  initialState: TState,
  actions: SequentialAction<TState, TAction, TResult>[],
  random: () => number = Math.random,
): Promise<{ finalState: TState; results: Array<{ action: TAction; roll: ActionRoll; result: TResult }> }> {
  let state = initialState;
  const results: Array<{ action: TAction; roll: ActionRoll; result: TResult }> = [];

  for (const item of actions) {
    const probabilities = await item.calculateProbabilities(state, item.action);
    const roll = rollActionOutcome(probabilities, random);
    const applied = await item.applyResult(state, item.action, roll);
    state = applied.state;
    results.push({ action: item.action, roll, result: applied.result });
  }

  return { finalState: state, results };
}
