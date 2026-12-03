'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ComposableMap, Geographies, Geography, Marker } from 'react-simple-maps';

type ColdWarPayload = {
  scenario: {
    name: string;
    asymmetricBalanceWarning: string;
    victoryPointsToWin: number;
    territoryPoints: Record<string, number>;
  };
  stats: Record<string, { military: number; economic: number; militarySubstats: Record<string, number>; economicSubstats: Record<string, number> }>;
  year: number;
  state: {
    defcon: number;
    winner?: 'USA' | 'USSR';
    lossReason?: string;
    victoryPoints: { USA: number; USSR: number };
    territoryControl?: Record<string, 'USA' | 'USSR'>;
    spaceRaceMilestones?: Record<string, 'USA' | 'USSR'>;
    activeLeaders?: Array<{ faction: 'USA' | 'USSR'; name: string; territory?: string; endYear: number }>;
  } | null;
  influence: Record<string, { USA: number; USSR: number; native: number }>;
};


const WORLD_MAP_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';

// World Atlas uses UN M49 numeric country IDs. These group modern country
// shapes into the scenario's strategic territories instead of treating every
// modern country as a separate game territory.
const COUNTRY_TERRITORY_BY_M49: Record<string, string> = {
  '246': 'Finland', '752': 'Sweden', '578': 'Norway',
  '233': 'USSR', '428': 'USSR', '440': 'USSR',
  '208': 'Denmark', '276': 'West Germany', '826': 'Great Britain',
  '616': 'Eastern Europe', '203': 'Eastern Europe', '703': 'Eastern Europe',
  '348': 'Eastern Europe', '642': 'Eastern Europe', '100': 'Eastern Europe',
  '8': 'Eastern Europe', '840': 'USA', '643': 'USSR', '112': 'USSR', '804': 'USSR', '498': 'USSR',
  '268': 'USSR', '51': 'USSR', '31': 'USSR', '398': 'USSR', '860': 'USSR',
  '795': 'USSR', '417': 'USSR', '762': 'USSR', '250': 'France',
  '724': 'Spain/Portugal', '620': 'Spain/Portugal', '380': 'Italian Peninsula',
  '688': 'Yugoslavia', '499': 'Yugoslavia',
  '70': 'West Balkans', '191': 'West Balkans',
  '705': 'West Balkans', '807': 'West Balkans',
  '300': 'Greece', '792': 'Turkey', '818': 'Egypt', '682': 'Saudi Arabia',
  '376': 'Israel', '364': 'Persia', '356': 'India', '586': 'Pakistan',
  '156': 'China', '408': 'North Korea', '410': 'South Korea',
  '104': 'S.E. Asia', '116': 'S.E. Asia', '418': 'S.E. Asia',
  '764': 'S.E. Asia', '458': 'S.E. Asia', '702': 'S.E. Asia', '96': 'S.E. Asia',
  '360': 'Indonesian Islands', '36': 'Australia/New Zealand',
  '554': 'Australia/New Zealand', '158': 'Taiwan', '392': 'Japan',
  '484': 'Mexico', '124': 'Canada', '304': 'Greenland', '496': 'Mongolia',
  '320': 'Central America', '84': 'Central America', '340': 'Central America',
  '222': 'Central America', '558': 'Central America', '188': 'Central America',
  '591': 'Panama', '192': 'Cuba', '214': 'Dominican Republic/Haiti',
  '332': 'Dominican Republic/Haiti', '862': 'Venezuela',
  '170': 'Peru/Colombia/Bolivia', '604': 'Peru/Colombia/Bolivia',
  '68': 'Peru/Colombia/Bolivia',
  '76': 'Brazil/Central S. America', '600': 'Brazil/Central S. America',
  '858': 'Brazil/Central S. America', '152': 'Chile', '32': 'Argentina',
  '504': 'North Africa', '12': 'North Africa', '788': 'North Africa',
  '434': 'North Africa',
  '180': 'Central Africa', '140': 'Central Africa', '120': 'Central Africa',
  '178': 'Central Africa', '266': 'Central Africa', '148': 'Central Africa',
  '686': 'West Africa', '478': 'West Africa', '466': 'West Africa',
  '562': 'West Africa', '566': 'West Africa', '288': 'West Africa',
  '384': 'West Africa', '324': 'West Africa', '430': 'West Africa',
  '694': 'West Africa', '270': 'West Africa', '204': 'West Africa',
  '854': 'West Africa', '768': 'West Africa', '624': 'West Africa',
  '231': 'East Africa', '706': 'East Africa', '404': 'East Africa',
  '800': 'East Africa', '834': 'East Africa', '646': 'East Africa',
  '108': 'East Africa', '262': 'East Africa', '232': 'East Africa',
  '710': 'South Africa', '516': 'South Africa', '72': 'South Africa',
  '716': 'South Africa', '508': 'South Africa', '894': 'South Africa',
  '454': 'South Africa', '426': 'South Africa', '748': 'South Africa',
  '4': 'Afghanistan', '704': 'South Vietnam', '608': 'Philippines',
  // Remaining European countries are grouped with their nearest strategic region.
  '352': 'Norway', '372': 'Great Britain', '528': 'West Germany',
  '56': 'West Germany', '442': 'West Germany', '40': 'West Germany',
  '756': 'West Germany', '203': 'Eastern Europe', '703': 'Eastern Europe',
  '616': 'Eastern Europe', '642': 'Eastern Europe', '100': 'Eastern Europe',
  '348': 'Eastern Europe', '8': 'Eastern Europe', '191': 'West Balkans',
  '499': 'West Balkans', '807': 'West Balkans', '705': 'West Balkans',
  '196': 'Greece', '470': 'Italian Peninsula', '196': 'Greece',
  '233': 'USSR', '428': 'USSR', '440': 'USSR', '804': 'USSR',
  '112': 'USSR', '498': 'USSR', '51': 'USSR', '31': 'USSR',
  '268': 'USSR', '398': 'USSR', '860': 'USSR', '795': 'USSR',
  '417': 'USSR', '762': 'USSR', '643': 'USSR',
  // Middle East and Arabian Peninsula.
  '368': 'Persia', '760': 'Persia', '422': 'Persia', '400': 'Persia',
  '887': 'Saudi Arabia', '512': 'Saudi Arabia', '784': 'Saudi Arabia',
  '634': 'Saudi Arabia', '414': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  '887': 'Saudi Arabia', '887': 'Saudi Arabia', '887': 'Saudi Arabia',
  // Africa: assign unlisted states to the closest existing regional territory.
  '24': 'Central Africa', '72': 'South Africa', '108': 'East Africa',
  '174': 'East Africa', '180': 'Central Africa', '178': 'Central Africa',
  '226': 'Central Africa', '266': 'Central Africa', '148': 'Central Africa',
  '204': 'West Africa', '854': 'West Africa', '270': 'West Africa',
  '288': 'West Africa', '384': 'West Africa', '430': 'West Africa',
  '466': 'West Africa', '478': 'West Africa', '562': 'West Africa',
  '566': 'West Africa', '624': 'West Africa', '686': 'West Africa',
  '694': 'West Africa', '768': 'West Africa', '324': 'West Africa',
  '404': 'East Africa', '800': 'East Africa', '646': 'East Africa',
  '834': 'East Africa', '706': 'East Africa', '728': 'East Africa',
  '729': 'North Africa', '434': 'North Africa', '788': 'North Africa',
  '504': 'North Africa', '732': 'North Africa', '818': 'Egypt',
  '232': 'East Africa', '262': 'East Africa', '231': 'East Africa',
  '450': 'East Africa', '454': 'East Africa', '508': 'East Africa',
  '894': 'South Africa', '716': 'South Africa', '516': 'South Africa',
  ' Namibia': 'South Africa',
  // South Asia, Southeast Asia, and Pacific islands.
  '524': 'India', '64': 'India', '144': 'India', '4': 'Afghanistan',
  '462': 'Indonesian Islands', '626': 'Indonesian Islands',
  '598': 'Australia/New Zealand', '242': 'Australia/New Zealand',
  '548': 'Australia/New Zealand', '90': 'Australia/New Zealand',
  '776': 'Australia/New Zealand', '540': 'Australia/New Zealand',
  '548': 'Australia/New Zealand', '585': 'Philippines',
  '96': 'S.E. Asia', '116': 'S.E. Asia', '418': 'S.E. Asia',
  '104': 'S.E. Asia', '764': 'S.E. Asia', '458': 'S.E. Asia',
  '702': 'S.E. Asia', '626': 'S.E. Asia', '704': 'South Vietnam',
  // Americas and Caribbean.
  '44': 'Central America', '52': 'Central America', '84': 'Central America',
  '188': 'Central America', '222': 'Central America', '320': 'Central America',
  '340': 'Central America', '558': 'Central America', '591': 'Panama',
  '28': 'Central America', '212': 'Central America', '308': 'Central America',
  '659': 'Central America', '662': 'Central America', '670': 'Central America',
  '780': 'Central America', '388': 'Cuba', '214': 'Dominican Republic/Haiti',
  '332': 'Dominican Republic/Haiti', '328': 'Venezuela', '740': 'Brazil/Central S. America',
  '218': 'Peru/Colombia/Bolivia', '222': 'Central America',
  '68': 'Peru/Colombia/Bolivia', '170': 'Peru/Colombia/Bolivia',
  '604': 'Peru/Colombia/Bolivia', '858': 'Brazil/Central S. America',
  '600': 'Brazil/Central S. America', '76': 'Brazil/Central S. America',
  '32': 'Argentina', '152': 'Chile', '862': 'Venezuela',
  // Additional island states are assigned to their nearest regional territory.
  '16': 'Australia/New Zealand', '184': 'Australia/New Zealand',
  '316': 'Australia/New Zealand', '296': 'Australia/New Zealand',
  '584': 'Australia/New Zealand', '583': 'Australia/New Zealand',
  '520': 'Australia/New Zealand', '570': 'Australia/New Zealand',
  '882': 'Australia/New Zealand', '548': 'Australia/New Zealand',
};

