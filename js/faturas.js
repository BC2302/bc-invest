// Faturas do cartão de crédito: junta as compras/parcelas do cartão que vencem na mesma fatura
// e permite pagar (ou desfazer) tudo de uma vez. O saldo só desconta quando a fatura é paga.
import { db, mensagemErro } from './supa.js';
import { esc, brl, icon, dataLonga, dataCurta, hojeISO, parseISO, isoDate, diasEntre, openSheet, closeSheet, toast, busy } from './ui.js';

// Data de vencimento da fatura em que cai uma cobrança: o primeiro dia de vencimento do cartão a partir dela
export function vencimentoFaturaDe(dataISO, diaVenc) {
  const d = parseISO(dataISO);
  const noMes = (y, m) => new Date(y, m, Math.min(diaVenc, new Date(y, m + 1, 0).getDate()));
  let v = noMes(d.getFullYear(), d.getMonth());
  if (v < d) v = noMes(d.getFullYear(), d.getMonth() + 1);
  return isoDate(v);
}

// Separa as cobranças do cartão (agrupadas em faturas) das demais contas.
// vencs: vencimentos (pagos ou não); contaPorId: Map de contas; cartoes: lista de cartões
export function agruparFaturas(vencs, contaPorId, cartoes) {
  const cartaoPorId = new Map(cartoes.map((c) => [c.id, c]));
  const faturas = new Map();
  const outras = [];
  const vistos = new Set();
  for (const v of vencs) {
    if (vistos.has(v.id)) continue;
    vistos.add(v.id);
    const conta = contaPorId.get(v.conta_id);
    const cartao = conta?.cartao_id && (v.tipo || 'despesa') === 'despesa' ? cartaoPorId.get(conta.cartao_id) : null;
    if (!cartao) { outras.push(v); continue; }
    const vencimento = vencimentoFaturaDe(v.vencimento, cartao.dia_vencimento);
    const chave = `${cartao.id}|${vencimento}`;
    const f = faturas.get(chave) || { chave, cartao, vencimento, itens: [] };
    f.itens.push(v);
    faturas.set(chave, f);
  }
  const lista = [...faturas.values()].map((f) => {
    const itens = f.itens.sort((a, b) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : a.descricao.localeCompare(b.descricao)));
    const abertos = itens.filter((v) => !v.pago_em);
    const pagos = itens.filter((v) => v.pago_em);
    const soma = (l) => Math.round(l.reduce((s, v) => s + Number(v.valor), 0) * 100) / 100;
    return {
      ...f, itens, abertos, pagos,
      total: soma(itens), totalAberto: soma(abertos), totalPago: soma(pagos),
      paga: !abertos.length,
      pagaEm: pagos.length ? pagos.map((v) => v.pago_em).sort().pop() : null,
    };
  }).sort((a, b) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : a.cartao.nome.localeCompare(b.cartao.nome)));
  return { faturas: lista, outras };
}

export function situacaoFatura(f, hoje = hojeISO()) {
  if (f.paga) return { txt: f.pagaEm ? `Paga em ${dataLonga(f.pagaEm).slice(0, 5)}` : 'Paga', cls: 'pos' };
  const d = diasEntre(hoje, f.vencimento);
  const parcial = f.pagos.length ? ' · parte paga' : '';
  if (d < 0) return { txt: `Atrasada ${-d === 1 ? '1 dia' : `${-d} dias`}${parcial}`, cls: 'neg' };
  if (d === 0) return { txt: `Vence hoje${parcial}`, cls: 'warn' };
  if (d <= 3) return { txt: `${d === 1 ? 'Vence amanhã' : `Vence em ${d} dias`}${parcial}`, cls: 'warn' };
  return { txt: `Vence ${dataLonga(f.vencimento).slice(0, 5)}${parcial}`, cls: '' };
}

const qtd = (n) => `${n} ${n === 1 ? 'item' : 'itens'}`;

// Linha de uma fatura (para "A pagar" e Início)
export function linhaFatura(f, { botao = true, mask = (t) => t } = {}) {
  const st = situacaoFatura(f);
  const valor = f.paga ? f.total : f.totalAberto;
  return `<div class="item item-row">
    <button class="item-main" type="button" data-fatura="${esc(f.chave)}">
      <span class="item-icon ${st.cls}">${icon('card', 18, 'currentColor', 1.6)}</span>
      <span class="item-body"><span class="item-title">Fatura ${esc(f.cartao.nome)}</span>
      <span class="item-sub"><span class="${st.cls}">${st.txt}</span> · ${qtd(f.itens.length)}</span></span>
      <span class="item-value">${mask(brl(valor))}</span>
    </button>
    ${botao && !f.paga ? `<button class="pay-btn" type="button" data-pagar-fatura="${esc(f.chave)}" aria-label="Pagar fatura ${esc(f.cartao.nome)}">Pagar</button>` : ''}
  </div>`;
}

