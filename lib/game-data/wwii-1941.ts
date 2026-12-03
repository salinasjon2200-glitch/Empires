export const WWII_1941_SCENARIO = {
  id: 'wwii-1941', name: 'World War II (Spring 1941)', startYear: 1941, startSeason: 'Spring',
  seasons: ['Spring', 'Summer', 'Fall', 'Winter'] as const,
  victoryCondition: 'Destroy all opposing nations or secure the opposing-team surrender.',
  teams: { Allies: ['USA', 'UK', 'USSR'], Axis: ['Germany', 'Japan', 'Italy'] },
  factions: ['USA', 'UK', 'USSR', 'Germany', 'Japan', 'Italy'],
  colors: { USA: '#2563eb', UK: '#38bdf8', USSR: '#dc2626', Germany: '#475569', Japan: '#b91c1c', Italy: '#16a34a' } as Record<string,string>,
  startingTerritories: {
    USA: ['USA','China','Mexico','Philippines','Puerto Rico','Alaska','Hawaii'],
    UK: ['United Kingdom','Great Britain','Canada','Australia','New Zealand','South Africa','India','Egypt','Sudan','Kenya','Uganda','Tanzania','Nigeria','Ghana','Sierra Leone','Gambia','Somalia','British Somaliland','Iraq','Kuwait','Palestine','Jordan','Cyprus','Malta','Gibraltar','Hong Kong','Malaya','Singapore','Brunei','Fiji','Jamaica','Bahamas','Barbados','Trinidad and Tobago','Algeria','Morocco','Tunisia','Senegal','Mali','Niger','Chad','Ivory Coast','Benin','Burkina Faso','Guinea','Gabon','Republic of the Congo','Central African Republic','Madagascar','Djibouti','Lebanon','Syria','Vietnam','Cambodia','Laos'],
    USSR: ['Russia','Ukraine','Belarus','Estonia','Latvia','Lithuania','Georgia','Armenia','Azerbaijan','Kazakhstan','Uzbekistan','Turkmenistan','Kyrgyzstan','Tajikistan','Moldova','Mongolia'],
    Germany: ['Germany','Austria','Czechia','Slovakia','Poland','Denmark','Norway','Netherlands','Belgium','Luxembourg','France','Vichy France','Alsace-Lorraine','Bohemia','Moravia','Yugoslavia','Greece'],
    Japan: ['Japan','Korea','North Korea','South Korea','Taiwan','Manchuria','Inner Mongolia','Sakhalin','Kuril Islands'],
    Italy: ['Italy','Albania','Libya','Ethiopia','Eritrea','Dodecanese Islands'],
  } as Record<string,string[]>,
  abilities: {
    USA: 'Industrial powerhouse: one extra Economic action.',
    UK: 'Naval tradition: improved success odds for naval military actions.',
    USSR: 'Command economy: rapidly increase one capability while suppressing another in the same category.',
    China: 'Chinese territory and war effort are represented under USA; guerrilla warfare mitigates losses against overwhelming enemy capability.',
    Germany: 'Blitzkrieg: one extra Military action.',
    Japan: 'Fanaticism: forces and generals are highly resistant to mutiny or refusal of orders.',
    Italy: 'New Roman Empire: reduced insurgency risk in Mediterranean territories.',
  },
  startingCapabilities: {
    USA:{military:82,economic:100}, UK:{military:78,economic:72}, USSR:{military:82,economic:58},
    Germany:{military:96,economic:82}, Japan:{military:80,economic:62}, Italy:{military:54,economic:48},
  },
} as const;
