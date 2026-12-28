import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const radar=fs.readFileSync('public/radar.js','utf8'), index=fs.readFileSync('pages/index.js','utf8'), css=fs.readFileSync('public/radar-panel-v6.css','utf8');
test('faixa de saúde em todas as abas, selo seco/real',()=>{
  assert.ok(radar.includes('function healthStrip()')); assert.ok(radar.includes('var head=healthStrip();'));
  assert.ok(radar.includes('SECO · nada envia')); assert.ok(radar.includes('REAL · envia'));
  assert.ok(radar.includes('freio 56/destino e 672 total')); assert.ok(radar.includes('America/Sao_Paulo'));
});
test('confirmação mostra impacto no todo',()=>{
  assert.ok(radar.includes('function confirmAction(msg,impact)'));
  assert.ok(radar.includes('mexer aqui altera ali')||radar.includes('Efeito no todo'));
});
test('busca global navega sem executar ação',()=>{
  assert.ok(index.includes('id="global-search"')); assert.ok(radar.includes('function globalSearch(input)'));
  assert.ok(radar.includes('function globalSearchGo(view)')); assert.ok(css.includes('.global-search-results'));
});
test('nenhuma função sai: 25 abas',()=>{
  const nav=radar.slice(radar.indexOf('var NAV = ['),radar.indexOf('];',radar.indexOf('var NAV = [')));
  assert.equal((nav.match(/^\s*\["/gm)||[]).length,25);
});
