'use client';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

const LegacyMap = dynamic(() => import('./MapInner'), { ssr: false });
const MainGameMap = dynamic(() => import('./MainGameMap'), { ssr: false });

export default function MapPage() {
  const [scenario, setScenario] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/game/state', { cache: 'no-store' })
      .then(response => response.json())
      .then(state => setScenario(state.scenarioId ?? 'legacy'))
      .catch(() => setScenario('legacy'))
      .finally(() => setLoaded(true));
  }, []);

  if (!loaded) return <div className="min-h-screen flex items-center justify-center">Loading strategic map…</div>;
  return scenario === 'main' ? <MainGameMap /> : <LegacyMap />;
}
