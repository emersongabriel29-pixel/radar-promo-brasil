// Fases 1-2 do painel (2026-12-26): menu por Operação/Canais de mensagem/
// Site e App/Análise/
// Gestão, legado arquivado fora do menu (código/rotas preservados) e telas
// Site/App somente leitura com "sem fonte ainda" onde não há fonte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  destinationsHealth,
  SITE_URL,
  SITE_DEPLOYED_COMMIT,
  APP_VERSION,
  APK_STATUS,
} from '../lib/destinations-health.js';

const radar = fs.readFileSync(new URL('../public/radar.js', import.meta.url), 'utf8');
const navBlock = radar.slice(radar.indexOf('var NAV = ['), radar.indexOf('];', radar.indexOf('var NAV = [')));
const groupsBlock = radar.slice(radar.indexOf('var GROUPS = {'), radar.indexOf('var LABEL'));

test('menu separa Canais de mensagem de Site e App', () => {
  for (const label of ['"Central"', '"Radar"', '"Ofertas"', '"Publicações"',
    '"Telegram"', '"WhatsApp (recolhido)"', '"Site"', '"App"',
    '"Relatórios"', '"Configurações"']) {
    assert.ok(navBlock.includes(label), `menu sem ${label}`);
  }
  for (const group of ['"Operação"', '"Canais de mensagem"', '"Site e App"', '"Análise"', '"Gestão"']) {
    assert.ok(navBlock.includes(group), `menu sem grupo ${group}`);
  }
  // Ordem: Canais de mensagem e Site e App são grupos separados, nessa ordem.
  assert.ok(navBlock.indexOf('"Operação"') < navBlock.indexOf('"Canais de mensagem"'));
  assert.ok(navBlock.indexOf('"Canais de mensagem"') < navBlock.indexOf('"Site e App"'));
  assert.ok(navBlock.indexOf('"Site e App"') < navBlock.indexOf('"Análise"'));
  // Telegram/WhatsApp no grupo de canais; Site/App fora dele.
  assert.ok(navBlock.includes('["telegram", "Telegram", "TG", "Canais de mensagem"]'));
  assert.ok(navBlock.includes('["whatsapp", "WhatsApp (recolhido)", "WA", "Canais de mensagem"]'));
  assert.ok(navBlock.includes('["site", "Site", "ST", "Site e App"]'));
  assert.ok(navBlock.includes('["app", "App", "AP", "Site e App"]'));
  assert.ok(!navBlock.includes('"Destinos"'));
  assert.ok(navBlock.indexOf('"Análise"') < navBlock.indexOf('"Gestão"'));
});

test('legado saiu do menu principal mas continua no arquivo oculto', () => {
  for (const legacy of ['Modo clone', 'Curador', 'Criação rápida', 'Estúdio de IA',
    'Agente Radar Social', 'Assistente Radar', 'Tráfego', 'Gestão de leads', 'vitrine']) {
    assert.ok(!navBlock.includes(legacy), `legado no menu: ${legacy}`);
  }
  assert.ok(groupsBlock.includes('archive:'));
  for (const id of ['"clone"', '"quick"', '"curator"', '"studio"', '"growth"',
    '"socialagent"', '"assistant"', '"leads"', '"account"']) {
    assert.ok(groupsBlock.includes(id), `arquivo sem ${id}`);
  }
  // Views legadas não foram apagadas.
  for (const fn of ['function cloneView()', 'function quick()', 'function curatorView()',
    'function studio()', 'function growth()', 'function socialAgent()',
    'function assistantView()', 'function leads()', 'function accountView()']) {
    assert.ok(radar.includes(fn), `view apagada: ${fn}`);
  }
  // Hashes antigos mapeados, archive acessível por hash direto.
  assert.ok(radar.includes("channels:'telegram'"));
  assert.ok(radar.includes("groups:'telegram-groups'"));
  assert.ok(radar.includes("target!=='archive'"));
});

test('telas Site/App são somente leitura e mostram sem fonte ainda', () => {
  assert.ok(radar.includes('function siteView()'));
  assert.ok(radar.includes('function appView()'));
  assert.ok(radar.includes('/api/admin/destinations-health'));
  assert.ok(radar.includes('sem fonte ainda'));
  assert.ok(radar.includes('Somente leitura'));
});

test('destinationsHealth observa site/feed sem inventar campo sem fonte', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return {
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
      body: { cancel: async () => {} },
    };
  };
  const db = { query: async () => ({ rows: [{ total: 0 }] }) };
  const data = await destinationsHealth({ db, fetchImpl, now: () => new Date('2026-12-26T16:00:00Z') });
  assert.equal(data.readOnly, true);
  assert.equal(data.site.url, SITE_URL);
  assert.equal(data.site.home.httpStatus, 200);
  assert.equal(data.site.home.ok, true);
  assert.equal(data.site.tlsOkAtCheck, true);
  assert.equal(data.site.certificateValidUntil, null);
  assert.equal(data.site.deployedCommit, SITE_DEPLOYED_COMMIT);
  assert.equal(data.site.feedTotal, 0);
  assert.equal(data.site.visitors, null);
  assert.equal(data.site.clicks, null);
  assert.equal(data.app.version, APP_VERSION);
  assert.equal(data.app.apkStatus, APK_STATUS);
  assert.equal(data.app.apkDownloadUrl, null);
  assert.equal(data.app.feedStatus, 'empty');
  assert.deepEqual(calls.sort(), [SITE_URL + '/', SITE_URL + '/app'].sort());
});

test('falha do site vira estado honesto, não sucesso inventado', async () => {
  const fetchImpl = async () => { throw Object.assign(new Error('down'), { code: 'FETCH_FAILED' }); };
  const db = { query: async () => ({ rows: [{ total: 3 }] }) };
  const data = await destinationsHealth({ db, fetchImpl });
  assert.equal(data.site.home.ok, false);
  assert.equal(data.site.home.httpStatus, null);
  assert.equal(data.site.tlsOkAtCheck, false);
  assert.equal(data.app.feedStatus, 'live');
  assert.equal(data.app.feedTotal, 3);
});

test('rota admin exige membro, é GET e tem rate-limit', () => {
  const route = fs.readFileSync(new URL('../api/admin/destinations-health.js', import.meta.url), 'utf8');
  assert.ok(route.includes("access = 'member'"));
  assert.ok(route.includes("methods = ['GET']"));
  assert.ok(route.includes('createKeyedRateLimiter'));
  assert.ok(!route.includes('node:https') && !route.includes('node:dns'));
});
