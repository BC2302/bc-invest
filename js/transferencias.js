// Transferências entre a conta (Pix/banco) e o dinheiro em espécie.
// Não são receita nem despesa: o saldo total não muda, só o lugar onde o dinheiro está.
import { db, mensagemErro } from './supa.js';
import { esc, brl, icon, dataCurta, hojeISO, parseValor, valorInput, openSheet, closeSheet, toast, busy } from './ui.js';

export const LOCAIS = { conta: 'Pix / conta', especie: 'Espécie' };
const rota = (t) => `${LOCAIS[t.de]} → ${LOCAIS[t.para]}`;

// Linha "Pix / conta R$ X · Espécie R$ Y" (embaixo do saldo)
export function linhaLocais(s, { mask = (t) => t, botao = true } = {}) {
  if (!s) return '';
  const caixa = (ic, nome, v) => `<div class="stat boxed local">
      <span class="stat-label local-nome">${icon(ic, 14, 'currentColor', 1.6)} ${nome}</span>
      <span class="stat-value${v < 0 ? ' neg' : ''}">${mask(brl(v))}</span></div>`;
  return `<div class="locais" aria-label="Onde está o dinheiro">
    ${caixa('bank', 'Pix / conta', s.conta)}${caixa('cash', 'Espécie', s.especie)}
    ${botao ? `<button class="btn outline locais-btn" type="button" data-transferir>${icon('swap', 16, 'currentColor', 1.8)} Transferir</button>` : ''}
  </div>`;
}

export function itemTransferencia(t) {
  return `<button class="item" type="button" data-transf="${esc(t.id)}">
    <span class="item-icon">${icon('swap', 18, 'currentColor', 1.6)}</span>
    <span class="item-body"><span class="item-title">${esc(t.descricao || rota(t))}</span>
    <span class="item-sub">${dataCurta(t.data)} · ${rota(t)}</span></span>
    <span class="item-value">${brl(t.valor)}</span>
  </button>`;
}

// Nova transferência (ou editar uma existente)
export function formTransferencia(recarregar, t = null, { dataPadrao = hojeISO() } = {}) {
  let de = t?.de || 'conta';
  const sheet = openSheet(t ? 'Editar transferência' : 'Transferir', `
    <form class="form" novalidate>
      <p class="fine" style="margin:0">Para quando o dinheiro só muda de lugar, sem ser gasto nem recebido. Ex.: alguém te deu dinheiro vivo e você mandou o Pix.</p>
      <div class="segmented" role="group" aria-label="Direção">
        <button type="button" data-de="conta" aria-pressed="${de === 'conta'}">Pix → Espécie</button>
        <button type="button" data-de="especie" aria-pressed="${de === 'especie'}">Espécie → Pix</button>
      </div>
      <p class="fine" id="transf-ajuda"></p>
      <div class="grid-2">
        <label class="field">Valor (R$)
          <input class="big" name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(valorInput(t?.valor))}" required></label>
        <label class="field">Data
          <input name="data" type="date" value="${esc(t?.data || dataPadrao)}" required></label>
      </div>
      <label class="field">Descrição (opcional)
        <input name="descricao" maxlength="80" autocomplete="off" placeholder="Ex.: Troca com João, saque no caixa" value="${esc(t?.descricao || '')}"></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn" type="submit">${t ? 'Salvar alterações' : 'Transferir'}</button>
      ${t ? '<button class="btn danger" type="button" id="excluir">Excluir transferência</button>' : ''}
    </form>`);
  const form = sheet.querySelector('form');
  const err = form.querySelector('.form-error');
  const falha = (m) => { err.textContent = m; err.hidden = false; };
  const ajustar = () => {
    sheet.querySelectorAll('[data-de]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.de === de)));
    form.querySelector('#transf-ajuda').textContent = de === 'conta'
      ? 'Sai da conta (Pix) e entra no dinheiro em espécie.'
      : 'Sai do dinheiro em espécie e entra na conta (Pix). Ex.: depósito.';
  };
  sheet.querySelectorAll('[data-de]').forEach((b) => b.addEventListener('click', () => { de = b.dataset.de; ajustar(); }));
  ajustar();
  form.valor.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valor = parseValor(form.valor.value);
    const data = form.data.value;
    if (!(valor > 0)) return falha('Informe um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return falha('Informe a data.');
    const row = { valor, data, de, para: de === 'conta' ? 'especie' : 'conta', descricao: form.descricao.value.trim() || null };
    try {
      await busy(form.querySelector('button[type=submit]'), () => (t ? db.update('transferencias', t.id, row) : db.insert('transferencias', row)));
      closeSheet(); toast(t ? 'Transferência atualizada.' : `${brl(valor)} transferidos: ${rota(row)}.`); recarregar();
    } catch (ex) {
      falha(/transferencias/.test(ex.message || '') ? 'As transferências ainda não foram ativadas no banco de dados.' : mensagemErro(ex));
    }
  });
  const del = sheet.querySelector('#excluir');
  if (del) {
    let armado = false;
    del.addEventListener('click', async () => {
      if (!armado) { armado = true; del.textContent = 'Toque de novo para confirmar'; return; }
      try { await busy(del, () => db.remove('transferencias', t.id)); closeSheet(); toast('Transferência excluída.'); recarregar(); } catch (ex) { falha(mensagemErro(ex)); }
    });
  }
}
