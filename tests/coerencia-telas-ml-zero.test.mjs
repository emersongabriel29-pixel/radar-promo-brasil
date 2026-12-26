// Frente C dos bloqueios pré-religamento (auditoria 2026-12-26 §§1,2,7,8):
// Mercado Livre zero explícito (conectado sem coletor, fora do piloto) e
// coerência das telas com o modelo automático sem avaliação humana.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const radar = fs.readFileSync(new URL('../public/radar.js', import.meta.url), 'utf8');
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('Mercado Livre aparece como contribuição zero sem coletor, fora do piloto', () => {
  assert.ok(radar.includes('contribui zero ofertas e fica fora do piloto'));
  assert.ok(radar.includes('Contribuição zero · sem coletor'));
  assert.ok(radar.includes('API conectada · contribuição zero (sem coletor)'));
  assert.ok(radar.includes('Fora do piloto: mesmo conectado, o Mercado Livre não tem coletor'));
  assert.ok(radar.includes('coletor com preço oficial e link de afiliado no fluxo automático'));
  // Pill do ML nunca verde ("live") enquanto a contribuição for zero.
  assert.ok(radar.includes("var cls=item.id==='MERCADOLIVRE'?'warn'"));
  assert.ok(radar.includes("item.id!=='MERCADOLIVRE'&&(item.status==='VALIDATED'"));
});

test('sem botões/textos de aprovação humana nas telas do modelo automático', () => {
  for (const banned of [
    'Classificar e aprovar',
    'Revisar e liberar fila',
    "status('offer','\" + o.id + \"','APPROVED')\">Aprovar</button>",
    'reviewOffer(',
    'Buscar e importar ofertas para revisão manual',
    'Desconto mínimo para importar',
    'Comissão mínima para importar',
    'Avaliação mínima se fornecida',
    'Aprove e confirme preço oficial',
    'Aprove primeiro as ofertas',
  ]) {
    assert.ok(!radar.includes(banned), `texto de aprovação humana restou: ${banned}`);
  }
  // Override humano continua existindo só como tal no backend.
  const data = read('../api/data.js');
  assert.match(data, /override/i);
});

test('Central não afirma 24/7 ativo com coleta/publicação desligadas', () => {
  assert.ok(!radar.includes('"24/7 ativo"'));
  assert.ok(radar.includes('coleta e publicação desligadas'));
  // Site/App não aparecem sempre "Configurado".
  assert.ok(radar.includes('Somente leitura · ver estado real'));
});

test('Consumo de IA sem handlers inline mortos sob CSP', () => {
  assert.doesNotMatch(radar, /\s(?:onclick|onchange|oninput|onsubmit)\s*=\s*["']/i);
  assert.ok(radar.includes('data-change="loadAIUsage"'));
  assert.ok(radar.includes('data-action="loadAIUsage()"'));
});

test('rotas admin de IA exigem papel admin, não member global', async () => {
  const usage = await import('../api/admin/ai-usage.js');
  const ollama = await import('../api/admin/ollama.js');
  assert.equal(usage.access, 'admin');
  assert.equal(ollama.access, 'admin');
});
