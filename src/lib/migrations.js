/* Einmalige Datenkorrekturen und Nachträge laufen automatisch: beim Aufruf der Admin-Seite werden alle Schritte
   eingespielt, die laut settings noch fehlen. Jeder Schritt ist idempotent und protokolliert sich selbst. */
import { q, one, tx, getSetting, setSetting, audit } from './db';
import { base } from './data';
import { applyKorrektur20260915 } from './korrektur-20260915';
import { applyKorrektur20260920, applyAufstellungenST4 } from './korrektur-20260920';
import { applyStatsSeed } from './kicker';
import { applyGeboteST4 } from './korrektur-st4-gebote';
import { applyKariusRevert } from './korrektur-karius';
import { applyArbiST4 } from './korrektur-arbi-st4';
import statsSeed from '../../db/seed/kicker-stats-st1-3.json';
import ewigeSeed from '../../db/seed/ewige-rangliste.json';
import kader20261110 from '../../db/seed/kicker-kader-2026-11-10.json';
import * as HOF from './halloffame';
import * as Blog from './blog-import';
import fs from 'node:fs';
import path from 'node:path';

export const STEPS = [
  { key: 'korrektur_20260915', title: 'Datenkorrektur 15.09.2026 (Excel/kicker-Abgleich Spieltag 1–3)', run: applyKorrektur20260915 },
  { key: 'korrektur_20260920', title: 'Datenkorrektur 20.09.2026, Teil 1 (Blog/kicker/Excel, Positionen, Verträge, Blog-Archiv)', run: applyKorrektur20260920 },
  { key: 'korrektur_20260920_st4', title: 'Datenkorrektur 20.09.2026, Teil 2 (Aufstellungen Spieltag 4 laut Blog, Spieltag 3 abgeschlossen)', run: applyAufstellungenST4 },
  { key: 'gebote_st4', title: 'Gebote Spieltag 4 laut Blog (Karius → Pädi, Fellhauer → René, Konstantelias → Mike) und Mikes Aufstellung Spieltag 4', run: applyGeboteST4 },
  { key: 'karius_rene_revert', title: 'Karius Spieltag 4: Zuschlag an Pädi, Renés Kauf zurückgenommen, kicker-Werte neu eingelesen', run: applyKariusRevert },
  { key: 'arbi_st4_scally', title: 'Arbi Spieltag 4: Wechsel Scally → Hlozek ungültig, Scally spielt, Lemperle im Sturm (Entscheid Admins 21.09.2026)', run: applyArbiST4 },
  { key: 'beier_m_st5', title: 'Roman Spieltag 5: Beier im Mittelfeld (M) statt im Sturm – im Blog fehlte die Positionsangabe', run: async userId => {
    const log = []; const roman = await one("select * from managers where name='Roman'"); const r5 = await one("select * from rounds where type='regulaer' and matchday=5");
    const beier = roman && await one("select * from players where manager_id=$1 and name='Beier' and status='active'", [roman.id]);
    if (!roman || !r5 || !beier) throw new Error('Roman, Spieltag 5 oder Beier fehlt');
    if (!(beier.extra_pos || []).includes('M')) { await q("update players set extra_pos=array(select distinct unnest(coalesce(extra_pos,'{}'::text[]) || '{M}'::text[])) where id=$1", [beier.id]); log.push('Beier: Zusatzposition M eingetragen'); }
    const lu = await one('select * from lineups where round_id=$1 and manager_id=$2', [r5.id, roman.id]);
    if (!lu) log.push('Spieltag 5: noch keine Aufstellung von Roman gespeichert – beim nächsten Blog-Import wird Beier automatisch auf M gesetzt');
    else if (!lu.entries[beier.id]) log.push('Spieltag 5: Beier steht nicht in Romans Aufstellung – nichts geändert');
    else if (lu.entries[beier.id].pos === 'M') log.push('Spieltag 5: Beier stand schon auf M');
    else { const e = { ...lu.entries, [beier.id]: { pos: 'M' } }; await q('update lineups set entries=$3, updated_at=now() where round_id=$1 and manager_id=$2', [r5.id, roman.id, JSON.stringify(e)]); log.push(`Spieltag 5: Beier von ${lu.entries[beier.id].pos} auf M gesetzt`); }
    await setSetting('beier_m_st5', { at: new Date().toISOString(), log }); await audit(userId, 'beier_m_st5', { log }); return { log }; } },
  { key: 'blog_st6_20261018', title: 'Spieltag 6: Aufstellungen und Gebote aus dem Blog vom 16.10.2026 übernommen (Posts bis 21:54)', run: async userId => {
    const r6 = await one("select * from rounds where type='regulaer' and matchday=6"); if (!r6) throw new Error('Spieltag 6 fehlt');
    const text = fs.readFileSync(path.join(process.cwd(), 'db', 'seed', 'blog-2026-10-16.txt'), 'utf8');
    const r = await Blog.applyBlog({ id: userId, name: 'Admin', email: 'admin' }, r6.id, text);
    const log = [`Archiv: ${r.archiv.neu} neue Posts`, ...r.bids.log, ...r.lineups.log];
    await setSetting('blog_st6_20261018', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'st6_brackelmann_david', title: 'Spieltag 6: Gleichstand Brackelmann – Zuschlag an David (schlechterer Tabellenplatz, Ziff. 7.1), Eventualaufträge ausgeführt', run: async userId => {
    // Nur noetig, wenn die Runde schon mit dem alten Stand aufgeloest wurde und Arbi den Zuschlag bekam; sonst passiert
    // beim normalen «Zuteilen» das Richtige. Zuruecksetzen und neu aufloesen laeuft ueber denselben Code wie die Knoepfe.
    const r6 = await one("select * from rounds where type='regulaer' and matchday=6"); if (!r6) throw new Error('Spieltag 6 fehlt');
    const arbi = await one("select * from managers where name='Arbi'"); const log = [];
    const wrong = r6.bids_resolved && arbi && await one("select * from bids where round_id=$1 and manager_id=$2 and status='won' and lower(player_name) like 'brackelmann%'", [r6.id, arbi.id]);
    if (!wrong) { log.push(r6.bids_resolved ? 'Spieltag 6 war schon richtig aufgelöst – nichts zu tun' : 'Spieltag 6 noch nicht aufgelöst – nichts zu tun, «Zuteilen» entscheidet richtig'); }
    else if (r6.status === 'final') { log.push('Spieltag 6 ist abgeschlossen – bitte von Hand prüfen'); }
    else { const u = await Blog.undoBids(userId, r6.id); log.push('Zurückgesetzt: ' + u.log.join(' · ')); const a = await Blog.applyBids(userId, r6.id); log.push('Neu aufgelöst: ' + a.log.join(' · ')); }
    await setSetting('st6_brackelmann_david', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'blog_dubletten_20261019', title: 'Blog-Archiv: Dubletten entfernt (gleicher Post, unterschiedlich langer Mail-Text), Kennung auf Titel/Zeit/Autor umgestellt', run: async () => {
    const Archiv = await import('./blog-archiv'); const r = await Archiv.rehashAndDedupe(); const log = [`${r.removed} Dublette(n) entfernt`, ...r.log];
    await setSetting('blog_dubletten_20261019', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'blog_st7_20261026', title: 'Spieltag 7: Blog vom 23.10.2026 mit dem korrigierten Leser übernommen (Danis Elf mit Vieira, Arbis Gebot Potulski mit Entlassung Dallinga und Eventualauftrag), kicker-Werte neu eingelesen', run: async userId => {
    const r7 = await one("select * from rounds where type='regulaer' and matchday=7"); if (!r7) throw new Error('Spieltag 7 fehlt'); const log = [];
    if (r7.status === 'final') { log.push('Spieltag 7 ist abgeschlossen – nichts geändert, bitte von Hand prüfen'); await setSetting('blog_st7_20261026', { at: new Date().toISOString(), log }); return { log }; }
    const text = fs.readFileSync(path.join(process.cwd(), 'db', 'seed', 'blog-2026-10-23.txt'), 'utf8');
    const r = await Blog.applyBlog({ id: userId, name: 'Admin', email: 'admin' }, r7.id, text);
    log.push(`Archiv: ${r.archiv.neu} neue Posts`, ...r.bids.log, ...r.lineups.log);
    // Aufstellungen haben sich geaendert (Dani): kicker-Werte fuer die Runde nochmals aus dem Eingang einlesen
    try { const { importInbox, importSummary } = await import('./kicker'); const imp = await importInbox(7, { userId, auto: true }); log.push('kicker neu eingelesen: ' + importSummary(imp).join(', ') + (imp.errors.length ? ' · Probleme: ' + imp.errors.join(' · ') : '')); }
    catch (e) { log.push('kicker nicht neu eingelesen: ' + e.message); }
    await setSetting('blog_st7_20261026', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'zusatzpositionen_datiert_20261026', title: 'Zusatzpositionen datiert: jede gilt ab der Folgerunde des Erwerbs (Ziff. 5.2), Rundencheck und Aufstellung prüfen das', run: async () => {
    const { ensureColumns, nextRoundNumber } = await import('./kicker'); await ensureColumns(); const log = []; let n = 0;
    const players = await q("select * from players where coalesce(array_length(extra_pos, 1), 0) > 0"); const rounds = await q('select id, number from rounds'); const numOf = id => (rounds.find(r => r.id === id) || {}).number;
    for (const p of players) { const from = { ...(p.extra_pos_from || {}) }; let ch = false;
      for (const pos of p.extra_pos) { if (from[pos]) continue;
        const tr = await one("select * from transfers where type='position' and manager_id=$1 and player_name=$2 and note like $3 order by created_at limit 1", [p.manager_id, p.name, `Zusatzposition ${pos}%`]);
        const ab = tr && tr.note.match(/ab Spieltag (\d+)/) ? Number(tr.note.match(/ab Spieltag (\d+)/)[1]) * 10 : tr && numOf(tr.round_id) ? await nextRoundNumber(numOf(tr.round_id)) : 10;   // ohne Buchung: seit Saisonbeginn
        // Abgeschlossene, mit dem Excel abgeglichene Runden bleiben gueltig: wurde die Position dort schon genutzt, gilt sie ab dieser Runde
        const used = await one("select min(r.number) as n from lineups l join rounds r on r.id=l.round_id where r.status='final' and l.manager_id=$1 and l.entries->$2->>'pos' = $3", [p.manager_id, p.id, pos]);
        const eff = used && used.n && Number(used.n) < ab ? Number(used.n) : ab;
        from[pos] = eff; ch = true; log.push(`${p.name} (${p.manager_id}): ${pos} ab Runde ${eff / 10}${tr ? '' : ' (keine Buchung gefunden, seit Saisonbeginn)'}${eff !== ab ? ` – laut Buchung erst ab Runde ${ab / 10}, in der abgeschlossenen Runde ${eff / 10} aber schon so gewertet (Excel-Abgleich), bleibt` : ''}`); }
      if (ch) { await q('update players set extra_pos_from=$1 where id=$2', [JSON.stringify(from), p.id]); n++; } }
    log.unshift(`${n} Spieler datiert`); await setSetting('zusatzpositionen_datiert_20261026', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'st7_abschluss_20261026', title: 'Spieltag 7 abgeschlossen (Entscheid Roman 26.10.2026): Gebote zugeteilt, kicker-Werte neu eingelesen, Rundencheck, Runde final', run: async userId => {
    const r7 = await one("select * from rounds where type='regulaer' and matchday=7"); if (!r7) throw new Error('Spieltag 7 fehlt'); const log = [];
    if (r7.status === 'final') { log.push('Spieltag 7 war schon abgeschlossen'); await setSetting('st7_abschluss_20261026', { at: new Date().toISOString(), log }); return { log }; }
    if (!r7.bids_resolved) { const a = await Blog.applyBids(userId, r7.id); log.push('Gebote zugeteilt: ' + a.log.join(' · ')); } else log.push('Gebote waren schon zugeteilt');
    const { importInbox, importSummary } = await import('./kicker'); const imp = await importInbox(7, { userId, auto: true }); log.push('kicker neu eingelesen: ' + importSummary(imp).join(', ') + (imp.errors.length ? ' · Probleme: ' + imp.errors.join(' · ') : ''));
    const { roundCheck } = await import('./rundencheck'); const D = await import('./data'); const b = await D.base(); const round = await one('select * from rounds where id=$1', [r7.id]); const c = await roundCheck(round, b, await D.roundData(round, b));
    if (c.problems.length || imp.errors.length) { log.push('NICHT abgeschlossen – Rundencheck: ' + c.problems.map(x => x.text).join(' · ')); }
    else { await Blog.finalizeRound(userId, r7.id); log.push('Runde abgeschlossen' + (c.warnings.length ? ' · Hinweise: ' + c.warnings.map(x => x.text).join(' · ') : '')); const rep = Blog.triggerReport(r7.id); if (rep) log.push('Spieltagsbericht angestossen'); }
    await setSetting('st7_abschluss_20261026', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'assist_eigentor_20261026', title: 'Assists bei Eigentoren zählen (Entscheid Roman 26.10.2026): betroffene Spieltage aus dem kicker-Eingang neu eingelesen', run: async userId => {
    // Nur Spieltage, deren gespeicherte kicker-Seiten eine Vorlage zu einem Eigentor enthalten; Spieltag 1–3 stammen aus dem Excel
    const K = await import('./kicker'); const Inbox = await import('./kicker-inbox'); const log = [];
    for (const r of await q("select * from rounds where type='regulaer' order by number")) {
      const pg = await Inbox.pages(r.matchday).catch(() => ({ matches: [] })); const treffer = [];
      for (const html of pg.matches || []) { let parsed; try { parsed = K.parseMatchPage(html); } catch (e) { continue; }
        for (const e of parsed.events || []) if (e.type === 'goal' && e.ownGoal && e.assist) treffer.push(`${e.assist.name} (${e.minute}')`); }
      if (!treffer.length) continue;
      const vorher = await q("select player_id, assist from results where round_id=$1", [r.id]);
      const imp = await K.importInbox(r.matchday, { userId, auto: true });
      const nachher = await q("select r.player_id, r.assist, p.name from results r join players p on p.id=r.player_id where r.round_id=$1", [r.id]);
      const geaendert = nachher.filter(n => (vorher.find(v => v.player_id === n.player_id) || {}).assist !== n.assist).map(n => `${n.name} ${(vorher.find(v => v.player_id === n.player_id) || {}).assist ?? '–'} → ${n.assist}`);
      log.push(`${r.label}: Vorlage zu Eigentor bei ${treffer.join(', ')} · neu eingelesen (${imp.games} Spiele) · ${geaendert.length ? 'geändert: ' + geaendert.join(', ') : 'kein RLB-Spieler betroffen'}${imp.errors.length ? ' · Probleme: ' + imp.errors.join(' · ') : ''}`);
    }
    if (!log.length) log.push('Keine Vorlage zu einem Eigentor in den gespeicherten kicker-Seiten');
    await setSetting('assist_eigentor_20261026', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'pool_spielberichte_20261110', title: 'Spielerpool: wer in einem gespeicherten Spielbericht steht (Startelf oder Bank), gilt als im Bundesliga-Kader (Kader-Abgleich hing seit 11.09.2026)', run: async () => {
    const K = await import('./kicker'); const Inbox = await import('./kicker-inbox'); const D = await import('./data'); const b = await D.base(); const log = [];
    const vorher = await one('select count(*)::int as n from bl_players where in_squad');
    for (const r of await q("select * from rounds where type='regulaer' order by number")) {
      const pg = await Inbox.pages(r.matchday).catch(() => ({ matches: [] })); let n = 0;
      for (const html of pg.matches || []) { let parsed; try { parsed = K.parseMatchPage(html); } catch (e) { continue; }
        const stats = Object.values(K.matchStats(parsed)); n += stats.length; await K.upsertPool(stats, b, r.matchday, r.deadline || new Date()); }
      if (n) log.push(`${r.label}: ${n} Spieler aus ${pg.matches.length} Spielberichten`);
    }
    const nachher = await one('select count(*)::int as n from bl_players where in_squad');
    log.unshift(`Spieler im Bundesliga-Kader: vorher ${vorher.n}, nachher ${nachher.n}`);
    await setSetting('pool_spielberichte_20261110', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'kader_kicker_20261110', title: 'kicker-Kader aller 18 Vereine vom 10.11.2026 (von Roman gespeicherte Kaderseiten): Zu- und Abgänge, Positionen laut kicker', run: async () => {
    const S = await import('./squads'); const D = await import('./data'); const b = await D.base();
    const r = await S.applySquads(kader20261110, b, 'kicker-Seiten 10.11.2026');
    const n = t => r.log.filter(l => l.type === t);
    const log = [`${r.players} Spieler in ${r.clubs} Kadern · Zugänge ${n('zugang').length}, Wechsel ${n('wechsel').length}, Abgänge ${n('abgang').length}, Positionen ${n('position').length}`];
    const mgr = id => { const p = b.playersArr.find(x => x.id === id); const m = p && b.managers.find(x => x.id === p.manager_id); return m ? ` (RLB: ${m.name})` : ''; };
    for (const l of r.log.filter(l => l.type !== 'zugang' || l.rlb_player_id)) log.push(`${l.type}: ${l.name}${l.club_from ? ' ' + l.club_from : ''}${l.club_to ? ' → ' + l.club_to : ''}${l.pos_from ? ` ${l.pos_from} → ${l.pos_to}` : ''}${mgr(l.rlb_player_id)}`);
    const weg = await S.rlbLeavers(await D.base());
    log.push(weg.length ? `RLB-Spieler in keinem Bundesliga-Kader mehr: ${weg.map(w => w.player.name).join(', ')}` : 'Alle aktiven RLB-Spieler stehen in einem Bundesliga-Kader');
    await setSetting('kader_kicker_20261110', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'st9_gebote_abschluss_20261110', title: 'Spieltag 9: Gebote aus dem Blog (Arbi, Pädi, Mike) übernehmen, zuteilen, kicker-Werte neu einlesen und abschliessen (Auftrag Roman 10.11.2026)', run: async userId => {
    const D = await import('./data'); const BI = await import('./blog-import'); const K = await import('./kicker'); const { roundCheck } = await import('./rundencheck');
    const log = []; const round = await one("select * from rounds where type='regulaer' and matchday=9");
    if (!round) throw new Error('Spieltag 9 fehlt');
    if (round.status === 'final') { log.push('Spieltag 9 ist schon abgeschlossen – nichts geändert'); await setSetting('st9_gebote_abschluss_20261110', { at: new Date().toISOString(), log }); return { log }; }
    const text = fs.readFileSync(path.join(process.cwd(), 'db/seed/gebote-st9-2026-11-06.txt'), 'utf8');
    if (!round.bids_resolved) {
      // erst prüfen, dann schreiben: alle drei Posts müssen zulässig sein
      const { parsed } = await BI.parseBidPaste(round.id, text);
      const names = parsed.blocks.map(x => x.name).sort().join(', ');
      if (names !== 'Arbi, Mike, Pädi' || parsed.blocks.some(x => !x.ok)) throw new Error(`Gebote nicht wie erwartet gelesen: ${parsed.blocks.map(x => x.name + (x.ok ? '' : ' (' + x.problems.join('; ') + ')')).join(' · ')}`);
      for (const x of parsed.blocks) for (const n of x.notes || []) log.push(`${x.name}: ${n}`);
      try { const Archiv = await import('./blog-archiv'); await Archiv.ensureTable(); const b = await D.base(); const rounds = (await D.rounds()).filter(r => r.type === 'regulaer' && r.deadline);
        const posts = Archiv.parseBlogText(text, { defaultDate: '2026-11-06' }); if (posts.length) { const a = await Archiv.importPosts(posts, b.managers, rounds, 'Gebote ST9 (Roman 10.11.)'); log.push(`Blog-Archiv: ${a.neu} neue Posts`); } }
      catch (e) { log.push('Blog-Archiv nicht ergänzt: ' + e.message); }
      const u = await one('select * from users where id=$1', [userId]) || { id: userId, name: 'Migration' };
      const p = await BI.applyBidPaste(u, round.id, text); log.push(...p.log.map(l => 'Gebote: ' + l));
      const z = await BI.applyBids(userId, round.id); log.push(...z.log.map(l => 'Zuteilung: ' + l));
      for (const bd of await q("select b.*, m.name as m from bids b join managers m on m.id=b.manager_id where b.round_id=$1 and b.status<>'won' order by m.name, b.priority", [round.id])) log.push(`Kein Zuschlag: ${bd.m} ${bd.player_name} ${bd.price} (${bd.reason || bd.status})`);
    } else log.push('Gebote waren schon zugeteilt – nur Werte und Abschluss');
    // Neu gekaufte Spieler brauchen ihre Spieltag-9-Werte (Eventualauftrag: sie spielen in dieser Runde)
    const imp = await K.importInbox(round.matchday, { userId, auto: true }); log.push('kicker neu eingelesen: ' + K.importSummary(imp).join(', ') + (imp.errors.length ? ' · Probleme: ' + imp.errors.join(' · ') : ''));
    const b = await D.base(); const fresh = await one('select * from rounds where id=$1', [round.id]); const d = await D.roundData(fresh, b); const c = await roundCheck(fresh, b, d);
    const pts = Object.entries(d.totals).map(([id, t]) => [b.managerName[id] || id, t.punkte]).sort((x, y) => y[1] - x[1]); log.push('Punkte Spieltag 9: ' + pts.map(([n, p]) => `${n} ${p}`).join(', '));
    if (c.problems.length) { log.push('NICHT abgeschlossen, Rundencheck meldet: ' + c.problems.map(x => x.text || x).join(' · ')); }
    else { await BI.finalizeRound(userId, round.id); log.push('Spieltag 9 abgeschlossen');
      try { const rep = BI.triggerReport(round.id); if (rep) { const { waitUntil } = await import('@vercel/functions'); waitUntil(rep); log.push('Spieltagsbericht wird erstellt (Seite «Bericht»)'); } } catch (e) { log.push('Bericht bitte von Hand anstossen: ' + e.message); } }
    if (c.warnings.length) log.push('Hinweise: ' + c.warnings.map(x => x.text || x).join(' · '));
    await setSetting('st9_gebote_abschluss_20261110', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'results_club_20261124', title: 'Verein je Runde festhalten: Punkte und Zu-null früherer Runden bleiben beim damaligen Verein, auch wenn ein Spieler später wechselt', run: async () => {
    const { ensureSchema } = await import('./db'); await ensureSchema();
    const r = await q('update results r set club=p.club from players p where p.id=r.player_id and r.club is null returning r.player_id');
    const log = [`${r.length} Spielerzeilen mit dem heutigen Verein gestempelt`]; await setSetting('results_club_20261124', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'results_manager_20261124', title: 'Besitzer je Runde festhalten: Potential und Auszeichnungen rechnen nach einem Trade mit dem damaligen Besitzer', run: async () => {
    const { ensureSchema } = await import('./db'); await ensureSchema(); const log = [];
    const r = await q('update results r set manager_id=p.manager_id from players p where p.id=r.player_id and r.manager_id is null returning r.player_id'); log.push(`${r.length} Spielerzeilen mit dem heutigen Besitzer gestempelt`);
    // Trades zurückrechnen, jüngster zuerst: vor der Runde des Trades gehörte der Spieler dem jeweils anderen Manager
    for (const t of await q("select t.*, r.number from trades t join rounds r on r.id=t.round_id where t.status='done' order by t.done_at desc")) {
      const a = await q('update results x set manager_id=$1 from rounds r where r.id=x.round_id and r.number < $2 and x.player_id = any($3) returning x.player_id', [t.from_manager, t.number, t.give]);
      const c = await q('update results x set manager_id=$1 from rounds r where r.id=x.round_id and r.number < $2 and x.player_id = any($3) returning x.player_id', [t.to_manager, t.number, t.get_]);
      if (a.length + c.length) log.push(`Trade #${t.id}: ${a.length + c.length} frühere Zeilen dem damaligen Besitzer zugeordnet`); }
    await setSetting('results_manager_20261124', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'bl_stats_20261124', title: 'Saisonwerte aller Bundesliga-Spieler (auch der freien) aus den gespeicherten Spielberichten und der Auswertung Spieltag 1–3: für die Liste der freien Spieler im Transfermarkt', run: async () => {
    const K = await import('./kicker'); const Inbox = await import('./kicker-inbox'); const D = await import('./data'); const b = await D.base(); const log = [];
    for (const [md, players] of Object.entries(statsSeed || {})) { if (!/^\d+$/.test(md) || !players || typeof players !== 'object') continue; const list = Object.entries(players).map(([slug, s]) => ({ slug, team: s.team, start: s.start, assist: s.assist, tore: s.tore, karten: s.karten })); const n = await K.upsertStats(list, b, Number(md)); if (n) log.push(`Spieltag ${md}: ${n} Spieler aus der gespeicherten Auswertung`); }
    for (const r of await q("select * from rounds where type='regulaer' order by number")) { const pg = await Inbox.pages(r.matchday).catch(() => ({ matches: [] })); let n = 0;
      for (const html of pg.matches || []) { let parsed; try { parsed = K.parseMatchPage(html); } catch (e) { continue; } n += await K.upsertStats(Object.values(K.matchStats(parsed)), b, r.matchday); }
      if (n) log.push(`${r.label}: ${n} Spieler aus ${pg.matches.length} Spielberichten`); }
    if (!log.length) log.push('keine gespeicherten Spielberichte gefunden');
    await setSetting('bl_stats_20261124', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'rofe_evora_ilic_20261207', title: 'Röfe: der in der Runde gekaufte Codjo-Evora spielt statt Ilic – der Wechsel stand in der Aufstellung und gilt als Eventualauftrag (Meldung Sabine/Röfe, Auftrag Roman 07.12.2026)', run: async userId => {
    const D = await import('./data'); const BI = await import('./blog-import'); const R = await import('./rules'); const log = []; const key = 'rofe_evora_ilic_20261207';
    const fertig = async () => { await setSetting(key, { at: new Date().toISOString(), log }); return { log }; };
    // Die Runde ergibt sich aus dem Gebot: das letzte gewonnene Gebot von Röfe auf Evora
    const bid = await one("select b.* from bids b join rounds r on r.id=b.round_id join managers m on m.id=b.manager_id where m.name='Röfe' and b.status='won' and b.player_name ilike '%Evora%' order by r.number desc limit 1");
    if (!bid) { log.push('Kein gewonnenes Gebot von Röfe auf Evora gefunden – nichts geändert'); return fertig(); }
    const round = await one('select * from rounds where id=$1', [bid.round_id]); const b = await D.base(); const m = bid.manager_id;
    const neu = b.players[BI.kaufPlayerId(b, bid, round)] || b.playersArr.find(p => p.manager_id === m && p.source === 'kauf' && p.valid_from === round.number && /evora/i.test(p.name));
    if (!neu) { log.push(`${round.label}: gekaufter Spieler Evora nicht im Kader von Röfe gefunden – nichts geändert`); return fertig(); }
    const lu = await one('select * from lineups where round_id=$1 and manager_id=$2', [round.id, m]);
    if (!lu) { log.push(`${round.label}: keine Aufstellung von Röfe – nichts geändert`); return fertig(); }
    if (lu.entries[neu.id]) { log.push(`${round.label}: ${neu.name} steht schon in Röfes Aufstellung – nichts geändert`); return fertig(); }
    const ilic = Object.keys(lu.entries).map(pid => b.players[pid]).find(p => p && p.club === 'Union' && /^il+i[cć]$/i.test(p.name.trim()));
    if (!ilic) { log.push(`${round.label}: Ilic (Union) steht nicht in Röfes Aufstellung – nichts geändert`); return fertig(); }
    const punkte = async () => { const rd = await one('select * from rounds where id=$1', [round.id]); const d = await D.roundData(rd, await D.base()); return d.totals[m]; };
    const vor = await punkte();
    const sw = R.swapIn(lu.entries, ilic.id, neu, b.players, round.number);
    if (!sw || !sw.ok) { log.push(`${round.label}: ${neu.name} für ${ilic.name} ergibt keine zulässige Elf – nichts geändert, bitte von Hand prüfen`); return fertig(); }
    const frei = [...new Set([...(lu.free_in || []).filter(pid => sw.entries[pid]), neu.id])];
    await q('update lineups set entries=$1, free_in=$2, updated_at=now() where round_id=$3 and manager_id=$4', [JSON.stringify(sw.entries), frei, round.id, m]);
    await q("update bids set swap_out_player_id=coalesce(swap_out_player_id,$1), reason=concat_ws(' · ', nullif(reason,''), $2::text) where id=$3", [ilic.id, `eingewechselt für ${ilic.name} (nachgetragen 07.12.2026)`, bid.id]);
    log.push(`${round.label}: ${neu.name} für ${ilic.name} in Röfes Aufstellung, gratis (Eventualauftrag)${Object.keys(sw.changes).length ? ' · ' + Object.entries(sw.changes).map(([pid, p2]) => `${b.players[pid]?.name || pid} als ${p2}`).join(', ') : ''}`);
    // Werte des Neuen für diese Runde: fehlen sie (Import lief vor dem Zuteilen), die Runde aus dem kicker-Eingang nachlesen
    const hat = await one('select start from results where round_id=$1 and player_id=$2', [round.id, neu.id]);
    if (!hat) { try { const K = await import('./kicker'); const imp = await K.importInbox(round.matchday, { roundId: round.id, userId, auto: true }); log.push('kicker-Werte der Runde aus dem Eingang nachgelesen: ' + K.importSummary(imp).join(', ') + (imp.errors.length ? ' · Probleme: ' + imp.errors.join(' · ') : '')); }
      catch (e) { log.push(`ACHTUNG: ${neu.name} hat für ${round.label} noch keine kicker-Werte und der Eingang liess sich nicht nachlesen (${e.message}) – Rundenseite › «Runde wieder öffnen» › «Eingang erneut importieren» oder den Wert von Hand setzen`); } }
    else log.push(`${neu.name}: kicker-Werte der Runde sind vorhanden`);
    const nach = await punkte(); const zeile = t => `Punkte ${t.punkte}, Zu-null ${t.shutout}, Assists ${t.assist}, Tore ${t.tore}, Karten ${t.karten}, Team der Runde ${t.tdr}, Starts ${t.start}`;
    log.push(`Röfe ${round.label} vorher: ${zeile(vor)}`, `Röfe ${round.label} nachher: ${zeile(nach)}`);
    await audit(userId, 'lineup', { roundId: round.id, managerId: m, entries: sw.entries, grund: 'Eventualauftrag aus der Aufstellung nachgetragen (Evora für Ilic)' });
    if (round.status === 'final') { try { const rep = BI.triggerReport(round.id, { force: true }); if (rep) { const { waitUntil } = await import('@vercel/functions'); waitUntil(rep); log.push('Spieltagsbericht wird neu geschrieben (Seite «Bericht»)'); } } catch (e) { log.push('Bericht bitte von Hand neu schreiben lassen: ' + e.message); } }
    return fertig(); } },
  { key: 'ewige_rangliste', title: 'Hall of Fame: ewige Rangliste 1999/00 – 2025/26 (27 Saisons aus dem Excel)', run: async userId => { const log = []; for (const s of ewigeSeed) { const n = await HOF.importSeason(s.season, s.rows, 'Ewige Rangliste (Excel)'); log.push(`${s.season}: ${n} Plätze, Meister ${s.rows.filter(r => r.rank === 1).map(r => r.manager).join(' & ')}`); } await setSetting('ewige_rangliste', { at: new Date().toISOString(), log }); return { log }; } },
  { key: 'qa_20261009', title: 'Bereinigung 09.10.2026: doppelte Korrektur-Notizen entfernt, Positionserwerbe der Korrektur 20.09. datiert', run: async userId => {
    const log = [];
    const d = await q(`delete from corrections c using corrections c2 where c.id > c2.id and c.round_id=c2.round_id and c.manager_id is not distinct from c2.manager_id and c.text is not distinct from c2.text and c.delta::text = c2.delta::text returning c.id`);
    log.push(`${d.length} doppelte Korrektur-Notizen entfernt`);
    // «→ M ab Spieltag N» heisst: erworben in Spieltag N−1 (gilt ab der Folgerunde, Ziff. 5.2)
    const fix = [['Daghim', 'M', 1], ['Conté', 'S', 1], ['Grüll', 'M', 1], ['El Ouahdi', 'M', 2], ['Bülter', 'M', 3]];
    for (const [name, pos, md] of fix) {
      const r = await q(`update transfers t set round_id=(select id from rounds where type='regulaer' and matchday=$3), note='Zusatzposition ' || $2 || ' erworben (Korrektur 20.09.2026, Startelf Spieltag ' || $3 || ') – ' || note
        where t.type='position' and t.round_id is null and t.player_name=$1 returning t.id`, [name, pos, md]);
      if (r.length) log.push(`${name}: Zusatzposition ${pos} datiert auf Spieltag ${md}`);
    }
    await setSetting('qa_20261009', { at: new Date().toISOString(), log }); return { log };
  } },
  { key: 'jugend_20261009', title: 'Jugendstatus: Spieler in gewerteten Aufstellungen verlieren ihn (Ziff. 4.3.4)', run: async () => {
    const j = await q("update players set jugend=false where jugend and id in (select jsonb_object_keys(l.entries) from lineups l join rounds r on r.id=l.round_id where r.status='final') returning name");
    const log = [j.length ? `Jugendstatus entfernt: ${j.map(x => x.name).join(', ')}` : 'nichts zu korrigieren'];
    await setSetting('jugend_20261009', { at: new Date().toISOString(), log }); return { log };
  } },
  { key: 'bankwerte_st1_3', title: 'kicker-Werte aller Kaderspieler Spieltag 1–3 (Grundlage der Potential-Tabelle)', run: async userId => { const log = await applyStatsSeed(statsSeed, await base()); await setSetting('bankwerte_st1_3', { at: new Date().toISOString(), log }); return { log }; } },
];

/** Fehlende Schritte einspielen. Liefert [{key, title, log|error}] der jetzt gelaufenen Schritte. */
/* Die Schritte gehören zur Saison 2026/27. In einer neuen Saison (SEASON anders gesetzt, frische Datenbank) läuft keiner davon. */
const SAISON = '2026';
export async function runPending(userId = null) {
  if (String(process.env.SEASON || SAISON) !== SAISON) return [];
  const offen = []; for (const s of STEPS) if (!(await getSetting(s.key))) offen.push(s);
  if (!offen.length) return [];
  // Nur ein Lauf zur selben Zeit: öffnen zwei Admins die Seite gleichzeitig (oder lädt jemand neu, während ein Schritt läuft), wartet der zweite nicht und startet nichts
  return tx(async x => {
    const lock = await x.one('select pg_try_advisory_xact_lock(2026112401) as ok'); if (!lock.ok) return [{ key: 'läuft', title: 'Einmalige Schritte laufen gerade in einem anderen Fenster', log: ['Seite in einer Minute neu laden'] }];
    const out = [];
    // Vor Eingriffen in die Daten eine Sicherung ablegen (Admin › Werkzeuge › Sicherungen)
    try { const { createBackup } = await import('./backup'); await createBackup('vor einmaligen Schritten: ' + offen.map(s => s.key).join(', ').slice(0, 160)); } catch (e) { /* Sicherung ist Beigabe, kein Hindernis */ }
    for (const s of offen) {
      if (await getSetting(s.key)) continue;   // inzwischen von einem anderen Lauf erledigt
      // Ein Schritt, der eben gescheitert ist, wird nicht bei jedem Seitenaufruf neu versucht
      const f = await getSetting(s.key + '_fehler'); if (f && Date.now() - new Date(f.at).getTime() < 5 * 60e3) { out.push({ key: s.key, title: s.title, error: f.error + ' (nächster Versuch frühestens 5 Minuten nach dem letzten)' }); break; }
      try { const r = await s.run(userId); out.push({ key: s.key, title: s.title, log: r.log || [] }); }
      catch (e) { out.push({ key: s.key, title: s.title, error: e.message }); await setSetting(s.key + '_fehler', { at: new Date().toISOString(), error: e.message }); break; }   // spätere Schritte bauen auf früheren auf: anhalten
    }
    return out;
  });
}

/** Stand aller Schritte für die Anzeige. */
export async function status() {
  const out = [];
  for (const s of STEPS) { const d = await getSetting(s.key); const err = await getSetting(s.key + '_fehler'); out.push({ key: s.key, title: s.title, at: d?.at || null, log: d?.log || [], error: !d && err ? err.error : null }); }
  return out;
}
