import Link from 'next/link';
import { getUser } from '@/lib/auth';
import * as D from '@/lib/data';
import * as HOF from '@/lib/halloffame';
import { q, getSetting } from '@/lib/db';
import { postponedCandidates } from '@/lib/oldb';
import { fmtDt } from '@/components/ui';
import { Sync, Split, UserRow, CreateUser, Vorsaison, Manual, PoolPaste, MatchdayImport, HallOfFameAdmin, Backups } from './AdminTools';
import { listBackups } from '@/lib/backup';
import { authSecretMissing } from '@/lib/auth-secret';
import { healthReport } from '@/lib/health';
import { runPending, status as migrationStatus } from '@/lib/migrations';
import { roundCheck } from '@/lib/rundencheck';
import { allStatus as inboxAll } from '@/lib/kicker-inbox';
import { SquadSync, Leavers } from './SquadTools';
import SquadUpload from './SquadUpload';
import { rlbLeavers } from '@/lib/squads';
import clubSlugs from '../../../db/seed/kicker-clubs.json';

/* Admin-Übersicht: 1) Spieltage auswerten (Aufstellungen → kicker-Seiten → Import → abschliessen), 2) Kader & Pool, 3) Konten & Einstellungen, 4) Werkzeuge. */
export const maxDuration = 60;
export default async function Admin() {
  const __u = await getUser(); if (!__u || __u.role !== 'admin') return <div className="card"><h2>Kein Zugriff</h2><p className="mini">Dieser Bereich ist der Administration vorbehalten.</p></div>;
  const justRun = await runPending(__u.id); const migrations = await migrationStatus(); const hof = await HOF.all();
  const b = await D.base(); const rounds = await D.rounds(); const open = await D.openRound();
  const users = await q('select u.*, m.name as manager_name from users u left join managers m on m.id=u.manager_id order by u.role, u.name');
  const lastSync = await getSetting('last_sync'); const lastCur = await getSetting('last_sync_current');
  const bidCounts = await q("select round_id, count(*) filter (where status='sealed')::int as n, count(*)::int as total from bids group by round_id");
  const lineupCounts = await q('select round_id, count(*)::int as n, count(*) filter (where updated_by is not null)::int as manual from lineups group by round_id');
  const lockedRows = await q('select round_id, count(*)::int as n from results where locked group by round_id');
  const finished = await q('select round_id, count(*)::int as n, count(*) filter (where finished)::int as f from matches group by round_id');
  const postponed = await postponedCandidates();
  const vorsaison = (await getSetting('vorsaison_reihenfolge')) || [];
  const inboxRaw = await inboxAll().catch(() => []);
  const settings = await q("select key, value from settings where key like 'kicker_import_%'");
  const importOf = r => (settings.find(s => s.key === `kicker_import_${r.id}`) || {}).value || null;
  const now = Date.now();
  const lastPlayed = [...rounds].filter(r => r.type === 'regulaer' && r.deadline && new Date(r.deadline).getTime() < now).pop();
  const show = rounds.filter(r => r.type === 'nachtrag' || r.matchday <= (lastPlayed ? lastPlayed.matchday + 1 : 2));
  const cnt = (list, r) => (list.find(x => x.round_id === r.id) || {});
  const checks = {}; for (const r of show) { if (r.status !== 'final' && r.deadline && new Date(r.deadline).getTime() < now) { try { checks[r.id] = await roundCheck(r, b, await D.roundData(r, b)); } catch (e) { checks[r.id] = { problems: [{ text: 'Check fehlgeschlagen: ' + e.message }], warnings: [], ok: false }; } } }
  const blogUrl = process.env.BLOG_URL || 'https://rotisseryleaguebundesliga.blogspot.com';
  return (<>
    {await (async () => { let h; try { h = await healthReport(); } catch (e) { return <div className="note">Zustandsprüfung fehlgeschlagen: {e.message}</div>; }
      return <details className="card" open={h.warnungen.length > 0}><summary><b>Zustand der App</b> <span className={`pill ${h.warnungen.length ? 'bad' : 'ok'}`}>{h.warnungen.length ? `${h.warnungen.length} Punkt${h.warnungen.length === 1 ? '' : 'e'} zu erledigen` : 'alles in Ordnung'}</span></summary>
        <ul className="clean small" style={{ marginTop: 8 }}>{h.punkte.map(x => <li key={x.name}><span aria-hidden="true">{x.ok === null ? 'ⓘ' : x.ok ? '✓' : '✗'}</span> <b>{x.name}:</b> <span className={x.ok === false ? 'delta down' : ''}>{x.text}</span></li>)}</ul>
        <p className="mini">Dieselbe Prüfung läuft jeden Morgen; gibt es etwas zu erledigen und sind E-Mails eingerichtet, bekommen die Admins eine Mail.</p></details>; })()}
    {authSecretMissing() && <div className="note" style={{ borderColor: 'var(--bad, #b23a3a)' }}><b>Sicherheit:</b> In Vercel ist <code>AUTH_SECRET</code> nicht gesetzt (oder kürzer als 16 Zeichen). Die Anmeldung läuft mit einem Ersatzschlüssel weiter. Bitte unter Vercel › Settings › Environment Variables einen langen Zufallstext als <code>AUTH_SECRET</code> eintragen und neu veröffentlichen; danach melden sich alle einmal neu an.</div>}
    <div className="card"><div className="row between" style={{ alignItems: 'baseline' }}><div><div className="eyebrow">Admin</div><h2 style={{ margin: 0 }}>Spieltage auswerten</h2></div><span className="row" style={{ gap: 6 }}><a className="btn sm" href="/admin/hilfe">Hilfe für Admins</a><a className="btn sm sec" href="/api/handbuch" title="Admin-Handbuch mit Bildern, 20 Folien">Handbuch (PDF)</a><a className="btn sm sec" href="/api/export" title="Alle Daten als JSON, ohne Passwörter – zum Nachprüfen oder zum Schicken, wenn etwas hakt">Datenabzug (JSON)</a></span></div>
      <div className="steps" style={{ marginTop: 4, marginBottom: 8 }}><span>1 Aufstellungen und Gebote (App oder <a href={blogUrl} target="_blank" rel="noreferrer">Blog</a>; Blog gilt), Gebote auflösen</span><span>2 kicker-Daten per Skript oder von Hand</span><span>3 Auswerten und abschliessen</span></div>
      <div className="tbl"><table><thead><tr><th className="l">Spieltag</th><th className="l">Deadline</th><th className="l">Status</th><th>Aufst.</th><th>Gebote</th><th className="l">kicker</th><th className="l">Check</th><th className="l"></th></tr></thead><tbody>
        {show.map(r => { const passed = r.deadline && new Date(r.deadline).getTime() < now; const isOpen = open && open.id === r.id;
          const ib = inboxRaw.find(x => x.matchday === r.matchday && r.type === 'regulaer'); const imp = importOf(r); const c = imp?.counts || {}; const bad = (c.nicht_gefunden || 0) + (c.spiel_fehlt || 0) + (c.verein_unbekannt || 0) + (imp?.errors?.length || 0);
          const fin = cnt(finished, r); const lu = cnt(lineupCounts, r); const locked = cnt(lockedRows, r).n || 0;
          return (<tr key={r.id}><td className="l"><b>{r.label}</b>{r.type === 'nachtrag' && <span className="badge">Nachtrag</span>}</td>
            <td className="l">{fmtDt(r.deadline)}{r.deadline_manual && <span className="badge v">manuell</span>}</td>
            <td className="l">{r.status === 'final' ? <span className="pill ok">final</span> : isOpen ? <span className="pill open">offen</span> : passed ? <span className="pill bad">auszuwerten</span> : <span className="pill grey">kommend</span>}{fin.n > 0 && <div className="mini">{fin.f}/{fin.n} Spiele beendet</div>}</td>
            <td>{lu.n || 0}/{b.managers.length}</td><td>{r.bids_resolved ? <>{cnt(bidCounts, r).total || 0} <span className="badge">aufgelöst</span></> : (cnt(bidCounts, r).n || 0)}</td>
            <td className="l">{ib ? <span className={`pill ${ib.n >= 9 && ib.elf ? 'ok' : 'open'}`}>{ib.n}/9{ib.elf ? ' + Elf' : ', Elf fehlt'}</span> : <span className="mini">–</span>}{imp && <div className="mini">{new Date(imp.at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} importiert{bad > 0 ? <b className="delta down"> · {bad} Problem(e)</b> : imp.counts ? ' · vollständig' : ''}{locked > 0 && ` · ${locked} gesperrt`}</div>}</td>
            <td className="l">{checks[r.id] ? (checks[r.id].problems.length ? <details><summary className="pill bad" style={{ cursor: 'pointer' }}>{checks[r.id].problems.length} Problem(e)</summary><ul className="mini" style={{ margin: '4px 0', paddingLeft: 16 }}>{checks[r.id].problems.map((x, i) => <li key={i}>{x.text}</li>)}</ul></details> : checks[r.id].warnings.length ? <details><summary className="pill open" style={{ cursor: 'pointer' }}>{checks[r.id].warnings.length} Hinweis(e)</summary><ul className="mini" style={{ margin: '4px 0', paddingLeft: 16 }}>{checks[r.id].warnings.map((x, i) => <li key={i}>{x.text}</li>)}</ul></details> : <span className="pill ok">ok</span>) : <span className="mini">–</span>}</td>
            <td className="l"><span className="row" style={{ gap: 4 }}>{ib && (ib.n > 0 || ib.elf) && r.type === 'regulaer' && r.status !== 'final' && <MatchdayImport matchday={r.matchday} />}<Link className="btn sm sec" href={`/admin/runde/${r.id}`}>Auswerten</Link></span></td></tr>); })}
      </tbody></table></div>
      <p className="mini">Offen ist immer die nächste Runde; Deadline 90 Min. vor dem ersten Anpfiff (pro Runde änderbar). Alles Weitere auf der Seite der Runde («Auswerten»).</p>
      {postponed.length > 0 && <div className="note" style={{ marginTop: 8 }}><b>Verschobene Spiele</b> (Kandidaten für Nachtragsrunden, Ziff. 8): {postponed.map(m => <div key={m.id} className="row">{fmtDt(m.kickoff)} · {b.teamToClub[m.team1]} – {b.teamToClub[m.team2]} (aktuell in {m.round_label}) <Split matchId={m.id} /></div>)}</div>}
    </div>

    <details className="card"><summary><b>Kader &amp; Spielerpool</b> <span className="mini">kicker-Kader, Abgänge, manuelle Käufe und Buchungen</span></summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <SquadSync status={await getSetting('squads_sync')} slugs={Object.values(clubSlugs)} season={process.env.KICKER_SEASON || '2026-27'} />
        <div className="adminbox"><SquadUpload slugs={Object.values(clubSlugs)} season={process.env.KICKER_SEASON || '2026-27'} /></div>
        <Leavers items={(await rlbLeavers(b)).map(x => ({ player: { id: x.player.id, name: x.player.name, club: x.player.club, price: Number(x.player.price) }, manager: b.managerName[x.player.manager_id], since: x.since }))} />
        <div className="adminbox"><h3>Manueller Kauf / Buchung</h3><Manual managers={b.managers.map(m => ({ id: m.id, name: m.name }))} clubs={b.clubs.map(c => c.id)} /></div>
        <PoolPaste />
        <div className="card"><div className="eyebrow">kicker-Kader</div><h3>Letzte Änderungen (Zu- und Abgänge, Positionen)</h3>{(await q('select l.*, p.name as rlb_name, m.name as manager_name from squad_log l left join players p on p.id=l.rlb_player_id left join managers m on m.id=p.manager_id order by l.at desc limit 40')).map(l => <div key={l.id} className="small">{new Date(l.at).toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich' })} · <b>{l.type}</b> {l.name} {l.type === 'wechsel' ? `${l.club_from} → ${l.club_to}` : l.type === 'abgang' ? `${l.club_from} → ?` : l.type === 'position' ? `${l.club_to}: ${l.pos_from} → ${l.pos_to}` : `→ ${l.club_to} (${l.pos_to})`}{l.rlb_name && <span className="badge v">RLB: {l.manager_name}</span>}</div>)}</div>
      </div></details>

    <details className="card"><summary><b>Konten &amp; Einstellungen</b> <span className="mini">Benutzer, Vorsaison-Reihenfolge</span></summary>
      <div className="grid2" style={{ marginTop: 8 }}>
        <div><div className="eyebrow">Benutzer</div>
          <div className="tbl"><table><thead><tr><th className="l">Name</th><th className="l">E-Mail</th><th className="l">Rolle</th><th className="l">Team</th><th className="l"></th></tr></thead><tbody>{users.map(x => <tr key={x.id}><td className="l">{x.name}</td><td className="l">{x.email}</td><td className="l">{x.role}{x.must_change_pw && <span className="badge v">Startpasswort</span>}</td><td className="l">{x.manager_name || '–'}</td><td className="l"><UserRow userId={x.id} /></td></tr>)}</tbody></table></div>
          <CreateUser managers={b.managers.map(m => ({ id: m.id, name: m.name }))} /></div>
        <div><div className="eyebrow">Vorsaison-Reihenfolge</div><p className="mini">Für Gleichstände bei Geboten vor der ersten gewerteten Runde (Ziff. 7.1: schlechtester Tabellenplatz der Vorsaison zuerst). Danach zählt die aktuelle Tabelle automatisch.</p>
          <Vorsaison list={vorsaison} managers={b.managers.map(m => m.name)} /></div>
      </div></details>

    <details className="card"><summary><b>Hall of Fame</b> <span className="mini">Endstände vergangener Saisons erfassen</span></summary>
      <div style={{ marginTop: 8 }}><HallOfFameAdmin seasons={hof.seasons} /></div>
    </details>
    <details className="card"><summary><b>Werkzeuge</b> <span className="mini">kicker-Skript fürs Handy, Spielplan-Sync, Datenabzug, Blog-Archiv, einmalige Korrekturen</span></summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <details><summary className="mini"><b>kicker-Seiten vom Handy senden</b> – Skript einrichten</summary>
      <p className="mini" style={{ marginTop: 8 }}><a className="btn sm sec" href="/api/kicker-inbox/rlb.user.js">Tampermonkey-Skript installieren (rlb.user.js)</a> In Firefox für Android mit Tampermonkey öffnen; Adresse und Schlüssel sind eingesetzt. Danach jede kicker-Aufstellungsseite («Aufstellung»-Reiter) und die Elf des Tages nur noch öffnen: die Seite wird gesendet und sofort importiert, unten erscheint die Bestätigung mit dem Stand (Spiele im Eingang, Startelf, Name prüfen); rot heisst fehlgeschlagen, dann «nochmals senden». Nach einer Aktualisierung des Skripts hier neu installieren (Version 1.3: der Schlüssel steht nicht mehr in der Adresse). Android reicht kicker-Links sonst an die kicker-App weiter: in Firefox unter Einstellungen → Erweitert → «Links in Apps öffnen» auf «Nie» stellen.</p>
      {(process.env.INBOX_KEY || process.env.CRON_SECRET) && <details><summary className="mini">Alternative ohne Tampermonkey: Lesezeichen-Skript für Chrome / Samsung Internet</summary><p className="mini">Text kopieren, in Chrome ein Lesezeichen anlegen und dessen Adresse durch diesen Text ersetzen (Name z. B. «rlb»). Auf jeder kicker-Aufstellungsseite «rlb» in die Adresszeile tippen und das Lesezeichen aus den Vorschlägen antippen.</p>
        <textarea readOnly rows={3} style={{ width: '100%', fontSize: 11 }} value={`javascript:fetch('https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'rlb-nine.vercel.app'}/api/kicker-inbox?url='+encodeURIComponent(location.href),{method:'POST',headers:{'Authorization':'Bearer ${process.env.INBOX_KEY || process.env.CRON_SECRET}'},body:document.documentElement.outerHTML}).then(r=>r.text()).then(t=>alert(t)).catch(e=>alert('Fehler: '+e))`} /></details>}
        </details>
        <div className="row"><Sync /><span className="mini">Spielplan und Resultate (OpenLigaDB). Letzter Voll-Sync: {lastSync ? fmtDt(lastSync.at) : 'nie'} · aktuelle Spieltage: {lastCur ? fmtDt(lastCur.at) : 'nie'}. Beim Seitenaufruf wird automatisch aktualisiert (stündlich Resultate, täglich der ganze Spielplan).</span></div>
        <div className="row"><a className="btn sm sec" href="/api/export">Datenabzug (JSON)</a><span className="mini">Alle Daten ohne Passwörter, zum Nachprüfen ausserhalb der App.</span></div>
        <Backups list={(await listBackups().catch(() => [])).map(x => ({ id: x.id, at: x.at, art: x.art, bytes: x.bytes }))} />
        <div className="row"><Link className="btn sm sec" href="/admin/protokoll">Protokoll</Link><span className="mini">Wer hat was wann geändert: Aufstellungen, Werte, Korrekturen, Gebote, Runden, Buchungen, Konten.</span></div>
        <div className="row"><Link className="btn sm sec" href="/archiv">Blog-Archiv</Link><span className="mini">Alle Blog-Einträge je Runde neben Aufstellung und Kader; neue Einträge per Copy-Paste einspielen.</span></div>
        <details><summary className="mini">Einmalige Datenkorrekturen: {migrations.filter(m => m.at).length} von {migrations.length} eingespielt{justRun.length ? ` (${justRun.length} soeben)` : ''}{migrations.some(m => m.error) ? ' – Fehler!' : ''}</summary>
          <p className="mini">Nachträge und Korrekturen aus den Abgleichen laufen automatisch beim Aufruf dieser Seite, jeder Schritt genau einmal.</p>
          {migrations.map(m => <details key={m.key}><summary className="mini">{m.error ? '✗' : m.at ? '✓' : '…'} {m.title}{m.at ? ` – ${new Date(m.at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich' })}` : ''}{m.error ? ` – Fehler: ${m.error}` : ''}</summary><ul className="mini" style={{ paddingLeft: 18 }}>{m.log.map((l, i) => <li key={i}>{l}</li>)}</ul></details>)}
        </details>
      </div></details>
  </>);
}
