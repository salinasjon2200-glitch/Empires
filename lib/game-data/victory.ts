import { BLOC_FACTIONS } from './factions';

export function economicCapability(substats: {
  industrialProductivity: number;
  financialProductivity: number;
  naturalResources: number;
}): number {
  return (
    substats.industrialProductivity +
    substats.financialProductivity +
    substats.naturalResources
  ) / 3;
}

export interface BlocCapability {
  military: number;
  economic: number;
}

/**
 * The stated victory condition is a bloc exceeding every other bloc combined
 * in either Military or Economic Capability.
 */
export function hasWonByCapability(
  blocName: string,
  capabilities: Record<string, BlocCapability>,
): boolean {
  const own = capabilities[blocName];
  if (!own) return false;
  const rivals = Object.entries(capabilities).filter(([name]) => name !== blocName);
  if (rivals.length === 0) return false;
  const combinedMilitary = rivals.reduce((sum, [, value]) => sum + value.military, 0);
  const combinedEconomic = rivals.reduce((sum, [, value]) => sum + value.economic, 0);
  return own.military > combinedMilitary || own.economic > combinedEconomic;
}

export function getStartingCapabilities(): Record<string, BlocCapability> {
  return Object.fromEntries(
    Object.entries(BLOC_FACTIONS).map(([name, stats]) => [
      name,
      {
        military: stats.military,
        // The game rules define Economic Capability as the average of these
        // three sub-stats; do not use the faction's separate headline score.
        economic: economicCapability(stats.economicSubstats),
      },
    ]),
  );
}
