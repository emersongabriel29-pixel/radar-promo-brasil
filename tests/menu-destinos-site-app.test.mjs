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

test('reestruturação: 25 funções, cada uma na sua aba visível', () => {
  const ids = [...navBlock.matchAll(/\["([a-z-]+)",/g)].map(m => m[1]);
  assert.equal(ids.length, 25);
  for (const id of ['dashboard','monitoring','offers','queues','templates','scheduler',
    'telegram-groups','telegram-bots','whatsapp-groups','whatsapp-connections','site','app',
    'clone','quick','curator','studio','growth','socialagent','assistant','leads','account',
    'reports','integrations','security','aiusage']) assert.ok(ids.includes(id), `aba sem ${id}`);
  for (const group of ['Operação automática','Canais de mensagem','Site e App','Clique manual avulso','Análise','Gestão'])
    assert.ok(navBlock.includes(group), `grupo sem ${group}`);
  assert.ok(!navBlock.includes('arquivado'));
  for (const fn of ['function cloneView()','function quick()','function curatorView()',
    'function studio()','function growth()','function socialAgent()',
    'function assistantView()','function leads()','function accountView()'])
    assert.ok(radar.includes(fn), `view apagada: ${fn}`);
  assert.ok(radar.includes("channels:'telegram-groups'"));
  assert.ok(!radar.includes("content:'studio'"));
  assert.ok(radar.includes('Automático é o padrão'));
  assert.ok(radar.includes('desligadas por decisão'));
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

test('sessão member/admin: login_required restaura uma vez e mostra Entrar', () => {
  const css = fs.readFileSync(new URL('../public/radar-panel-v6.css', import.meta.url), 'utf8');
  assert.ok(radar.includes('async function fetchProtected'));
  assert.ok(radar.includes("data.error==='login_required'"));
  assert.ok(radar.includes('login_url'));
  assert.ok(radar.includes('SESSION_RESTORE'));
  assert.ok(radar.includes('loginGateHTML'));
  assert.ok(radar.includes('>Entrar</a>'));
  for (const route of ['/api/admin/destinations-health', '/api/admin/ai-usage', '/api/settings/publication-scheduler'])
    assert.ok(radar.includes(`fetchProtected`) && radar.includes(route), `rota sem fetchProtected: ${route}`);
  assert.equal((radar.match(/fetchProtected\(/g) || []).length, 5);
  // segurança não afrouxa: rotas seguem member/admin no servidor
  const scheduler = fs.readFileSync(new URL('../api/settings/publication-scheduler.js', import.meta.url), 'utf8');
  const health = fs.readFileSync(new URL('../api/admin/destinations-health.js', import.meta.url), 'utf8');
  const aiUsage = fs.readFileSync(new URL('../api/admin/ai-usage.js', import.meta.url), 'utf8');
  assert.ok(scheduler.includes("access = 'member'"));
  assert.ok(health.includes("access = 'member'"));
  assert.ok(aiUsage.includes("access='admin'"));
  // responsivo: breakpoint único, drawer e toque 44px
  assert.ok(css.includes('@media(max-width:900px)'));
  assert.ok(css.includes('translateX(-105%)'));
  assert.ok(css.includes('min-height:44px'));
  assert.ok(css.includes('overflow-x:hidden'));
});
