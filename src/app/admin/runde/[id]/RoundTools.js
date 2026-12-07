'use client';
import { useState, useTransition } from 'react';
import { loadBlogTextAction, importKickerInboxAction, clearKickerInboxAction, moveElfInboxAction, previewBlogAction, applyBlogAction, importKickerHtmlAction, unlockResultsAction, setDeadlineAction, roundInfoAction, finalizeRoundAction, addCorrectionAction, deleteCorrectionAction, previewBidsAction, applyBidsAction, undoBidsAction, saveResultsAction, roundLabelAction } from '@/actions';
import { CATS } from '@/lib/rules';

function useRun() { const [msg, setMsg] = useState(null); const [pending, start] = useTransition(); return { msg, pending, run: fn => start(async () => setMsg(await fn())) }; }
function zurichToIso(local) { const g = new Date(local + ':00Z'); const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(g).replace(' ', 'T'); const off = new Date(shown + ':00Z') - g; return new Date(g - off).toISOString(); }
const M = ({ msg }) => msg ? <span className={`mini ${msg.ok ? '' : 'delta down'}`}>{msg.msg}</span> : null;

/* Eingefuegtes kicker-HTML im Browser ausduennen, bevor es zum Server geht. Der Parser
   liest nur gerenderte Elemente (Aufstellungszeilen, Ticker, Spielerlinks); script-,
   style- und svg-Bloecke machen bei kicker aber den groessten Teil der Seite aus. Ohne
   das reisst die Nutzlast die Grenze der Server-Action, und der Abbruch ist im Browser
   nur ein Verbindungsfehler ohne Meldung. */
/* Mehrere hintereinander eingefügte Seiten trennen. kicker-Quelltexte beginnen mit
   <!doctype html> beziehungsweise <html …>; daran wird geschnitten. Ein einzelner Text
   ohne solche Marke bleibt ein Stück. */
function splitPages(text) {
  if (!text || !text.trim()) return [];
  // Eine Seite beginnt mit <!doctype html> UND enthaelt gleich darauf <html …>. Wuerde an
  // beidem geschnitten, ergaeben neun Seiten achtzehn Stuecke. Darum die Doctype-Marken
  // bevorzugen und nur auf <html> zurueckfallen, wenn es keine gibt.
  const finde = re => { const out = []; let m; const r = new RegExp(re, 'gi'); while ((m = r.exec(text)) !== null) { out.push(m.index); if (m[0].length === 0) r.lastIndex++; } return out; };
  // Jede kicker-Seite hat genau einen <title>. Seitenanfang = letzte <!doctype html>/<html>-Marke vor diesem Titel
  // (eingebettete Doctypes mitten in einer Seite liegen nach deren Titel und zählen daher nicht).
  const titles = finde('<title[\\s>]'); const tags = finde('<!doctype\\s+html|<html[\\s>]');
  const marks = titles.map((t, i) => { const prev = i ? titles[i - 1] : -1; const c = tags.filter(x => x > prev && x < t); return c.length ? c[c.length - 1] : (i ? t : 0); });
  if (marks.length < 2) return [text];
  return marks.map((start, i) => text.slice(start, marks[i + 1] ?? text.length)).filter(x => x.trim());
}

function slimHtml(html) {
  if (!html || !html.trim()) return '';
  try {
    const d = new DOMParser().parseFromString(html, 'text/html');
    const walker = d.createTreeWalker(d, NodeFilter.SHOW_COMMENT);
    const junk = []; while (walker.nextNode()) junk.push(walker.currentNode);
    junk.forEach(n => n.remove());
    const canon = d.querySelector('link[rel=canonical]'); const keep = canon ? `<link rel="canonical" href="${canon.getAttribute('href')}">` : '';
    const title = d.querySelector('title') ? `<title>${d.querySelector('title').textContent}</title>` : '';
    d.querySelectorAll('script, style, noscript, svg, iframe, picture source, template').forEach(el => el.remove());
    const out = d.body ? keep + title + d.body.innerHTML : '';
    return out.length && out.length < html.length ? out : html;
  } catch { return html; }
}