const COLD_WAR_MARKERS: Array<{ name: string; code: string; coordinates: [number, number] }> = [
  { name: 'Finland', code: 'FIN', coordinates: [26, 64] }, { name: 'Sweden', code: 'SWE', coordinates: [16, 62] },
  { name: 'Greenland', code: 'GRL', coordinates: [-42, 72] }, { name: 'Mongolia', code: 'MNG', coordinates: [103, 46] },
  { name: 'Great Britain', code: 'GBR', coordinates: [-2, 54] },
  { name: 'Eastern Europe', code: 'EE', coordinates: [20, 49] },
  { name: 'USA', code: 'USA', coordinates: [-98, 39] },
  { name: 'USSR', code: 'USSR', coordinates: [90, 60] },
  { name: 'Norway', code: 'NOR', coordinates: [10, 64] },
  { name: 'Denmark', code: 'DEN', coordinates: [10, 56] }, { name: 'West Germany', code: 'WG', coordinates: [7, 51] },
  { name: 'East Germany', code: 'EG', coordinates: [15, 52] }, { name: 'West Berlin', code: 'WB', coordinates: [12, 53] },
  { name: 'East Berlin', code: 'EB', coordinates: [15, 50] }, { name: 'France', code: 'FRA', coordinates: [2, 47] },
  { name: 'Spain/Portugal', code: 'IBR', coordinates: [-5, 40] }, { name: 'Italian Peninsula', code: 'ITA', coordinates: [12, 42] },
  { name: 'Yugoslavia', code: 'YUG', coordinates: [20, 44] }, { name: 'Greece', code: 'GRE', coordinates: [22, 39] },
  { name: 'West Balkans', code: 'WBK', coordinates: [18, 42] }, { name: 'Turkey', code: 'TUR', coordinates: [35, 39] },
  { name: 'Egypt', code: 'EGY', coordinates: [30, 27] }, { name: 'Saudi Arabia', code: 'SAU', coordinates: [45, 24] },
  { name: 'Israel', code: 'ISR', coordinates: [35, 31] }, { name: 'Persia', code: 'PER', coordinates: [53, 32] },
  { name: 'India', code: 'IND', coordinates: [78, 22] }, { name: 'Pakistan', code: 'PAK', coordinates: [69, 29] },
  { name: 'China', code: 'CHN', coordinates: [104, 35] }, { name: 'North Korea', code: 'NK', coordinates: [127, 40] },
  { name: 'South Korea', code: 'SK', coordinates: [127, 36] }, { name: 'S.E. Asia', code: 'SEA', coordinates: [105, 10] },
  { name: 'Indonesian Islands', code: 'IDN', coordinates: [117, -2] }, { name: 'Australia/New Zealand', code: 'ANZ', coordinates: [140, -25] },
  { name: 'Taiwan', code: 'TWN', coordinates: [121, 24] }, { name: 'Japan', code: 'JPN', coordinates: [138, 37] },
  { name: 'Mexico', code: 'MEX', coordinates: [-102, 23] }, { name: 'Canada', code: 'CAN', coordinates: [-100, 58] },
  { name: 'Central America', code: 'CAM', coordinates: [-88, 14] }, { name: 'Panama', code: 'PAN', coordinates: [-80, 9] },
  { name: 'Cuba', code: 'CUB', coordinates: [-79, 22] }, { name: 'Dominican Republic/Haiti', code: 'CAR', coordinates: [-72, 19] },
  { name: 'Venezuela', code: 'VEN', coordinates: [-66, 8] }, { name: 'Peru/Colombia/Bolivia', code: 'PCB', coordinates: [-75, -8] },
  { name: 'Brazil/Central S. America', code: 'BRA', coordinates: [-52, -12] }, { name: 'Chile', code: 'CHL', coordinates: [-71, -30] },
  { name: 'Argentina', code: 'ARG', coordinates: [-64, -38] }, { name: 'North Africa', code: 'NAF', coordinates: [15, 30] },
  { name: 'Central Africa', code: 'CAF', coordinates: [20, 0] }, { name: 'West Africa', code: 'WAF', coordinates: [-5, 10] },
  { name: 'East Africa', code: 'EAF', coordinates: [35, -5] }, { name: 'South Africa', code: 'SAF', coordinates: [24, -30] },
  { name: 'Afghanistan', code: 'AFG', coordinates: [66, 34] }, { name: 'South Vietnam', code: 'SVN', coordinates: [108, 12] },
  { name: 'North Vietnam', code: 'NVN', coordinates: [106, 20] }, { name: 'Philippines', code: 'PHI', coordinates: [122, 12] },
];

