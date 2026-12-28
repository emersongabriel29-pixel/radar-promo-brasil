# Radar Promo Brasil — auditoria ponta a ponta (2026-12-27)

> **Faixa de superado (28/12/2026):** Fotografia de 27/12 anterior ao veredito. Piloto Telegram: NO-GO (28/12/2026) — ver ESTADO-PILOTO-2026-12-28.md. Não citar 'pronto/aprovado' daqui como go.

Pedido de Emerson: botões, quadros/modais, fluxos até o final, mobile e
computador, nas 25 abas — e o Radar inteiro ponta a ponta. Um relatório só.

## Progresso, de dez em dez
- 10% clone alinhado com GitHub `94ab7ae` / Hatchable v715; 114 funções de
  ação mapeadas, nenhuma faltando; 58 rotas chamadas pelo painel, todas com
  arquivo de API no repositório.
- 20% dados reais tentados: Hatchable respondeu **429 usage_limit** — 1,0 h
  de tempo de execução de função no dia (teto Free), volta à meia-noite UTC
  (21:00 America/Sao_Paulo). Auditoria seguiu local com API simulada fiel
  às rotas, sem religar nada e sem gastar IA.
- 30% método: painel real no Chromium local, API simulada com estado e
  massa de dados por aba (ofertas, destinos, fila, modelos, cupons, posts),
  clique em cada botão visível, confirmações canceladas, modais abertos,
  campos testados, fechar testado.
- 40% cliques: **224 botões clicados nas 25 abas** — 100 abrem modal, 40
  pedem confirmação, 107 chamam API, 17 navegam. Nenhum botão morto.
- 50% quadros: **46 modais únicos**, todos abrem com conteúdo, campos
  editáveis e fecham pelo Cancelar/Fechar. Nenhum abre vazio ou trava.
- 60% fluxos: **37/37 até o final** (lista abaixo).
- 70% mobile 390px: 25 abas sem estouro horizontal, gaveta do menu abre,
  navega e fecha, modal cabe na tela. Computador 1280px idem.
- 80% quebras encontradas e corrigidas (3 bugs reais + 1 na página de
  afiliados).
- 90% cadeia inteira conferida elo a elo + freio conferido no código.
- 100% sincronizado: GitHub `0a3aaec` ↔ Hatchable **v716 live**, dry-run
  limpo, build 245 arquivos OK, testes da cadeia 44 pass / 1 skipped
  (entrega Telegram real só com opt-in). Coleta/publicação desligadas,
  nada enviado, gasto R$ 0.

## Botões por aba (clicados, com massa de dados)
Central 15 · Monitoramento 7 · Ofertas 10 · Filas 11 · Modelos 11 ·
Escalonador 3 · Telegram Canais 10 · Telegram Bots 4 · WhatsApp Destinos 3 ·
WhatsApp Conexões 7 · Site 2 · App 2 · Clone 11 · Criação rápida 11 ·
Curador 4 · Estúdio IA 4 · Tráfego 8 · Agente Social 9 · Assistente 2 ·
Leads 1 · Conta/vitrine 16 · Relatórios 3 · Integrações 60 ·
Segurança 8 · Consumo IA 2. Total 224, mais 20 links, 42 campos e
18 selects conferidos.

Sem efeito visível no clique, explicado: Compartilhar (área de
transferência), Novo modelo/Editar/Limpar (formulário na própria tela,
verificado no fluxo), Buscar ML sem texto (pede o termo), Configurar chave
(abre a gaveta de credenciais e foca o campo).

## Fluxos testados até o final (37)
Criar oferta (com imagem, salva pendente e aparece) · buscar/filtrar ·
gerar link Shopee em lote sem enviar · preparar envio até a fila ·
excluir com cancelar mantendo e confirmar apagando · modelo de mensagem
criar/editar/excluir · escalonador salvar e persistir · preferências do
criador de ofertas salvar · criar destino Telegram · testar Telegram para
na confirmação (não envia) · recorrência criar · cupom criar · clone
analisar mensagem e continuar pro cadastro · criação rápida analisar link
e buscar no ML · simulação do fluxo em dry-run · agente social salvar,
gerar posts e executar fila parando na confirmação · assistente responder ·
curador e estúdio IA parando na confirmação · backup criar/listar, prévia
de retenção · relatórios trocar período · consumo IA trocar janela ·
monitor capturar agora e pausar/ativar · vitrine editar/salvar ·
registrar venda · mobile gaveta e modal.

Ações que enviam/publicam/geram IA/apagam **não foram executadas de
verdade**: testadas até a confirmação e canceladas, com a rota conferida
no código. Salvar foi testado só onde é reversível, contra a API simulada.

## Quebras encontradas e corrigidas
1. **Selects de período mortos** (Relatórios e Consumo de IA): regex do
   despachante `data-change` com escape duplo (`[\\w$]`) nunca casava com
   `changeReportDays`/`loadAIUsage`. Trocar o período não fazia nada.
   Mesmo defeito na conversão numérica de argumentos e no Validation ID
   da página de inteligência de afiliados. Corrigido.
2. **Salvar destino travado**: campo oculto "palavras-chave da nova
   categoria" era `required` mesmo com categoria existente escolhida — o
   formulário não salvava e não mostrava o motivo. Agora o obrigatório só
   vale com "nova categoria" aberta, com validação no envio.
