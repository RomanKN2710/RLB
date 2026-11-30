import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { textAusAntwort, fehlerText } from '../src/lib/bericht-antwort.js';

const msg = (stop_reason, blocks, extra = {}) => ({ stop_reason, content: blocks, ...extra });
const denk = { type: 'thinking', thinking: '', signature: 'x' };
describe('Spieltagsbericht: Antwort des Modells', () => {
  test('vollständige Antwort: Text ohne den Denkblock', () => { assert.equal(textAusAntwort(msg('end_turn', [denk, { type: 'text', text: '## Die Lage\n\nText. ' }])), '## Die Lage\n\nText.'); });
  test('abgeschnittene Antwort wird nicht als Bericht gespeichert', () => { assert.throws(() => textAusAntwort(msg('max_tokens', [denk, { type: 'text', text: '## Die Lage\n\nDer Satz bricht mitten im' }])), /abgeschnitten/); });
  test('Längenlimit schon beim Nachdenken erreicht: klare Meldung statt «Leere Antwort»', () => { assert.throws(() => textAusAntwort(msg('max_tokens', [denk])), /Längenlimit erreicht, bevor der Text begann/); });
  test('Ablehnung nennt die Begründung', () => { assert.throws(() => textAusAntwort(msg('refusal', [], { stop_details: { type: 'refusal', category: null, explanation: 'Grund' } })), /abgelehnt \(Grund\)/); });
  test('leere Antwort nennt den Stoppgrund', () => { assert.throws(() => textAusAntwort(msg('end_turn', [denk])), /Leere Antwort des Modells \(Stopp: end_turn\)/); });
});

describe('Spieltagsbericht: Fehler der Claude-API in Klartext', () => {
  class APIError extends Error { constructor(m, status) { super(m); this.status = status; } }
  class APIUserAbortError extends APIError {} class AuthenticationError extends APIError {} class PermissionDeniedError extends APIError {} class NotFoundError extends APIError {}
  class RateLimitError extends APIError {} class BadRequestError extends APIError {} class APIConnectionError extends APIError {} class APIConnectionTimeoutError extends APIConnectionError {} class InternalServerError extends APIError {}
  const A = { APIError, APIUserAbortError, AuthenticationError, PermissionDeniedError, NotFoundError, RateLimitError, BadRequestError, APIConnectionError, APIConnectionTimeoutError, InternalServerError };
  test('Schlüssel ungültig', () => { assert.match(fehlerText(new AuthenticationError('invalid x-api-key', 401), A), /ANTHROPIC_API_KEY in Vercel prüfen/); });
  test('Zeitlimit (Abbruch durch die App)', () => { assert.match(fehlerText(new APIUserAbortError('Request was aborted.'), A), /Zeitlimit/); });
  test('abgelehnte Anfrage behält die Meldung der API (z. B. Guthaben aufgebraucht)', () => { assert.match(fehlerText(new BadRequestError('Your credit balance is too low', 400), A), /lehnt die Anfrage ab: Your credit balance is too low/); });
  test('Limit', () => { assert.match(fehlerText(new RateLimitError('rate limited', 429), A), /Limit erreicht/); });
  test('Zeitüberschreitung der Verbindung zählt als nicht erreichbar', () => { assert.match(fehlerText(new APIConnectionTimeoutError('timeout'), A), /nicht erreichbar/); });
  test('Serverfehler nennt den Status', () => { assert.match(fehlerText(new InternalServerError('overloaded', 529), A), /\(529\)/); });
  test('eigene Meldungen bleiben unverändert', () => { assert.equal(fehlerText(new Error('Der Bericht wurde abgeschnitten'), A), 'Der Bericht wurde abgeschnitten'); assert.equal(fehlerText(new Error('x')), 'x'); });
});
