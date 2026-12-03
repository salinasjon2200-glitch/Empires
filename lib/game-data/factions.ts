export interface BlocStats {
  military: number;
  economic: number;
  militarySubstats: {
    groundStrength: number;
    navalCapability: number;
    airCapability: number;
    nuclearCapability: number;
    spaceCapability: number;
  };
  economicSubstats: {
    currencyStability: number;
    wages: number;
    industrialProductivity: number;
    financialProductivity: number;
    naturalResources: number;
  };
  buffs: string[];
  debuffs: string[];
  memberStates?: string[];
}

export const BLOC_FACTIONS: Record<string, BlocStats> = {
  'Pax Americana': {
    military: 97, economic: 88,
    militarySubstats: { groundStrength: 85, navalCapability: 100, airCapability: 100, nuclearCapability: 100, spaceCapability: 100 },
    economicSubstats: { currencyStability: 92, wages: 75, industrialProductivity: 80, financialProductivity: 100, naturalResources: 95 },
    buffs: [],
    debuffs: [
      'Democratic Gridlocks: declaring an offensive war requires one full turn of delay before it can begin.',
      'Backyard Instability: Cuba and Venezuela are permanent insurgency risks. Their insurgencies can be mitigated but never fully eliminated.',
    ],
    memberStates: [
      'United States', 'Canada', 'Mexico', 'Belize', 'Costa Rica', 'El Salvador', 'Guatemala', 'Honduras', 'Nicaragua', 'Panama',
      'Antigua and Barbuda', 'Bahamas', 'Barbados', 'Cuba', 'Dominica', 'Dominican Republic', 'Grenada', 'Haiti', 'Jamaica',
      'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Trinidad and Tobago', 'Greenland',
    ],
  },
  'Sino-Russian Axis': {
    military: 90, economic: 82,
    militarySubstats: { groundStrength: 100, navalCapability: 78, airCapability: 82, nuclearCapability: 100, spaceCapability: 90 },
    economicSubstats: { currencyStability: 75, wages: 65, industrialProductivity: 100, financialProductivity: 70, naturalResources: 100 },
    buffs: [
      'Proximity Menace: gains a permanent advantage when using military intimidation or espionage against nearby neutral states, especially Japan, Taiwan, and South Korea.',
    ],
    debuffs: [
      'Two Front Anxiety: land forces must be distributed across both the Monsoon Pact and European Union fronts; concentrating the full land force against one front leaves the other exposed.',
    ],
    memberStates: [
      'China', 'Russia', 'Belarus', 'North Korea', 'Iran', 'Kazakhstan', 'Ukraine', 'Uzbekistan', 'Turkmenistan',
      'Kyrgyzstan', 'Tajikistan', 'Mongolia',
    ],
  },
  'European Union': {
    military: 68, economic: 85,
    militarySubstats: { groundStrength: 70, navalCapability: 72, airCapability: 80, nuclearCapability: 40, spaceCapability: 78 },
    economicSubstats: { currencyStability: 95, wages: 100, industrialProductivity: 82, financialProductivity: 93, naturalResources: 55 },
    buffs: ['Silicon Shield: best starting cyber-warfare capabilities and advanced warfare defense', 'Soft Power: one extra diplomatic action'],
    debuffs: ['Strategic suffocation: starts with no reliable way of producing energy without trade'],
    memberStates: [
      'Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia',
      'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece',
      'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg',
      'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia',
      'Slovenia', 'Spain', 'Sweden',
    ],
  },
  'Meridian Axis': {
    military: 41.6, economic: 60.4,
    militarySubstats: { groundStrength: 72, navalCapability: 45, airCapability: 50, nuclearCapability: 15, spaceCapability: 26 },
    economicSubstats: { currencyStability: 45, wages: 32, industrialProductivity: 55, financialProductivity: 60, naturalResources: 100 },
    buffs: ['Resource Monopoly: controls primary lithium, cobalt, and agricultural sectors; can restrict trade to raise production costs', 'Deep Reserves: unmatched raw material generation per turn'],
    debuffs: ['Technological Gap: must steal, buy, or develop advanced technologies'],
    memberStates: ['Brazil', 'Argentina', 'Colombia', 'Peru', 'Chile', 'Ecuador', 'Bolivia', 'Paraguay', 'Uruguay', 'Guyana', 'Suriname', 'Nigeria', 'South Africa', 'Egypt', 'Algeria', 'Morocco', 'Ethiopia', 'Kenya', 'Democratic Republic of the Congo', 'Angola'],
  },
  'Monsoon Pact': {
    military: 59, economic: 65,
    militarySubstats: { groundStrength: 92, navalCapability: 60, airCapability: 65, nuclearCapability: 50, spaceCapability: 23 },
    economicSubstats: { currencyStability: 70, wages: 30, industrialProductivity: 88, financialProductivity: 72, naturalResources: 65 },
    buffs: ['Demographic Tsunami: infantry and industry cost half as much to create and take half the time', 'Archipelago Shield: island and coastal defense gets a massive buff'],
    debuffs: ['Choke Point Fragility: entirely dependent on maritime trade'],
    memberStates: ['India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Vietnam', 'Thailand', 'Myanmar', 'Cambodia', 'Laos', 'Indonesia', 'Philippines', 'Malaysia', 'Singapore', 'Timor-Leste', 'Brunei'],
  },
};
