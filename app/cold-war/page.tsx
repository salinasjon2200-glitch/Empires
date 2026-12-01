'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

type ColdWarPayload = {
  scenario: {
    name: string;
    asymmetricBalanceWarning: string;
    victoryPointsToWin: number;
    territoryPoints: Record<string, number>;
  };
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
  influence: Record<string, { USA: number; USSR: number }>;
};

export default function ColdWarPage() {
  const [data, setData] = useState<ColdWarPayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let token = '';
    try {
      const session = JSON.parse(localStorage.getItem('empires-player') || 'null');
      token = session?.sessionToken || '';
    } catch {}
    if (!token) {
      setError('Log in as a Cold War player to view this scenario.');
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
            <p className="text-xs opacity-70">Territory points are awarded through the scenario control system.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b border-gray-600"><th className="py-2 pr-3">Territory</th><th className="py-2 px-3 text-blue-400">USA</th><th className="py-2 px-3 text-red-400">USSR</th><th className="py-2 px-3">Current control</th><th className="py-2 pl-3">Points</th></tr></thead>
              <tbody>
                {territories.map(([name, scores]) => (
                  <tr key={name} className="border-b border-gray-700/50">
                    <td className="py-2 pr-3 font-medium">{name}</td>
                    <td className="py-2 px-3 tabular-nums">{scores.USA}</td>
                    <td className="py-2 px-3 tabular-nums">{scores.USSR}</td>
                    <td className="py-2 px-3">{state?.territoryControl?.[name] ?? 'Contested / unassigned'}</td>
                    <td className="py-2 pl-3 tabular-nums">{data.scenario.territoryPoints[name] ?? data.scenario.territoryPoints.default}</td>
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