function ColdWarTerritoryMap({ data }: { data: ColdWarPayload }) {
  const [selectedTerritory, setSelectedTerritory] = useState<string | null>(null);
  const control = data.state?.territoryControl ?? {};
  const selectedScores = selectedTerritory ? data.influence[selectedTerritory] : null;
  const factionColor = (faction?: 'USA' | 'USSR') =>
    faction === 'USA' ? '#3b82f6' : faction === 'USSR' ? '#ef4444' : '#64748b';

  return (
    <section className="card space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div><h2 className="text-xl font-bold">Cold War Strategic Territory Map</h2><p className="text-xs opacity-70 mt-1">Country shapes are grouped and shaded by their assigned strategic territory; all {COLD_WAR_MARKERS.length} scenario territories have selectable labels.</p></div>
        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-blue-500" /> USA influence lead</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-red-500" /> USSR influence lead</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-slate-500" /> Tied</span>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-700/70" style={{ background: '#0b1728' }}>
        <div style={{ minWidth: 720 }}>
          <ComposableMap width={980} height={540} projection="geoNaturalEarth1" projectionConfig={{ scale: 165, center: [8, 12] }} style={{ width: '100%', height: 'auto', display: 'block' }}>
            <Geographies geography={WORLD_MAP_URL}>
              {({ geographies }) => geographies.map((geo) => {
                const territoryName = COUNTRY_TERRITORY_BY_M49[String(geo.id)];
                const territoryScores = territoryName ? data.influence[territoryName] : undefined;
                const territoryOwner = territoryName ? control[territoryName] : undefined;
                const territoryLead = territoryScores
                  ? territoryScores.USA > territoryScores.USSR ? 'USA'
                    : territoryScores.USSR > territoryScores.USA ? 'USSR' : undefined
                  : undefined;
                const territoryFaction = territoryName === 'USA' ? 'USA' : territoryName === 'USSR' ? 'USSR' : territoryOwner ?? territoryLead;
                const isSelected = territoryName === selectedTerritory;
                return (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    fill={territoryName ? factionColor(territoryFaction) : '#26384c'}
                    stroke={isSelected ? '#ffffff' : '#52657a'}
                    strokeWidth={isSelected ? 1.6 : 0.55}
                    onClick={() => { if (territoryName) setSelectedTerritory(territoryName); }}
                    style={{
                      default: { outline: 'none', cursor: territoryName ? 'pointer' : 'default' },
                      hover: { outline: 'none', fill: territoryName ? '#fbbf24' : '#344b63' },
                      pressed: { outline: 'none' },
                    }}
                  />
                );
              })}
            </Geographies>
            {COLD_WAR_MARKERS.map((territory) => {
              const owner = control[territory.name];
              const scores = data.influence[territory.name];
              const influenceLeader = scores
                ? scores.USA > scores.USSR ? 'USA' : scores.USSR > scores.USA ? 'USSR' : undefined
                : undefined;
              const displayedFaction = territory.name === 'USA' ? 'USA' : territory.name === 'USSR' ? 'USSR' : owner ?? influenceLeader;
              const isSelected = selectedTerritory === territory.name;
              return (
                <Marker key={territory.name} coordinates={territory.coordinates}>
                  <g role="button" tabIndex={0}
                    aria-label={territory.name + (owner ? ', controlled by ' + owner : influenceLeader ? ', ' + influenceLeader + ' influence lead' : ', tied influence')}
                    onClick={() => setSelectedTerritory(isSelected ? null : territory.name)}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedTerritory(isSelected ? null : territory.name); } }}
                    style={{ cursor: 'pointer', outline: 'none' }}>
                    <circle r={isSelected ? 8 : 6} fill={factionColor(displayedFaction)} stroke={isSelected ? '#ffffff' : '#dbeafe'} strokeWidth={isSelected ? 2.5 : 1.2} />
                    <text textAnchor="middle" y={-10}
                      style={{ fontFamily: 'Arial, sans-serif', fontSize: 8, fontWeight: 700, fill: '#f8fafc', paintOrder: 'stroke', stroke: '#0b1728', strokeWidth: 2.5, strokeLinejoin: 'round', pointerEvents: 'none' }}>
                      {territory.code}
                    </text>
                    <title>{territory.name}: {owner ? owner + ' influence lead' : influenceLeader ? influenceLeader + ' influence lead' : 'tied / no influence data'}{scores ? ' · USA ' + scores.USA + '% / USSR ' + scores.USSR + '% / native ' + scores.native + '% influence' : ''}</title>
                  </g>
                </Marker>
              );
            })}
          </ComposableMap>
        </div>
      </div>
      {selectedTerritory && <div className="rounded-lg border border-gray-600 p-3 flex items-center justify-between gap-4 flex-wrap" style={{ background: 'var(--surface2)' }}>
        <div><strong>{selectedTerritory}</strong><p className="text-xs opacity-70 mt-1">Influence lead: {control[selectedTerritory] ?? 'Tied / no superpower lead'}{selectedScores ? ' · USA influence ' + selectedScores.USA + '% · USSR influence ' + selectedScores.USSR + '% · native influence ' + selectedScores.native + '%' : ''}</p></div>
        <button className="btn-ghost text-sm" onClick={() => setSelectedTerritory(null)}>Clear selection</button>
      </div>}
      <p className="text-xs opacity-60">Select a shaded region or territory label to inspect its control and influence. Composite territories share a color across their constituent modern country shapes. Germany/Berlin and the two Vietnam territories remain separately selectable scenario areas because their game boundaries split modern country borders.</p>
    </section>
  );
}


