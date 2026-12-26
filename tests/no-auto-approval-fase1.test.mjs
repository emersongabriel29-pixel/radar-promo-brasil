import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Fase 1 segura (2026-12-25), frente D: nenhum caminho automático pode
// produzir offers.status='APPROVED'. Só a aprovação humana explícita
// (PUT autenticado em api/data.js) aprova. Sem isso, o gate de entrega da
// frente A (APPROVED/PUBLISHED + preço oficial ≤24h) seria furado na origem.
const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const ingestion = read('lib/ingestion.js');
const shopeeJob = read('api/jobs/shopee.js');
const aliReview = read('api/jobs/aliexpress-review.js');
const extensionJob = read('api/jobs/extension-autopublish.js');

test('ingestão: auto_approve ignorado (trava dura), oferta nasce PENDING', () => {
  assert.doesNotMatch(ingestion, /auto_approve\s*&&/);
  assert.doesNotMatch(ingestion, /\?'APPROVED':'PENDING'/);
  assert.match(ingestion, /score,'PENDING',message\(v\)/);
});

test('job Shopee: oferta nasce PENDING, VALIDATED é só validação técnica', () => {
  assert.doesNotMatch(shopeeJob, /\?'PENDING':'APPROVED'/);
  assert.match(shopeeJob, /fp,'PENDING',adultReviewRequired\?'NEEDS_REVIEW':'VALIDATED'/);
});

test('job AliExpress review: valida sem aprovar e registra espera de aprovação humana', () => {
  assert.doesNotMatch(aliReview, /UPDATE offers SET status='APPROVED'/);
  assert.match(aliReview, /UPDATE offers SET validation_status='VALIDATED'/);
  assert.match(aliReview, /AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL/);
  // Não reprocessa quem já aguarda o humano (senão ocupa o LIMIT do ciclo).
  assert.match(aliReview, /NOT LIKE '%AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL%'/);
  assert.doesNotMatch(aliReview, /result\.approved\+\+/);
});

test('job extension-autopublish: valida sem aprovar, mesmo com opt-in ligado', () => {
  assert.doesNotMatch(extensionJob, /UPDATE offers o SET status='APPROVED'/);
  assert.match(extensionJob, /UPDATE offers o SET validation_status='VALIDATED'/);
  assert.match(extensionJob, /AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL/);
  assert.match(extensionJob, /NOT LIKE '%AUTO_VALIDATED_AWAITING_HUMAN_APPROVAL%'/);
  assert.doesNotMatch(extensionJob, /result\.approved=/);
});

test('nenhum escritor automático de APPROVED em lib/ e api/ (só leitura/comentário)', () => {
  const root = new URL('../', import.meta.url).pathname;
  const offenders = [];
  const walk = dir => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const rel = join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.js')) {
        const src = read(rel);
        // Escrita: UPDATE offers ... SET status='APPROVED' ou ternário de insert.
        if (/UPDATE offers( o)? SET status='APPROVED'/.test(src)) offenders.push(rel);
        // Ternário de status em insert (ex.: x?'PENDING':'APPROVED'). O
        // validation:'APPROVED' de api/automation/simulate.js é só resposta
        // JSON de simulação, sem escrita em offers — fora do escopo.
        if (/'PENDING':'APPROVED'|'APPROVED':'PENDING'/.test(src)) offenders.push(rel);
      }
    }
  };
  walk('lib');
  walk('api');
  assert.deepEqual(offenders, []);
});

test('aprovação humana continua existindo (PUT autenticado em api/data.js)', () => {
  const data = read('api/data.js');
  assert.match(data, /entity==='offer'&&status==='APPROVED'/);
  assert.match(data, /allowed=\{offer:\['APPROVED'/);
});
