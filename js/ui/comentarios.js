// Comentários: texto com formatação leve e links clicáveis (montado com nós — nunca innerHTML),
// conversão do HTML colado em marcação e rótulos de data.

import { h, realcar } from './dom.js';

// Link: http(s)://… ou www.… até o próximo espaço (ver INLINE_RE). Só esses dois começos viram
// link: "javascript:" e afins nunca chegam a ser href.
const PONTUACAO_FINAL = /[.,;:!?'"»”’]+$/;

// Tira pontuação colada no fim ("veja https://x.com.") e ")" sem "(" correspondente.
function limparFim(url) {
  let u = url.replace(PONTUACAO_FINAL, '');
  while (u.endsWith(')') && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) {
    u = u.slice(0, -1).replace(PONTUACAO_FINAL, '');
  }
  return u;
}

// ---------------------------------------------------------------------------
// Formatação leve. O comentário continua sendo TEXTO PURO (uma célula da planilha); a formatação
// é só marcação dentro dele, desenhada na hora de exibir:
//   **negrito**   *itálico*   linha começando com "- " (marcador) ou "1. " (numerada);
//   dois espaços de recuo por nível de sublista.
// Um aparelho com versão antiga mostra a marcação como texto — nada se perde.
// ---------------------------------------------------------------------------

// Link | **negrito** | *itálico* (o asterisco precisa estar colado ao texto: "2 * 3 * 4" não vira
// itálico). Sem lookbehind, que derruba o módulo inteiro em Safari antigo: o caractere anterior ao
// itálico é capturado (grupo 3) e devolvido como texto.
const INLINE_RE = /(\b(?:https?:\/\/|www\.)[^\s<>"]+)|\*\*(\S(?:.*?\S)??)\*\*|(^|[^\w*])\*([^\s*](?:[^*]*?[^\s*])??)\*(?![\w*])/gi;
const ITEM_RE = /^([ \t]*)(?:([-•])|(\d{1,3}[.)]))[ \t]+(\S.*)$/;
const MAX_NIVEL = 5;

function trechoFormatado(texto, termo) {
  const frag = document.createDocumentFragment();
  let ultimo = 0;
  for (const m of texto.matchAll(INLINE_RE)) {
    let no;
    let ini = m.index;
    let fim = m.index + m[0].length;
    if (m[1] !== undefined) {
      const url = limparFim(m[1]);
      if (!url) continue;
      const href = /^www\./i.test(url) ? `https://${url}` : url;
      no = h('a', { class: 'cmt-link', href, target: '_blank', rel: 'noopener noreferrer' }, realcar(url, termo));
      fim = m.index + url.length;
    } else if (m[2] !== undefined) {
      no = h('strong', {}, trechoFormatado(m[2], termo));
    } else {
      ini += m[3].length;
      no = h('em', {}, trechoFormatado(m[4], termo));
    }
    if (ini > ultimo) frag.append(realcar(texto.slice(ultimo, ini), termo));
    frag.append(no);
    ultimo = fim; // no link, a pontuação final cortada volta a ser texto
  }
  if (ultimo < texto.length) frag.append(realcar(texto.slice(ultimo), termo));
  return frag;
}

/**
 * Fragmento com o texto do comentário: uma caixa por linha (quebras preservadas), listas com
 * recuo, negrito/itálico, links e o termo da busca realçado. Montado com nós — nunca innerHTML.
 */
export function textoComLinks(texto, termo) {
  const frag = document.createDocumentFragment();
  for (const linha of texto.split(/\r?\n/)) {
    const m = ITEM_RE.exec(linha);
    if (m) {
      const nivel = Math.min(MAX_NIVEL, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
      frag.append(h('span', { class: 'fmt-l fmt-item', style: `--nivel:${nivel}` },
        h('span', { class: 'fmt-marca num', text: m[2] ? '•' : m[3] }), trechoFormatado(m[4], termo)));
    } else {
      // Linha vazia: a quebra mantém a altura de uma linha.
      frag.append(h('span', { class: 'fmt-l' }, linha ? trechoFormatado(linha, termo) : '\n'));
    }
  }
  return frag;
}

// --- Colar com formatação: HTML da área de transferência → texto com a marcação acima ---------

const IGNORAR = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IMG', 'BUTTON']);
const BLOCO = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'BLOCKQUOTE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'HR', 'FIGURE', 'FIGCAPTION']);
const PARAGRAFO = new Set(['P', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR']);

/**
 * Converte o HTML copiado (Word, Docs, e-mail, página, chat) em texto com marcação. Devolve ''
 * quando não há o que aproveitar (sem negrito/itálico/lista) ou quando o conteúdo é tabela ou
 * código — aí vale a colagem normal, em texto puro, como sempre foi.
 * O HTML só é lido (DOMParser cria um documento inerte: nada dele é executado nem inserido na página).
 */
export function htmlParaMarcacao(html) {
  if (!html || /<table[\s>]|<pre[\s>]|white-space:\s*pre/i.test(html)) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const linhas = [];
  let segs = [];          // trechos da linha atual: { t, b (negrito), i (itálico) }
  let prefixo = '';       // marcador do item de lista, aplicado quando a linha ganhar texto
  const listas = [];      // pilha: { ol, n }
  let formatou = false;

  const fecharLinha = () => {
    // Junta trechos vizinhos de mesmo estilo e deixa os espaços das pontas fora da marcação.
    const juntos = [];
    for (const s of segs) {
      const ant = juntos[juntos.length - 1];
      if (ant && ant.b === s.b && ant.i === s.i) ant.t += s.t;
      else juntos.push({ ...s });
    }
    segs = [];
    let texto = '';
    for (const s of juntos) {
      const miolo = s.t.trim();
      // Texto que já tem asterisco fica sem marcação (não dá para marcar sem ambiguidade).
      if (!miolo || (!s.b && !s.i) || miolo.includes('*')) { texto += s.t; continue; }
      const marca = s.b ? '**' : '*';
      const [, antes, depois] = /^(\s*)[\s\S]*?(\s*)$/.exec(s.t);
      texto += `${antes}${marca}${s.b && s.i ? '*' : ''}${miolo}${s.b && s.i ? '*' : ''}${marca}${depois}`;
      formatou = true;
    }
    texto = texto.replace(/\s+/g, ' ').trim();
    if (!texto) return;
    const recuo = '  '.repeat(Math.max(0, listas.length - 1));
    if (prefixo) { linhas.push(recuo + prefixo + texto); prefixo = ''; formatou = true; }
    else if (listas.length) linhas.push(`${recuo}  ${texto}`); // 2º parágrafo do mesmo item
    else linhas.push(texto.replace(/^[•·▪◦●○]\s+/, '- '));      // marcador "desenhado" (Word)
  };
  const linhaEmBranco = () => {
    if (!listas.length && linhas.length && linhas[linhas.length - 1] !== '') linhas.push('');
  };

  const peso = el => {
    const w = el.style?.fontWeight;
    if (!w) return null;
    return w === 'bold' || w === 'bolder' || Number(w) >= 600;
  };

  const andar = (no, b, i) => {
    for (const f of no.childNodes) {
      if (f.nodeType === Node.TEXT_NODE) { segs.push({ t: f.nodeValue, b, i }); continue; }
      if (f.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = f.tagName.toUpperCase();
      if (IGNORAR.has(tag)) continue;
      if (tag === 'BR') { segs.length ? fecharLinha() : linhaEmBranco(); continue; }

      const titulo = /^H[1-6]$/.test(tag);
      const b2 = peso(f) ?? (b || titulo || tag === 'B' || tag === 'STRONG');
      const estilo = f.style?.fontStyle;
      const i2 = estilo ? estilo === 'italic' : (i || tag === 'I' || tag === 'EM');
      const bloco = BLOCO.has(tag);

      if (bloco) fecharLinha();
      if (PARAGRAFO.has(tag) || ((tag === 'UL' || tag === 'OL') && !listas.length)) linhaEmBranco();
      if (tag === 'UL' || tag === 'OL') listas.push({ ol: tag === 'OL', n: (Number(f.getAttribute('start')) || 1) - 1 });
      if (tag === 'LI') {
        const l = listas[listas.length - 1];
        prefixo = l && l.ol ? `${++l.n}. ` : '- ';
      }

      andar(f, b2, i2);

      if (tag === 'A') {
        const href = f.getAttribute('href') || '';
        const rotulo = f.textContent.trim();
        if (/^https?:\/\//i.test(href) && rotulo && !/^(https?:\/\/|www\.)/i.test(rotulo)) segs.push({ t: ` (${href})`, b: false, i: false });
      }
      if (bloco) fecharLinha();
      if (tag === 'UL' || tag === 'OL') listas.pop();
      if (tag === 'LI') prefixo = '';
      if (PARAGRAFO.has(tag) || ((tag === 'UL' || tag === 'OL') && !listas.length)) linhaEmBranco();
    }
  };
  andar(doc.body, false, false);
  fecharLinha();

  while (linhas.length && linhas[linhas.length - 1] === '') linhas.pop();
  return formatou ? linhas.join('\n') : '';
}

const dois = n => String(n).padStart(2, '0');

/** "03/11/2026 10:14" (fuso do aparelho). */
export function dataHora(iso) {
  const d = new Date(iso);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** "03/11 10:14". */
export function dataHoraCurta(iso) {
  const d = new Date(iso);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** "03/11/2026 10:14 · editado em 03/11 10:20". */
export function rotuloComentario(c) {
  return dataHora(c.criadoEm) + (c.editadoEm ? ` · editado em ${dataHoraCurta(c.editadoEm)}` : '');
}

/** Lista só para leitura (painel Concluídas): data e texto inteiro, sem editar/excluir. */
export function listaSomenteLeitura(comentarios) {
  return h('ul', { class: 'cmt-lista cmt-leitura' }, ...comentarios.map(c => h('li', { class: 'cmt' },
    h('div', { class: 'cmt-cab' }, h('span', { class: 'cmt-data num', text: rotuloComentario(c) })),
    h('div', { class: 'cmt-texto is-aberto' }, textoComLinks(c.texto, '')))));
}
