// Sala de quebra somente leitura com envio simulado.
//
// Ordem do Emerson relayed pelo Pikachu ("Faça então"), com confirmação
// do Pikachu, 2026-12-28. Fora dos caminhos de publicação: este módulo
// não importa coleta, fila, publicação nem runtime de atribuição, não
// escreve em banco, não chama rede e nunca envia nada. Ele só avalia
// uma oferta de fixture contra as quebras conhecidas e registra o
// motivo do bloqueio.
//
// A evidência daqui é prova de caminho (a decisão de bloquear e o
// motivo estão corretos), nunca prova de canal: nenhum destino real é
// exercitado, e isto não substitui o destino seguro do primeiro envio
// controlado da lista P0.

export const EVIDENCE_LABEL = 'prova-de-caminho-nao-prova-de-canal';

const round2 = n => Math.round(n * 100) / 100;

function isHttpUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Avalia uma oferta contra as quebras da sala. Retorna sempre um
// veredito registrado: bloqueado com motivo nomeado, ou liberado só
// para o envio simulado (nada sai daqui).
export function breakRoomVerdict(offer = {}) {
  const reasons = [];

  // Preço subindo: o preço revalidado na hora do envio está acima do
  // preço anunciado. Anunciar o preço velho seria mentira de vitrine.
  const announced = Number(offer.announced_price);
  const revalidated = Number(offer.revalidated_price);
  if (Number.isFinite(announced) && Number.isFinite(revalidated)
      && revalidated > announced) {
    reasons.push({
      code: 'preco-subindo',
      detail: `preço revalidado ${round2(revalidated)} acima do anunciado ${round2(announced)}`,
    });
  }

  // Link quebrado: sem URL http(s) válida não há destino para o clique.
  if (!isHttpUrl(offer.link)) {
    reasons.push({
      code: 'link-quebrado',
      detail: 'link ausente ou não é URL http(s) válida',
    });
  }

  // Fallback de texto: quando a mídia falha, o caminho de texto precisa
  // existir. Sem texto de fallback, a oferta não tem como sair.
  if (offer.media_ok === false
      && !String(offer.text_fallback || '').trim()) {
    reasons.push({
      code: 'fallback-de-texto-ausente',
      detail: 'mídia indisponível e nenhum texto de fallback registrado',
    });
  }

  // Atribuição divergente: o link rastreável precisa apontar para a
  // mesma publicação/oferta do pacote. Divergiu, bloqueia — o link
  // rastreável fica, adaptador de URL original não entra.
  const expected = String(offer.publication_id || '');
  const tracked = String(offer.tracking_publication_id || '');
  if (expected && tracked && expected !== tracked) {
    reasons.push({
      code: 'atribuicao-divergente',
      detail: 'link rastreável aponta para publicação diferente da do pacote',
    });
  }

  return {
    blocked: reasons.length > 0,
    reasons,
    evidence: EVIDENCE_LABEL,
  };
}

// Envio simulado: nunca envia. Caso bloqueado registra o motivo; caso
// saudável registra que sairia, sem sair.
export function simulatedSend(offer = {}) {
  const verdict = breakRoomVerdict(offer);
  return {
    sent: false,
    simulated: true,
    blocked: verdict.blocked,
    reasons: verdict.reasons,
    evidence: EVIDENCE_LABEL,
    note: verdict.blocked
      ? 'bloqueado na sala de quebra; nada foi enviado'
      : 'passaria na sala de quebra; envio apenas simulado, nada foi enviado',
  };
}

// Fixtures da sala: os quatro casos de quebra, todos bloqueados com
// motivo registrado, mais um caso saudável de controle.
export const BREAK_ROOM_FIXTURES = [
  {
    name: 'preço subindo',
    offer: {
      announced_price: 100, revalidated_price: 119.9,
      link: 'https://example.com/oferta', media_ok: true,
      publication_id: 'pub-1', tracking_publication_id: 'pub-1',
    },
    expectBlockedWith: 'preco-subindo',
  },
  {
    name: 'link quebrado',
    offer: {
      announced_price: 100, revalidated_price: 100,
      link: 'nao-e-url', media_ok: true,
      publication_id: 'pub-2', tracking_publication_id: 'pub-2',
    },
    expectBlockedWith: 'link-quebrado',
  },
  {
    name: 'fallback de texto',
    offer: {
      announced_price: 100, revalidated_price: 90,
      link: 'https://example.com/oferta', media_ok: false,
      text_fallback: '',
      publication_id: 'pub-3', tracking_publication_id: 'pub-3',
    },
    expectBlockedWith: 'fallback-de-texto-ausente',
  },
  {
    name: 'atribuição divergente',
    offer: {
      announced_price: 100, revalidated_price: 90,
      link: 'https://example.com/oferta', media_ok: true,
      publication_id: 'pub-4', tracking_publication_id: 'pub-outra',
    },
    expectBlockedWith: 'atribuicao-divergente',
  },
  {
    name: 'saudável (controle)',
    offer: {
      announced_price: 100, revalidated_price: 90,
      link: 'https://example.com/oferta', media_ok: false,
      text_fallback: 'Oferta: produto por R$ 90',
      publication_id: 'pub-5', tracking_publication_id: 'pub-5',
    },
    expectBlockedWith: null,
  },
];

export function breakRoomReport() {
  return {
    mode: 'break-room-read-only-simulated-send',
    evidence: EVIDENCE_LABEL,
    cases: BREAK_ROOM_FIXTURES.map(f => ({
      name: f.name,
      ...simulatedSend(f.offer),
    })),
  };
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(breakRoomReport(), null, 2));
}
