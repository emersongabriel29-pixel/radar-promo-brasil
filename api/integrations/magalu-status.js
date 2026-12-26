import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { magaluToken } from 'lib/direct-connectors.js';

export const access = 'member';
export const methods = ['GET', 'POST'];

async function accountFor(member) {
  return (await db.query("SELECT id FROM accounts WHERE owner_member_id=$1 AND status='ACTIVE' LIMIT 1", [String(member.id)])).rows[0];
}
const fromB64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
async function tenantFor(accountId) {
  const row=(await db.query("SELECT credentials_enc,nonce FROM marketplace_api_credentials WHERE account_id=$1 AND marketplace='MAGALU' LIMIT 1",[accountId])).rows[0];
  if(!row)return '';
  const candidates=[String(await config.get('API_CREDENTIALS_MASTER_KEY')||''),String(await config.get('CONNECTOR_ENCRYPTION_KEY')||'')].filter((value,index,array)=>value.length>=32&&array.indexOf(value)===index);
  for(const raw of candidates){
    try{
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw+'|radar-marketplace-credentials|'+accountId+'|MAGALU'));
      const key=await crypto.subtle.importKey('raw',digest,{name:'AES-GCM'},false,['decrypt']);
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(row.nonce)},key,fromB64(row.credentials_enc));
      const credentials=JSON.parse(new TextDecoder().decode(plain));
      return String(credentials.tenantId||'').trim();
    }catch{}
  }
  throw Object.assign(new Error('Não foi possível abrir as credenciais Magalu existentes. Verifique as chaves mestras do Radar.'),{status:412});
}

export default async function handler(req, res) {
  if (!req.member) return res.status(401).json({ error: 'Entre para consultar a conexão Magalu.' });
  try {
    const account = await accountFor(req.member);
    if (!account) return res.status(412).json({ error: 'Abra o painel uma vez para criar sua conta.' });
    const row = (await db.query("SELECT status,expires_at AS \"expiresAt\",updated_at AS \"updatedAt\",last_error AS \"lastError\" FROM marketplace_connections WHERE account_id=$1 AND marketplace='MAGALU' LIMIT 1", [account.id])).rows[0] || null;
    const connected = row?.status === 'ACTIVE';
    const apiFailed = Boolean(row?.lastError);
    const requestedScopes = String(await config.get('MAGALU_SCOPES') || 'open:portfolio-skus-seller:read open:portfolio-prices-seller:read open:portfolio-stocks-seller:read').split(/\s+/).filter(Boolean);
    const tenantId = await tenantFor(account.id) || String(await config.get('MAGALU_TENANT_ID') || '').trim();
    if (req.method === 'GET') {
      return res.json({
        provider: 'MAGALU',
        status: !row ? 'NOT_CONNECTED' : connected && apiFailed ? 'CONNECTED_API_ERROR' : row.status,
        connectionStatus: connected ? 'CONNECTED' : (row?.status || 'NOT_CONNECTED'),
        apiStatus: !connected ? 'NOT_TESTED' : apiFailed ? 'ERROR' : 'NOT_CONFIRMED',
        requestedScopes,
        scopeGrantVerified: false,
        tenantIdConfigured: Boolean(tenantId),
        tenantIdFormat: tenantId ? (tenantId.startsWith('GENPUB.') ? 'GENPUB' : 'configured') : 'missing',
        expiresAt: row?.expiresAt || null,
        updatedAt: row?.updatedAt || null,
        lastError: row?.lastError || '',
        credentialValuesExposed: false,
        documentation: 'https://developers.magalu.com/docs/first-steps/create-an-application/authentication-authorization/index.html',
        scopeDocumentation: 'https://developers.magalu.com/docs/apis/products/overview/index.html'
      });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
    if (String(req.body?.action || 'test') !== 'test') return res.status(400).json({ error: 'Ação inválida. Use test.' });
    if (!tenantId) {
      const message = 'O OAuth está conectado, mas falta o Tenant ID da conta seller. Abra Integrações > Magalu > Atualizar chaves API e informe o Tenant ID no campo próprio; o Radar o armazenará criptografado por conta. A API de produtos exige o cabeçalho X-Tenant-Id. Não use Client ID, API Key ID ou número de pedido como Tenant ID.';
      await db.query("UPDATE marketplace_connections SET last_error=$1,updated_at=now() WHERE account_id=$2 AND marketplace='MAGALU'", [message, account.id]);
      return res.status(412).json({ provider: 'MAGALU', status: 'API_TEST_BLOCKED_CONFIGURATION', connectionStatus: 'CONNECTED', apiStatus: 'NOT_TESTED', requiredConfiguration: 'MAGALU_TENANT_ID', requiredHeader: 'X-Tenant-Id', oauthRefresh: 'NOT_ATTEMPTED', error: message, publicationEnabled: false });
    }
    const token = await magaluToken(account.id, { forceRefresh: true });
    const response = await fetch('https://api.magalu.com/seller/v1/portfolios/skus', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'X-Tenant-Id': tenantId },
      signal: AbortSignal.timeout(15000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = response.status === 403
        ? 'OAuth renovado, mas a API de SKUs recusou o acesso (403). O escopo open:portfolio-skus-seller:read é necessário; confirme no cliente ID Magalu que ele está habilitado/aprovado e que o consentimento foi concedido pela conta da loja (seller), não apenas por uma conta pessoal. O Radar ainda não consegue confirmar os escopos efetivamente concedidos pelo token.'
        : response.status === 401
          ? 'OAuth renovado, mas a API de SKUs não aceitou o token (401). Confira o cliente OAuth, a conta autorizada e reconecte somente se as credenciais ou o consentimento estiverem incorretos.'
          : 'A API oficial de SKUs respondeu HTTP ' + response.status + '.';
      await db.query("UPDATE marketplace_connections SET last_error=$1,updated_at=now() WHERE account_id=$2 AND marketplace='MAGALU'", [message, account.id]);
      return res.status(response.status === 401 || response.status === 403 ? 502 : response.status).json({ provider: 'MAGALU', status: 'API_TEST_FAILED', connectionStatus: 'CONNECTED', apiStatus: 'ERROR', oauthRefresh: 'SUCCESS', httpStatus: response.status, providerErrorCode: typeof data.slug === 'string' ? data.slug.slice(0, 80) : null, requiredHeader: 'X-Tenant-Id', requiredScope: 'open:portfolio-skus-seller:read', scopeGrantVerified: false, error: message, publicationEnabled: false });
    }
    const results = Array.isArray(data) ? data : Array.isArray(data.results) ? data.results : Array.isArray(data.data) ? data.data : [];
    await db.query("UPDATE marketplace_connections SET status='ACTIVE',last_error='',updated_at=now() WHERE account_id=$1 AND marketplace='MAGALU'", [account.id]);
    return res.json({
      provider: 'MAGALU',
      status: 'VALIDATED',
      oauthRefresh: 'SUCCESS',
      apiEndpoint: '/seller/v1/portfolios/skus',
      httpStatus: response.status,
      sampleCount: results.length,
      readOnly: true,
      publicationEnabled: false,
      note: 'OAuth renovado e consulta oficial de SKUs concluída. Isto valida a API seller, não a API do programa Parceiro Magalu nem rastreamento de comissão.'
    });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return res.status(status).json({
      provider: 'MAGALU',
      status: error?.code === 'MAGALU_NOT_CONNECTED' ? 'NOT_CONNECTED' : 'ERROR',
      error: error?.message || 'Não foi possível validar a conexão Magalu.',
      publicationEnabled: false
    });
  }
}