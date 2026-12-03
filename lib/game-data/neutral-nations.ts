export interface NeutralNationDefinition {
  name: string;
  ability: string;
  extraAction?: 'military' | 'economic' | 'diplomatic';
}

export const NEUTRAL_NATIONS: NeutralNationDefinition[] = [
  { name: 'Australia', ability: 'Deep Horizon Supply: passive income from uranium and lithium reserves; the benefit belongs to whichever bloc holds dominant influence over Australia.' },
  { name: 'Switzerland', ability: 'Swiss Bank: grants one extra economic action.', extraAction: 'economic' },
  { name: 'Israel', ability: 'Global Influence: grants one extra diplomatic action.', extraAction: 'diplomatic' },
  { name: 'Turkey', ability: 'Gate Keeper: total control over the naval passage between the Black and Mediterranean Seas.' },
  { name: 'Saudi Arabia', ability: 'Choose each turn whether to become immune to energy price fluctuations or make other factions more vulnerable to them.' },
  { name: 'Iraq', ability: 'Fertile Crescent Outpost: grants one extra military action.', extraAction: 'military' },
  { name: 'Great Britain', ability: 'London Clearinghouse: decreases import costs by 20%.' },
  { name: 'Japan', ability: 'Precision Robotics: increases naval fleet construction speed by 25% and reduces production cost of robotics or drones.' },
  { name: 'South Korea', ability: 'Heavy Industry Vanguard: +20% bonus to mechanized ground armor and accelerates infrastructure building speeds.' },
  { name: 'Taiwan', ability: 'Semiconductor Monopoly: resistance to cyberattacks, increased drone effectiveness, and faster technological development.' },
];