export default function ColdWarPage() {
  const [data, setData] = useState<ColdWarPayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let token = localStorage.getItem('empires-gm') || '';
    if (!token) {
      try {
        const session = JSON.parse(localStorage.getItem('empires-player') || 'null');
        token = session?.sessionToken || '';
      } catch {}
    }
    if (!token) {
      setError('Log in as a Cold War player or GM to view this scenario.');
      setLoading(false);
      return;
    }
    fetch('/api/scenario/cold-war', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Could not load the Cold War scenario.');
        setData(payload);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load scenario.'))
      .finally(() => setLoading(false));
  }, []);

  const territories = useMemo(() => {
    if (!data) return [];
    return Object.entries(data.influence).sort((a, b) => {
      const marginA = Math.abs(a[1].USA - a[1].USSR);
      const marginB = Math.abs(b[1].USA - b[1].USSR);
      return marginA - marginB;
    });
  }, [data]);

  if (loading) return <main className="min-h-screen p-8 text-center">Loading Cold War scenario…</main>;
  if (error || !data) {
    return (
      <main className="min-h-screen p-8 max-w-3xl mx-auto space-y-4">
        <h1 className="text-2xl font-black">COLD WAR — 1949</h1>
        <p className="text-red-400">{error || 'Scenario data unavailable.'}</p>
        <Link href="/login" className="btn-primary inline-block">Empire Login</Link>
      </main>
    );
  }

  const state = data.state;
  const usa = state?.victoryPoints?.USA ?? 0;
  const ussr = state?.victoryPoints?.USSR ?? 0;
  const leaders = state?.activeLeaders ?? [];

  return (
    <main className="min-h-screen p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs tracking-widest opacity-70">ALTERNATE SCENARIO</p>
            <h1 className="text-3xl font-black">COLD WAR — {data.year}</h1>
          </div>
          <Link href="/submit" className="btn-ghost">Back to Actions →</Link>
        </header>

        <section className="rounded p-4 border border-red-500/50 bg-red-500/5">
          <strong className="text-red-400">Asymmetric balance warning</strong>
          <p className="text-sm mt-1">{data.scenario.asymmetricBalanceWarning}</p>
        </section>

        {state?.winner && (
          <section className="rounded p-4 border border-emerald-500/50 bg-emerald-500/5">
            <strong className="text-emerald-400">{state.winner} WINS THE COLD WAR</strong>
            <p className="text-sm mt-1">{state.lossReason || 'The scenario victory condition has been reached.'}</p>
            <p className="text-sm mt-1">Further player action submissions are closed.</p>
          </section>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="card">
            <p className="label">Global DEFCON</p>
            <p className="text-4xl font-black mt-2">{state?.defcon ?? '—'}</p>
            <p className="text-xs opacity-70 mt-1">1 is worst · 5 is best</p>
          </div>
          <div className="card">
            <p className="label">USA Victory Points</p>
            <p className="text-3xl font-black mt-2">{usa} / {data.scenario.victoryPointsToWin}</p>
            <div className="h-2 rounded bg-gray-700 mt-3 overflow-hidden"><div className="h-full bg-blue-500" style={{ width: Math.min(100, usa / data.scenario.victoryPointsToWin * 100) + '%' }} /></div>
          </div>
          <div className="card">
            <p className="label">USSR Victory Points</p>
            <p className="text-3xl font-black mt-2">{ussr} / {data.scenario.victoryPointsToWin}</p>
            <div className="h-2 rounded bg-gray-700 mt-3 overflow-hidden"><div className="h-full bg-red-500" style={{ width: Math.min(100, ussr / data.scenario.victoryPointsToWin * 100) + '%' }} /></div>
          </div>
        </section>

        <ColdWarTerritoryMap data={data} />

        <section className="card space-y-4">
          <h2 className="text-xl font-bold">National Capabilities</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.entries(data.stats).map(([faction, stats]) => (
              <div key={faction} className="rounded p-3 space-y-3" style={{ background: 'var(--surface2)' }}>
                <h3 className="font-bold">{faction}</h3>
                <div><p className="text-sm font-semibold">Military Capability: {stats.military.toFixed(1)}</p>
                  {Object.entries(stats.militarySubstats).map(([key, value]) => <div key={key} className="flex justify-between text-xs py-1"><span>{key.replace(/([A-Z])/g, ' $1')}</span><strong>{value.toFixed(1)}</strong></div>)}
                </div>
                <div><p className="text-sm font-semibold">Economic Vitality: {stats.economic.toFixed(1)}</p>
                  {Object.entries(stats.economicSubstats).map(([key, value]) => <div key={key} className="flex justify-between text-xs py-1"><span>{key.replace(/([A-Z])/g, ' $1')}</span><strong>{value.toFixed(1)}</strong></div>)}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs opacity-70">Starting stats top out at 100; actions can raise them above 100. Economic Vitality is calculated from Industrial Productivity, Financial Productivity, and Natural Resources.</p>
        </section>

        <section className="card space-y-3">
          <h2 className="text-xl font-bold">Active Leaders</h2>
          {leaders.length === 0 ? <p className="text-sm opacity-70">No active leaders recorded.</p> : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {leaders.map((leader) => (
                <div key={leader.faction + leader.name} className="rounded p-3" style={{ background: 'var(--surface2)' }}>
                  <strong>{leader.name}</strong>
                  <p className="text-xs opacity-70">{leader.faction} · {leader.territory || 'No assigned territory'} · Through {leader.endYear}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-xl font-bold">Territorial Influence</h2>
            <p className="text-xs opacity-70">Each superpower earns floor(territory points × its influence %); native influence earns no points.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b border-gray-600"><th className="py-2 pr-3">Territory</th><th className="py-2 px-3 text-blue-400">USA</th><th className="py-2 px-3 text-red-400">USSR</th><th className="py-2 px-3">Native</th><th className="py-2 px-3">Influence lead</th><th className="py-2 pl-3">Points</th><th className="py-2 px-3 text-blue-400">USA VP</th><th className="py-2 pl-3 text-red-400">USSR VP</th></tr></thead>
              <tbody>
                {territories.map(([name, scores]) => (
                  <tr key={name} className="border-b border-gray-700/50">
                    <td className="py-2 pr-3 font-medium">{name}</td>
                    <td className="py-2 px-3 tabular-nums">{scores.USA}%</td>
                    <td className="py-2 px-3 tabular-nums">{scores.USSR}%</td>
                    <td className="py-2 px-3 tabular-nums">{scores.native}%</td>
                    <td className="py-2 px-3">{state?.territoryControl?.[name] ?? (scores.USA > scores.USSR ? 'USA influence lead' : scores.USSR > scores.USA ? 'USSR influence lead' : 'Tied / unassigned')}</td>
                    <td className="py-2 pl-3 tabular-nums">{data.scenario.territoryPoints[name] ?? data.scenario.territoryPoints.default}</td>
                    <td className="py-2 px-3 tabular-nums text-blue-400">{Math.floor((data.scenario.territoryPoints[name] ?? data.scenario.territoryPoints.default) * scores.USA / 100)}</td>
                    <td className="py-2 pl-3 tabular-nums text-red-400">{Math.floor((data.scenario.territoryPoints[name] ?? data.scenario.territoryPoints.default) * scores.USSR / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <h2 className="text-xl font-bold mb-2">Space Race</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            {[
              ['Satellite', 'satellite', 1],
              ['Human orbit', 'humanOrbit', 3],
              ['Lunar rover', 'lunarRover', 5],
              ['Human Moon landing', 'humanMoonLanding', 10],
            ].map(([label, key, points]) => (
              <div key={String(key)} className="rounded p-3" style={{ background: 'var(--surface2)' }}>
                <strong>{String(label)}</strong>
                <p className="text-xs opacity-70 mt-1">{String(points)} point{Number(points) === 1 ? '' : 's'}</p>
                <p className="mt-2 font-semibold">{state?.spaceRaceMilestones?.[String(key)] ?? 'Not achieved'}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
