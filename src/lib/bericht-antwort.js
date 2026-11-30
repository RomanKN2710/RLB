/* Antwort des Modells prüfen, bevor ein Spieltagsbericht gespeichert wird, und Fehler der Claude-API in Klartext übersetzen.
   Ohne Abhängigkeiten, damit beides getestet werden kann (tests/bericht.test.mjs). */

/** Text aus der Antwort; wirft, wenn die Antwort abgelehnt, abgeschnitten oder leer ist (ein halber Bericht wird nie gespeichert). */
export function textAusAntwort(msg) {
  const text = (msg?.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  if (msg?.stop_reason === 'refusal') throw new Error('Das Modell hat den Bericht abgelehnt' + (msg.stop_details?.explanation ? ` (${msg.stop_details.explanation})` : '') + ' – bitte nochmals anstossen');
  if (msg?.stop_reason === 'max_tokens') throw new Error(text ? 'Der Bericht wurde abgeschnitten (Längenlimit erreicht) und deshalb nicht gespeichert – bitte nochmals anstossen' : 'Das Modell hat das Längenlimit erreicht, bevor der Text begann – bitte nochmals anstossen');
  if (!text) throw new Error(`Leere Antwort des Modells (Stopp: ${msg?.stop_reason || 'unbekannt'}) – bitte nochmals anstossen`);
  return text;
}

/** Fehler in einen Satz für die Admins übersetzen. A = Klasse des Anthropic-SDK (trägt die Fehlerklassen); ohne sie bleibt die Meldung, wie sie ist. */
export function fehlerText(e, A) {
  const m = e?.message || String(e);
  if (!A) return m;
  const ist = K => typeof K === 'function' && e instanceof K;
  if (ist(A.APIUserAbortError)) return 'Zeitlimit: die Antwort des Modells hat zu lange gedauert – bitte nochmals anstossen';
  if (ist(A.AuthenticationError)) return 'Die Claude-API nimmt den Schlüssel nicht an: ANTHROPIC_API_KEY in Vercel prüfen';
  if (ist(A.PermissionDeniedError)) return 'Der API-Schlüssel darf dieses Modell nicht verwenden: ' + m;
  if (ist(A.NotFoundError)) return 'Die Claude-API kennt das Modell nicht: ' + m;
  if (ist(A.RateLimitError)) return 'Claude-API: Limit erreicht oder zu viele Anfragen – später nochmals anstossen';
  if (ist(A.BadRequestError)) return 'Die Claude-API lehnt die Anfrage ab: ' + m;
  if (ist(A.APIConnectionError)) return 'Claude-API nicht erreichbar – später nochmals anstossen';
  if (ist(A.APIError)) return `Die Claude-API meldet einen Fehler (${e.status || 'ohne Status'}) – später nochmals anstossen: ${m}`;
  return m;
}
