export interface PrioritizedAction {
  id: string;
  priority: number;
  submittedOrder: number;
}

export type TieBreakEvaluator<T extends PrioritizedAction> = (
  tiedActions: T[],
  currentState: unknown,
) => Promise<T[]>;

/**
 * Higher priority executes first. Equal-priority groups are delegated to the
 * context-aware evaluator; submission order is never used as a strategic tie-break.
 */
export async function orderActions<T extends PrioritizedAction>(
  actions: T[],
  currentState: unknown,
  evaluateTie: TieBreakEvaluator<T>,
): Promise<T[]> {
  const groups = new Map<number, T[]>();
  for (const action of actions.filter(item => item.priority > 0)) {
    const group = groups.get(action.priority) ?? [];
    group.push(action);
    groups.set(action.priority, group);
  }

  const ordered: T[] = [];
  const priorities = Array.from(groups.keys()).sort((a, b) => b - a);
  for (const priority of priorities) {
    const tied = groups.get(priority)!;
    if (tied.length === 1) {
      ordered.push(tied[0]);
      continue;
    }
    const evaluated = await evaluateTie(tied, currentState);
    if (evaluated.length !== tied.length || new Set(evaluated.map(item => item.id)).size !== tied.length ||
        evaluated.some(item => !tied.some(original => original.id === item.id))) {
      throw new Error('Tie-break evaluator must return every tied action exactly once.');
    }
    ordered.push(...evaluated);
  }
  return ordered;
}
