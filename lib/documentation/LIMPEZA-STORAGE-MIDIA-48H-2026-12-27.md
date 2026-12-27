# Limpeza de storage + mídia 48h — 2026-12-27

Autorização de Emerson: apagar a fatia 1 do Hatchable (backups internos
~105 MB) e mídia de oferta exclui em 48h se não revalidada.

- `DELETE /api/backups?id=` (member, escopo da conta): remove objetos via
  SDK storage (partes + manifesto ou .json legado) só sob
  `backups/<account_id>/`, apaga o registro e grava security_event.
- Cron `backup-daily` removido do hatchable.toml; job nunca inicia backup
  novo (`EXTERNAL_ONLY_NO_NEW_BACKUP`), só retoma em andamento quando a
  rotina externa chama. Backup definitivo: externo com rotação (14
  diárias locais + 4 semanais no Drive); geração sob demanda via POST
  /api/backups, download e DELETE do interno depois.
- `lib/media-retention.js`: mídia de oferta ARCHIVED ou sem revalidação
  oficial >48h, mídia de publicação fora da fila dessas ofertas e mídia
  gerada >48h são candidatas; mídia de oferta ativa/fresca e arquivos do
  painel nunca entram. Rotina horária roda PREVIEW por padrão; apagar só
  com `radar_media_retention_apply=true` após Emerson aprovar a magnitude
  (`GET /api/admin/media-retention-preview`).
- Coleta/publicação seguem desligadas. Rollback: reverter commit nos dois
  ambientes; fatia 1 apagada tem cópia externa 2026-12-26 com restore
  verificado (364.821/364.821 linhas).
