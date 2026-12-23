// Aba "Reserva": guardar R$ 38 por dia útil (seg a sex) a partir de 04/01/2027.
// Cada dia marcado é um documento em casas/<CASA_ID>/reserva/<AAAA-MM-DD>.
// Valor de hoje = R$ 38 do dia útil (se ainda não marcado) + R$ 38 por dia útil passado sem marcar.
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const VALOR = 38;
const INICIO = '2027-01-04';
const ANO = 2027;
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fm = v => BRL.format(+v || 0);
const rotulo = s => { const [y, m, d] = s.split('-').map(Number); return SEM[new Date(y, m - 1, d).getDay()] + ' ' + pad(d) + '/' + pad(m); };

export const diasUteis = (() => {
  const r = []; const [y, m, d] = INICIO.split('-').map(Number);
  for (let x = new Date(y, m - 1, d); x.getFullYear() === ANO; x.setDate(x.getDate() + 1)) { const w = x.getDay(); if (w > 0 && w < 6) r.push(iso(x)); }
  return r;
})();

// Conta o que falta: separada para poder testar.
export function situacao(feitos, hoje) {
  const atras = diasUteis.filter(d => d < hoje && !feitos.has(d));
  const hojeUtil = diasUteis.includes(hoje) && !feitos.has(hoje);
  const total = diasUteis.filter(d => feitos.has(d)).length * VALOR;
  return { atras, hojeUtil, pagar: atras.length * VALOR + (hojeUtil ? VALOR : 0), total, meta: diasUteis.length * VALOR, antes: hoje < diasUteis[0] };
}

export function criarReserva({ db, casaId, toast, traduz, hoje = () => iso(new Date()) }) {
  const col = () => collection(db, 'casas', casaId, 'reserva');
  const ref = d => doc(db, 'casas', casaId, 'reserva', d);
  let feitos = new Set(), pronto = false, abertos = null;

  function render() {
    const box = $('#rsConteudo'); if (!box) return;
    if (!pronto) { box.innerHTML = ''; $('#rsStatus').textContent = 'Carregando a reserva…'; return; }
    $('#rsStatus').textContent = 'Sincronizado entre os aparelhos. Marque o dia quando guardar.';
    const h = hoje(), s = situacao(feitos, h);
    let topo;
    if (s.antes) topo = '<div class="lbl">Começa na segunda, 4 de janeiro de 2027</div><div class="rs-val money">' + fm(VALOR) + '</div><p>por dia útil, ' + fm(VALOR * 5) + ' por semana.</p>';
    else if (!s.pagar) topo = '<div class="lbl">Hoje</div><div class="rs-val">Em dia</div><p>Nada pendente.</p>';
    else topo = '<div class="lbl">Hoje você precisa guardar</div><div class="rs-val money">' + fm(s.pagar) + '</div><p>' +
      (s.hojeUtil ? fm(VALOR) + ' de hoje' : 'Hoje não é dia útil') +
      (s.atras.length ? ' + ' + fm(s.atras.length * VALOR) + ' de ' + s.atras.length + (s.atras.length > 1 ? ' dias' : ' dia') + ' sem marcar (' + s.atras.slice(-5).map(rotulo).join(', ') + (s.atras.length > 5 ? '…' : '') + ')' : '') +
      '.</p><button type="button" class="rs-tudo" id="rsTudo">Guardei ' + fm(s.pagar) + '</button>';
    const pct = s.meta ? (s.total / s.meta) * 100 : 0;
    let html = '<section class="card rs-hoje">' + topo + '</section>' +
      '<section class="kpis rs-kpis"><div class="kpi card pos"><span>Guardado</span><b class="money">' + fm(s.total) + '</b></div><div class="kpi card warn"><span>Falta no ano</span><b class="money">' + fm(s.meta - s.total) + '</b></div><div class="kpi card"><span>Meta 2027</span><b class="money">' + fm(s.meta) + '</b><small>' + diasUteis.length + ' dias úteis</small></div></section>' +
      '<div class="ls-bar rs-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>';
    const mesAtual = s.antes ? 1 : +h.slice(5, 7);
    if (!abertos) abertos = new Set([h.slice(0, 4) === String(ANO) ? mesAtual : 1]);
    MESES.forEach((n, i) => {
      const ds = diasUteis.filter(d => +d.slice(5, 7) === i + 1); if (!ds.length) return;
      const f = ds.filter(d => feitos.has(d)).length;
      html += '<details class="card rs-mes" data-m="' + (i + 1) + '"' + (abertos.has(i + 1) ? ' open' : '') + '><summary><b>' + n + '</b><span class="mute small">' + f + ' de ' + ds.length + ' · ' + fm(f * VALOR) + ' de ' + fm(ds.length * VALOR) + '</span></summary><div class="rs-dias">' +
        ds.map(d => { const ok = feitos.has(d), cls = ok ? 'feito' : (d < h ? 'falta' : '') + (d === h ? ' hj' : ''); return '<label class="' + cls + '"><input type="checkbox" data-d="' + d + '"' + (ok ? ' checked' : '') + '>' + rotulo(d) + '</label>'; }).join('') +
        '</div></details>';
    });
    box.innerHTML = html;
  }

  async function marcar(d, on) {
    try { if (on) await setDoc(ref(d), { feito: true, valor: VALOR, em: new Date().toISOString() }); else await deleteDoc(ref(d)); }
    catch (e) { toast('Não foi possível salvar: ' + traduz(e)); }
  }
  const box = () => $('#rsConteudo');
  box().addEventListener('change', e => {
    const c = e.target.closest('input[data-d]'); if (!c || !pronto) return;
    const d = c.dataset.d; if (c.checked) feitos.add(d); else feitos.delete(d); render(); marcar(d, c.checked);
  });
  box().addEventListener('toggle', e => { const el = e.target.closest?.('details[data-m]'); if (!el || !abertos) return; el.open ? abertos.add(+el.dataset.m) : abertos.delete(+el.dataset.m); }, true);
  box().addEventListener('click', async e => {
    if (e.target.id !== 'rsTudo' || !pronto) return;
    const h = hoje(), novos = diasUteis.filter(d => d <= h && !feitos.has(d)); if (!novos.length) return;
    novos.forEach(d => feitos.add(d)); render();
    try { const wb = writeBatch(db), em = new Date().toISOString(); novos.forEach(d => wb.set(ref(d), { feito: true, valor: VALOR, em })); await wb.commit(); toast('Marquei ' + novos.length + (novos.length > 1 ? ' dias' : ' dia') + ' · ' + fm(novos.length * VALOR) + ' guardados.', () => desfazer(novos)); }
    catch (x) { toast('Não foi possível salvar: ' + traduz(x)); }
  });
  async function desfazer(ds) {
    ds.forEach(d => feitos.delete(d)); render();
    try { const wb = writeBatch(db); ds.forEach(d => wb.delete(ref(d))); await wb.commit(); } catch (x) { toast('Não foi possível desfazer: ' + traduz(x)); }
  }

  return {
    render,
    iniciar() {
      pronto = false; feitos = new Set(); render();
      return [onSnapshot(col(), s => { feitos = new Set(s.docs.filter(d => d.data().feito !== false).map(d => d.id)); pronto = true; render(); }, e => { $('#rsStatus').textContent = 'Erro ao ler a reserva: ' + traduz(e); })];
    }
  };
}
