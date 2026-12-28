import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inventoryWhatsappDestination, previewWhatsappMessage, evaluateWhatsappRhythm,
  evaluateWhatsappConsent, isWhatsappDuplicate, evaluateWhatsappCanary, evaluateWhatsappDesign,
} from '../lib/whatsapp-design-core.js';

const group = { id: 'g1', platform: 'WHATSAPP', status: 'ACTIVE', external_id: 'x@g.us', whatsapp_destination_type: 'GROUP' };

test('contenção mantida: fora da lista nada avança', () => {
  const inv = inventoryWhatsappDestination(group, { pilotOpen: false, pilotDestinationIds: [] });
  assert.equal(inv.eligibleForDesign, false);
  assert.equal(evaluateWhatsappDesign({ group, context: {} }).stage, 'CONTAINMENT');
});
test('COMMUNITY sem entregador mesmo listada', () => {
  const inv = inventoryWhatsappDestination({ ...group, whatsapp_destination_type: 'COMMUNITY' },
    { pilotOpen: true, pilotDestinationIds: ['g1'] });
  assert.equal(inv.deliverer, null); assert.equal(inv.eligibleForDesign, false);
});
test('prévia não envia e cai pra texto', () => {
  const p = previewWhatsappMessage({ title: 'X', price: 10, store: 'Shopee' });
  assert.equal(p.sendsNothing, true); assert.match(p.text, /PRÉVIA/);
});
test('consentimento: opt-out vence, sem registro barra', () => {
  assert.equal(evaluateWhatsappConsent({}).code, 'NO_CONSENT_RECORD');
  assert.equal(evaluateWhatsappConsent({ consentedAt: '2026-12-01', optOutAt: '2026-12-02', postingPermission: true }).code, 'OPT_OUT');
});
test('ritmo: teto desenho 1/dia e silêncio noturno', () => {
  assert.equal(evaluateWhatsappRhythm({ sentToday: 1 }).code, 'DAILY_CAP_DESIGN');
  assert.equal(evaluateWhatsappRhythm({ sentToday: 0, now: new Date('2026-12-28T02:00:00Z') }).code, 'QUIET_HOURS');
});
test('duplicada suprimida 7 dias mesmo destino', () => {
  assert.equal(isWhatsappDuplicate({ canonicalKey: 'a', destinationId: 'g1',
    history: [{ canonicalKey: 'a', destinationId: 'g1', sentAt: '2026-12-27T12:00:00Z' }],
    now: new Date('2026-12-28T12:00:00Z') }), true);
});
test('canário separado só sintético, não conta entrega real', () => {
  assert.equal(evaluateWhatsappCanary({ destinationId: 'c1', canaryDestinationIds: ['c1'], synthetic: true }).countsAsRealDelivery, false);
  assert.equal(evaluateWhatsappCanary({ destinationId: 'g1', canaryDestinationIds: ['c1'], synthetic: true }).ok, false);
});
