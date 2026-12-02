export interface ColdWarLeader {
  faction: 'USA' | 'USSR';
  name: string;
  startYear: number;
  endYear: number;
  territory?: string;
  startsInGame?: boolean;
}

export const COLD_WAR_1949_SCENARIO = {
  id: 'cold-war-1949',
  name: 'Cold War (1949)',
  startYear: 1949,
  asymmetricBalanceWarning: 'This scenario is not fair or balanced. The better player should play USSR; the worse player should play USA.',
  victoryPointsToWin: 100,
  startingDefcon: 4,
  minimumDefcon: 1,
  maximumDefcon: 5,
  defconOneTriggerLoses: true,
  raiseDefconAfterConsecutiveSafeActions: 3,
  territoryPoints: {
    default: 3,
    'West Berlin': 1,
    'East Berlin': 1,
    Greenland: 2,
    Mongolia: 2,
    Afghanistan: 2,
    'South Vietnam': 2,
    'North Vietnam': 2,
    Philippines: 2,
  },
  territories: [
    'Finland', 'Sweden', 'Norway', 'Denmark', 'West Germany',
    'East Germany', 'West Berlin', 'East Berlin', 'Great Britain', 'Eastern Europe', 'France', 'Spain/Portugal',
    'Italian Peninsula', 'Yugoslavia', 'Greece', 'West Balkans', 'Turkey',
    'Egypt', 'Saudi Arabia', 'Israel', 'Persia', 'India', 'Pakistan', 'China',
    'North Korea', 'South Korea', 'S.E. Asia', 'Indonesian Islands',
    'Australia/New Zealand', 'Taiwan', 'Japan', 'Mexico', 'Canada',
    'Central America', 'Panama', 'Cuba', 'Dominican Republic/Haiti',
    'Venezuela', 'Peru/Colombia/Bolivia', 'Brazil/Central S. America',
    'Chile', 'Argentina', 'Greenland', 'Mongolia', 'North Africa', 'Central Africa', 'West Africa',
    'East Africa', 'South Africa', 'Afghanistan', 'South Vietnam',
    'North Vietnam', 'Philippines',
  ],
  spaceRacePoints: {
    satellite: 1,
    humanOrbit: 3,
    lunarRover: 5,
    humanMoonLanding: 10,
  },
  superpowerDirectControl: {
    USA: ['USA'],
    USSR: ['USSR'],
  },
  startingStats: {
    USA: {
      military: 75,
      economic: 92,
      militarySubstats: { groundStrength: 65, navalCapability: 100, airCapability: 90, nuclearCapability: 85, spaceCapability: 35 },
      economicSubstats: { currencyStability: 100, wages: 95, industrialProductivity: 100, financialProductivity: 100, naturalResources: 90 },
    },
    USSR: {
      military: 73,
      economic: 59,
      militarySubstats: { groundStrength: 100, navalCapability: 35, airCapability: 75, nuclearCapability: 40, spaceCapability: 35 },
      economicSubstats: { currencyStability: 55, wages: 40, industrialProductivity: 70, financialProductivity: 35, naturalResources: 95 },
    },
  },
} as const;

export const COLD_WAR_LEADERS: ColdWarLeader[] = [
  { faction: 'USA', name: 'Husni al-Za\'im', startYear: 1949, endYear: 1950, territory: 'Persia' },
  { faction: 'USA', name: 'Fulgencio Batista', startYear: 1951, endYear: 1953, territory: 'Cuba' },
  { faction: 'USA', name: 'The Shah', startYear: 1952, endYear: 1954, territory: 'Persia' },
  { faction: 'USA', name: 'Carlos Castillo Armas', startYear: 1953, endYear: 1955, territory: 'Central America' },
  { faction: 'USA', name: 'Duong Van Minh', startYear: 1962, endYear: 1964, territory: 'South Vietnam' },
  { faction: 'USA', name: 'Humberto', startYear: 1963, endYear: 1965, territory: 'Brazil/Central S. America' },
  { faction: 'USA', name: 'Mobutu Sese Seko', startYear: 1964, endYear: 1966, territory: 'Central Africa' },
  { faction: 'USA', name: 'Suharto', startYear: 1966, endYear: 1968, territory: 'Indonesian Islands' },
  { faction: 'USA', name: 'Lon Nol', startYear: 1969, endYear: 1971, territory: 'S.E. Asia' },
  { faction: 'USA', name: 'Hugo Banzer', startYear: 1970, endYear: 1972, territory: 'Peru/Colombia/Bolivia' },
  { faction: 'USA', name: 'Augusto Pinochet', startYear: 1972, endYear: 1974, territory: 'Chile' },
  { faction: 'USA', name: 'Jorge Rafael Videla', startYear: 1975, endYear: 1977, territory: 'Argentina' },
  { faction: 'USA', name: 'Hissene Habre', startYear: 1981, endYear: 1983, territory: 'North Africa' },
  { faction: 'USA', name: 'Guillermo Endara', startYear: 1988, endYear: 1990, territory: 'Panama' },
  { faction: 'USA', name: 'Syngman Rhee', startYear: 1949, endYear: 1960, territory: 'South Korea', startsInGame: true },
  { faction: 'USA', name: 'Chiang Kai-shek', startYear: 1947, endYear: 1950 },
  { faction: 'USA', name: 'Ngo Dinh Diem', startYear: 1954, endYear: 1956, territory: 'South Vietnam' },
  { faction: 'USA', name: 'Ferdinand Marcos', startYear: 1964, endYear: 1966, territory: 'Philippines' },
  { faction: 'USA', name: 'Rafael Trujillo', startYear: 1949, endYear: 1961, territory: 'Dominican Republic/Haiti', startsInGame: true },
  { faction: 'USA', name: 'Somoza', startYear: 1966, endYear: 1968, territory: 'Central America' },
  { faction: 'USA', name: 'Park Chung Hee', startYear: 1960, endYear: 1962, territory: 'South Korea' },
  { faction: 'USA', name: 'Zia ul Haq', startYear: 1976, endYear: 1978, territory: 'Pakistan' },
  { faction: 'USSR', name: 'Boleslaw Bierut', startYear: 1946, endYear: 1948, territory: 'Poland' },
  { faction: 'USSR', name: 'Nur Muhammad Taraki / Babrak Karmal', startYear: 1978, endYear: 1980, territory: 'Afghanistan' },
  { faction: 'USSR', name: 'Mengistu', startYear: 1976, endYear: 1978, territory: 'East Africa' },
  { faction: 'USSR', name: 'Heng Samrin', startYear: 1978, endYear: 1980, territory: 'S.E. Asia' },
  { faction: 'USSR', name: 'Kim Il Sung', startYear: 1949, endYear: 1994, territory: 'North Korea', startsInGame: true },
  { faction: 'USSR', name: 'Fidel Castro', startYear: 1958, endYear: 1960, territory: 'Cuba' },
  { faction: 'USSR', name: 'Walter Ulbricht', startYear: 1949, endYear: 1951, territory: 'East Germany' },
  { faction: 'USSR', name: 'Agostinho Neto', startYear: 1974, endYear: 1976, territory: 'West Africa' },
  { faction: 'USSR', name: 'Daniel Ortega', startYear: 1978, endYear: 1980, territory: 'Central America' },
  { faction: 'USSR', name: 'Siad Barre', startYear: 1968, endYear: 1970, territory: 'East Africa' },
];
