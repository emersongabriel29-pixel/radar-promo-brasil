# Bloqueios pré-religamento — Frente C: ML zero explícito + coerência das telas (2026-12-26)

> **Faixa de superado (28/12/2026):** ML 'fora do piloto' superado em 27/12 22:44: ML dentro do piloto, sem coletor automático; lane manual em 28/12.

Autorização: Emerson, "Corrige os bloqueios antes de religar". Base local
`cad7767` (= produção GitHub `cfc8864` / Hatchable v695). **Somente código
local + testes + commit local: sem push, sem deploy, nada religado.**
Coleta/publicação seguem desligadas; orçamento R$ 0; modelo automático sem
avaliação humana. Fonte: auditoria completa do portal de 2026-12-26,
seções 1, 2, 4, 7 e 8 (Fase 6 + item Mercado Livre da Fase 4).

## 6. Mercado Livre zero explícito (`public/radar.js`)

- Card estático de Integrações: descrição passa a dizer que a fonte está
  conectada, mas **sem coletor: contribui zero ofertas e fica fora do
  piloto** até existir coletor com preço oficial e link de afiliado no
  fluxo automático; pill inicial "Contribuição zero · sem coletor".
- Card dinâmico (`loadMarketplaceStatus`): status "API conectada ·
  contribuição zero (sem coletor)" / "Sem coletor · contribuição zero";
  próxima etapa honesta (fora do piloto; conectar a API não liga coleta
  nem publicação). Pill nunca verde (`live`) enquanto a contribuição for
  zero, no card dinâmico e no overview.
- Nenhum coletor foi inventado; botão de conectar a API permanece para o
  futuro coletor.

## 7. Coerência das telas (`public/radar.js`, `api/admin/*`)

- **Aprovação humana fora da tela:** removidos os botões "Aprovar",
  "Classificar e aprovar" e "Revisar e liberar fila" da linha de oferta
  (Central/Ofertas) e a função morta `reviewOffer()`. Pill de
  classificação incerta vira "Fora do fluxo automático · classificação
  incerta". O override humano continua existindo **como override nomeado
  no backend** (`PUT api/data.js`), fora do fluxo normal — sem botão.
- **AliExpress:** removida a opção "Buscar e importar ofertas para revisão
  manual" e os campos desconto/comissão/avaliação mínimos de importação
  das Ferramentas AliExpress (a ação backend `importOffers` não foi
  alterada; só saiu da tela). Textos do clone/curador arquivados que
  pediam aprovação humana foram alinhados ao modelo automático.
- **Central sem "24/7 ativo":** não há flag de coleta/publicação no
  readiness, então o indicador agora diz "Configurado · coleta e
  publicação desligadas" ou "Em configuração · coleta e publicação
  desligadas" (texto honesto, sem consultar estado inexistente). Cards
  Site/App da Central deixam de dizer sempre "Configurado": "Somente
  leitura · ver estado real".
- **Consumo de IA sob CSP:** `onchange`/`onclick` inline (mortos com
  `script-src-attr 'none'`) viram `data-change="loadAIUsage"` no select
  de período e `data-action="loadAIUsage()"` no botão Atualizar, usando o
  dispatcher delegado existente. Bônus do mesmo defeito: `onsubmit`
  inline do form de modelos de mensagem removido, com `preventDefault`
  delegado.
- **Rotas admin com papel admin:** `api/admin/ai-usage.js` (custo/uso
  global de IA, sem escopo de conta) e `api/admin/ollama.js` (checagem
  global ao Ollama) passam de `access='member'` para `access='admin'`,
  como as demais rotas admin. A tela Consumo de IA avisa que os dados são
  globais e restritos ao administrador. Consequência: membro comum
  recebe erro ao abrir Consumo de IA (comportamento pretendido); o dono/
  admin mantém acesso.

Fora do escopo, de propósito: o "Aprovar" do Agente Radar Social e o
seletor "Revisão humana" do piloto social vivem no legado arquivado
(fora do menu, só por hash) e são configuração daquele piloto; não foram
tocados nesta frente.

## Testes

- Novo `tests/coerencia-telas-ml-zero.test.mjs` (5 testes): ML zero nos
  três lugares + pill não-verde; ausência dos botões/textos de aprovação
  humana e dos mínimos AliExpress; Central sem "24/7 ativo"; nenhum
  handler inline no painel + data-change/data-action do Consumo de IA;
  `access='admin'` nas duas rotas.
- Relevantes rodados junto: menu-destinos-site-app, security,
  modelo-automatico-selecao, csp-fase-f. `npm run build` (check-source).
  Gate completo `npm run test:gate` registrado no commit.

## Sincronização e rollback

Não sincronizado: commit apenas local nesta cópia de trabalho; GitHub e
Hatchable permanecem em `cfc8864`/v695 até ordem de push/deploy com
verificação dos dois lados. Rollback: reverter o commit local.
