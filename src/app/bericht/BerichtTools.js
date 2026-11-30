'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

/* Admin: Bericht erstellen oder neu schreiben lassen (z. B. nach Korrekturen). Ruft /api/bericht (läuft bis 300 s);
   eine Server-Aktion dieser Seite würde nach 60 s abgebrochen, und das Schreiben dauert oft länger. */
export function BerichtTools({ roundId, hasText }) { const router = useRouter(); const [msg, setMsg] = useState(null); const [pending, setPending] = useState(false); const [arm, setArm] = useState(null);
  const run = async force => { if (pending) return; setPending(true); setMsg(null);
    try { const res = await fetch(`/api/bericht?round_id=${roundId}${force ? '&force=1' : ''}`, { method: 'POST' }); let j = null; try { j = await res.json(); } catch { /* keine JSON-Antwort: Zeitlimit oder Serverfehler */ }
      if (j && j.ok) setMsg({ ok: true, msg: (j.log || []).join(' · ') });
      else setMsg({ ok: false, msg: (j && j.error) || (res.status === 504 ? 'Zeitlimit des Servers erreicht – bitte nochmals anstossen' : res.status === 403 ? 'Nicht angemeldet – Seite neu laden' : `Fehler ${res.status} – bitte nochmals anstossen`) }); }
    catch { setMsg({ ok: false, msg: 'Keine Verbindung zum Server – bitte nochmals versuchen' }); }
    setPending(false); setArm(null); router.refresh(); };
  return <div className="row mini" style={{ marginTop: 8, gap: 6 }}>
    {!hasText && <button className="sm komm" disabled={pending} onClick={() => run(false)}>{pending ? 'schreibt …' : 'Bericht erstellen'}</button>}
    {hasText && (arm === 'neu' ? <button className="sm danger" disabled={pending} onClick={() => run(true)}>{pending ? 'schreibt …' : 'Wirklich neu schreiben?'}</button> : <button className="sm sec" disabled={pending} onClick={() => setArm('neu')}>Neu schreiben…</button>)}
    {pending && <span>Das Schreiben dauert ein bis drei Minuten. Die Seite kann offen bleiben.</span>}
    {msg && <span className={msg.ok ? '' : 'delta down'}>{msg.msg}</span>}</div>; }