3. **Painel de preferências do criador de ofertas inalcançável**:
   `offersWorkspace()` existia mas a aba Ofertas renderizava só `offers()`.
   Agora Ofertas mostra catálogo + preferências, sem faixa duplicada.

## A cadeia ponta a ponta, elo a elo
- **Marketplaces**: Shopee e AliExpress VALIDATED, Mercado Livre conectado
  sem coletor (contribuição zero, fora do piloto), Lomadee leitura
  validada. Coleta desligada por decisão — elo inteiro, parado na ordem
  de religar.
- **Ranking/aprovação automática**: ranking composto (score 25%, rating
  20%, vendas 12%, desconto 12%, loja oficial 10%, histórico de preço 10%,
  comissão 5%, choice 3%, origem BR 2%, marca 1%), sem limiar mínimo;
  aprova automaticamente só quem cabe no freio, preço oficial ≤24h;
  quem não cabe fica PENDING, reranqueia e expira em 48h.
- **Fila e freio**: ver seção do freio abaixo. Fila IDLE, profundidade 0.
- **Telegram**: 8 destinos utilizáveis, 1 bot ativo admin em todos, pronto
  sem envio. Piloto aprovado 2/destino/dia quando religar.
- **WhatsApp**: 0 destinos válidos — elo aberto, nada envia. Depende de
  destino/conector válido.
- **Site**: https://radar-promo.duckdns.org 200 hoje, /app 200, catálogo
  visível 0 (coleta desligada). **App**: feed 200 vazio honesto, download
  "Em breve" aguardando keystore.
- **Banco Supabase**: vivo, RLS 68/68, retenção 48h ativa. Backup externo
  diário + semanal no Drive; última cópia completa boa 2026-12-26.
- **Retenção 48h**: cron horário ativo, última execução 19:55 UTC sem
  erro; snapshot de preços diário ativo. São os únicos 2 crons ativos de
  25 — coleta/publicação desligadas de propósito.
- **Worker EC2**: construído e sincronizado, timers desabilitados, parado
  nos segredos somente de escrita do Hatchable. Decisão de Emerson:
  reconectar marketplaces direto na EC2 (recomendado) ou rotacionar os
  três segredos com recifragem interna.
- **CI**: 19 execuções falharam em 2026-12-26, causa ainda não
  investigada — investigar antes de religar.
- **Limite Hatchable (quebra de hoje)**: teto diário de 1 h de execução de
  função batido em 2026-12-27; API do painel responde 429 até 21:00
  America/Sao_Paulo. Página estática abre, dados não carregam. É o mesmo
  limite que derrubou o Radar em outubro/novembro — a migração do pesado
  pra EC2 é a correção estrutural; até lá, dias de trabalho pesado no
  painel podem repetir o 429.

## Freio conferido no código (lib/queue-core.js, lib/queue-health.js)
- **Conta**: 56/destino × 8 Telegram = 448 alcançáveis hoje só com
  Telegram. O teto total 672 não é 56×12 por desenho de destinos: é a
  capacidade observada do entregador (~14/turno, pico ~670/dia ≈ 1 dia).
  Com 8 destinos o limite que morde é o de destino (448); o total só
  morde com mais de 12 destinos somando todos os canais.
- **Janela**: não é janela de tempo nem reset diário. É profundidade
  instantânea da fila: contam publicações READY, RETRY, SCHEDULED e
  DISPATCHING. Vaga volta quando o item sai desses estados.
- **Oferta única × entrega**: conta por entrega (oferta+destino). A mesma
  oferta nos 8 canais ocupa 1 vaga em cada destino e 8 no total.
  Duplicata oferta+destino é deduplicada por chave de idempotência.
- **Recusada/expirada devolve vaga**: quem não cabe no freio nem entra
  (fica PENDING reranqueando, sem ocupar vaga). Oferta expirada em 48h
  cancela as publicações READY/RETRY/SCHEDULED dela — vaga devolvida.
  DISPATCHING (já despachando) não é cancelada pela expiração.
- **Origem das 48h**: última revalidação de preço oficial (OFFICIAL_API)
  da oferta; sem nenhuma, a criação da oferta. Snapshot diário não
  renova. Publicar exige preço oficial ≤24h no claim.
- **Expirada já entregue no Telegram**: a mensagem no canal **não é
  apagada nem editada** (não existe deleteMessage no código). A oferta
  sai do catálogo/site/app e o registro fica PUBLISHED. Se Emerson quiser
  apagar/editar mensagem vencida no canal, é função nova e decisão dele.
- **Clique manual com publicação desligada**: preparar envio enfileira
  (respeitando o freio) e fica parado — entregador desligado, nada sai;
  em 48h sem revalidação a expiração cancela. Exceções que agem na hora
  mesmo desligado, sempre com confirmação: testar Telegram (envia
  mensagem de teste real), capturar monitor agora (coleta pontual
  daquela fonte) e gerar IA (consome cota).

## Decisões que ficam com Emerson
1. Segredos do worker EC2: reconectar na EC2 (recomendado) ou rotacionar.
2. Mensagem vencida no Telegram: manter, apagar ou editar (função nova).
3. Teto total do freio: manter 672 (capacidade) ou baixar pra 448
   (8 destinos × 56) enquanto só houver Telegram.
4. Religamento: etapa separada, só com ordem nova; antes, investigar CI.
5. Keystore do app pra liberar o download pelo site.
