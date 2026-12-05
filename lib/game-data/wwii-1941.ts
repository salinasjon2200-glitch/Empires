export const WWII_1941_SCENARIO = {
  id: 'wwii-1941', name: 'World War II (Spring 1941)', startYear: 1941, startSeason: 'Spring',
  seasons: ['Spring', 'Summer', 'Fall', 'Winter'] as const,
  victoryCondition: 'Destroy all opposing nations or secure the opposing-team surrender.',
  teams: { Allies: ['USA', 'UK', 'USSR'], Axis: ['Germany', 'Japan', 'Italy'] },
  factions: ['USA', 'UK', 'USSR', 'Germany', 'Japan', 'Italy'],
  neutralColor: '#c5a24a',
  neutralTerritories: [
    'Sweden','Switzerland','Spain','Portugal','Turkey','Saudi Arabia','Afghanistan','Iran',
    'Thailand','Ireland','Finland','Brazil','Argentina','Chile','Bolivia','Peru','Colombia','Venezuela',
    'Ecuador','Paraguay','Uruguay','Guatemala','Honduras','El Salvador','Nicaragua','Costa Rica',
    'Panama','Cuba','Haiti','Dominican Republic','Yemen','Bhutan','Mexico',
    'Angola','Equatorial Guinea','Guinea-Bissau','Liberia','Mozambique','San Marino','Vatican City',
  ],
  colors: { USA: '#2563eb', UK: '#38bdf8', USSR: '#dc2626', Germany: '#475569', Japan: '#b91c1c', Italy: '#16a34a' } as Record<string,string>,
  startingTerritories: {
    // Country-level names are aligned with the WorldMap atlas. The scenario
    // assigns aligned dominions/colonies to the UK and China to the USA per
    // the scenario's player/faction rules; sub-national regions are not
    // represented as separate map polygons.
    USA: ['United States','China','Philippines','Puerto Rico','Greenland'],
    UK: [
      'United Kingdom','Canada','Australia','New Zealand','South Africa','India','Pakistan','Bangladesh','Sri Lanka','Myanmar','Iceland',
      'Egypt','Sudan','Kenya','Uganda','Tanzania','Nigeria','Ghana','Sierra Leone','Gambia',
      'Somalia','Iraq','Kuwait','Palestine','Jordan','Cyprus','Malta','Gibraltar','Hong Kong',
      'Malaysia','Singapore','Brunei','Indonesia','New Guinea','Solomon Islands','Fiji','Jamaica','Bahamas','Barbados','Trinidad and Tobago','Belize','Guyana',
      'Antigua and Barbuda','Dominica','Grenada','Saint Kitts and Nevis','Saint Lucia','Saint Vincent and the Grenadines',
      // French colonial possessions are assigned to the UK/Allied bloc by this scenario rule.
      'Algeria','Morocco','Tunisia','Mauritania','Senegal','Mali','Niger','Chad','Ivory Coast',
      'Benin','Burkina Faso','Guinea','Cameroon','Gabon','Republic of Congo',
      'Central African Republic','Madagascar','Djibouti','Lebanon','Syria','Vietnam','Cambodia',
      'Laos','French Guiana','Martinique','Guadeloupe','Reunion','Comoros','New Caledonia',
      'French Polynesia','Wallis and Futuna',
      // Other British imperial possessions and protectorates in 1941.
      'Botswana','Lesotho','Eswatini','Malawi','Zambia','Zimbabwe','Namibia','Burundi','Rwanda','Togo','South Sudan','Bahrain','Qatar','United Arab Emirates','Oman',
    ],
    USSR: [
      'Russia','Ukraine','Belarus','Estonia','Latvia','Lithuania','Georgia','Armenia','Azerbaijan',
      'Kazakhstan','Uzbekistan','Turkmenistan','Kyrgyzstan','Tajikistan','Moldova','Mongolia',
    ],
    Germany: [
      'Germany','Austria','Czechia','Slovakia','Poland','Denmark','Norway','Netherlands','Belgium',
      'Luxembourg','France','Vichy France','Hungary','Romania','Bulgaria','Serbia','Croatia','Bosnia','Slovenia',
      'Montenegro','North Macedonia','Greece',
    ],
    Japan: ['Japan','North Korea','South Korea','Taiwan','Manchuria','Inner Mongolia','Sakhalin','Kuril Islands'],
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
  startingCapabilitySubstats: {
    USA: { military: { groundStrength:80, navalCapability:95, airCapability:90, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:95, wages:90, industrialProductivity:100, financialProductivity:100, naturalResources:80 } },
    UK: { military: { groundStrength:70, navalCapability:100, airCapability:82, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:85, wages:80, industrialProductivity:72, financialProductivity:82, naturalResources:55 } },
    USSR: { military: { groundStrength:100, navalCapability:35, airCapability:72, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:60, wages:45, industrialProductivity:80, financialProductivity:35, naturalResources:100 } },
    Germany: { military: { groundStrength:98, navalCapability:45, airCapability:95, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:75, wages:70, industrialProductivity:92, financialProductivity:70, naturalResources:85 } },
    Japan: { military: { groundStrength:78, navalCapability:95, airCapability:88, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:70, wages:65, industrialProductivity:78, financialProductivity:72, naturalResources:65 } },
    Italy: { military: { groundStrength:58, navalCapability:60, airCapability:55, nuclearCapability:0, spaceCapability:0 }, economic: { currencyStability:55, wages:50, industrialProductivity:60, financialProductivity:50, naturalResources:55 } },
  },
} as const;
