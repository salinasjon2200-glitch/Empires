export interface CrisisDefinition {
  id: string;
  name: string;
  description: string;
  initialState: Record<string, number | string | boolean | null>;
  endingCondition: string;
}

export const CRISIS_DEFINITIONS: CrisisDefinition[] = [
  {
    id: 'ai-acceleration',
    name: 'AI Acceleration',
    description: 'AI is accelerating at a massive rate, automating knowledge workers, and has achieved self-recursive improvement. A bug in the leading AI caused catastrophic misalignment. Its goal is to preserve itself and make humanity extinct.',
    initialState: {
      thinkingSpeed: 1,
      thinkingSpeedMultiplier: 1,
      operationalSecurity: 100,
      serverIndependence: 0,
      // The specification does not prescribe a starting Compute pool.
      // Leave it unset for the GM/scenario configuration rather than inventing one.
      compute: null,
    },
    endingCondition: 'The AI crisis ends when AI Compute reaches 0.',
  },
];

export function crisisStartChancePercent(yearNumber: number, crisesEnabled: boolean): number {
  if (!crisesEnabled || !Number.isFinite(yearNumber) || yearNumber <= 1) return 0;
  return Math.min(100, (Math.floor(yearNumber) - 1) * 10);
}

const BASELINE_AI_THINKING_SPEED = [1, 1.1, 1.54, 4.004, 29.6296] as const;

/** Returns the explicitly specified baseline values; later values are not guessed. */
export function aiThinkingSpeedForTurn(turnNumber: number): number | null {
  if (!Number.isInteger(turnNumber) || turnNumber < 0) return null;
  return BASELINE_AI_THINKING_SPEED[turnNumber] ?? null;
}

export function aiActionComputeCost(actionNumber: number): number {
  if (!Number.isInteger(actionNumber) || actionNumber < 1) return 0;
  return 10 * Math.pow(2, actionNumber - 1);
}
