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

const textoDif = (t) => {
  const d = Number(t.diferenca) || 0;
  return d < 0 ? ` · faltou ${brl(-d)}` : d > 0 ? ` · passou ${brl(d)}` : '';
};

export function itemTransferencia(t) {
  const d = Number(t.diferenca) || 0;
  return `<button class="item" type="button" data-transf="${esc(t.id)}">
    <span class="item-icon">${icon('swap', 18, 'currentColor', 1.6)}</span>
    <span class="item-body"><span class="item-title">${esc(t.descricao || rota(t))}</span>
    <span class="item-sub">${dataCurta(t.data)} · ${rota(t)}<span class="${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}">${textoDif(t)}</span></span></span>
    <span class="item-value">${brl(t.valor)}</span>
  </button>`;
}

// Nova transferência (ou editar uma existente)
export function formTransferencia(recarregar, t = null, { dataPadrao = hojeISO() } = {}) {
  let de = t?.de || 'conta';
  const dif0 = Number(t?.diferenca) || 0;
  let ajuste = dif0 < 0 ? 'faltou' : dif0 > 0 ? 'passou' : 'certo';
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
      <span class="field-label" id="lbl-dif">Recebeu o valor certo?</span>
      <div class="segmented three" role="group" aria-labelledby="lbl-dif">
        <button type="button" data-ajuste="certo" aria-pressed="${ajuste === 'certo'}">Certo</button>
        <button type="button" data-ajuste="faltou" aria-pressed="${ajuste === 'faltou'}">Faltou R$</button>
        <button type="button" data-ajuste="passou" aria-pressed="${ajuste === 'passou'}">Passou R$</button>
      </div>
      <label class="field" id="campo-dif"${ajuste === 'certo' ? ' hidden' : ''}><span id="lbl-dif-valor">Quanto faltou (R$)</span>
        <input name="diferenca" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${dif0 ? esc(valorInput(Math.abs(dif0))) : ''}"></label>
      <p class="fine" id="dif-resumo" hidden></p>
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
    sheet.querySelectorAll('[data-ajuste]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ajuste === ajuste)));
    const origem = de === 'conta' ? 'conta (Pix)' : 'espécie';
    const destino = de === 'conta' ? 'espécie' : 'conta (Pix)';
    form.querySelector('#transf-ajuda').textContent = de === 'conta'
      ? 'Sai da conta (Pix) e entra no dinheiro em espécie.'
      : 'Sai do dinheiro em espécie e entra na conta (Pix). Ex.: depósito.';
    form.querySelector('#campo-dif').hidden = ajuste === 'certo';
    form.querySelector('#lbl-dif-valor').textContent = ajuste === 'passou' ? 'Quanto passou (R$)' : 'Quanto faltou (R$)';
    const valor = parseValor(form.valor.value);
    const dif = parseValor(form.diferenca.value);
    const resumo = form.querySelector('#dif-resumo');
    resumo.hidden = ajuste === 'certo' || !(valor > 0) || !(dif > 0);
    if (!resumo.hidden) {
      const recebido = ajuste === 'passou' ? valor + dif : valor - dif;
      resumo.textContent = `Sai ${brl(valor)} da ${origem} e entra ${brl(recebido)} na ${destino}. `
        + (ajuste === 'passou' ? `Os ${brl(dif)} a mais entram como receita "Diferença na troca".` : `Os ${brl(dif)} que faltaram entram como despesa "Diferença na troca".`);
    }
  };
  sheet.querySelectorAll('[data-de]').forEach((b) => b.addEventListener('click', () => { de = b.dataset.de; ajustar(); }));
  sheet.querySelectorAll('[data-ajuste]').forEach((b) => b.addEventListener('click', () => {
    ajuste = b.dataset.ajuste; ajustar();
    if (ajuste !== 'certo') form.diferenca.focus();
  }));
  form.valor.addEventListener('input', ajustar);
  form.diferenca.addEventListener('input', ajustar);
  ajustar();
  form.valor.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valor = parseValor(form.valor.value);
    const data = form.data.value;
    if (!(valor > 0)) return falha('Informe um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return falha('Informe a data.');
    let diferenca = 0;
    if (ajuste !== 'certo') {
      const dif = parseValor(form.diferenca.value);
      if (!(dif > 0)) return falha(ajuste === 'passou' ? 'Informe quanto passou.' : 'Informe quanto faltou.');
      if (ajuste === 'faltou' && dif >= valor) return falha('O que faltou não pode ser maior que o valor.');
      diferenca = ajuste === 'passou' ? dif : -dif;
    }
    const row = { valor, data, de, para: de === 'conta' ? 'especie' : 'conta' };
    try {
      await busy(form.querySelector('button[type=submit]'), () => db.rpc('salvar_transferencia', {
        p_id: t?.id || null, p_data: data, p_valor: valor, p_de: de, p_descricao: form.descricao.value.trim() || null, p_diferenca: diferenca,
      }));
      closeSheet();
      toast(t ? 'Transferência atualizada.' : `${brl(valor)} transferidos: ${rota(row)}${textoDif({ diferenca })}.`);
      recarregar();
    } catch (ex) {
      falha(/transferencia/.test(ex.message || '') && /function|exist/.test(ex.message || '') ? 'As transferências ainda não foram ativadas no banco de dados.' : mensagemErro(ex));
    }
  });
  const del = sheet.querySelector('#excluir');
  if (del) {
    let armado = false;
    del.addEventListener('click', async () => {
      if (!armado) { armado = true; del.textContent = 'Toque de novo para confirmar'; return; }
      try { await busy(del, () => db.rpc('excluir_transferencia', { p_id: t.id })); closeSheet(); toast('Transferência excluída.'); recarregar(); } catch (ex) { falha(mensagemErro(ex)); }
    });
  }
}
