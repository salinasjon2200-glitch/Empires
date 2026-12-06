'use client';
import { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { ACTION_MAX_LENGTH, ACTION_TOTAL_MAX_LENGTH, getActionSlotsForBloc, getPriorityPointsForBloc } from '@/lib/engine/actions';
import Link from 'next/link';

const WorldMap = dynamic(() => import('@/components/WorldMap'), { ssr: false });

interface Session { playerName: string; empireName: string; color: string; sessionToken: string; status: string; eliminatedYear?: number; isMergedLeader?: boolean; leaderWeight?: number; allLeaders?: { name: string; weight: number }[]; }
interface Player { name: string; empire: string; color: string; status: string; }
interface ColdWarLeaderCard { faction: 'USA' | 'USSR'; name: string; startYear: number; endYear: number; territory?: string; }

export default function SubmitPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [territories, setTerritories] = useState({});
  const [players, setPlayers] = useState<Player[]>([]);
  const [submittedNames, setSubmittedNames] = useState<Set<string>>(new Set());
  const [year, setYear] = useState(2032);
  const [scenarioId, setScenarioId] = useState('main');
  const [availableColdWarLeaders, setAvailableColdWarLeaders] = useState<ColdWarLeaderCard[]>([]);
  const [currentSeason, setCurrentSeason] = useState<string | null>(null);
  const turnIdRef = useRef<number | null>(null);
  type SlotDraft = { slotId: string; text: string; priority: number };
  const controlledTerritories = Object.entries(territories as Record<string, { empire?: string; status?: string }>)
    .filter(([, territory]) => territory.empire === session?.empireName && territory.status === 'active')
    .map(([name]) => name);
  const slotDefinitions = getActionSlotsForBloc(session?.empireName ?? '', controlledTerritories, scenarioId);
  const emptySlots = (definitions = slotDefinitions): SlotDraft[] =>
    definitions.map(slot => ({ slotId: slot.id, text: '', priority: 0 }));
  const [actionSlots, setActionSlots] = useState<SlotDraft[]>(emptySlots(getActionSlotsForBloc('')));
  useEffect(() => { setActionSlots(emptySlots(slotDefinitions)); }, [session?.empireName, scenarioId, slotDefinitions.length]);
  const [legacyActionText, setLegacyActionText] = useState('');
  const [justSubmitted, setJustSubmitted] = useState(false); // optimistic flag for this session only
  const yearRef = useRef(2032);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [warChest, setWarChest] = useState<{ balance: number; threshold: number; contributions: Array<{ name: string; amount: number; timestamp: number }>; lastTurnCost: number } | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [lastTurnAt, setLastTurnAt] = useState<number | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem('empires-player');
    if (stored) try { setSession(JSON.parse(stored)); } catch {}


    Promise.all([
      fetch('/api/map/territories').then(r => r.json()),
      fetch('/api/game/players').then(r => r.json()),
      fetch('/api/game/state').then(r => r.json()),
    ]).then(([map, playerData, state]) => {
      setTerritories(map.territories ?? {});
      setPlayers(playerData.players ?? []);
      const yr = state.currentYear ?? 2032;
      setYear(yr);
      setScenarioId(state.scenarioId ?? 'main');
      setCurrentSeason(state.currentSeason ?? null);
      turnIdRef.current = state.scenarioId === 'wwii-1941' ? yr * 10 + ['Spring', 'Summer', 'Fall', 'Winter'].indexOf(state.currentSeason ?? 'Spring') + 1 : yr;
      yearRef.current = yr;
      if (state.lastTurnCompletedAt) setLastTurnAt(state.lastTurnCompletedAt);

      // Load submission status from server (authoritative — do not use localStorage)
      fetch('/api/turns/status').then(r => r.ok ? r.json() : null).then(d => {
        if (d?.submitted) setSubmittedNames(new Set(d.submitted));
      }).catch(() => {});
    }).catch(() => {});
  }, []);

  // Keep the form's available slots synchronized with faction and neutral-nation control.
  useEffect(() => {
    setActionSlots(current => {
      const existing = new Map(current.map(slot => [slot.slotId, slot]));
      return slotDefinitions.map(definition =>
        existing.get(definition.id) ?? { slotId: definition.id, text: '', priority: 0 }
      );
    });
  }, [session?.empireName, territories, year, currentSeason]);

  // Load the current-year historical leader cards for this player's own Cold War faction.
  useEffect(() => {
    if (!session || scenarioId !== 'cold-war-1949') {
      setAvailableColdWarLeaders([]);
      return;
    }
    fetch('/api/scenario/cold-war', {
      headers: { Authorization: 'Bearer ' + session.sessionToken },
      cache: 'no-store',
    }).then(async response => {
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load available leaders.');
      setAvailableColdWarLeaders(Array.isArray(payload.availableLeaders) ? payload.availableLeaders : []);
    }).catch(() => setAvailableColdWarLeaders([]));
  }, [session?.sessionToken, session?.empireName, scenarioId, year]);

  // Load war chest
  useEffect(() => {
    fetch('/api/war-chest').then(r => r.json()).then(d => setWarChest(d.warChest)).catch(() => {});
  }, []);

  // Poll submission status + year every 15s — server is the only source of truth
  useEffect(() => {
    const poll = async () => {
      try {
        const d = await fetch('/api/turns/status').then(r => r.ok ? r.json() : null);
        if (!d) return;
        setSubmittedNames(new Set(d.submitted ?? []));
        const serverYear: number = d.year ?? yearRef.current;
        const serverSeason = d.season ?? null;
        const serverTurnId = typeof d.turnId === 'number' ? d.turnId : serverYear;
        const turnChanged = turnIdRef.current !== null && serverTurnId !== turnIdRef.current;
        if (serverYear !== yearRef.current || turnChanged) {
          // Year has advanced — new turn is open
          yearRef.current = serverYear;
          turnIdRef.current = serverTurnId;
          setYear(serverYear);
          setCurrentSeason(serverSeason);
          setJustSubmitted(false);
          setActionSlots(emptySlots());
          setLegacyActionText('');
          // Refresh map and players for the new year
          const [mapR, playersR] = await Promise.all([
            fetch('/api/map/territories').then(r => r.json()),
            fetch('/api/game/players').then(r => r.json()),
          ]);
          setTerritories(mapR.territories ?? {});
          setPlayers(playersR.players ?? []);
          // Refresh war chest
          fetch('/api/war-chest').then(r => r.json()).then(wc => setWarChest(wc.warChest)).catch(() => {});
        }
      } catch {}
    };
    const id = setInterval(poll, 15000);
    return () => clearInterval(id);
  }, []);

  // Countdown interval
  useEffect(() => {
    if (!lastTurnAt) return;
    const interval = setInterval(() => {
      const next3PM = new Date(lastTurnAt); next3PM.setDate(next3PM.getDate() + 1); next3PM.setHours(15, 0, 0, 0);
      const remaining = next3PM.getTime() - Date.now();
      setCountdown(Math.max(0, remaining));
    }, 1000);
    return () => clearInterval(interval);
  }, [lastTurnAt]);

  const priorityBudget = getPriorityPointsForBloc(session?.empireName ?? '');
  const priorityTotal = actionSlots.reduce((sum, slot) => sum + slot.priority, 0);
  const activeActionCount = actionSlots.filter(slot => slot.priority > 0).length;
  const totalActionCharacters = actionSlots.reduce((sum, slot) => sum + slot.text.length, 0);

  function updateSlot(slotId: string, changes: Partial<SlotDraft>) {
    const next = actionSlots.map(slot => slot.slotId === slotId ? { ...slot, ...changes } : slot);
    const nextCharacterCount = next.reduce((sum, slot) => sum + slot.text.length, 0);
    if (nextCharacterCount > ACTION_TOTAL_MAX_LENGTH) {
      setError(`All action slots share a ${ACTION_TOTAL_MAX_LENGTH}-character limit. Remove ${nextCharacterCount - ACTION_TOTAL_MAX_LENGTH} characters before adding more.`);
      return;
    }
    setError('');
    setActionSlots(next);
  }

  async function submitAction() {
    if (!session) return;
    if (session.isMergedLeader && !legacyActionText.trim()) return;
    setLoading(true); setError('');
    const r = await fetch('/api/turns/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.sessionToken },
      body: JSON.stringify(session.isMergedLeader ? { action: legacyActionText } : { slots: actionSlots }),
    });
    const d = await r.json();
    if (r.ok) {
      setSubmittedNames(prev => { const s = new Set(Array.from(prev)); s.add(session.playerName); return s; });
      setJustSubmitted(true);
      setEditing(false);
    } else {
      setError(d.error ?? 'Submission failed');
    }
    setLoading(false);
  }

  async function startEditing() {
    if (!session) return;
    setEditing(true);
    try {
      const r = await fetch('/api/turns/actions', {
        headers: { 'Authorization': 'Bearer ' + session.sessionToken },
      });
      if (r.ok) {
        const d = await r.json();
        if (session.isMergedLeader) {
          setLegacyActionText(d.action ?? '');
        } else if (Array.isArray(d.structuredAction?.slots)) {
          const saved = d.structuredAction.slots as SlotDraft[];
          setActionSlots(slotDefinitions.map(def => saved.find(s => s.slotId === def.id) ?? { slotId: def.id, text: '', priority: 0 }));
        } else {
          setActionSlots(emptySlots());
          if (d.action) setError('Your previous submission used the old format. It remains preserved in the game record; this form starts a new structured submission.');
        }
      }
    } catch {}
  }
  // For merged leaders, submission is tracked under the empire name
  const submissionKey = session?.isMergedLeader ? session.empireName : session?.playerName ?? '';
  const submitted = justSubmitted || (!!session && submittedNames.has(submissionKey));

  // Eliminated screen
  if (session?.status === 'eliminated') {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <div className="max-w-lg text-center space-y-6">
          <div className="text-6xl">💀</div>
          <h1 className="display-font text-4xl font-black danger">YOUR EMPIRE HAS FALLEN</h1>
          <p className="text-lg" style={{ color: 'var(--text2)' }}>
            {session.empireName} was eliminated in {session.eliminatedYear ?? 'an unknown year'}.
          </p>
          <p style={{ color: 'var(--text2)' }}>Your legacy lives in infamy. Or obscurity. Probably obscurity.</p>
          <div className="flex gap-4 justify-center">
            <Link href="/results" className="btn-primary">View World Summary</Link>
          </div>
        </div>
      </div>
    );
  }

  const activePlayers = players.filter(p => p.status === 'active');
  const submittedCount = submittedNames.size;

  return (
    <div className="min-h-screen p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-6">

        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="display-font text-2xl font-black" style={{ color: 'var(--accent)' }}>
              DECLARE ACTIONS — {scenarioId === 'wwii-1941' ? `${currentSeason ?? 'Spring'} ${year}` : `YEAR ${year}`}
            </h1>
            {session && (
              <p className="text-sm mt-1" style={{ color: 'var(--text2)' }}>
                Authenticated as <span style={{ color: session.color }} className="font-semibold">{session.empireName}</span> ({session.playerName})
              </p>
            )}
          </div>
          <div className="flex gap-3">
            <Link href="/results" className="btn-ghost text-sm">Results →</Link>
            {scenarioId === 'cold-war-1949' && <Link href="/cold-war" className="btn-ghost text-sm">Cold War Status</Link>}
            <Link href="/warchest" className="btn-ghost text-sm">💰 War Chest</Link>
            <Link href="/gm" className="btn-ghost text-sm">GM</Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* LEFT: Action submission */}
          <div className="lg:col-span-2 space-y-6">

            {/* World News Report link */}
            <Link href="/news" className="card flex items-center justify-between gap-4 hover:border-accent transition-colors" style={{ textDecoration: 'none' }}>
              <div>
                <p className="label mb-1">🌍 World News Report — {scenarioId === 'wwii-1941' ? (year === 1941 && currentSeason === 'Spring' ? 'Pre-game' : 'Previous season') : `Year ${year - 1}`}</p>
                <p className="text-xs" style={{ color: 'var(--text2)' }}>
                  Read the full public summary of last turn — what every empire knows heading into {scenarioId === 'wwii-1941' ? `${currentSeason ?? 'Spring'} ${year}` : year}.
                </p>
              </div>
              <span className="text-lg flex-shrink-0" style={{ color: 'var(--accent)' }}>→</span>
            </Link>

            {/* Scenario map */}
            {scenarioId === 'cold-war-1949' ? (
              <section className="card space-y-3">
                <h2 className="text-lg font-bold">Cold War Strategic Map</h2>
                <iframe title="Cold War strategic map" src="/cold-war" className="w-full rounded-lg border" style={{ height: 'min(1000px, 80vh)', background: '#0b1220' }} />
              </section>
            ) : (
              <div className="card">
                <p className="label mb-3">Current Territory Map</p>
                <WorldMap territories={territories} mode="territories" height={280} />
              </div>
            )}

            {/* Action form */}
            {!session ? (
              <div className="card text-center py-8">
                <p style={{ color: 'var(--text2)' }}>You must authenticate to submit actions.</p>
                <Link href="/login" className="btn-primary inline-block mt-4">Empire Login</Link>
              </div>
            ) : submitted && !editing ? (
              <div className="card text-center py-8 space-y-4">
                <div className="text-4xl">✅</div>
                <p className="text-lg font-semibold success">Actions Declared</p>
                {session?.isMergedLeader && (
                  <p className="text-sm" style={{ color: 'var(--text2)' }}>
                    Your orders as <strong>{session.playerName}</strong> (weight: {session.leaderWeight}/100) have been logged.
                  </p>
                )}
                <p style={{ color: 'var(--text2)' }}>Your orders for {scenarioId === 'wwii-1941' ? `${currentSeason ?? 'Spring'} ${year}` : `Year ${year}`} have been logged. Await the GM's processing.</p>
                <button className="btn-ghost text-sm" onClick={startEditing}>
                  ✏️ Edit Actions
                </button>
              </div>
            ) : (
              <div className="card space-y-4">
                {session?.isMergedLeader && (
                  <div className="rounded px-3 py-2 text-sm space-y-1" style={{ background: 'var(--surface2)', border: '1px solid var(--accent)' }}>
                    <p><span style={{ color: 'var(--accent)' }}>⚔️ Merged Empire:</span> <strong>{session.empireName}</strong></p>
                    <p style={{ color: 'var(--text2)' }}>
                      You are <strong>{session.playerName}</strong> — Action Weight: <strong>{session.leaderWeight}/100</strong>
                    </p>
                    {session.allLeaders && session.allLeaders.length > 1 && (
                      <p className="text-xs" style={{ color: 'var(--text2)' }}>
                        Co-leaders: {session.allLeaders.filter(l => l.name !== session.playerName).map(l => `${l.name} (${l.weight}/100)`).join(', ')}
                      </p>
                    )}
                    <p className="text-xs" style={{ color: 'var(--text2)' }}>
                      Where your actions contradict your co-leaders, the higher-weighted leader wins.
                    </p>
                  </div>
                )}
                <p className="label">{editing ? `Edit Your Actions for ${scenarioId === 'wwii-1941' ? `${currentSeason ?? 'Spring'} ${year}` : `Year ${year}`}` : `Declare Your Actions for ${scenarioId === 'wwii-1941' ? `${currentSeason ?? 'Spring'} ${year}` : `Year ${year}`}`}</p>
                <p className="text-sm" style={{ color: 'var(--text2)' }}>
                  Submit every available action slot. Category-specific bonus slots appear when your bloc qualifies through faction abilities or control of neutral nations. Your bloc has {priorityBudget} Priority Points this turn. Higher priorities are evaluated first; equal priorities are ordered contextually by the AI.
                </p>
                {!session.isMergedLeader && (
                  <>
                    <div className="flex items-center justify-between rounded px-3 py-2" style={{ background: 'var(--surface2)' }}>
                      <span className="text-sm font-semibold">Priority Points assigned</span>
                      <span className="font-bold" style={{ color: priorityTotal > priorityBudget ? 'var(--danger)' : 'var(--accent)' }}>{priorityTotal}/{priorityBudget}</span>
                    </div>
                    {scenarioId === 'cold-war-1949' && availableColdWarLeaders.length > 0 && (
                      <div className="rounded p-3 space-y-2" style={{ border: '1px solid var(--border)', background: 'var(--surface2)' }}>
                        <div>
                          <p className="font-semibold text-sm">Available {session.empireName} leader cards</p>
                          <p className="text-xs" style={{ color: 'var(--text2)' }}>Drag a card onto the Diplomatic action to add a guaranteed historical appointment to that order.</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {availableColdWarLeaders.filter(leader => !actionSlots.some(item => item.text.toLowerCase().includes('play ' + leader.name.toLowerCase()))).map(leader => (
                            <div key={leader.name} draggable onDragStart={event => event.dataTransfer.setData('text/plain', leader.name)} className="rounded p-2 cursor-grab active:cursor-grabbing" style={{ border: '1px solid var(--accent)', background: 'var(--surface)' }}>
                              <p className="text-sm font-semibold">{leader.name}</p>
                              <p className="text-xs" style={{ color: 'var(--text2)' }}>{leader.territory || 'No assigned territory'} · {leader.startYear}–{leader.endYear}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="space-y-3">
                      {slotDefinitions.map(slot => {
                        // Scenario changes can render new slot IDs one frame before the syncing effect runs.
                        // Use an empty draft for newly introduced slots so WWII players never crash on undefined.
                        const draft = actionSlots.find(item => item.slotId === slot.id) ?? { slotId: slot.id, text: '', priority: 0 };
                        return (
                          <div key={slot.id} className="rounded p-3 space-y-2" style={{ border: '1px solid var(--border)', background: 'var(--surface2)' }}>
                            <div className="flex items-center justify-between gap-3">
                              <label className="font-semibold text-sm">{slot.label} <span className="text-xs font-normal" style={{ color: 'var(--text2)' }}>({slot.category})</span></label>
                              <select className="input" style={{ width: 110 }} value={draft.priority} onChange={e => { const priority = Number(e.target.value); updateSlot(slot.id, { priority, ...(priority === 0 ? { text: '' } : {}) }); }}>
                                <option value={0}>Skip (0)</option>
                                {Array.from({ length: Math.max(0, priorityBudget - 9) }, (_, i) => i + 10).map(value => <option key={value} value={value}>{value} PP</option>)}
                              </select>
                            </div>
                            <div onDragOver={event => { if (scenarioId === 'cold-war-1949' && slot.category === 'diplomatic') event.preventDefault(); }} onDrop={event => {
                              if (scenarioId !== 'cold-war-1949' || slot.category !== 'diplomatic') return;
                              event.preventDefault();
                              const leaderName = event.dataTransfer.getData('text/plain');
                              if (!availableColdWarLeaders.some(leader => leader.name === leaderName)) return;
                              if (actionSlots.some(item => item.text.toLowerCase().includes('play ' + leaderName.toLowerCase()))) {
                                setError('That leader card is already assigned to another diplomatic order.');
                                return;
                              }
                              const nextText = [draft.text.trim(), `Play ${leaderName}`].filter(Boolean).join('; ');
                              if (nextText.length > ACTION_MAX_LENGTH || totalActionCharacters - draft.text.length + nextText.length > ACTION_TOTAL_MAX_LENGTH) { setError(`There is not enough room for that leader card within the ${ACTION_TOTAL_MAX_LENGTH}-character total action limit. Shorten another order first.`); return; }
                              const requiredPriority = draft.priority === 0 ? 10 : draft.priority;
                              const availablePriority = priorityBudget - (priorityTotal - draft.priority);
                              if (draft.priority === 0 && availablePriority < requiredPriority) {
                                setError(`You need at least ${requiredPriority} unassigned Priority Points to add a leader appointment. Free up Priority Points or assign this card to an active diplomatic order.`);
                                return;
                              }
                              setError('');
                              updateSlot(slot.id, { text: nextText, priority: requiredPriority });
                            }}>
                              <textarea className="input" style={{ minHeight: 72, outline: scenarioId === 'cold-war-1949' && slot.category === 'diplomatic' ? '1px dashed var(--accent)' : undefined }} placeholder={scenarioId === 'cold-war-1949' && slot.category === 'diplomatic' ? 'Drop an available leader card here, then add any other diplomatic instructions…' : draft.priority === 0 ? 'Set priority above 0 to use this slot…' : 'Describe this action… (1000 characters total across all orders)'} value={draft.text} maxLength={ACTION_MAX_LENGTH} disabled={draft.priority === 0} onChange={e => updateSlot(slot.id, { text: e.target.value })} />
                            </div>
                            <p className="text-xs text-right" style={{ color: draft.text.length >= ACTION_MAX_LENGTH ? 'var(--danger)' : 'var(--text2)' }}>{draft.text.length}/{ACTION_MAX_LENGTH} characters</p>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-xs" style={{ color: 'var(--text2)' }}>{activeActionCount} active orders. {totalActionCharacters}/{ACTION_TOTAL_MAX_LENGTH} characters used across all orders. Unused slots cost no Priority Points.</p>
                  </>
                )}
                {session.isMergedLeader && <>
                  <p className="text-sm" style={{ color: 'var(--text2)' }}>Merged-leader submissions continue using the existing shared-leadership system.</p>
                  <textarea className="input" style={{ minHeight: 160 }} placeholder="Describe your leader's orders… (1000 character maximum)" value={legacyActionText} maxLength={1000} onChange={e => setLegacyActionText(e.target.value)} />
                  <p className="text-xs text-right" style={{ color: 'var(--text2)' }}>{legacyActionText.length}/1000 characters</p>
                </>}

                {error && <p className="danger text-sm">{error}</p>}
                <div className="flex gap-3">
                  {editing && (
                    <button className="btn-ghost flex-1" onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  )}
                  <button className="btn-primary flex-1" onClick={submitAction} disabled={loading || (session.isMergedLeader ? !legacyActionText.trim() : activeActionCount === 0 || priorityTotal > priorityBudget || actionSlots.some(slot => slot.priority > 0 && !slot.text.trim()))}>
                    {loading ? 'Saving...' : editing ? 'Save Changes' : 'Declare Actions'}
                  </button>
                </div>
                {editing && (
                  <p className="text-xs" style={{ color: 'var(--accent)' }}>⚠️ Saving will overwrite your previous submission.</p>
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Submission tracker + players + war chest */}
          <div className="space-y-4">
            <div className="card">
              <p className="label mb-3">Submission Status</p>
              <p className="text-sm mb-3" style={{ color: 'var(--text2)' }}>
                {submittedCount}/{activePlayers.length} submitted
              </p>
              <div className="space-y-2">
                {players.map(p => (
                  <div key={p.name} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: p.color }} />
                    <span className="text-sm flex-1">{p.empire}</span>
                    {p.status === 'eliminated' ? (
                      <span className="badge badge-danger" style={{ fontSize: '0.6rem' }}>ELIMINATED</span>
                    ) : submittedNames.has(p.name) ? (
                      <span className="badge badge-success" style={{ fontSize: '0.6rem' }}>SUBMITTED</span>
                    ) : (
                      <span className="badge badge-neutral" style={{ fontSize: '0.6rem' }}>PENDING</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="label mb-3">Empire Roster</p>
              <div className="space-y-2">
                {players.filter(p => p.status === 'active').map(p => (
                  <div key={p.name} className="flex items-center gap-2 text-xs">
                    <div className="w-2 h-2 rounded-full" style={{ background: p.color }} />
                    <span style={{ color: 'var(--text)' }}>{p.empire}</span>
                    <span style={{ color: 'var(--text2)' }}>({p.name})</span>
                  </div>
                ))}
              </div>
            </div>

            {/* War Chest */}
            {warChest && (
              <div className="card space-y-3">
                <div className="flex items-center justify-between">
                  <p className="label">💰 Community War Chest</p>
                  <Link href="/warchest" className="text-xs" style={{ color: 'var(--accent)' }}>Full history →</Link>
                </div>
                <div className="flex justify-between items-end">
                  <span className="text-lg font-bold display-font" style={{ color: warChest.balance >= warChest.threshold ? 'var(--success)' : 'var(--accent)' }}>
                    ${warChest.balance.toFixed(2)}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text2)' }}>/ ${warChest.threshold.toFixed(2)}</span>
                </div>
                <div className="rounded-full overflow-hidden" style={{ height: 6, background: 'var(--border)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, (warChest.balance / Math.max(0.01, warChest.threshold)) * 100)}%`,
                      background: warChest.balance >= warChest.threshold ? 'var(--success)' : 'var(--accent)',
                    }}
                  />
                </div>
                <p className="text-xs" style={{ color: 'var(--text2)' }}>
                  {warChest.balance >= warChest.threshold
                    ? '✅ Threshold met — GM can process turn'
                    : `$${(warChest.threshold - warChest.balance).toFixed(2)} more needed to run next turn`}
                </p>
                {countdown > 0 && (
                  <p className="text-xs" style={{ color: 'var(--text2)' }}>
                    Next turn in: {Math.floor(countdown / 3600000)}h {Math.floor((countdown % 3600000) / 60000)}m
                  </p>
                )}
                <a
                  href="https://www.patreon.com/c/empires438/posts"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary w-full text-sm text-center block"
                  style={{ textDecoration: 'none' }}
                >
                  🎖️ Support on Patreon
                </a>
                <p className="text-xs" style={{ color: 'var(--text2)' }}>
                  ⚠️ Contributions won't appear immediately — contact the GM separately with your Patreon account name to verify. Funds added within 24 hours.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

    </div>
  );
}
