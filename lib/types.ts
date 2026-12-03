export interface MergedLeader {
  name: string;           // leader's display name (original player name)
  originalEmpire: string; // original empire name
  weight: number;         // action weight 0–100
  passwordHash: string;   // individual password hash for this leader
}

export interface Player {
  name: string;
  empire: string;
  email?: string;
  passwordHash: string;
  color: string;
  status: 'active' | 'eliminated';
  joinedYear?: number;
  eliminatedYear?: number;
  territories: string[];
  // Merged empire fields
  isMerged?: boolean;
  leaders?: MergedLeader[];
}

export interface GameState {
  phase: 0 | 1 | 2 | 3 | 4;
  currentYear: number;
  startYear?: number;
  theme: 'dark-military' | 'clean-modern';
  biddingOpen: boolean;
  biddingClosesAt?: number;
  turnOpen: boolean;
  processingComplete: boolean;
  lastTurnCompletedAt?: number;
  contentMode?: 'unrestricted' | 'school';
  joinPassword?: string;
  scenarioId?: 'main' | 'cold-war-1949' | 'wwii-1941';
  crisesEnabled?: boolean;
  crisisConfig?: { initialAICompute?: number | null };
  currentSeason?: 'Spring' | 'Summer' | 'Fall' | 'Winter';
  /** Unique archive/storage key of the most recently completed turn. */
  lastCompletedTurnId?: number;
  activeCrisis?: {
    id: string;
    startedYear: number;
    state: Record<string, number | string | boolean | null>;
  } | null;
  /** Separate strategic capability scores; legacy EmpireStats remain untouched. */
  blocCapabilities?: Record<string, { military: number; economic: number }>;
  /** Detailed sub-stats used to recalculate Economic Capability after actions. */
  blocCapabilitySubstats?: Record<string, {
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
  }>;
  winner?: string;
  victoryReason?: string;
}

export interface GameInstance {
  id: string;
  name: string;
  startYear: number;
  scenarioId?: 'main' | 'cold-war-1949' | 'wwii-1941';
  crisesEnabled?: boolean;
  contentMode: 'unrestricted' | 'school';
  setupMode: 'bidding' | 'random';
  warChestPerPlayer: number;
  createdAt: number;
  status: 'active' | 'archived';
}

export interface WarChest {
  balance: number;
  threshold: number;
  contributions: Array<{
    name: string;
    amount: number;
    method: 'manual' | 'stripe' | 'deduction';
    timestamp: number;
  }>;
  lastTurnCost: number;
  lastUpdated: number;
}

export interface Territory {
  empire: string;
  leader: string;
  color: string;
  status: 'active' | 'eliminated' | 'contested' | 'ungoverned' | 'neutral';
  since?: number;
}

export interface TerritoryMap {
  [country: string]: Territory;
}

export interface Bid {
  playerName: string;
  empireName: string;
  color: string;
  amount: number;
  placedAt: number;
}

// Each country maps to an array of tied top-bidders (all at the same amount).
// A single entry = one leader; multiple entries = a tie that will split the territory on confirm.
export interface BidState {
  [country: string]: Bid[];
}

export interface PlayerPoints {
  [playerName: string]: number;
}

export interface TurnCode {
  used: boolean;
  player: string;
  usedAt?: number;
}

export interface TurnCodes {
  [code: string]: TurnCode;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  empireName: string;
  color: string;
  text: string;
  timestamp: number;
  isGM?: boolean;
}

export interface Group {
  id: string;
  name: string;
  members: string[];
  createdBy: string;
  createdAt: number;
}

export interface ThemeVote {
  [playerName: string]: 'dark-military' | 'clean-modern';
}
