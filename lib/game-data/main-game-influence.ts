export type MainBlocName =
  | 'Pax Americana'
  | 'Sino-Russian Axis'
  | 'European Union'
  | 'Meridian Axis'
  | 'Monsoon Pact';

export type NeutralInfluence = Record<MainBlocName, number>;

export const MAIN_NEUTRAL_STARTING_INFLUENCE: Record<string, NeutralInfluence> = {
  Australia: { 'Pax Americana': 40, 'Sino-Russian Axis': 8, 'European Union': 25, 'Meridian Axis': 12, 'Monsoon Pact': 15 },
  Switzerland: { 'Pax Americana': 10, 'Sino-Russian Axis': 5, 'European Union': 65, 'Meridian Axis': 10, 'Monsoon Pact': 10 },
  Israel: { 'Pax Americana': 45, 'Sino-Russian Axis': 5, 'European Union': 25, 'Meridian Axis': 5, 'Monsoon Pact': 20 },
  Turkey: { 'Pax Americana': 12, 'Sino-Russian Axis': 25, 'European Union': 18, 'Meridian Axis': 10, 'Monsoon Pact': 35 },
  'Saudi Arabia': { 'Pax Americana': 30, 'Sino-Russian Axis': 22, 'European Union': 8, 'Meridian Axis': 25, 'Monsoon Pact': 15 },
  Iraq: { 'Pax Americana': 18, 'Sino-Russian Axis': 28, 'European Union': 10, 'Meridian Axis': 18, 'Monsoon Pact': 26 },
  'Great Britain': { 'Pax Americana': 35, 'Sino-Russian Axis': 5, 'European Union': 45, 'Meridian Axis': 5, 'Monsoon Pact': 10 },
  Japan: { 'Pax Americana': 45, 'Sino-Russian Axis': 20, 'European Union': 15, 'Meridian Axis': 5, 'Monsoon Pact': 15 },
  'South Korea': { 'Pax Americana': 40, 'Sino-Russian Axis': 30, 'European Union': 10, 'Meridian Axis': 5, 'Monsoon Pact': 15 },
  Taiwan: { 'Pax Americana': 42, 'Sino-Russian Axis': 38, 'European Union': 8, 'Meridian Axis': 3, 'Monsoon Pact': 9 },
};

export function getDominantNeutralInfluence(
  influence: Partial<Record<MainBlocName, number>> | undefined,
): MainBlocName | null {
  if (!influence) return null;
  const entries = Object.entries(influence) as Array<[MainBlocName, number]>;
  const sorted = entries.sort((a, b) => b[1] - a[1]);
  if (!sorted.length || sorted[0][1] <= 100 / 3) return null;
  if (sorted[1] && sorted[0][1] === sorted[1][1]) return null;
  return sorted[0][0];
}

export function normalizeMainNeutralInfluence(
  input: Record<string, Partial<Record<MainBlocName, number>>> | null | undefined,
): Record<string, NeutralInfluence> {
  const source = input && Object.keys(input).length ? input : MAIN_NEUTRAL_STARTING_INFLUENCE;
  const result: Record<string, NeutralInfluence> = {};
  for (const [nation, values] of Object.entries(MAIN_NEUTRAL_STARTING_INFLUENCE)) {
    const candidate = source[nation] ?? values;
    const blocs = Object.keys(values) as MainBlocName[];
    const candidateValues = blocs.map(bloc => candidate[bloc] ?? 0);
    if (candidateValues.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      result[nation] = { ...values };
      continue;
    }
    const total = candidateValues.reduce((sum, value) => sum + value, 0);
    if (total <= 0) {
      result[nation] = { ...values };
      continue;
    }
    const exactBasisPoints = blocs.map(bloc => ((candidate[bloc] ?? 0) / total) * 10000);
    const allocations = exactBasisPoints.map(value => Math.floor(value));
    const remaining = 10000 - allocations.reduce((sum, value) => sum + value, 0);
    const fractionalOrder = exactBasisPoints
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction);
    for (let index = 0; index < remaining; index++) {
      allocations[fractionalOrder[index % fractionalOrder.length].index]++;
    }
    const normalized = {} as NeutralInfluence;
    blocs.forEach((bloc, index) => {
      normalized[bloc] = allocations[index] / 100;
    });
    result[nation] = normalized;
  }
  return result;
}
