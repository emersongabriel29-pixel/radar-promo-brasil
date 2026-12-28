# Regra obrigatória: consistência entre Hatchable e GitHub

## Estado conhecido da integração

O projeto Radar Promo Brasil existe no Hatchable e no repositório GitHub `emersongabriel29-pixel/radar-promo-brasil`. A existência de conexão entre as plataformas **não significa sincronização bidirecional automática**. O fluxo observado anteriormente exportava alterações do Hatchable para o GitHub, mas não garantia que alterações feitas diretamente no GitHub voltassem ao Hatchable.

Até que a sincronização bidirecional seja confirmada por teste real e documentação da plataforma, trate os dois ambientes como fontes que podem divergir.

## Procedimento obrigatório antes de alterar código

1. Identificar a plataforma e o projeto exatos onde a alteração será feita.
2. Consultar a versão/commit mais recente do GitHub e a versão implantada e os arquivos atuais do Hatchable.
3. Verificar se existem alterações pendentes ou divergentes antes de editar. Não presumir que uma plataforma contém automaticamente as mudanças da outra.
4. Definir explicitamente qual versão é a fonte de verdade para a tarefa atual e preservar alterações válidas dos dois lados.
5. Fazer as alterações de forma controlada e registrar o que mudou, em qual plataforma, e qual commit/versão contém a alteração.
6. Depois da alteração, conferir os arquivos correspondentes nas duas plataformas. Se não houver sincronização automática confirmada, reconciliar as mudanças explicitamente; nunca sobrescrever um lado cegamente.
7. Antes de publicar, executar os testes disponíveis e confirmar que o código implantado corresponde ao conteúdo esperado. Registrar a versão/commit implantado.
8. Se não for possível verificar equivalência, declarar claramente a divergência e bloquear a afirmação de que está sincronizado ou pronto para produção.

## Regras de segurança

- Nunca copiar segredos, tokens ou credenciais entre plataformas em documentação, commits ou mensagens.
- Não criar uma automação que sobrescreva arquivos ou faça deploy sem detectar conflitos e sem validar o destino.
- Não afirmar que a integração funciona só porque o projeto aparece conectado ou porque um deploy foi concluído.
- Toda falha de sincronização deve ser registrada com os arquivos afetados, os commits/versões conhecidos e o próximo passo seguro.

## Critério para considerar sincronizado

Só marcar como sincronizado depois de comparar o conjunto de arquivos relevantes e confirmar que as alterações pretendidas estão presentes nos dois lados, sem mudanças pendentes conhecidas. Um deploy bem-sucedido, isoladamente, não comprova sincronização com o GitHub.

## Melhoria de plataforma solicitada

É desejável uma integração oficial Hatchable ↔ GitHub bidirecional com estado visível, commits/versões associados, detecção de conflitos, aviso de alterações pendentes e confirmação do commit/versão que será implantado. Até que isso exista e seja validado, o procedimento manual acima é obrigatório.


## Regra adicional do titular — 08/11/2026

Toda atualização deve ser refletida no GitHub **e** no Hatchable. Comparar os arquivos relevantes, preservar divergências válidas e registrar commit GitHub, versão Hatchable, testes e resultado. Uma atualização somente no GitHub, inclusive esta proposta em branch, permanece PARCIAL e NÃO SINCRONIZADA até a aplicação e validação no Hatchable. Não substituir a hospedagem por outra plataforma. Sem acesso ao Hatchable, manter proposta em rascunho e registrar o bloqueio, sem declarar atualização concluída nem fazer merge/deploy por inferência. Documentos internos devem usar destino privado compatível; nunca copiar para public/ como atalho.

## Regra reafirmada pelo titular — 25/12/2026

“Qualquer atualização no Hatchable deve ser atualizado no GitHub e vice e versa.”
Toda alteração feita em um lado deve ser refletida no outro na mesma tarefa:
commit/push no GitHub `emersongabriel29-pixel/radar-promo-brasil` e deploy no
Hatchable, com comparação de hash/diff dos arquivos tocados ao final. Se um
lado falhar, não declarar sincronizado; corrigir ou registrar o bloqueio exato.
Divergências pré-existentes devem ser reconciliadas sem sobrescrever trabalho
válido de nenhum lado. Sem segredos em commits ou documentação.

## Reconciliação completa — 25/12/2026

Auditoria por hash SHA-256: Hatchable 377 arquivos, GitHub 563; 229 idênticos,
90 diferentes (58 só formatação/fim de linha, 32 conteúdo real), 58 só no
Hatchable (documentação/evidências em `lib/documentation/` e 2 em
`public/docs/`) e 244 só no GitHub.

Resolução sem perda: documentação do Hatchable foi para o GitHub; correções de
produção do Hatchable prevaleceram; endurecimentos do GitHub (assets externos
das páginas, anti-SSRF com pinning, limites do social-autopilot preservando
geração manual, dry-run estrito do telegram-tick mantendo a delegação ao
escalonador central) foram para o Hatchable; merges manuais em README, bridge,
readiness, media, social-autopilot, telegram-tick, inicio e radar.css.
`api/jobs/lomadee-link-queue.js` já estava idêntico nos dois lados
(21.605 bytes) e não foi tocado.

Exceções justificadas que permanecem diferentes ou só de um lado:
- Só GitHub, fora dos caminhos do Hatchable: `.codex/`, `docs/`, `tests/`,
  `extension/`, `.github/`, `supabase/`, `prototypes/`, `hatchable/`,
  `scripts/`, `workers/` e arquivos de raiz do repositório.
- Migrações só do GitHub com numeração duplicada cujo efeito já existe no
  Hatchable sob outro número: não reenviadas para não reexecutar SQL.
- `package.json`: GitHub guarda scripts/deps do ambiente local/CI; Hatchable
  mantém o mínimo de produção.
- `lib/category-classifier.test.js`, `lib/package.json` e
  `lib/supabase/database.types.ts`: teste/tipos do repositório, fora da produção.
- CSP estrita do GitHub ainda não implantada: páginas antigas com inline
  quebrariam; `lib/security.js` ficou com a CSP atual de produção nos dois
  lados até a migração CSP completa.
- Branches `codex/cupom-radar-prototype` e
  `codex/radar-video-ia-runway-20261018` permanecem isoladas, sem merge.
- `lib/media.js`, `lib/monitoring.js` e `lib/network-guard.js`: o pinning
  anti-SSRF com `node:https`/`node:dns` só roda no standalone do GitHub; o
  runtime do Hatchable (isolated-vm, web standards) rejeita esses built-ins
  no dry-run de deploy, então produção mantém as versões web (`fetch`).
