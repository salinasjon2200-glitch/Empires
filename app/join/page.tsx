'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import GameSelector from '@/components/GameSelector';

function getSelectedGameId(): string | null {
  const queryGame = new URLSearchParams(window.location.search).get('game');
  if (queryGame) return queryGame;
  const cookie = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith('empires-game='));
  return cookie ? decodeURIComponent(cookie.slice('empires-game='.length)) : null;
}

type PublicGame = { id: string; name: string; scenarioId?: 'main' | 'cold-war-1949' | 'wwii-1941'; playersJoined: number; availableFactions?: string[] };
export default function JoinPage() {
  const [name,setName]=useState(''), [password,setPassword]=useState(''), [email,setEmail]=useState(''), [joinCode,setJoinCode]=useState('');
  const [faction,setFaction]=useState<'USA'|'USSR'>('USA');
  const [game,setGame]=useState<PublicGame|null>(null), [loadingGame,setLoadingGame]=useState(true), [loading,setLoading]=useState(false), [error,setError]=useState('');
  const [joined,setJoined]=useState<{empire:string;color:string;gameFull:boolean}|null>(null);
  const gameId=typeof window!=='undefined'?getSelectedGameId():null;
  useEffect(()=>{fetch('/api/games/public').then(r=>r.ok?r.json():null).then(d=>setGame((d?.games??[]).find((g:PublicGame)=>g.id===gameId)??null)).catch(()=>setGame(null)).finally(()=>setLoadingGame(false));},[gameId]);

  async function register(){
    if(!name.trim()||!password.trim()||!joinCode.trim()){setError('Please fill in your name, password, and join code.');return;}
    if(!gameId||!game){setError('Choose a game before joining.');return;}
    setLoading(true);setError('');
    document.cookie = `empires-game=${encodeURIComponent(gameId)}; path=/; max-age=31536000; samesite=lax`;
    try{
      const r=await fetch(`/api/game/join?game=${encodeURIComponent(gameId)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'register',name,password,email,joinCode,...(game.scenarioId==='cold-war-1949'&&game.playersJoined===0?{empire:faction}:{})})});
      const d=await r.json();
      if(!r.ok){setError(d.error??'Registration failed.');setLoading(false);return;}
      localStorage.setItem('empires-session', d.sessionToken);
      localStorage.setItem('empires-player',JSON.stringify({playerName:d.name,empireName:d.empire,color:d.color,sessionToken:d.sessionToken,status:'active',gameId}));
      setJoined({empire:d.empire,color:d.color,gameFull:d.gameFull});
    }catch{setError('Could not reach the server. Please try again.');}
    setLoading(false);
  }

  if(joined)return <div className="min-h-screen flex items-center justify-center p-8"><div className="max-w-md w-full text-center space-y-6"><div className="text-5xl">🏛️</div><h1 className="display-font text-3xl font-black" style={{color:'var(--accent)'}}>YOU HAVE JOINED</h1><p style={{color:'var(--text2)'}}>Your assigned faction is <strong style={{color:joined.color}}>{joined.empire}</strong>.</p>{joined.gameFull&&<p className="text-sm" style={{color:'var(--text2)'}}>All player slots are filled. The join code has expired.</p>}<div className="flex gap-3 justify-center"><Link href="/submit" className="btn-primary">Declare Actions →</Link><Link href="/results" className="btn-ghost">View World</Link></div></div></div>;

  const coldWar=game?.scenarioId==='cold-war-1949', wwii=game?.scenarioId==='wwii-1941', secondPlayer=!!coldWar&&(game?.playersJoined??0)>=1, limit=coldWar?2:wwii?6:5, full=!!game&&game.playersJoined>=limit;
  return <div className="min-h-screen flex items-center justify-center p-8"><div className="max-w-md w-full space-y-6"><div><h1 className="display-font text-3xl font-black" style={{color:'var(--accent)'}}>JOIN EMPIRES</h1><p className="text-sm mt-1" style={{color:'var(--text2)'}}>Enter your name and join code. Your faction is assigned when you join.</p></div>
    <GameSelector destination="/join"/>
    {loadingGame?<p className="text-sm" style={{color:'var(--text2)'}}>Loading game details…</p>:game?<div className="card space-y-2"><p className="label">{game.name}</p><p className="text-sm" style={{color:'var(--text2)'}}>{coldWar?'Cold War: two players total.':wwii?'WWII: six players total, assigned in order: USA, UK, USSR, Germany, Japan, Italy.':'Main game: five players total, one per bloc.'} {game.playersJoined} / {limit} players joined.</p>
      {coldWar&&!secondPlayer&&<label className="block space-y-1"><span className="label">Choose your faction</span><select className="input" value={faction} onChange={e=>setFaction(e.target.value as 'USA'|'USSR')}><option value="USA">United States (USA)</option><option value="USSR">Soviet Union (USSR)</option></select></label>}
      {secondPlayer&&<p className="text-sm" style={{color:'var(--accent)'}}>You will automatically receive {game.availableFactions?.[0] ?? 'the remaining faction'}.</p>}
      {full&&<p className="text-sm font-semibold" style={{color:'var(--danger)'}}>This game is full and cannot accept more players.</p>}</div>:<p className="text-sm" style={{color:'var(--text2)'}}>Choose an active game above to see its join details.</p>}
    <div className="card space-y-3"><input className="input" placeholder="Your name *" value={name} onChange={e=>setName(e.target.value)}/><input className="input" type="password" placeholder="Set your empire password *" value={password} onChange={e=>setPassword(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false}/><input className="input" type="email" placeholder="Your email (optional)" value={email} onChange={e=>setEmail(e.target.value)}/><input className="input" placeholder="Join code *" value={joinCode} onChange={e=>setJoinCode(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} onKeyDown={e=>e.key==='Enter'&&register()}/>{error&&<p className="danger text-sm">{error}</p>}<button className="btn-primary w-full" onClick={register} disabled={loading||loadingGame||!game||full}>{loading?'Joining…':full?'Game Full':'Join Game'}</button><p className="text-xs text-center" style={{color:'var(--text2)'}}>Already have an account? <Link href="/login" style={{color:'var(--accent)'}}>Login →</Link></p></div>
  </div></div>;
}
