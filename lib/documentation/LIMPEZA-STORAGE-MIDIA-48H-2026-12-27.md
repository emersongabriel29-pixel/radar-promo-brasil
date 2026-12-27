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
- 2026-12-27 11:07: Emerson aprovou o corte ("Apaga a mídia expirada de
  496 MB"). Preview ao vivo conferido idêntico ao aprovado (2.073
  objetos, 520.503.766 bytes). `radar_media_retention_apply` default
  vira `true`: corte executado e rotina horária segue ativa para mídia
  futura pela regra permanente de 48h também para mídia. Mídia de oferta
  ativa/fresca e arquivos do painel preservados; coleta/publicação
  desligadas. Rollback da rotina: salvar a config como `false` no
  Configure ou reverter o default nos dois ambientes (mídia apagada não
  volta; ofertas expiradas redescobrem imagem na próxima coleta).
- Execução do corte: primeira rodada pela rotina horária apagou 12
  objetos antes do timeout da função (exclusão sequencial lenta).
  Correção: exclusão paralela em ondas de 20 + updates de referência em
  massa (`= ANY`) e rota admin `POST /api/admin/media-retention-apply`
  para rodar lotes do corte sem expiração/descoberta junto.
- Resultado do corte: 2.073 objetos apagados (520.503.766 bytes,
  ~496,4 MiB), preview final zerado, readiness 200, fila IDLE.
  GitHub `45ec134`, Hatchable v711, hashes conferidos. Rotina horária
  segue ativa (`radar_media_retention_apply=true`).