export function Header({ round, managers, corrections }) {
  const { msg, pending, run } = useRun();
  const [dl, setDl] = useState(round.deadlineLocal); const [tdr, setTdr] = useState(round.tdr.join(', ')); const [sdt, setSdt] = useState(round.sdt); const [label, setLabel] = useState(round.label);
  const [km, setKm] = useState(managers[0]?.id); const [kt, setKt] = useState(''); const [kd, setKd] = useState({}); const [arm, setArm] = useState(false);
  return (<div className="stack" style={{ marginTop: 8 }}>
    <div className="row"><label className="mini">Deadline (Europa/Zürich) <input type="datetime-local" value={dl} onChange={e => setDl(e.target.value)} /></label><button className="sm sec" disabled={pending} onClick={() => run(() => setDeadlineAction(round.id, dl ? zurichToIso(dl) : ''))}>Manuell setzen</button><button className="sm sec" disabled={pending} onClick={() => run(() => setDeadlineAction(round.id, ''))}>Aus Spielplan</button>
      <label className="mini">Bezeichnung <input value={label} onChange={e => setLabel(e.target.value)} /></label><button className="sm sec" disabled={pending || !label.trim() || label === round.label} onClick={() => run(() => roundLabelAction(round.id, label))}>Bezeichnung speichern</button></div>
    <div className="row"><label className="mini" style={{ flex: 1 }}>Team der Runde (Namen mit Komma; bei gleichen Nachnamen Verein in Klammern, z. B. «Schlotterbeck (Dortmund)») <input style={{ width: '100%' }} value={tdr} onChange={e => setTdr(e.target.value)} /></label><label className="mini">Spieler des Tages <input value={sdt} onChange={e => setSdt(e.target.value)} /></label><button className="sm komm" disabled={pending} onClick={() => { const namen = tdr.split(',').map(s => s.trim()).filter(Boolean); if (!namen.length && round.tdr.length && !confirm('Das Feld ist leer: Damit werden alle Team-der-Runde-Punkte dieser Runde gelöscht. Wirklich?')) return; run(() => roundInfoAction(round.id, namen, sdt, '')); }}>Team der Runde speichern</button></div>
    <div><div className="eyebrow">Korrekturen</div><ul className="clean small">{corrections.map(k => <li key={k.id}>{k.manager}: {k.text} <span className="mini">{CATS.filter(([c]) => k.delta[c]).map(([c, l]) => `${l} ${k.delta[c] > 0 ? '+' : ''}${k.delta[c]}`).join(', ')}</span> <button className="sm sec" disabled={pending} title="Korrektur löschen" onClick={() => { if (confirm(`Korrektur «${k.text}» (${k.manager}) löschen?`)) run(() => deleteCorrectionAction(k.id)); }}>×</button></li>)}</ul>
      <div className="row" style={{ marginTop: 6 }}><select value={km} onChange={e => setKm(Number(e.target.value))}>{managers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select><input placeholder="Text" value={kt} onChange={e => setKt(e.target.value)} style={{ minWidth: 220 }} />{CATS.map(([c, l]) => <label key={c} className="mini">{l} <input type="number" style={{ width: 48 }} value={kd[c] || 0} onChange={e => setKd({ ...kd, [c]: Number(e.target.value) })} /></label>)}<button className="sm sec" disabled={pending} onClick={() => run(() => addCorrectionAction(round.id, km, kt, kd))}>Korrektur buchen</button></div></div>
    <div className="row">{round.status === 'final' ? <button className="sm sec" disabled={pending} onClick={() => { const g = prompt('Die Runde ist abgeschlossen und damit gesperrt. Warum wird sie wieder geöffnet? (steht im Protokoll)'); if (g && g.trim()) run(() => finalizeRoundAction(round.id, false, g)); }}>Runde wieder öffnen</button> : arm ? <button className="sm danger" disabled={pending} onClick={() => run(() => finalizeRoundAction(round.id, true))}>{pending ? 'schliesst ab …' : 'Wirklich abschliessen?'}</button> : <button className="sm" disabled={pending} onClick={() => setArm(true)}>Runde abschliessen (final)</button>}<M msg={msg} /></div>
  </div>);
}

export function Bids({ roundId, resolved, passed, final }) {
  const { msg, pending, run } = useRun(); const [preview, setPreview] = useState(null);
  return (<div className="stack" style={{ marginTop: 8 }}>
    {resolved ? <div className="row"><span className="pill ok">Gebote aufgelöst und veröffentlicht</span>{!final && <button className="sm sec" disabled={pending} onClick={() => { if (confirm('Auflösung zurücksetzen? Käufe, Entlassungen und Eventualaufträge dieser Runde werden rückgängig gemacht, die Gebote sind wieder verdeckt und können neu aufgelöst werden.')) run(() => undoBidsAction(roundId)); }}>Auflösung zurücksetzen</button>}<M msg={msg} /></div> : <div className="row"><button className="sm sec" disabled={pending || !passed} onClick={() => run(async () => { const r = await previewBidsAction(roundId); if (r.ok) setPreview(r.list); return r; })}>Vorschau Auflösung</button>{preview && <button className="sm komm" disabled={pending || !passed} onClick={() => run(() => applyBidsAction(roundId))}>Zuteilen &amp; veröffentlichen</button>}{!passed && <span className="mini">Deadline noch nicht vorbei.</span>}<M msg={msg} /></div>}
    {preview && <div className="tbl"><table><thead><tr><th className="l">Manager</th><th>Nr.</th><th className="l">Spieler</th><th>CHF</th><th className="l">Entlässt</th><th className="l">Eventualauftrag</th><th className="l">Ergebnis</th></tr></thead><tbody>{preview.map(b => <tr key={b.id}><td className="l">{b.manager_name || b.manager_id}</td><td>{b.priority || 1}{b.max_wins > 1 ? <span className="mini"> / max. {b.max_wins}</span> : ''}{b.gruppe > 1 ? <span className="mini"> · Gebot {b.gruppe}</span> : ''}</td><td className="l">{b.pos} {b.player_name} <span className="mini">{b.club}</span></td><td>{b.price}</td><td className="l">{b.release_name || <span className="mini">aus Liste</span>}</td><td className="l">{b.swap_name || ''}</td><td className="l"><span className={`pill ${b.status === 'won' ? 'ok' : b.status === 'invalid' ? 'bad' : 'grey'}`}>{b.status === 'won' ? 'Zuschlag' : b.status === 'invalid' ? 'ungültig' : 'kein Zuschlag'}</span> <span className="mini">{b.reason}</span></td></tr>)}</tbody></table></div>}
    <p className="mini">Zuteilen bucht Kauf, Entlassung (zählt ab dieser Runde nicht mehr), Vertragspflicht ab 20 und führt Eventualaufträge aus: der Neue ersetzt den genannten Spieler in der Aufstellung dieser Runde, gratis – das gilt auch, wenn die Aufstellung aus dem Blog ihn noch nicht nennt (Ziff. 7.1). Gleichstand: schlechterer Tabellenplatz gewinnt. Regelwerk 7.1: Bekanntgabe nach der Runde; technisch jederzeit nach der Deadline möglich.</p>
  </div>);
}

export function Results({ roundId, managerId, managerName, rows: init, totals }) {
  const { msg, pending, run } = useRun(); const [rows, setRows] = useState(init);
  const set = (i, k, v) => setRows(r => r.map((x, j) => j === i ? { ...x, [k]: v } : x));
  const save = () => run(() => saveResultsAction(roundId, managerId, Object.fromEntries(rows.map(r => [r.pid, { start: r.start, assist: r.assist, tore: r.tore, karten: r.karten, tdr: r.tdr }]))));
  return (<div className="card"><div className="row between"><h3>{managerName}</h3><span className="mini">P {totals.punkte} · Sh {totals.shutout} · A {totals.assist} · T {totals.tore} · K {totals.karten} · TdR {totals.tdr} · St {totals.start}</span></div>
    {rows.length ? <div className="tbl"><table><thead><tr><th className="l">Pos</th><th className="l">Spieler</th><th className="l">Einsatz</th><th>A</th><th>T</th><th>K</th><th>TdR</th></tr></thead><tbody>{rows.map((r, i) => <tr key={r.pid}><td className="l muted">{r.pos}{r.kpos && r.kpos !== r.pos && <span className="badge v" title="Position laut kicker-Aufstellung">k:{r.kpos}</span>}</td><td className="l">{r.name}{r.locked && <span className="badge" title="vom Admin geändert, Import überschreibt nicht">gesperrt</span>} <span className="mini">{r.club}{r.clubpts != null ? ` · ${r.clubpts}P${r.cs ? ' zu null' : ''}` : ''}</span></td>
      <td className="l"><select value={r.start} onChange={e => set(i, 'start', Number(e.target.value))}><option value={0}>–</option><option value={1}>Startelf</option><option value={2}>Eingew.</option></select></td>
      {['assist', 'tore', 'karten', 'tdr'].map(k => <td key={k}><input type="number" min={0} max={9} value={r[k]} onChange={e => set(i, k, Number(e.target.value))} style={{ width: 52 }} /></td>)}</tr>)}</tbody></table></div> : <div className="mini">keine Aufstellung</div>}
    <div className="row" style={{ marginTop: 8 }}><button className="sm" disabled={pending || !rows.length} onClick={save}>Speichern</button><M msg={msg} /></div></div>);
}


const STATUS = { startelf: ['Startelf', 'ok'], eingewechselt: ['eingewechselt', 'ok'], bank: ['Bank, nicht eingesetzt', 'grey'], nicht_im_kader: ['nicht im Spieltagskader', 'grey'], spielfrei: ['kein Spiel in dieser Runde', 'grey'], nicht_gefunden: ['Name prüfen', 'bad'], spiel_fehlt: ['Spiel fehlt', 'bad'], verein_unbekannt: ['Verein?', 'bad'] };
export function Kicker({ roundId, lastLog, inbox }) { const { msg, pending, run } = useRun(); const [h1, setH1] = useState(''); const [h3, setH3] = useState(''); const [unlock, setUnlock] = useState(false); const [showAll, setShowAll] = useState(false);
  const c = lastLog?.counts || {}; const cov = lastLog?.coverage || []; const problems = cov.filter(x => ['nicht_gefunden', 'spiel_fehlt', 'verein_unbekannt', 'nicht_im_kader'].includes(x.status));
  return (<div className="stack" style={{ marginTop: 8 }}>
    <div className="row"><span className="mini"><b>Eingang</b> (Spieltag {inbox?.matchday}): {inbox && inbox.n ? `${inbox.n}/9 Spiele${inbox.elf ? ' + Elf des Tages' : ', Elf des Tages fehlt'} – ${inbox.matches.map(m => m.title + (m.vorlaeufig ? ' (vorläufig, vor Spielende gesendet)' : '')).join(' · ')}` : inbox?.elf ? 'Elf des Tages (noch keine Spiele)' : 'leer'}</span>{inbox?.elf && <a className="mini" href={`/api/kicker-inbox?matchday=${inbox.matchday}&page=elf`} target="_blank" rel="noreferrer">Elf-Seite ansehen{inbox.elfTitle ? ` («${inbox.elfTitle}»)` : ''}</a>}</div>
    {inbox && !inbox.elf && inbox.elfElsewhere?.length > 0 && <div className="note"><b>Elf des Tages liegt unter Spieltag {inbox.elfElsewhere[0].matchday}</b> («{inbox.elfElsewhere[0].title}», {new Date(inbox.elfElsewhere[0].at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}). Wenn das die Elf dieses Spieltags ist: <button className="sm" disabled={pending} onClick={() => run(() => moveElfInboxAction(roundId, inbox.elfElsewhere[0].matchday))}>hierher verschieben</button></div>}
    <p className="mini">Jede vom Handy gesendete Seite wird sofort importiert; die Bestätigung unten auf der kicker-Seite zeigt den Stand (Spiele im Eingang, Startelf, Name prüfen). Der Knopf wiederholt den Import über den ganzen Eingang, z. B. nach einer Korrektur im Kader.</p>
    <div className="row"><button className="komm" disabled={pending || !(inbox && (inbox.n > 0 || inbox.elf))} onClick={() => run(() => importKickerInboxAction(roundId, unlock))}>Eingang erneut importieren</button>
      <label className="mini"><input type="checkbox" checked={unlock} onChange={e => setUnlock(e.target.checked)} /> gesperrte Zeilen (Admin/Excel) überschreiben</label>
      {inbox && (inbox.n > 0 || inbox.elf) && <button className="sm sec" disabled={pending} onClick={() => { if (confirm('Alle gespeicherten kicker-Seiten dieses Spieltags aus dem Eingang löschen? Die schon importierten Werte bleiben.')) run(() => clearKickerInboxAction(roundId)); }}>Eingang leeren</button>}<M msg={msg} /></div>
    {lastLog && <div className="stack">
      <div className="mini">Letzter Import {lastLog.at ? new Date(lastLog.at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich' }) : ''}: {lastLog.games ?? '?'} Spiele{lastLog.elf ? ' + Elf des Tages' : ', ohne Elf des Tages'} · Startelf {c.startelf || 0} · eingewechselt {c.eingewechselt || 0} · Bank {c.bank || 0} · nicht im Kader {c.nicht_im_kader || 0} · <b className={c.nicht_gefunden ? 'delta down' : ''}>Name prüfen {c.nicht_gefunden || 0}</b> · <b className={c.spiel_fehlt ? 'delta down' : ''}>Spiel fehlt {c.spiel_fehlt || 0}</b></div>
      {lastLog.errors?.length > 0 && <div className="err"><b>{lastLog.errors.length} Problem(e):</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{lastLog.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {problems.length > 0 && <div className="tbl wrap"><table><thead><tr><th className="l">Manager</th><th className="l">Spieler</th><th className="l">Verein</th><th className="l">Status</th><th className="l">Hinweis</th></tr></thead><tbody>
        {problems.map(x => <tr key={x.pid}><td className="l">{x.manager}</td><td className="l">{x.name}</td><td className="l">{x.club}</td><td className="l"><span className={`pill ${STATUS[x.status]?.[1] || 'grey'}`}>{STATUS[x.status]?.[0] || x.status}</span></td><td className="l mini">{x.hint}</td></tr>)}</tbody></table></div>}
      <details open={showAll} onToggle={e => setShowAll(e.target.open)}><summary className="mini">Alle {cov.length} aufgestellten Spieler mit kicker-Werten</summary>
        <div className="tbl"><table><thead><tr><th className="l">Manager</th><th className="l">Spieler</th><th className="l">kicker</th><th className="l">Status</th><th>St</th><th>A</th><th>T</th><th>K</th><th>TdR</th><th>Pos</th></tr></thead><tbody>
          {cov.map(x => <tr key={x.pid}><td className="l">{x.manager}</td><td className="l">{x.pos} {x.name}</td><td className="l muted">{x.kicker || '–'}</td><td className="l"><span className={`pill ${STATUS[x.status]?.[1] || 'grey'}`}>{STATUS[x.status]?.[0] || x.status}</span></td><td>{x.start ?? 0}</td><td>{x.assist ?? 0}</td><td>{x.tore ?? 0}</td><td>{x.karten ?? 0}</td><td>{x.tdr ?? 0}</td><td>{x.kpos || ''}</td></tr>)}</tbody></table></div></details>
      <details><summary className="mini">Protokoll</summary><ul className="mini" style={{ paddingLeft: 18 }}>{(lastLog.log || []).map((l, i) => <li key={i}>{l}</li>)}</ul></details>
    </div>}
    <details><summary>Quelltext einfügen (statt Eingang vom Handy)</summary>
      <p className="mini">Für jedes Spiel bei kicker die Seite «Aufstellung» öffnen, Quelltext kopieren (Strg+U, Strg+A, Strg+C) und hier <b>alle neun hintereinander</b> in dasselbe Feld einfügen – die Seiten werden automatisch getrennt und in den Eingang gelegt. Die «Elf des Tages» kommt ins zweite Feld.</p>
      <textarea rows={5} placeholder="Quelltexte der Aufstellungsseiten, beliebig viele hintereinander" value={h1} onChange={e => setH1(e.target.value)} style={{ width: '100%' }} />
      <div className="mini">{(() => { const teile = splitPages(h1); if (!teile.length) return 'noch nichts eingefügt'; const mit = teile.filter(x => /kick__lineup__teamrow/.test(x)).length;
        return `${teile.length} Seite(n) erkannt, davon ${mit} mit Aufstellung${mit < teile.length ? ' – die übrigen enthalten keine Aufstellungstabelle' : ''}`; })()}</div>
      <textarea rows={3} placeholder="Elf des Tages (HTML), optional" value={h3} onChange={e => setH3(e.target.value)} style={{ width: '100%' }} />
      <div className="row"><button className="sm komm" disabled={pending} onClick={() => run(async () => {
        const teile = splitPages(h1).map(slimHtml).filter(Boolean), eleven = slimHtml(h3);
        const bytes = [...teile, eleven].reduce((n, x) => n + x.length, 0);
        if (!bytes) return { ok: false, msg: 'Nichts eingefügt' };
        if (bytes > 3.5e6) return { ok: false, msg: `Auch ausgedünnt noch ${(bytes / 1e6).toFixed(1)} MB – bitte in zwei Durchgängen einfügen.` };
        const r = await importKickerHtmlAction(roundId, teile, eleven, unlock); if (r.ok) { setH1(''); setH3(''); } return r;
      })}>In den Eingang legen und importieren</button></div></details>
  </div>); }


/* Blog in einem Rutsch: Text einfuegen, Vorschau fuer Aufstellungen und Gebote, alles Zulaessige uebernehmen (auch ins Archiv). */
export function BlogPaste({ roundId, log }) { const { msg, pending, run } = useRun(); const [text, setText] = useState(''); const [prev, setPrev] = useState(null);
  const L = prev?.lineups, G = prev?.bids; const canApply = prev && (L?.blocks.some(x => x.ok && !x.gleich) || G?.blocks.some(x => x.ok && !x.resolved));
  return (<div className="stack" style={{ marginTop: 8 }}>
    <textarea rows={7} placeholder={'Blog öffnen, alles markieren (Strg+A), kopieren, hier einfügen – Aufstellungen und Gebote zusammen.'} value={text} onChange={e => { setText(e.target.value); setPrev(null); }} style={{ width: '100%' }} />
    <div className="row"><button className="sm sec" disabled={pending} title="Die App liest den Blog selbst und füllt das Feld. Klappt das nicht, den Text wie bisher einfügen." onClick={() => run(async () => { const r = await loadBlogTextAction(roundId); if (r.ok && r.text) { setText(r.text); setPrev(null); } return r; })}>Aus dem Blog laden</button>
      <button className="sm sec" disabled={pending || !text.trim()} onClick={() => run(async () => { const r = await previewBlogAction(roundId, text); if (r.ok) setPrev(r); return r; })}>Vorschau</button>
      <button className="sm komm" disabled={pending || !canApply} title={prev ? '' : 'zuerst Vorschau'} onClick={() => run(async () => { const r = await applyBlogAction(roundId, text); if (r.ok) { setText(''); setPrev(null); } return r; })}>Alles Zulässige übernehmen</button><M msg={msg} /></div>
    {prev?.lineups?.warnung && <div className="note"><b>Gebote verdeckt.</b> {prev.lineups.warnung}</div>}
    {L && <><div className="eyebrow" style={{ marginTop: 6 }}>Aufstellungen</div><div className="tbl wrap"><table><thead><tr><th className="l">Manager</th><th className="l">Erkannt (Blog)</th><th className="l">Prüfung</th><th className="l">Bisher in der App</th></tr></thead><tbody>
      {L.blocks.map(x => <tr key={x.managerId}><td className="l"><b>{x.name}</b>{x.art && x.art !== 'voll' && <span className="pill open" style={{ marginLeft: 6 }}>{x.art === 'vorrunde' ? 'wie Vorrunde' : 'nur Wechsel'}</span>}<div className="mini">{x.title}</div>{x.notes?.map(n => <div key={n} className={`mini ${/^(Nur Wechsel|Keine Wechsel|Gebot dieser Runde)|keine Wechsel|gelesen$|so stimmt/.test(n) ? 'muted' : 'delta down'}`}>{n}</div>)}{x.unmatched?.length > 0 && <div className="mini muted">nicht zugeordnet: {x.unmatched.join(', ')}</div>}</td>
        <td className="l small">{x.found.map(f => `${f.pos} ${f.name}${f.note ? ' (' + f.note + ')' : ''}`).join(', ')} <span className="mini">({x.found.length})</span></td>
        <td className="l small">{x.ok ? <span className="pill ok">zulässig</span> : <span className="pill bad">{x.problems.join('; ')}</span>}</td>
        <td className="l small"><div className="mini">{x.bisher}</div>{x.gleich ? <span className="pill ok">identisch</span> : x.diff?.length ? <div>{x.selbst && x.ok && <span className="pill open">Blog überschreibt App</span>} <span className="mini">{x.diff.join(', ')}</span></div> : null}</td></tr>)}
      {L.ohnePost?.length > 0 && <tr><td className="l muted" colSpan={4}>Ohne Post – es bleibt, was in der App steht: {L.ohnePost.join('; ')}</td></tr>}
      {L.unclear?.length > 0 && <tr><td className="l muted" colSpan={4}>Nicht zuordenbar: {L.unclear.join('; ')}</td></tr>}
      {L.skipped?.length > 0 && <tr><td className="l muted" colSpan={4}>Übersprungen: {L.skipped.join('; ')}</td></tr>}
    </tbody></table></div></>}
    {G && <><div className="eyebrow" style={{ marginTop: 6 }}>Gebote</div>{G.blocks.length ? <div className="tbl wrap"><table><thead><tr><th className="l">Manager</th><th className="l">Gebote in Reihenfolge</th><th className="l">Entlassungen</th><th className="l">Prüfung</th><th className="l">Bisher</th></tr></thead><tbody>
      {G.blocks.map(x => <tr key={x.managerId}><td className="l"><b>{x.name}</b><div className="mini">{x.title}</div><div className="mini muted">{(x.groups || []).length > 1 ? `${x.groups.length} Gebote` : `max. ${x.maxWins} Kauf/Käufe`} · Budget {x.budget}</div></td>
        <td className="l small">{((x.groups || []).length > 1 ? x.groups : [{ gruppe: 1 }]).map(g => <div key={g.gruppe} style={{ marginBottom: 4 }}>{(x.groups || []).length > 1 && <div className="mini"><b>Gebot Nr. {g.nr ?? g.gruppe}</b> · max. {g.maxWins} · entlässt {g.releases.length ? g.releases.join(', ') : 'je Gebot'}</div>}{x.bids.filter(b => (b.gruppe || 1) === g.gruppe).map(b => <div key={b.priority}>{b.priority}. {b.pos || '?'} <b>{b.player_name}</b> {b.club || '?'} · CHF {b.price}{b.release && <span className="mini"> · entlässt {b.release}</span>}{b.swapOut && <span className="mini"> · rein für {b.swapOut}</span>}{b.pool && <span className="mini muted"> · Pool: {b.pool}</span>}{b.poolNote && <span className="mini delta down"> · {b.poolNote}</span>}</div>)}{x.notes.map(n => <div key={n} className="mini muted">{n}</div>)}</div>)}</td>
        <td className="l small">{x.releases.length ? x.releases.join(', ') : <span className="mini">je Gebot</span>}</td>
        <td className="l small">{x.ok ? <span className="pill ok">zulässig</span> : <span className="pill bad">{x.problems.join('; ')}</span>}</td>
        <td className="l mini">{x.bisher}{x.resolved && <div className="pill grey">aufgelöst – nicht änderbar</div>}</td></tr>)}
      {G.unclear?.length > 0 && <tr><td className="l muted" colSpan={5}>Unklar: {G.unclear.join('; ')}</td></tr>}
      {G.skipped?.length > 0 && <tr><td className="l muted" colSpan={5}>Übersprungen: {G.skipped.join('; ')}</td></tr>}
    </tbody></table></div> : <div className="mini">keine Gebots-Posts im Text{G.skipped?.length > 0 && <> · Übersprungen: {G.skipped.join('; ')}</>}</div>}</>}
    {log?.runs?.length > 0 && <details><summary className="mini">Bisherige Übernahmen ({log.runs.length})</summary>{log.runs.slice().reverse().map((r, i) => <div key={i} className="mini" style={{ borderTop: '1px solid var(--line)', padding: '4px 0' }}><b>{new Date(r.at).toLocaleString('de-CH', { timeZone: 'Europe/Zurich' })}</b> · {r.by} · {r.n} übernommen<ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{(r.log || []).map((l, j) => <li key={j}>{l}</li>)}</ul></div>)}</details>}
  </div>); }