// Bloco completo de uma fatura, com os itens (aba Cartão)
export function blocoFatura(f, { aberto = false, nomeCat = () => '' } = {}) {
  const st = situacaoFatura(f);
  return `<details class="fatura"${aberto ? ' open' : ''}>
    <summary class="fatura-head">
      <span class="item-icon ${st.cls}">${icon('card', 18, 'currentColor', 1.6)}</span>
      <span class="item-body"><span class="item-title">Fatura ${esc(f.cartao.nome)} · ${dataCurta(f.vencimento)}</span>
      <span class="item-sub"><span class="${st.cls}">${st.txt}</span> · ${qtd(f.itens.length)}</span></span>
      <span class="item-value">${brl(f.paga ? f.total : f.totalAberto)}</span>
    </summary>
    <div class="list">${f.itens.map((v) => `<button class="item" type="button" data-venc="${esc(v.id)}">
      <span class="item-body"><span class="item-title">${esc(v.descricao + (v.parcela ? ` (${v.parcela}/${v.total_parcelas})` : ''))}</span>
      <span class="item-sub">${esc(nomeCat(v) || 'Sem categoria')}${v.pago_em ? ' · paga' : ''}</span></span>
      <span class="item-value">${brl(v.valor)}</span></button>`).join('')}</div>
    <div class="fatura-acoes">
      ${f.paga
        ? `<button class="btn outline" type="button" data-desfazer-fatura="${esc(f.chave)}">Desfazer pagamento da fatura</button>`
        : `<button class="btn" type="button" data-pagar-fatura="${esc(f.chave)}">Pagar fatura · ${brl(f.totalAberto)}</button>`}
    </div>
  </details>`;
}

// Pagar a fatura: confirma data e valor e paga todas as cobranças em aberto dela
export function formPagarFatura(f, recarregar) {
  const sheet = openSheet(`Fatura ${f.cartao.nome}`, `
    <div class="result-box"><span class="eyebrow">Vence em ${dataLonga(f.vencimento)}</span>
      <span class="big-number">${brl(f.totalAberto)}</span>
      <span class="chip">${qtd(f.abertos.length)} em aberto${f.pagos.length ? ` · ${brl(f.totalPago)} já pago` : ''}</span></div>
    <form class="form" novalidate>
      <label class="field">Data do pagamento
        <input name="data" type="date" value="${hojeISO()}" required></label>
      <p class="fine">Cada compra e parcela desta fatura entra em "Pagos" com esta data, e o valor sai do seu saldo.</p>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn" type="submit">Pagar ${brl(f.totalAberto)}</button>
    </form>`);
  const form = sheet.querySelector('form');
  const err = form.querySelector('.form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = form.data.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { err.textContent = 'Informe a data do pagamento.'; err.hidden = false; return; }
    let feitos = 0;
    try {
      await busy(form.querySelector('button[type=submit]'), async () => {
        for (const v of f.abertos) { await db.rpc('pagar_vencimento', { p_id: v.id, p_data: data }); feitos += 1; }
      });
      closeSheet(); toast(`Fatura ${f.cartao.nome} paga.`); recarregar();
    } catch (ex) {
      err.textContent = feitos ? `${feitos} de ${f.abertos.length} itens foram pagos. ${mensagemErro(ex)} Tente de novo para pagar o resto.` : mensagemErro(ex);
      err.hidden = false;
      if (feitos) recarregar();
    }
  });
}

export function formDesfazerFatura(f, recarregar) {
  const sheet = openSheet(`Fatura ${f.cartao.nome}`, `
    <p class="fine">Os ${qtd(f.pagos.length)} pagos desta fatura voltam para "em aberto" e o valor (${brl(f.totalPago)}) volta para o seu saldo.</p>
    <p class="form-error" role="alert" hidden></p>
    <button class="btn danger" type="button" id="confirmar">Desfazer pagamento</button>`);
  const b = sheet.querySelector('#confirmar');
  const err = sheet.querySelector('.form-error');
  b.addEventListener('click', async () => {
    try {
      await busy(b, async () => { for (const v of f.pagos) await db.rpc('desfazer_pagamento', { p_id: v.id }); });
      closeSheet(); toast('Pagamento da fatura desfeito.'); recarregar();
    } catch (ex) { err.textContent = mensagemErro(ex); err.hidden = false; recarregar(); }
  });
}

// Liga os botões de fatura dentro de um elemento
export function ligarFaturas(root, faturas, recarregar, abrirItem) {
  const porChave = new Map(faturas.map((f) => [f.chave, f]));
  root.querySelectorAll('[data-pagar-fatura]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const f = porChave.get(b.dataset.pagarFatura); if (f) formPagarFatura(f, recarregar);
  }));
  root.querySelectorAll('[data-desfazer-fatura]').forEach((b) => b.addEventListener('click', () => {
    const f = porChave.get(b.dataset.desfazerFatura); if (f) formDesfazerFatura(f, recarregar);
  }));
  root.querySelectorAll('[data-fatura]').forEach((b) => b.addEventListener('click', () => {
    const f = porChave.get(b.dataset.fatura);
    if (f) abrirItem(f);
  }));
}
