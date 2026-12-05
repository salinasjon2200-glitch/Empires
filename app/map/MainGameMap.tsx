'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { MAIN_NEUTRAL_STARTING_INFLUENCE, MainBlocName } from '@/lib/game-data/main-game-influence';

const WorldMap = dynamic(() => import('@/components/WorldMap'), { ssr: false });

type Territory = { empire: string; leader: string; color: string; status: 'active' | 'contested' | 'ungoverned' | 'eliminated'; since?: number };
type InfluenceMap = Record<string, Record<MainBlocName, number>>;
const BLOCS: MainBlocName[] = ['Pax Americana', 'Sino-Russian Axis', 'European Union', 'Meridian Axis', 'Monsoon Pact'];
const COLORS: Record<MainBlocName, string> = {
  'Pax Americana': '#2563eb',
  'Sino-Russian Axis': '#dc2626',
  'European Union': '#eab308',
  'Meridian Axis': '#16a34a',
  'Monsoon Pact': '#9333ea',
};

export default function MainGameMap() {
  const [territories, setTerritories] = useState<Record<string, Territory>>({});
  const [influence, setInfluence] = useState<InfluenceMap>(MAIN_NEUTRAL_STARTING_INFLUENCE);
  const [isGM, setIsGM] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('Australia');

  useEffect(() => {
    const headers: Record<string, string> = {};
    const gmPassword = localStorage.getItem('empires-gm');
    if (gmPassword) {
      headers.Authorization = 'Bearer ' + gmPassword;
      setIsGM(true);
    }
    Promise.all([
      fetch('/api/map/territories', { cache: 'no-store' }).then(r => r.json()),
      fetch('/api/map/influence', { cache: 'no-store' }).then(r => r.json()),
    ]).then(([map, data]) => {
      setTerritories(map.territories ?? {});
      if (data.influence) setInfluence(data.influence);
    }).catch(() => setMessage('Could not load the strategic map.'));
  }, []);

  const dominance = useMemo(() => Object.fromEntries(Object.entries(influence).map(([nation, shares]) => {
    const ranked = BLOCS.map(bloc => [bloc, shares[bloc] ?? 0] as const).sort((a, b) => b[1] - a[1]);
    return [nation, ranked[0][1] > 100 / 3 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null];
  })), [influence]);

  async function saveInfluence() {
    if (!isGM) return;
    setSaving(true);
    setMessage('');
    const response = await fetch('/api/map/influence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('empires-gm') ?? '') },
      body: JSON.stringify({ influence }),
    });
    const data = await response.json();
    setMessage(response.ok ? 'Influence updated.' : (data.error ?? 'Could not save influence.'));
    if (response.ok && data.influence) {
      setInfluence(data.influence);
      const mapResponse = await fetch('/api/map/territories', { cache: 'no-store' });
      if (mapResponse.ok) {
        const mapData = await mapResponse.json();
        setTerritories(mapData.territories ?? {});
      }
    }
    setSaving(false);
  }

  const neutralTerritories = Object.fromEntries(
    Object.keys(MAIN_NEUTRAL_STARTING_INFLUENCE).map(nation => [nation, {
      empire: 'Neutral Nation',
      leader: 'Influence competition',
      color: '#c5a24a',
      status: 'neutral' as const,
    }]),
  );
  // Fallback neutral styling must not overwrite real ownership from the map.
  const displayTerritories = {
    ...neutralTerritories,
    ...territories,
    'United Kingdom': territories['Great Britain'] ?? territories['United Kingdom'] ?? neutralTerritories['United Kingdom'],
  };
  const current = influence[selected] ?? MAIN_NEUTRAL_STARTING_INFLUENCE[selected];
  const total = BLOCS.reduce((sum, bloc) => sum + (current?.[bloc] ?? 0), 0);

  return (
    <main className="min-h-screen p-4 md:p-8 space-y-5" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--text2)' }}>Empires · Main Scenario</p>
          <h1 className="text-3xl font-black">Global Strategic Map</h1>
          <p className="text-sm" style={{ color: 'var(--text2)' }}>Starting year: 2029 · Neutral influence and faction territory control</p>
        </div>
        <a href="/gm" className="text-sm underline">GM Dashboard</a>
      </header>
      <section className="rounded-xl p-3 md:p-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <WorldMap territories={displayTerritories} height={520} />
        <div className="flex flex-wrap gap-3 mt-3">
          {BLOCS.map(bloc => <span key={bloc} className="flex items-center gap-2 text-xs"><i className="inline-block w-3 h-3 rounded-sm" style={{ background: COLORS[bloc] }} />{bloc}</span>)}
        </div>
      </section>
      <section className="grid md:grid-cols-2 gap-4">
        <div className="rounded-xl p-4 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <h2 className="text-xl font-bold">Neutral Nations</h2>
          <p className="text-sm" style={{ color: 'var(--text2)' }}>A bloc becomes dominant only when its influence is strictly greater than 33⅓% and exceeds every rival. Dominance transfers automatically when the leading bloc changes.</p>
          <div className="space-y-2">
            {Object.keys(MAIN_NEUTRAL_STARTING_INFLUENCE).map(nation => (
              <button key={nation} onClick={() => setSelected(nation)} className="w-full flex items-center justify-between rounded-lg p-3 text-left" style={{ background: selected === nation ? 'var(--surface2)' : 'transparent', border: '1px solid var(--border)' }}>
                <span className="font-medium">{nation}</span>
                <span className="text-xs" style={{ color: 'var(--text2)' }}>{dominance[nation] ?? 'No dominant bloc'}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl p-4 space-y-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div>
            <h2 className="text-xl font-bold">{selected} — Influence</h2>
            <p className="text-sm" style={{ color: 'var(--text2)' }}>Dominant: {dominance[selected] ?? 'None'} · Total: {total.toFixed(1)}%</p>
          </div>
          {BLOCS.map(bloc => (
            <div key={bloc} className="space-y-1">
              <div className="flex justify-between text-sm"><span>{bloc}</span><strong>{(current?.[bloc] ?? 0).toFixed(1)}%</strong></div>
              <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface2)' }}><div className="h-full rounded-full" style={{ width: (current?.[bloc] ?? 0) + '%', background: COLORS[bloc] }} /></div>
              {isGM && <input aria-label={bloc + ' influence'} className="w-full" type="range" min="0" max="100" step="1" value={current?.[bloc] ?? 0} onChange={event => {
                const next = Number(event.target.value);
                const others = BLOCS.filter(item => item !== bloc);
                const weights = others.map(item => Math.max(0, current?.[item] ?? 0));
                const weightTotal = weights.reduce((sum, value) => sum + value, 0);
                const remainder = 100 - next;
                const exactShares = weights.map(weight =>
                  weightTotal > 0 ? (weight / weightTotal) * remainder : remainder / others.length,
                );
                const allocations = exactShares.map(value => Math.floor(value));
                const unassigned = remainder - allocations.reduce((sum, value) => sum + value, 0);
                const fractionalOrder = exactShares
                  .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
                  .sort((a, b) => b.fraction - a.fraction);
                for (let index = 0; index < unassigned; index++) {
                  allocations[fractionalOrder[index % fractionalOrder.length].index]++;
                }
                const updated = { ...current, [bloc]: next } as Record<MainBlocName, number>;
                others.forEach((item, index) => { updated[item] = allocations[index]; });
                setInfluence(previous => ({ ...previous, [selected]: updated }));
              }} />}
            </div>
          ))}
          {isGM && <button disabled={saving || Math.abs(total - 100) > 0.01} onClick={saveInfluence} className="rounded-lg px-4 py-2 font-semibold disabled:opacity-50" style={{ background: 'var(--accent)', color: 'white' }}>{saving ? 'Saving…' : 'Save influence'}</button>}
          {message && <p className="text-sm" role="status">{message}</p>}
        </div>
      </section>
    </main>
  );
}
