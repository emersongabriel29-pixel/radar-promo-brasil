// Destinos Site/App — somente leitura (Fases 1-2 do painel, 2026-12-26).
//
// O site público (EC2) e o app Android leem o feed público
// GET /api/public/app-feed. Esta lib só observa: saúde HTTP do site,
// total elegível do feed (mesma elegibilidade do feed) e constantes
// conhecidas da implantação. Nada aqui publica, envia, coleta ou grava.
// Campo sem fonte automática é devolvido como null e a tela mostra
// "sem fonte ainda" — nunca inventar valor.
//
// Sem node:https/node:dns (limite do runtime Hatchable): a checagem do
// site usa fetchPublicHttps de lib/security.js (URL pública validada,
// redirect manual revalidado, timeout). Validade do certificado TLS não
// é exposta pelo fetch — fica sem fonte até existir fonte automática.

import { fetchPublicHttps } from './security.js';
import { buildPublicFeedQueries, parsePublicFeedQuery } from './public-offers-feed.js';

export const SITE_URL = 'https://radar-promo.duckdns.org';
export const SITE_APP_PAGE_URL = 'https://radar-promo.duckdns.org/app';
// Commit implantado na EC2 informado na implantação de 2026-12-26.
// Sem fonte automática ainda: atualizar aqui a cada deploy do site ou
// ligar uma fonte (ex.: endpoint de versão no site) numa fase futura.
export const SITE_DEPLOYED_COMMIT = 'f8949f8';
export const SITE_DEPLOYED_COMMIT_SOURCE =
  'commit conhecido da implantação EC2 em 2026-12-26; sem fonte automática ainda';
export const APP_VERSION = '0.5.0+8';
export const APP_VERSION_SOURCE =
  'versão da fonte Android preparada em 2026-12-26; sem fonte automática ainda';
export const APK_STATUS = 'EM_BREVE_SEM_KEYSTORE';
export const APK_STATUS_LABEL = 'Em breve — sem keystore, download não liberado';

async function checkHttp(url, fetchImpl) {
  const startedAt = Date.now();
  try {
    const response = await fetchPublicHttps(url, { fetchImpl, timeoutMs: 8000 });
    try { await response.body?.cancel(); } catch {}
    return {
      url,
      ok: response.status >= 200 && response.status < 400,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      contentType: response.headers.get('content-type') || null,
      lastModified: response.headers.get('last-modified') || null,
      error: null,
    };
  } catch (error) {
    return {
      url,
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - startedAt,
      contentType: null,
      lastModified: null,
      error: String(error?.code || error?.name || 'FETCH_FAILED').slice(0, 80),
    };
  }
}

// Total elegível do feed com a MESMA consulta do app-feed público
// (APPROVED/PUBLISHED + preço oficial OFFICIAL_API <=24h). Só leitura.
export async function feedCatalogTotal(db) {
  const queries = buildPublicFeedQueries(parsePublicFeedQuery({}));
  const count = await db.query(queries.countSql, queries.countParams);
  return Number(count.rows[0]?.total || 0);
}

export async function destinationsHealth({ db, fetchImpl = fetch, now = () => new Date() } = {}) {
  const [siteHome, siteAppPage, feedTotal] = await Promise.all([
    checkHttp(SITE_URL + '/', fetchImpl),
    checkHttp(SITE_APP_PAGE_URL, fetchImpl),
    feedCatalogTotal(db),
  ]);
  const checkedAt = now().toISOString();
  return {
    readOnly: true,
    checkedAt,
    site: {
      url: SITE_URL,
      home: siteHome,
      appPage: siteAppPage,
      // HTTPS respondeu = TLS válido no momento da checagem; a data de
      // validade do certificado não tem fonte automática (fetch não expõe).
      tlsOkAtCheck: siteHome.httpStatus != null,
      certificateValidUntil: null,
      deployedCommit: SITE_DEPLOYED_COMMIT,
      deployedCommitSource: SITE_DEPLOYED_COMMIT_SOURCE,
      feedPath: '/api/public/app-feed',
      feedTotal,
      catalogVisible: feedTotal,
      visitors: null,
      clicks: null,
      users: null,
      priceAlerts: null,
      pushSubscribers: null,
    },
    app: {
      version: APP_VERSION,
      versionSource: APP_VERSION_SOURCE,
      apkStatus: APK_STATUS,
      apkStatusLabel: APK_STATUS_LABEL,
      apkDownloadUrl: null,
      apkSha256: null,
      downloads: null,
      installs: null,
      feedPath: '/api/public/app-feed',
      feedTotal,
      feedStatus: feedTotal > 0 ? 'live' : 'empty',
      clicks: null,
    },
  };
}
