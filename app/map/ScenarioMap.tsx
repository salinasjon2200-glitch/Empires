'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { TerritoryMap } from '@/lib/types';
import { COLD_WAR_1949_SCENARIO } from '@/lib/game-data/cold-war-1949';
import { WWII_1941_SCENARIO } from '@/lib/game-data/wwii-1941';

const WorldMap = dynamic(() => import('@/components/WorldMap'), { ssr: false });

type ScenarioMapId = 'wwii-1941' | 'cold-war-1949';
type GameStateView = { currentYear?: number; currentSeason?: string };
type InfluenceShares = { USA?: number; USSR?: number; native?: number };

function territoryFromInfluence(shares: InfluenceShares): TerritoryMap[string] {
  const usa = shares.USA ?? 0;
  const ussr = shares.USSR ?? 0;

  // The game engine defines the influence leader by USA-versus-USSR share;
  // native influence is local autonomy and does not decide superpower control.
  if (usa === ussr) {
    return usa > 0
      ? { empire: 'Contested', leader: 'USA / USSR influence contest', color: '#6b7280', status: 'contested', since: 1949 }
      : { empire: 'Neutral', leader: 'Local influence', color: '#c5a24a', status: 'neutral', since: 1949 };
  }
  return usa > ussr
    ? { empire: 'USA', leader: 'American influence', color: COLD_WAR_1949_SCENARIO.colors.USA, status: 'active', since: 1949 }
    : { empire: 'USSR', leader: 'Soviet influence', color: COLD_WAR_1949_SCENARIO.colors.USSR, status: 'active', since: 1949 };
}

function averageShares(entries: InfluenceShares[]): InfluenceShares {
  if (!entries.length) return {};
  const total = entries.reduce<{ USA: number; USSR: number; native: number }>((result, shares) => ({
    USA: result.USA + (shares.USA ?? 0),
    USSR: result.USSR + (shares.USSR ?? 0),
    native: result.native + (shares.native ?? 0),
  }), { USA: 0, USSR: 0, native: 0 });
  return {
    USA: total.USA / entries.length,
    USSR: total.USSR / entries.length,
    native: total.native / entries.length,
  };
}

export default function ScenarioMap({ scenario }: { scenario: ScenarioMapId }) {
  const [territories, setTerritories] = useState<TerritoryMap>({});
  const [gameState, setGameState] = useState<GameStateView>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const stateResponse = await fetch('/api/game/state', { cache: 'no-store' });
      if (stateResponse.ok) setGameState(await stateResponse.json());

      if (scenario === 'wwii-1941') {
        const response = await fetch('/api/map/territories', { cache: 'no-store' });
        if (!response.ok) throw new Error('Could not load the WWII territory map.');
        const data = await response.json();
        setTerritories(data.territories ?? {});
      } else {
        const gmPassword = localStorage.getItem('empires-gm');
        const sessionToken = localStorage.getItem('empires-session');
        const authHeaders: Record<string, string> = {};
        if (gmPassword) authHeaders.Authorization = 'Bearer ' + gmPassword;
        else if (sessionToken) authHeaders.Authorization = 'Bearer ' + sessionToken;
        const [scenarioResponse, mapResponse] = await Promise.all([
          fetch('/api/scenario/cold-war', { headers: authHeaders, cache: 'no-store' }),
          fetch('/api/map/territories', { cache: 'no-store' }),
        ]);
        if (!scenarioResponse.ok) throw new Error('Could not load Cold War influence data.');
        const scenarioData = await scenarioResponse.json();
        const influence = scenarioData.influence as Record<string, InfluenceShares> | undefined;
        if (!influence) throw new Error('Cold War influence data is missing.');

        const map: TerritoryMap = {};
        for (const [region, shares] of Object.entries(influence)) {
          map[region] = territoryFromInfluence(shares);
        }

        // The world atlas has one Germany and one Vietnam polygon, while the
        // scenario tracks their divided regions separately. Show the combined
        // influence on those unsplittable atlas polygons.
        map.Germany = territoryFromInfluence(averageShares([
          influence['West Germany'] ?? {},
          influence['East Germany'] ?? {},
          influence['West Berlin'] ?? {},
          influence['East Berlin'] ?? {},
        ]));
        map.Vietnam = territoryFromInfluence(averageShares([
          influence['North Vietnam'] ?? {},
          influence['South Vietnam'] ?? {},
        ]));

        if (mapResponse.ok) {
          const direct = await mapResponse.json();
          Object.assign(map, direct.territories ?? {});
        }
        map.USA = map.USA ?? {
          empire: 'USA', leader: 'United States', color: COLD_WAR_1949_SCENARIO.colors.USA, status: 'active', since: 1949,
        };
        map.USSR = map.USSR ?? {
          empire: 'USSR', leader: 'Soviet Union', color: COLD_WAR_1949_SCENARIO.colors.USSR, status: 'active', since: 1949,
        };
        setTerritories(map);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the scenario map.');
    } finally {
      setLoading(false);
    }
  }, [scenario]);

  useEffect(() => { void load(); }, [load]);

  const title = scenario === 'wwii-1941' ? 'World War II Strategic Map' : 'Cold War Influence Map';
  const turnLabel = scenario === 'wwii-1941'
    ? (gameState.currentSeason ?? 'Spring') + ' ' + (gameState.currentYear ?? 1941)
    : String(gameState.currentYear ?? 1949);

  return (
    <main className="min-h-screen p-4 md:p-8 space-y-4" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--text2)' }}>Empires · Scenario Map</p>
          <h1 className="text-3xl font-black">{title}</h1>
          <p className="text-sm" style={{ color: 'var(--text2)' }}>{turnLabel} · Live game territories</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-ghost text-sm" onClick={() => void load()} disabled={loading}>Refresh map</button>
          <a href="/gm" className="text-sm underline">GM Dashboard</a>
        </div>
      </header>
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
      {loading ? (
        <div className="rounded-xl p-8 text-center" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>Loading scenario map…</div>
      ) : (
        <section className="rounded-xl p-3 md:p-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <WorldMap territories={territories} height={620} />
          <div className="flex flex-wrap gap-4 mt-3 text-xs" style={{ color: 'var(--text2)' }}>
            {scenario === 'cold-war-1949' ? (
              <>
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: COLD_WAR_1949_SCENARIO.colors.USA }} />USA influence</span>
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: COLD_WAR_1949_SCENARIO.colors.USSR }} />USSR influence</span>
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: '#6b7280' }} />Contested</span>
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: '#c5a24a' }} />Neutral</span>
              </>
            ) : (
              <>
                {WWII_1941_SCENARIO.factions.map(faction => (
                  <span key={faction} className="flex items-center gap-2">
                    <i className="inline-block w-3 h-3 rounded-sm" style={{ background: WWII_1941_SCENARIO.colors[faction] }} />{faction}
                  </span>
                ))}
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: WWII_1941_SCENARIO.neutralColor }} />Neutral</span>
                <span className="flex items-center gap-2"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: '#374151' }} />Ungoverned</span>
              </>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
