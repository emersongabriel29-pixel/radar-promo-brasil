// Carregador da configuração do modo piloto (ver lib/pilot-core.js).
// Sem configuração gravada, o padrão seguro é "pilot" (teto pequeno +
// espaçamento); "live" exige radar_pilot_mode=live explícito.
import { config } from 'hatchable';
import {
  PILOT_MAX_PER_DESTINATION_DAY_CONFIG,
  PILOT_MAX_PER_TURN_CONFIG,
  PILOT_MESSAGE_SPACING_SECONDS_CONFIG,
  PILOT_MIN_ARM_DELAY_MINUTES_CONFIG,
  PILOT_MODE_CONFIG,
  parsePilotConfig,
} from './pilot-core.js';

// Sem re-export (`export {...} from`): o transform do runtime Hatchable
// (isolated-vm) rejeita essa sintaxe na escrita do arquivo.
export {
  PILOT_MAX_PER_DESTINATION_DAY_CONFIG,
  PILOT_MAX_PER_TURN_CONFIG,
  PILOT_MESSAGE_SPACING_SECONDS_CONFIG,
  PILOT_MIN_ARM_DELAY_MINUTES_CONFIG,
  PILOT_MODE_CONFIG,
  parsePilotConfig,
};

export async function loadPilotConfig() {
  const read = async (key) => {
    try { return await config.get(key); } catch { return null; }
  };
  const [mode, maxPerTurn, maxPerDestinationDay, minArmDelayMinutes, messageSpacingSeconds] = await Promise.all([
    read(PILOT_MODE_CONFIG),
    read(PILOT_MAX_PER_TURN_CONFIG),
    read(PILOT_MAX_PER_DESTINATION_DAY_CONFIG),
    read(PILOT_MIN_ARM_DELAY_MINUTES_CONFIG),
    read(PILOT_MESSAGE_SPACING_SECONDS_CONFIG),
  ]);
  return parsePilotConfig({ mode, maxPerTurn, maxPerDestinationDay, minArmDelayMinutes, messageSpacingSeconds });
}
