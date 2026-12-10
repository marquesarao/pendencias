// Seções "Em foco" e "Todas": seleção do que aparece, agrupamento, estados vazios.

import { h, icone, reconciliar, contem } from './dom.js';
import { criarLinha, atualizarLinha, ajustarAltura, medirComentarios, criarEtapaFoco, atualizarEtapaFoco } from './row.js';
import { pendenciasAtivas, tagsDe, tagsAtivas, tagsNaOrdem, observacoesDe, comentariosDe, etapasEmFoco } from '../store.js';
import { ehHoje, temFiltro, passaNosFiltros } from '../util.js';

const linhas = new Map(); // id → elemento (reaproveitado entre renders)
const linhasEtapa = new Map(); // id da etapa em foco → elemento
const linhasEtapaLista = new Map(); // id da etapa → elemento da linha na Lista corrida
const grupos = new Map(); // chave → { el, zona, cab }
const vazios = new Map(); // chave → elemento

function linhaDe(id) {
  let el = linhas.get(id);
  if (!el) { el = criarLinha(id); linhas.set(id, el); }
  return el;
}

function vazio(chave, conteudo) {
  let el = vazios.get(chave);
  if (!el) { el = h('div', { class: 'empty' }); vazios.set(chave, el); }
  el.replaceChildren(...conteudo);
  return el;
}

// Concluídas de hoje ficam no fim da zona, riscadas.
const abertasPrimeiro = (a, b) => (a.feito - b.feito) || (a.ordem - b.ordem);

export function corresponde(p, termo) {
  if (!termo) return true;
  return contem(p.titulo, termo) || observacoesDe(p.id).some(o => contem(o.texto, termo)) ||
    comentariosDe(p.id).some(c => contem(c.texto, termo));
}

/**
 * Desenha as seções. Devolve os ids visíveis na ordem da tela (para a navegação por teclado).
 * @param {object} ui estado da interface
 */
