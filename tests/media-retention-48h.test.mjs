import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

test('mídia 48h: preview por padrão, apply só com config explícita', async () => {
  const lib = await read('lib/media-retention.js');
  assert.match(lib, /radar_media_retention_apply/);
  assert.match(lib, /mode: 'PREVIEW'/);
  assert.match(lib, /MEDIA_RETENTION_HOURS = 48/);
  // nunca apaga backup nem mídia de oferta ativa/fresca
  assert.match(lib, /!k\.startsWith\('backups\/'\)/);
  assert.match(lib, /NOT EXISTS/);
});

test('mídia 48h: social_posts entra nos candidatos e na limpeza (sem órfãs)', async () => {
  const lib = await read('lib/media-retention.js');
  // chave copiada para o post social não sobrevive ao objeto apagado
  assert.match(lib, /FROM social_posts sp/);
  assert.match(lib, /UPDATE social_posts SET image_storage_key=NULL/);
  assert.match(lib, /social: groups\.social\.length/);
  // post vivo nunca entra; objeto já ausente limpa a referência órfã
  assert.match(lib, /sp\.status NOT IN \('READY','SCHEDULED','RETRY','PUBLISHING','WAITING_CONFIRMATION'\)/);
  assert.match(lib, /missingObjects/);
});

test('backup interno: DELETE escopado por conta e cron desligado', async () => {
  const route = await read('api/backups.js');
  assert.match(route, /'DELETE'/);
  assert.match(route, /deleteInternalBackup\(account\.id,id\)/);
  const lib = await read('lib/backups.js');
  assert.match(lib, /backups\/' \+ accountId \+ '\//);
  assert.match(lib, /EXTERNAL_ONLY_NO_NEW_BACKUP/);
  const toml = await read('hatchable.toml');
  assert.match(toml, /# \[\[cron\]\]\n# path = "\/api\/jobs\/backup-daily"/);
});
