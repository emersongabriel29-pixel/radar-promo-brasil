# Integrações e IA — estado observado em 08/11/2026

## Regra de status

Cada integração deve ser classificada como: **não implementada**, **implementada mas não configurada**, **configurada mas não validada**, **testada com sucesso** ou **bloqueada por acesso/credencial/limitação externa**. Uma rota, segredo cadastrado ou badge visual não basta para “testada com sucesso”.

## Catálogo de integrações

O projeto contém rotas/artefatos relacionados a Shopee, Mercado Livre, Lomadee, AliExpress, Magalu, Amazon, Awin, Admitad, Rakuten, SHEIN, Temu, Telegram, WhatsApp/Meta, n8n, YouTube e provedores de IA. Isso descreve presença de código, não homologação.

Para cada provedor, manter uma ficha com: documentação oficial e endpoint; fluxo de autenticação; segredos por nome (nunca valor); escopo/permissões; operação suportada; limites e paginação; timeouts/retries; tratamento 401/403/429/5xx; armazenamento e renovação; status real; evidência de teste sem publicação/cobrança; data da última validação.

## Gemini — comportamento real

Arquivo observado: `api/ai/promo.js`.

1. Rota exige membro autenticado e POST.
2. Valida título, preço positivo, link HTTPS e cupom HTTPS opcional.
3. Usa guard de cooldown/quota (`checkGeminiCooldown`) antes de chamar o modelo.
4. Quando permitido, chama `generateGeminiText` com modelo lógico `gemini-flash`, purpose `affiliate-promo-copy`, limite de 256 tokens e prompt que pede apenas nome comercial curto em português, preservando marca/modelo e sem inventar atributos.
5. Sanitiza a saída com `safeCreative` e entrega o título para `formatPromo`.
6. Em cooldown, quota 429, falha, resposta vazia ou truncada, usa fallback local determinístico.
7. O resultado informa `aiUsed`/model/usage conforme o caminho.

**Conclusão importante:** Gemini, nessa rota, não pesquisa a oferta nem recebe necessariamente uma classificação factual de Black Friday/relâmpago. Ele encurta o título. O texto promocional completo é composto localmente por `formatPromo` com dados de preço, cupom, loja, template e `promoMetadata`. Os rótulos promocionais devem ser derivados de metadados verificáveis; nunca inventar urgência ou desconto. O commit mais recente observado registra classificação baseada em metadados verificados para Black Friday, Flash Sale, cupons, descontos e ofertas padrão.

## Mensagem e templates

- `api/messages/preview.js` usa `formatPromo`, preço em centavos e regra de melhor cupom quando solicitada.
- A prévia retorna package IMAGE, MESSAGE e AFFILIATE_LINK e indica limites de caracteres WhatsApp/Telegram.
- `api/messages/templates.js` armazena templates por conta e disponibiliza variáveis produto, preco, preco_anterior, desconto, loja, link_afiliado, cupom, link_cupom e categoria.
- Não afirmar que IA gerou todos os elementos da mensagem quando o código compõe o texto localmente.

## Critério de homologação por integração

1. Confirmar documentação oficial e autorização da conta.
2. Testar autenticação e leitura permitida sem alterar conta externa.
3. Validar paginação, limites, timeout e rate limit.
4. Validar geração/atribuição do link afiliado conforme regras oficiais do programa.
5. Validar persistência, deduplicação e rastreabilidade SubID.
6. Validar imagem/preço/cupom com origem verificável.
7. Testar entrega apenas em destino de teste autorizado; não publicar em grupos reais.
8. Conferir receipt, idempotência, retry e UNKNOWN.
9. Registrar logs seguros e evidência datada.

## Pendências

A auditoria de 08/11 não executou chamadas de homologação de cada provedor. Portanto, não declara todos os conectores operacionais. A causa dos 502 de diagnóstico Telegram também permanece aberta.


## Adendo de remediação — 08/11/2026

