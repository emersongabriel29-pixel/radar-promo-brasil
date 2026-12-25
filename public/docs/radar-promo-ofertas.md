# Integração Radar Promo Ofertas

## Objetivo
Disponibilizar um feed externo somente de leitura para a plataforma independente Radar Promo Ofertas. A integração não altera filas, status, preços, publicações ou credenciais das APIs de afiliados.

## Endpoint
- Método: GET
- Rota: /api/public/offers-feed
- Autenticação: Authorization: Bearer <RADAR_OFFERS_FEED_TOKEN>
- Parâmetros: page, limit (máximo 60), q, category, sort (recent, discount, score).

## Regras de publicação
O feed retorna somente ofertas da conta principal ativa com status APPROVED ou PUBLISHED e preço/original confirmados por fonte OFFICIAL_API nas últimas 24 horas, iguais aos valores atuais armazenados. A API não retorna ofertas sem validação recente.

## Configuração
1. Configurar RADAR_OFFERS_FEED_TOKEN no Setup deste projeto.
2. Configurar o mesmo token como RADAR_API_TOKEN no projeto Radar Promo Ofertas.
3. Não colocar o token em HTML, JavaScript do navegador, URL, documentação pública ou GitHub.

## Segurança e operação
- GET apenas; nenhuma operação de escrita é exposta.
- Token validado no servidor em tempo constante após hash SHA-256.
- Respostas não são armazenadas em cache público.
- Falha de configuração retorna FEED_NOT_CONFIGURED; token inválido retorna 401.
- Não registrar o token em logs.