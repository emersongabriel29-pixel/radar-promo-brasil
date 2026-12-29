// Sala de quebra somente leitura com envio simulado (2026-12-28).
// Evidência rotulada como prova de caminho, nunca prova de canal:
// nenhum destino real é exercitado aqui.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BREAK_ROOM_FIXTURES,
  EVIDENCE_LABEL,
  breakRoomReport,
  simulatedSend,
} from '../scripts/break-room-simulated-send.mjs';

test('sala de quebra: os quatro casos de quebra bloqueiam com motivo registrado', () => {
  const breaks = BREAK_ROOM_FIXTURES.filter(f => f.expectBlockedWith);
  assert.equal(breaks.length, 4);
  for (const fixture of breaks) {
    const result = simulatedSend(fixture.offer);
    assert.equal(result.sent, false, fixture.name);
    assert.equal(result.simulated, true, fixture.name);
    assert.equal(result.blocked, true, fixture.name);
    assert.ok(
      result.reasons.some(r => r.code === fixture.expectBlockedWith),
      `${fixture.name}: motivo ${fixture.expectBlockedWith} registrado`,
    );
    assert.equal(result.evidence, EVIDENCE_LABEL, fixture.name);
  }
});

test('sala de quebra: caso saudável só simula, nunca envia', () => {
  const healthy = BREAK_ROOM_FIXTURES.find(f => !f.expectBlockedWith);
  const result = simulatedSend(healthy.offer);
  assert.equal(result.blocked, false);
  assert.equal(result.sent, false);
  assert.equal(result.simulated, true);
  assert.deepEqual(result.reasons, []);
});

test('sala de quebra: relatório rotula prova de caminho, não de canal', () => {
  const report = breakRoomReport();
  assert.equal(report.evidence, 'prova-de-caminho-nao-prova-de-canal');
  assert.equal(report.cases.length, BREAK_ROOM_FIXTURES.length);
  assert.ok(report.cases.every(c => c.sent === false));
});

test('sala de quebra: fora dos caminhos de publicação, sem rede nem escrita', () => {
  const source = fs.readFileSync(
    new URL('../scripts/break-room-simulated-send.mjs', import.meta.url), 'utf8');
  // Nenhum import de coleta, fila, publicação ou atribuição.
  assert.doesNotMatch(source, /from\s+['"][^'"]*(api\/|lib\/|telegram|whatsapp|queue|fila|publica)/i);
  // Sem rede e sem escrita em disco/banco.
  assert.doesNotMatch(source, /\bfetch\s*\(|https?\.request|writeFile|createWriteStream/);
});
