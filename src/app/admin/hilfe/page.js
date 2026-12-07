import Link from 'next/link';
import { getUser } from '@/lib/auth';
import * as D from '@/lib/data';
import { fmtDt } from '@/components/ui';
export const dynamic = 'force-dynamic';

/* Hilfe fuer Admins: der Ablauf eines Spieltags als Checkliste, Fehlerbilder mit Loesung und wo was zu finden ist.
   Bewusst kurz – wer neu dazukommt, soll damit einen Spieltag ohne Rueckfragen auswerten koennen. */
const SCHRITTE = [
  ['Vor der Deadline (Freitag)', 'Nichts zu tun. Manager stellen in der App auf oder schicken Aufstellung und Gebote per Mail an den Blog. Die Deadline (90 Minuten vor Anpfiff) setzt die App selbst aus dem Spielplan.'],
  ['1 · Aufstellungen und Gebote', 'Nach der Deadline den Blog öffnen, alles markieren und kopieren (auch die Handy-Ansicht geht). Auf der Rundenseite in Schritt 1 einfügen (oder «Aus dem Blog laden» versuchen: die App liest den Blog dann selbst), «Vorschau» – jede Zeile sollte «zulässig» sein. Dann «Alles Zulässige übernehmen». Danach unten «Vorschau Auflösung» und «Zuteilen & veröffentlichen». Wer nichts gepostet hat, spielt mit der Elf der Vorrunde.'],
  ['2 · kicker-Daten', 'Nach dem letzten Spiel auf dem Handy (Firefox mit Tampermonkey-Skript) die neun kicker-Seiten «Aufstellung» und die «Elf des Tages» öffnen. Jede Seite wird sofort importiert, unten auf der kicker-Seite erscheint die Bestätigung. Ohne Handy: Quelltext der Seiten in Schritt 2 einfügen.'],
  ['3 · Auswerten und abschliessen', 'Rundencheck lesen: «ok» oder nur Hinweise heisst fertig. Falls nötig Korrektur buchen. Dann «Runde abschliessen (final)» – der Spieltagsbericht entsteht von selbst.'],
];
const FEHLER = [
  ['Vorschau: Aufstellung «zu wenige Spieler» oder Name «nicht im Kader»', 'Meist ein Tippfehler im Blog. Einfachster Weg: den Text direkt im Einfügefeld korrigieren (z. B. den Namen so schreiben wie im Kader) und nochmals «Vorschau». Ein Spieler, auf den der Manager in dieser Runde bietet, ist kein Fehler: die Vorschau vermerkt beim bisherigen Spieler, wer bei Zuschlag für ihn spielt, und das Zuteilen wechselt den Neuen gratis ein. Oder die Elf von Hand speichern: Rundenseite › «Aufstellungen & Spielerwerte» aufklappen › «Aufstellung bearbeiten» › Manager.'],
  ['Vorschau: Gebot «keine Entlassung genannt» oder unklar', 'Die Mail nochmals lesen. Ist klar, was gemeint ist, den Satz im Einfügefeld eindeutig machen, z. B. «Biete Potulski, Mainz, V, 2.- und entlasse Dallinga. Ihn für Claude-Maurice einwechseln.», dann «Vorschau». Oder das Gebot selbst erfassen: Transfermarkt › «Gebot erfassen für:» › Manager. Bei echten Zweifeln beim Manager nachfragen.'],
  ['Vorschau: ein Spieler «ist erst geboten: wen ersetzt er bei Zuschlag?»', 'Der Manager nennt in seiner Elf einen Spieler, auf den er in dieser Runde bietet, und es ist nicht eindeutig, wer dafür rausgeht. Im Einfügefeld den Wechsel ausschreiben, zum Beispiel «Evora für Ilic», dann nochmals «Vorschau». Bei Zuschlag spielt der Neue gratis, ohne Zuschlag bleibt der bisherige Spieler.'],
  ['Vorschau: Hinweis «Zeile mit Zahl, aber kein Gebot gelesen»', 'Die App hat in dieser Zeile einen Preis gefunden, aber keinen Spieler. Die Zeile im Einfügefeld so schreiben: Position, Spieler, Verein, Preis (z. B. M Weiser, Bremen, 2.-), dann nochmals «Vorschau».'],
  ['Vorschau: Zeile «Übersprungen»', 'Posts für eine andere Runde, von vor der letzten Deadline oder mit Geboten, die schon in der Vorrunde gewertet wurden. Stimmt das, ist nichts zu tun. Gehört ein Post doch zu dieser Runde, den Titel im Einfügefeld anpassen.'],
  ['Auflösung: «Budget reicht nicht mehr» oder «Keine weitere Entlassung genannt»', 'Die App zählt das Kaufbudget über alle Zuschläge eines Managers und verlangt je Zuschlag eine eigene Entlassung. Was nicht mehr passt, fällt weg und geht an den nächsten Bieter. Nichts zu tun.'],
  ['Auflösung: «Los nötig»', 'Zwei gleich hohe Gebote von Managern mit demselben Tabellenplatz. Los ziehen. Hat die App den Falschen gewählt: «Auflösung zurücksetzen», beim Verlierer des Loses den Spieler aus dem Gebot nehmen (Transfermarkt › «Gebot erfassen für:»), neu zuteilen.'],
  ['Gebote falsch aufgelöst', 'Rundenseite › Schritt 1 › «Auflösung zurücksetzen» (nur solange die Runde nicht final ist). Korrigieren, dann neu zuteilen.'],
  ['kicker: «Name prüfen»', 'kicker schreibt den Spieler anders. Unter Kader & Trades beim Spieler die kicker-Kennung setzen (letzter Teil der kicker-Adresse), dann «Eingang erneut importieren».'],
  ['kicker: «Spiel fehlt»', 'Diese Aufstellungsseite fehlt im Eingang. Die Seite auf dem Handy nochmals öffnen (Reiter «Aufstellung», nicht Spielbericht).'],
  ['Skript meldet «kein Bundesliga-Spiel» oder «steht nicht im Bundesliga-Spielplan»', 'Die Seite gehört zu Pokal, Champions League, 2. Liga oder einer anderen Saison. Sie wird nicht gespeichert. Nichts zu tun.'],
  ['Skript meldet «VORLÄUFIG» / Rundencheck: Seite «kam vor Spielende»', 'Die kicker-Seite wurde vor dem Abpfiff geöffnet und zeigt einen Zwischenstand. Nach dem Spiel dieselbe Seite nochmals öffnen, dann stimmt es.'],
  ['kicker-Import meldet «zwei kicker-Spieler passen»', 'Zwei Spieler mit demselben Nachnamen im selben Verein. Unter Kader & Trades beim Spieler die kicker-Kennung des richtigen setzen, dann «Eingang erneut importieren».'],
  ['kicker: «Elf des Tages fehlt»', 'Die Elf ist bei kicker oft erst am Montag da. Später nochmals öffnen. Notfalls die elf Namen in Schritt 3 von Hand eintragen.'],
  ['Skript meldet rot «fehlgeschlagen»', '«nochmals senden» tippen. Hilft das nicht: Seite neu laden. Klappt es weiterhin nicht, den Quelltext am Computer einfügen.'],
  ['Der Spieltagsbericht fehlt (auf der Seite «Bericht» steht «folgt»)', 'Der Bericht entsteht nach dem Abschluss von selbst und braucht ein bis drei Minuten. Fehlt er danach: Seite «Bericht» › «Bericht erstellen». Klappt es nicht, steht dort in Rot der Grund (zum Beispiel ein Zeitlimit oder ein Problem mit dem Schlüssel der Claude-API); einfach nochmals anstossen. Am nächsten Morgen versucht es die App bis zu zweimal von selbst, und die Karte «Zustand der App» meldet fehlende Berichte.'],
  ['Wert eines Spielers stimmt nicht', 'Rundenseite › «Aufstellungen & Spielerwerte» aufklappen und korrigieren. Die Zeile wird gesperrt, ein neuer Import überschreibt sie nicht – weder auf der Rundenseite noch über «Importieren» in der Übersicht.'],
  ['Meldung: Runde ist abgeschlossen, zuerst wieder öffnen', 'Abgeschlossene Runden sind gesperrt. Rundenseite › Schritt 3 › «Runde wieder öffnen», kurz den Grund angeben (steht im Protokoll), ändern, wieder «Runde abschliessen (final)».'],
  ['Etwas ist komisch und keiner weiss warum', '«Datenabzug (JSON)» auf der Admin-Seite herunterladen und an Roman schicken.'],
];
const SONST = [
  ['Spieler verlässt die Bundesliga', 'Admin › Kader & Spielerpool › «Abgang» beim Spieler. Der Wert wird dem Kaufbudget gutgeschrieben (Ziff. 7.4).'],
  ['Gebot für einen Manager erfassen (z. B. aus einer Mail)', 'Transfermarkt › oben «Gebot erfassen für:» › Manager wählen. Wie im Formular der Manager: mehrere Gebote, Spieler in Reihenfolge, «höchstens N», Entlassungen und Eventualaufträge.'],
  ['Spielerpool aktuell halten', 'Der Pool wird mit jedem kicker-Import nachgeführt (wer im Spielbericht steht, ist im Kader). Nach der Wintertransferzeit bei kicker die 18 Seiten «Kader» im Browser speichern und unter Admin › Kader & Spielerpool › «Gespeicherte kicker-Kaderseiten hochladen» auswählen. «Alle 18 Kader jetzt von kicker laden» geht nur, wenn kicker den Abruf zulässt.'],
  ['Wer hat was geändert?', 'Admin › Werkzeuge › «Protokoll»: die letzten 300 Änderungen an Aufstellungen, Werten, Korrekturen, Geboten, Runden, Kadern, Buchungen und Konten, nach Art filterbar.'],
  ['Spieler wechselt innerhalb der Bundesliga den Verein', 'Nichts zu tun: beim nächsten kicker-Import erkennt die App den Spieler an seiner kicker-Kennung und stellt den Verein um (Meldung «Vereinswechsel»). Frühere Runden zählen weiter mit dem alten Verein. Von Hand geht es unter Kader & Trades.'],
  ['Verlegtes Spiel (Nachtrag)', 'Admin › Werkzeuge: das Spiel «Als Nachtragsrunde abspalten». Die Spieler der beiden Vereine gelten in der regulären Runde als «kein Spiel in dieser Runde». Wird das Spiel nachgeholt, die kicker-Seite wie gewohnt öffnen: die Werte gehen in die Nachtragsrunde, mit den dann gültigen Aufstellungen.'],
  ['Kauf oder Gebühr ausserhalb der Gebote', 'Admin › Kader & Spielerpool › «Manueller Kauf / Buchung».'],
  ['Zusatzposition von Hand', 'Kader & Trades › beim Spieler «+M» usw. Die App erkennt Positionen sonst selbst aus der kicker-Startelf (gilt ab der Folgerunde). Eine von Hand entfernte Zusatzposition bleibt entfernt, auch nach dem nächsten Import.'],
  ['Trade', 'Die beiden Manager erledigen das unter «Kader & Trades» selbst (Vorschlag und Annahme). Admins sehen alles dort. «Rückgängig» (bei Veto-Mehrheit) stellt auch die Aufstellungen der offenen Runde wieder her.'],
  ['Bezeichnung einer Runde ändern', 'Rundenseite › Schritt 3 › Feld «Bezeichnung» › «Bezeichnung speichern». Das Team der Runde hat seinen eigenen Knopf «Team der Runde speichern».'],
  ['Neues Konto, Passwort vergessen', 'Admin › Konten & Einstellungen. Startpasswort setzen. Der Manager muss es beim ersten Login ersetzen; bis dahin erreicht er nur die Konto-Seite. Ein neues Startpasswort meldet ihn auf allen Geräten ab. Nach acht Fehlversuchen ist das Konto 15 Minuten gesperrt.'],
  ['Zustand der App', 'Ganz oben auf der Admin-Seite steht die Karte «Zustand der App»: letzter Spielplan-Sync, kicker-Kader, überfällige Runden, Sicherung, Grundregeln (Budget, Kadergrösse, doppelte Spieler). Rot heisst: hier ist etwas zu erledigen.'],
  ['E-Mails der App einrichten', 'In Vercel die Variablen RESEND_API_KEY (Schlüssel des Maildienstes Resend) und MAIL_FROM (Absender) setzen. Dann erinnert die App am Morgen des Deadline-Tags Manager ohne gespeicherte Aufstellung, meldet den Abschluss einer Runde, schickt den Admins Meldungen und bietet auf der Anmeldeseite «Passwort vergessen?» an. Jeder kann die Mails unter Konto abstellen.'],
  ['Sicherungen', 'Die App sichert jede Nacht alle Spieldaten und zusätzlich vor einmaligen Datenschritten. Admin › Werkzeuge › «Sicherungen»: Liste zum Herunterladen und «Sicherung jetzt erstellen» (z. B. vor einer heiklen Korrektur).'],
  ['Deadline verschieben', 'Rundenseite › Schritt 3 › Deadline «Manuell setzen». «Aus Spielplan» stellt sie zurück.'],
  ['Saison-Endstand in die Hall of Fame', 'Admin › Hall of Fame.'],
];
export default async function Hilfe() {
  const u = await getUser(); if (!u || u.role !== 'admin') return <div className="card"><h2>Kein Zugriff</h2><p className="mini">Dieser Bereich ist der Administration vorbehalten.</p></div>;
  const open = await D.openRound();
  return (<>
    <div className="card"><div className="row between" style={{ alignItems: 'baseline' }}><div><div className="eyebrow"><Link href="/admin">Admin</Link> · Hilfe</div><h2 style={{ margin: 0 }}>So wertest du einen Spieltag aus</h2></div>
        <a className="btn sm" href="/api/handbuch">Handbuch herunterladen (PDF)</a></div>
      <p className="mini">Das Handbuch zeigt alle Schritte mit Bildern aus der App (21 Folien). Diese Seite ist die Kurzfassung.</p>
      <p className="small">Alles passiert auf der Seite der Runde: Admin › Zeile des Spieltags › «Auswerten». Die drei Schritte stehen dort untereinander. {open ? <>Offen ist gerade <b>{open.label}</b>, Deadline {fmtDt(open.deadline)}.</> : null}</p>
      <ol className="small" style={{ paddingLeft: 20 }}>{SCHRITTE.map(([t, x]) => <li key={t} style={{ marginBottom: 8 }}><b>{t}.</b> {x}</li>)}</ol>
      <p className="mini">Die App rechnet nach dem Regelwerk: Blog gilt vor der App, Gleichstand bei Geboten gewinnt der schlechtere Tabellenplatz, Eventualaufträge sind gratis (auch wenn ein Manager den gebotenen Spieler einfach schon in seiner Elf nennt), Spieler mit mehreren Positionen werden so eingesetzt, dass die Elf zulässig ist, eine Vorlage zu einem Eigentor zählt als Assist, und nummerierte Gebote («Gebot Nr. 1», «Gebot Nr. 2») gelten je für sich mit eigenem Maximum und eigener Entlassung. Das Regelwerk steht unter <Link href="/regeln">Regeln</Link>.</p></div>
    <div className="card"><div className="eyebrow">Wenn etwas nicht stimmt</div><h3>Fehlerbild und Lösung</h3>
      <div className="tbl wrap"><table><thead><tr><th className="l">Was du siehst</th><th className="l">Was du tust</th></tr></thead><tbody>{FEHLER.map(([a, b]) => <tr key={a}><td className="l small"><b>{a}</b></td><td className="l small">{b}</td></tr>)}</tbody></table></div></div>
    <div className="card"><div className="eyebrow">Gelegentlich</div><h3>Weitere Aufgaben</h3>
      <div className="tbl wrap"><table><tbody>{SONST.map(([a, b]) => <tr key={a}><td className="l small"><b>{a}</b></td><td className="l small">{b}</td></tr>)}</tbody></table></div></div>
    <div className="card"><div className="eyebrow">Einmalig</div><h3>Handy für die kicker-Seiten einrichten</h3>
      <ol className="small" style={{ paddingLeft: 20 }}>
        <li>Auf dem Android-Handy Firefox installieren, darin die Erweiterung «Tampermonkey».</li>
        <li>In Firefox unter Einstellungen › Erweitert «Links in Apps öffnen» auf «Nie» stellen, sonst öffnet sich die kicker-App.</li>
        <li>In Firefox in der RLB-App anmelden, Admin › Werkzeuge › «Tampermonkey-Skript installieren» antippen und bestätigen. Nach einer neuen Version des Skripts (zuletzt 1.3 vom 24.11.2026) hier nochmals installieren.</li>
        <li>Fertig. Ab jetzt jede kicker-Seite «Aufstellung» einfach öffnen. iPhone: Quelltext am Computer einfügen (Schritt 2, «Quelltext einfügen»).</li></ol></div>
  </>);
}
