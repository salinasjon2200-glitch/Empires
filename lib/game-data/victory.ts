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


export interface BlocCapabilitySubstats {
  military: {
    groundStrength: number;
    navalCapability: number;
    airCapability: number;
    nuclearCapability: number;
    spaceCapability: number;
  };
  economic: {
    currencyStability: number;
    wages: number;
    industrialProductivity: number;
    financialProductivity: number;
    naturalResources: number;
  };
}

export interface BlocCapabilityChange {
  bloc: string;
  /** Overall military capability changes directly; sub-stats remain separately visible. */
  militaryCapabilityDelta?: number;
  militarySubstatDeltas?: Partial<BlocCapabilitySubstats['military']>;
  economicSubstatDeltas?: Partial<BlocCapabilitySubstats['economic']>;
}

function clampCapability(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Snapshot the detailed starting sub-stats so action effects can update them independently. */
export function getStartingCapabilitySubstats(): Record<string, BlocCapabilitySubstats> {
  return Object.fromEntries(
    Object.entries(BLOC_FACTIONS).map(([name, stats]) => [
      name,
      {
        military: { ...stats.militarySubstats },
        economic: { ...stats.economicSubstats },
      },
    ]),
  );
}

/**
 * Apply adjudicated action deltas. Economic Capability is always recomputed
 * from Industrial Productivity, Financial Productivity, and Natural Resources.
 * Overall Military Capability has its own supplied delta because the rules do
 * not define a separate formula for combining its five sub-stats.
 */
export function applyBlocCapabilityChanges(
  currentCapabilities: Record<string, BlocCapability>,
  currentSubstats: Record<string, BlocCapabilitySubstats>,
  changes: BlocCapabilityChange[],
): {
  capabilities: Record<string, BlocCapability>;
  substats: Record<string, BlocCapabilitySubstats>;
} {
  const capabilities = Object.fromEntries(
    Object.entries(currentCapabilities).map(([name, value]) => [name, { ...value }]),
  ) as Record<string, BlocCapability>;
  const substats = Object.fromEntries(
    Object.entries(currentSubstats).map(([name, value]) => [
      name,
      { military: { ...value.military }, economic: { ...value.economic } },
    ]),
  ) as Record<string, BlocCapabilitySubstats>;

  for (const change of changes) {
    const capability = capabilities[change.bloc];
    const stats = substats[change.bloc];
    if (!capability || !stats) {
      throw new Error(`Unknown bloc in capability change: ${change.bloc}`);
    }

    if (change.militaryCapabilityDelta !== undefined) {
      if (
        !Number.isFinite(change.militaryCapabilityDelta) ||
        change.militaryCapabilityDelta < -100 ||
        change.militaryCapabilityDelta > 100
      ) {
        throw new Error(`Invalid military capability delta for ${change.bloc}.`);
      }
      capability.military = clampCapability(capability.military + change.militaryCapabilityDelta);
    }

    const applySubstatDeltas = <T extends Record<string, number>>(
      current: T,
      deltas: Partial<Record<keyof T, number>> | undefined,
      label: string,
    ): T => {
      const next: Record<string, number> = { ...current };
      for (const [key, delta] of Object.entries(deltas ?? {})) {
        if (
          !(key in current) ||
          typeof delta !== 'number' ||
          !Number.isFinite(delta) ||
          delta < -100 ||
          delta > 100
        ) {
          throw new Error(`Invalid ${label} delta for ${change.bloc}: ${key}`);
        }
        next[key] = clampCapability(current[key] + delta);
      }
      return next as T;
    };

    stats.military = applySubstatDeltas(
      stats.military,
      change.militarySubstatDeltas,
      'military sub-stat',
    );
    stats.economic = applySubstatDeltas(
      stats.economic,
      change.economicSubstatDeltas,
      'economic sub-stat',
    );
    capability.economic = economicCapability(stats.economic);
  }

  return { capabilities, substats };
}
