# Menu por destinos + telas Site/App somente leitura — Fases 1-2 (2026-12-26)

> **Faixa de superado (28/12/2026):** Superado em 27/12 pela reestruturação do painel: 25 abas visíveis, nenhuma função oculta/arquivada (REESTRUTURACAO-PAINEL-2026-12-27.md).

Autorização: Emerson autorizou as fases 1-2 da auditoria do menu/painel
(2026-12-26), incluindo processar o repo, editar, testar e sincronizar
GitHub ↔ Hatchable após aviso de risco. Coleta e publicação seguem
DESLIGADAS; nada foi enviado, publicado ou gasto. Fases 3-5 (cliques
rastreados, destinos SITE/APP no modelo, usuários/push) NÃO foram feitas.

## Menu novo (principal)

```
Operação
  Central · Radar (Monitoramento 24h) · Ofertas (catálogo automático)
  Publicações (Filas e agendamento · Modelos de mensagem · Escalonador)
Canais de mensagem
  Telegram (Canais do Telegram · Bots e conexão)
  WhatsApp (recolhido) (Destinos do WhatsApp · Conexões)
Site e App
  Site · App
Análise
  Relatórios
Gestão
  Configurações (Segurança e LGPD · Integrações · Consumo de IA)
```

Legado fora do menu principal, sem apagar código nem quebrar rotas/views:
Modo clone, Criação rápida, Curador de ofertas, Estúdio de IA, Tráfego e
redes sociais, Agente Radar Social, Assistente Radar, Gestão de leads e
Conta/vitrine antiga (Collshp) vivem no grupo oculto `archive`, acessível
só por hash direto já existente (`#archive` ou o hash antigo de cada tela,
ex.: `#clone`). Hashes antigos `#channels` → Telegram e `#groups` →
Canais do Telegram. WhatsApp fica recolhido (rótulo + aviso na tela) até
existir destino válido.

## Telas Site e App (somente leitura)

Fonte única: `GET /api/admin/destinations-health` (novo; `access='member'`,
só GET, rate-limit 30/min por membro/IP, sem segredo na resposta, sem
`node:https`/`node:dns` — usa `fetchPublicHttps` de `lib/security.js`).
Lógica em `lib/destinations-health.js`. Campo sem fonte automática volta
`null` e a tela mostra **"sem fonte ainda"**.

### Site — https://radar-promo.duckdns.org
- Saúde da página inicial e da página `/app`: GET ao vivo (status HTTP +
  latência). Fonte: consulta ao vivo do servidor do painel.
- Certificado TLS: "HTTPS respondeu na checagem" quando responde; validade
  do certificado = sem fonte ainda (fetch não expõe).
- Commit implantado na EC2: `f8949f8` (constante conhecida da implantação
  de 2026-12-26; sem fonte automática ainda — atualizar a constante a cada
  deploy do site ou ligar fonte automática numa fase futura).
- Feed/catálogo: total elegível com a mesma elegibilidade do
  `GET /api/public/app-feed` (aprovada/publicada + preço oficial
  `OFFICIAL_API` ≤24h), contado no banco, só leitura.
- Visitas, cliques, usuários/alertas/push: sem fonte ainda.

### App Android
- Versão `0.5.0+8` (constante conhecida da fonte preparada em 2026-12-26;
  sem fonte automática ainda).
- APK/download: "Em breve — sem keystore, download não liberado";
  URL/SHA-256/downloads/instalações/cliques: sem fonte ainda.
- Feed do app: estado (`live`/`empty`) + total, mesma fonte do Site.

## Arquivos

- `public/radar.js` — NAV/GROUPS reorganizados, grupo oculto `archive`,
  telas `siteView`/`appView`/`telegramGroups`/`whatsappGroups`/
  `telegramBotsView`/`whatsappConnectionsView`, `groups(platform)`,
  aliases de hash, Central apontando para destinos.
- `pages/index.js` — cache-bust do `radar.js`.
- `api/admin/destinations-health.js` (novo) + `lib/destinations-health.js`
  (novo).
- `tests/menu-destinos-site-app.test.mjs` (novo).
- `design-system/radar-promo-brasil/MASTER.md` — tabela de navegação.
- Este documento + espelho `lib/documentation/`, entradas em `INDICE.md` e
  `CONTROLE-DE-MUDANCAS.md` (dois lados).

Sem migração, sem tabela nova, sem cron novo, sem mudança de fila/freio,
sem religar coleta/publicação. Rollback: reverter o commit nos dois
ambientes conferindo hashes (a rota nova some junto; hashes antigos do
painel voltam ao menu anterior).

Nota de gate: `tests/security-url-headers.test.mjs` tinha assert obsoleto (`NAO APLICADO`) desde a aplicação do RLS em 2026-12-26 e falhava já no HEAD limpo `179b521`, fora do baseline; assert atualizado para `STATUS: APLICADO em 2026-12-26`, mantidas as checagens deny-by-default.