Correção preparada: envelope de negócio AliExpress é validado além do HTTP e erros não validam credencial. Telegram expõe retry_after nas recusas explícitas, diferenciando transporte incerto. Isso não resolve credenciais vencidas/ausentes nem configura infraestrutura. Ver REMEDIACAO-AUDITORIA-2026-11-08.md.


## 25/12/2026 — teto de gasto/uso de IA paga (regra R$ 0)

Motivo: auditoria 360 apontou IA sem teto de gasto (`cost_usd` nulo, nenhum cap diário), contra a regra R$ 0 do proprietário.

Comportamento novo: toda chamada paga/externa de IA exige reserva prévia em `lib/ai-budget.js`/`lib/ai-budget-core.js`. Configuração existente (`config.get`, `hatchable.toml`, `.env.example`): `radar_ai_daily_paid_call_cap` com padrão `0` = nenhuma chamada paga; só libera com teto maior que zero definido explicitamente pelo proprietário. `radar_ai_daily_token_cap` (padrão `0` = sem teto de tokens) adiciona teto diário de tokens estimados de texto. O teto é em chamadas/tokens, não em R$, porque o ledger não registra custo monetário por chamada. Contador persistente diário (America/Sao_Paulo) na migration aditiva e idempotente `070_ai_budget_cap.sql` (`radar_ai_budget_usage`: calls, reserved_tokens, blocked_calls; sem prompt/segredo). Reserva atômica antes da chamada, contando a tentativa; contador indisponível falha fechado (`AI_BUDGET_UNAVAILABLE`). Bloqueio retorna erro claro `AI_BUDGET_BLOCKED` (HTTP 429) e é registrado em log sem prompt/segredo e, no Gemini, no ledger `radar_gemini_usage` com status `BUDGET_BLOCKED`.

Caminhos cobertos: Gemini texto/visão/ferramentas (`lib/gemini.js`, por etapa), IA da plataforma texto/imagem (`api/ai/studio.js`, `api/ai/video-ia.js`, `api/ai/image.js`), Runway e Gemini vídeo em POST de geração (`lib/direct-connectors.js`; GET de status de job já criado não passa pelo teto), TTS OpenAI (`api/video-studio/voice.js`). Fora do teto: Ollama local (provedor `ollama`), testes de chave por listagem de modelos e leitura de uso. Fallbacks determinísticos preservados: classificação/copy/social usam texto local, imagem cai no cartão branded, roteiro de vídeo cai no template local, enriquecimento pausa o lote sem marcar a oferta como falha; rotas consultivas retornam o erro claro sem alterar ofertas.

Arquivos: `lib/ai-budget-core.js`, `lib/ai-budget.js`, `lib/gemini.js`, `lib/direct-connectors.js`, `api/ai/{assistant,image,intelligence,media,studio,video-ia}.js`, `api/radar/curator-ai.js`, `api/video-studio/{script,voice}.js`, `api/jobs/ai-enrichment.js`, `hatchable.toml`, `.env.example`, `migrations/070_ai_budget_cap.sql`, `tests/ai-budget.test.mjs`.

Testes: `tests/ai-budget.test.mjs` 9/9 (padrão bloqueia, teto permite até o limite e corta, teto de tokens, falha fechada, fallback, contratos de cobertura/config/migration). `node scripts/check-source.mjs` ok. Suíte completa local sem `node_modules`: 175 pass / 11 fail de arquivo por pacote `hatchable` ausente no ambiente (baseline conhecido 159/170 com dependências; nenhum fail novo atribuível a esta mudança). Nenhuma chamada paga real foi feita em teste.

Riscos/pendências: aplicar a migration 070 no deploy (coordenador integra GitHub↔Hatchable; sem a tabela, teto maior que zero falha fechado e o padrão 0 continua bloqueando). Com o padrão 0, recursos de IA paga ficam indisponíveis até o proprietário liberar um teto — comportamento intencional da regra R$ 0. Rollback: reverter os arquivos acima; a tabela `radar_ai_budget_usage` pode permanecer (aditiva, só contadores).
