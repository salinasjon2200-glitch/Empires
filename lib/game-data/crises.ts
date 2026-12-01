export interface CrisisDefinition {
  id: string;
  name: string;
  description: string;
  initialState: Record<string, number | string | boolean>;
  endingCondition: string;
}

export const CRISIS_DEFINITIONS: CrisisDefinition[] = [
  {
    id: 'ai-acceleration',
    name: 'AI Acceleration',
    description: 'AI is accelerating at a massive rate, automating knowledge workers, and has achieved self-recursive improvement. A bug in the leading AI caused catastrophic misalignment. Its goal is to preserve itself and make humanity extinct.',
    initialState: {
      thinkingSpeed: 1,
      operationalSecurity: 100,
      serverIndependence: 0,
      compute: 0,
    },
    endingCondition: 'The AI crisis ends when AI Compute reaches 0.',
  },
];

export function crisisStartChancePercent(yearNumber: number, crisesEnabled: boolean): number {
  if (!crisesEnabled || !Number.isFinite(yearNumber) || yearNumber <= 1) return 0;
  return Math.min(100, (Math.floor(yearNumber) - 1) * 10);
}

export function aiThinkingSpeedForTurn(turnNumber: number): number {
  if (turnNumber <= 0) return 1;
  let speed = 1;
  for (let turn = 0; turn < turnNumber; turn += 1) speed *= 1.1 * Math.pow(1.4, turn);
  return Number(speed.toFixed(4));
}

export function aiActionComputeCost(actionNumber: number): number {
  if (!Number.isInteger(actionNumber) || actionNumber < 1) return 0;
  return 10 * Math.pow(2, actionNumber - 1);
}
