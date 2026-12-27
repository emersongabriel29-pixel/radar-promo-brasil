// Carregador da contenção piloto do WhatsApp (núcleo puro em
// lib/whatsapp-destination-core.js). Padrões seguros: lista de destinos
// vazia e flag de abertura fechada — sem as duas configs, nenhum destino
// WhatsApp enfileira ou entrega, no automático, no avulso, na recorrência,
// no PUT de publicação ou no claim de fila preexistente (grupo/canal).
// Abrir a etapa é decisão de Emerson: preencher
// radar_whatsapp_pilot_destination_ids com IDs internos de promo_groups
// válidos e salvar radar_whatsapp_pilot_open=true.
import { config } from 'hatchable';
import { db } from 'lib/radar-db.js';
import {
  WHATSAPP_CHANNEL_API_KEY_CONFIG,
  WHATSAPP_CHANNEL_API_URL_CONFIG,
  WHATSAPP_CHANNEL_ENABLED_CONFIG,
  WHATSAPP_PILOT_DESTINATION_IDS_CONFIG,
  WHATSAPP_PILOT_OPEN_CONFIG,
  isWhatsappPilotOpen,
  parseWhatsappPilotDestinationIds,
} from './whatsapp-destination-core.js';

const readConfig = async (key) => {
  try { return await config.get(key); } catch { return null; }
};

export async function loadWhatsappPilotContainment() {
  const [open, ids] = await Promise.all([
    readConfig(WHATSAPP_PILOT_OPEN_CONFIG),
    readConfig(WHATSAPP_PILOT_DESTINATION_IDS_CONFIG),
  ]);
  return {
    pilotOpen: isWhatsappPilotOpen(open),
    pilotDestinationIds: parseWhatsappPilotDestinationIds(ids),
  };
}

// Canal pronto = flag do canal ligado + API configurada. A URL usa o case
// canônico minúsculo de hatchable.toml (whatsapp_channel_api_url); só
// presença/formato são checados, nunca o valor da chave.
export async function loadWhatsappChannelReady() {
  const [enabled, url, key] = await Promise.all([
    readConfig(WHATSAPP_CHANNEL_ENABLED_CONFIG),
    readConfig(WHATSAPP_CHANNEL_API_URL_CONFIG),
    readConfig(WHATSAPP_CHANNEL_API_KEY_CONFIG),
  ]);
  return {
    channelEnabled: String(enabled ?? '').trim().toLowerCase() === 'true',
    channelApiConfigured: /^https:\/\//i.test(String(url || '').trim())
      && String(key || '').trim().length >= 16,
  };
}

// Recusa registrada em activity_log (visível no painel), sem ID externo,
// telefone ou segredo. Falha ao registrar não muda a recusa.
export async function recordWhatsappRefusal(accountId, { code, entry, offerId, groupId, destinationType, publicationId, scheduleId } = {}) {
  try {
    await db.query(
      "INSERT INTO activity_log(account_id,event_type,title,details,status) VALUES($1,'WHATSAPP_PILOT_REFUSED','WhatsApp recusado pela contenção piloto',$2,'BLOCKED')",
      [accountId, [
        'code=' + String(code || 'WHATSAPP_PILOT_REFUSED'),
        'entry=' + String(entry || 'unknown'),
        offerId ? 'offer=' + offerId : '',
        groupId ? 'group=' + groupId : '',
        destinationType ? 'type=' + destinationType : '',
        publicationId ? 'publication=' + publicationId : '',
        scheduleId ? 'schedule=' + scheduleId : '',
      ].filter(Boolean).join(' ')],
    );
  } catch (error) {
    console.error('[whatsapp-pilot] activity_log da recusa falhou', JSON.stringify({
      accountId, code, entry, error: String(error?.code || error?.name || 'ERROR').slice(0, 60),
    }));
  }
}