export function renderizarLista(ui) {
  const termo = ui.buscando ? ui.termo : '';
  const naLista = pendenciasAtivas().filter(p => !p.feito || ehHoje(p.feitoEm));
  let visiveis = naLista;
  if (temFiltro(ui.filtros)) visiveis = visiveis.filter(p => passaNosFiltros(p, ui.filtros));
  if (termo) visiveis = visiveis.filter(p => corresponde(p, termo));

  const foco = visiveis.filter(p => p.foco).sort(abertasPrimeiro);
  const resto = visiveis.filter(p => !p.foco).sort(abertasPrimeiro);
  const agrupar = ui.modo === 'agrupar' && !temFiltro(ui.filtros) && !termo;
  const ordemTela = [];

  const opcoes = (p, ocultarPrimeiraTag) => ({
    ocultarPrimeiraTag, termo, aberto: ui.aberto === p.id, selecionado: ui.selecionado === p.id,
    confirmar: ui.confirmarExclusao === p.id, editandoTitulo: ui.editandoTitulo === p.id,
    tagsAbertas: ui.tagsAbertas === p.id, editandoEtapa: ui.editandoEtapa,
    editandoComentario: ui.editandoComentario, confirmarComentario: ui.confirmarComentario,
    comentariosAbertos: ui.comentariosAbertos,
  });
  const montar = (lista, ocultar) => lista.map(p => {
    const el = linhaDe(p.id);
    atualizarLinha(el, p, opcoes(p, ocultar));
    ordemTela.push(p.id);
    return el;
  });

  // Em foco
  const secFoco = document.getElementById('sec-foco');
  const zonaFoco = document.getElementById('foco');
  const filtrando = temFiltro(ui.filtros) || !!termo;
  // Etapas em foco: depois das pendências em foco, na ordem das pendências a que pertencem.
  // Valem os mesmos filtros/busca da pendência; pendência concluída não mostra etapa em foco.
  const pais = new Map(visiveis.filter(p => !p.feito).map((p, i) => [p.id, { p, i }]));
  const etapasFoco = etapasEmFoco().filter(x => pais.has(x.pendenciaId))
    .sort((a, b) => (pais.get(a.pendenciaId).i - pais.get(b.pendenciaId).i) || (a.ordem - b.ordem));
  const nosEtapa = etapasFoco.map(x => {
    let el = linhasEtapa.get(x.id);
    if (!el) { el = criarEtapaFoco(x.id); linhasEtapa.set(x.id, el); }
    atualizarEtapaFoco(el, x, pais.get(x.pendenciaId).p, termo);
    return el;
  });
  const usadasEtapa = new Set(etapasFoco.map(x => x.id));
  for (const id of linhasEtapa.keys()) if (!usadasEtapa.has(id)) linhasEtapa.delete(id);

  const totalFoco = foco.length + etapasFoco.length;
  secFoco.hidden = filtrando && !totalFoco;
  secFoco.classList.toggle('is-vazio', !totalFoco); // celular: vira uma linha fina
  document.getElementById('h-foco').dataset.n = totalFoco || '';
  reconciliar(zonaFoco, totalFoco ? [...montar(foco, false), ...nosEtapa] : [vazio('foco', [
    icone('star'),
    h('span', { class: 'so-desktop', text: 'Nada em foco. Toque na estrela de um item ou de uma etapa para trazê-lo para cá.' }),
    h('span', { class: 'so-celular', text: 'Nada em foco — toque na estrela de um item' }),
  ])]);

  // Todas
  const raizTodas = document.getElementById('todas');
  document.getElementById('h-todas').dataset.n = resto.filter(p => !p.feito).length || '';
  document.getElementById('modo').hidden = filtrando;
  document.getElementById('ordem').hidden = agrupar || !resto.length; // só onde a ordem é automática
  document.getElementById('ordem-tags').hidden = tagsAtivas().length < 2;
  let blocos;
  const usadasLista = new Set();

  if (!resto.length) {
    blocos = [vazio('todas', mensagemVazia(ui, termo, naLista.length, foco.length))];
  } else if (agrupar) {
    const porTag = new Map(tagsNaOrdem().map(t => [t.id, []]));
    const semTag = [];
    for (const p of resto) {
      const primeira = tagsDe(p)[0];
      (primeira ? porTag.get(primeira.id) : semTag).push(p);
    }
    blocos = [];
    for (const t of tagsNaOrdem()) {
      const itens = porTag.get(t.id);
      if (itens.length) blocos.push(grupo(t.id, t.nome, t.cor, itens, montar(itens, true)));
    }
    if (semTag.length) blocos.push(grupo('sem', 'Sem tag', null, semTag, montar(semTag, true)));
  } else {
    // Lista corrida: pendência com etapas em aberto vira uma linha por etapa ("Pendência → etapa");
    // aberta, volta a ser a linha normal com o detalhe. As demais ficam como sempre.
    // Ordem automática, escolhida no seletor "Por tag | Por data". Por tag: 1ª tag (na ordem dos
    // chips; sem tag por último) → data (a prevista da etapa ou, sem ela, o prazo da pendência; sem
    // data por último) → ordem manual. Por data: data → tag → ordem manual. Concluídas de hoje
    // no fim. Por isso não há arraste aqui (a ordem manual se ajusta no modo Agrupar).
    const posTag = new Map(tagsNaOrdem().map((t, i) => [t.id, i]));
    const entradas = [];
    for (const p of resto) {
      const primeira = tagsDe(p)[0];
      const tag = primeira ? posTag.get(primeira.id) : Infinity;
      const emAberto = p.feito || ui.aberto === p.id ? [] : observacoesDe(p.id).filter(x => x.tipo !== 'ok');
      if (!emAberto.length) entradas.push({ p, x: null, tag, data: p.prazo || '9999' });
      for (const x of emAberto) entradas.push({ p, x, tag, data: x.prazo || p.prazo || '9999' });
    }
    const porTag = (a, b) => a.tag - b.tag; // Infinity − Infinity = NaN → empate
    const porData = (a, b) => a.data.localeCompare(b.data);
    const [c1, c2] = ui.ordem === 'data' ? [porData, porTag] : [porTag, porData];
    entradas.sort((a, b) => (a.p.feito - b.p.feito) || c1(a, b) || c2(a, b) ||
      (a.p.ordem - b.p.ordem) || ((a.x ? a.x.ordem : 0) - (b.x ? b.x.ordem : 0)));
    const nos = [];
    for (const { p, x } of entradas) {
      if (!x) { nos.push(...montar([p], false)); continue; }
      let el = linhasEtapaLista.get(x.id);
      if (!el) { el = criarEtapaFoco(x.id); linhasEtapaLista.set(x.id, el); }
      atualizarEtapaFoco(el, x, p, termo);
      usadasLista.add(x.id);
      nos.push(el);
    }
    blocos = [grupo('corrida', null, null, resto, nos)];
  }
  for (const id of linhasEtapaLista.keys()) if (!usadasLista.has(id)) linhasEtapaLista.delete(id);
  reconciliar(raizTodas, blocos);

  // Esquece linhas que sumiram (excluídas, concluídas em outro dia).
  const usados = new Set(ordemTela);
  for (const id of linhas.keys()) if (!usados.has(id)) linhas.delete(id);

  document.querySelectorAll('.row.is-editing .title-edit, .obs-edit, .row.is-open .cmt-campo, .cmt-edit').forEach(ajustarAltura);
  const aberto = ui.aberto && linhas.get(ui.aberto);
  if (aberto) medirComentarios(aberto);
  return ordemTela;
}

function grupo(chave, nome, cor, itens, nos) {
  let g = grupos.get(chave);
  if (!g) {
    const zona = h('div', { class: 'zone', role: 'list' });
    const cab = nome ? h('div', { class: 'group-head' }) : null;
    g = { el: h('div', { class: 'group', 'data-grupo': chave }, cab, zona), zona, cab };
    grupos.set(chave, g);
  }
  if (g.cab) {
    const abertas = itens.filter(p => !p.feito).length;
    g.cab.replaceChildren(
      h('span', { class: 'dot', 'data-cor': cor || 'nenhuma' }),
      h('span', { class: 'group-name', text: nome }),
      h('span', { class: 'group-n num', text: String(abertas) }),
      h('span', { class: 'group-rule' }));
  }
  reconciliar(g.zona, nos);
  return g.el;
}

function mensagemVazia(ui, termo, totalNaLista, emFoco) {
  if (termo) return [icone('search'), h('span', {}, 'Nada encontrado para ', h('strong', { text: `“${ui.termoBruto}”` }), '.')];
  if (temFiltro(ui.filtros)) {
    const msg = emFoco ? 'O resto do que passa nos filtros está em foco.'
      : ui.filtros.aguardando && !ui.filtros.tags.length ? 'Nada aguardando.'
        : 'Nada em aberto com estes filtros.';
    return [icone(ui.filtros.aguardando ? 'wait' : 'tag'), h('span', {}, msg)];
  }
  if (totalNaLista) return [icone('star'), h('span', {}, 'Tudo o que falta está em foco. Bom trabalho.')];
  return [icone('check'), h('span', {},
    h('strong', { text: 'Tudo em dia. ' }), 'Escreva acima e tecle Enter para anotar uma pendência. ',
    'Dica: comece com o nome de uma tag, como ', h('em', { text: 'casa: trocar a lâmpada' }), '.')];
}
