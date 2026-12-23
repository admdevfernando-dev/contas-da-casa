import './style.css';
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, deleteDoc, getDoc, writeBatch } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { firebaseConfig, CASA_ID } from './firebase-config.js';
import { criarLista } from './lista.js';
import { criarReserva } from './reserva.js';

/* ---------------- utilidades ---------------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fm = v => BRL.format(+v || 0);
const pad = n => String(n).padStart(2, '0');
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const CATS = ['Moradia', 'Contas de consumo', 'Alimentação', 'Transporte', 'Saúde', 'Educação', 'Cartão e dívidas', 'Lazer', 'Outros'];
const PRESETS = [['Aluguel', 'fixa', 'Moradia', 10], ['Energia', 'variavel', 'Contas de consumo', 15], ['Água', 'variavel', 'Contas de consumo', 20], ['Internet', 'fixa', 'Contas de consumo', 10], ['Cartão de crédito', 'variavel', 'Cartão e dívidas', 10], ['Mercado', 'variavel', 'Alimentação', 5]];
const hoje = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const mk = (y, m) => y + '-' + pad(m + 1);
const isoD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const brD = s => String(s || '').split('-').reverse().join('/');
const lastDay = (y, m) => new Date(y, m + 1, 0).getDate();
const parseVal = s => { s = String(s ?? '').trim().replace(/[R$\s]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const fmIn = v => (+v ? (+v).toFixed(2).replace('.', ',') : '');
const novoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const radio = n => document.querySelector(`[name=${n}]:checked`).value;
const setRadio = (n, v) => { document.querySelector(`[name=${n}][value=${v}]`).checked = true; };
const nativo = Capacitor.isNativePlatform();

let tT;
function toast(msg, undo) {
  $('#tMsg').textContent = msg; const b = $('#tBtn'); b.hidden = !undo;
  b.onclick = () => { undo(); $('#toast').style.display = 'none'; };
  $('#toast').style.display = 'flex'; clearTimeout(tT); tT = setTimeout(() => ($('#toast').style.display = 'none'), 6000);
}

/* ---------------- Firebase ---------------- */
const configOk = firebaseConfig && firebaseConfig.apiKey && !/COLE/.test(firebaseConfig.apiKey);
let auth, db, lista, reserva;
if (!configOk) { $('#telaSetup').hidden = false; }
else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { db = initializeFirestore(app, {}); }
  lista = criarLista({ db, app, casaId: CASA_ID, toast, traduz });
  reserva = criarReserva({ db, casaId: CASA_ID, toast, traduz });
  document.addEventListener('aba-reserva', () => reserva.render());
}
const col = n => collection(db, 'casas', CASA_ID, n);
const ref = (n, id) => doc(db, 'casas', CASA_ID, n, id);
const casaRef = () => doc(db, 'casas', CASA_ID);

function salvar(r, data) {
  const p = data ? setDoc(r, data) : deleteDoc(r);
  p.catch(e => toast('Não foi possível salvar: ' + traduz(e)));
  return p;
}
function traduz(e) {
  const c = e?.code || '';
  return ({
    'permission-denied': 'este e-mail não tem permissão (confira as regras do Firestore)',
    'auth/invalid-credential': 'e-mail ou senha incorretos', 'auth/wrong-password': 'senha incorreta', 'auth/user-not-found': 'e-mail não cadastrado',
    'auth/email-already-in-use': 'este e-mail já tem conta; use Entrar', 'auth/weak-password': 'a senha precisa ter ao menos 6 caracteres',
    'auth/invalid-email': 'e-mail inválido', 'auth/network-request-failed': 'sem internet', 'auth/too-many-requests': 'muitas tentativas; espere um pouco',
    'auth/operation-not-allowed': 'login por e-mail e senha não está ativado no Firebase'
  })[c.replace(/^firestore\//, '')] || e?.message || String(e);
}

/* ---------------- estado ---------------- */
let contas = [], pags = {}, rendas = [], cfg = { aviso: 3 }, carregado = { c: false, p: false, r: false, g: false }, unsubs = [];
const t0 = hoje(); let cur = { y: t0.getFullYear(), m: t0.getMonth() };
const pronto = () => carregado.c && carregado.p && carregado.r && carregado.g;

const aplica = (c, k) => c.freq === 'unica' ? c.mes === k : (c.inicio || '0000-00') <= k && (!c.fim || k <= c.fim);
const naData = (x, y, m) => new Date(y, m, Math.min(+x.dia || 1, lastDay(y, m)));
function itens(y, m) {
  const k = mk(y, m), t = hoje();
  return contas.filter(c => aplica(c, k)).map(c => {
    const id = k + '_' + c.id, p = pags[id], d = naData(c, y, m), dd = Math.round((d - t) / 864e5);
    const st = p ? 'paga' : dd < 0 ? 'atrasada' : dd === 0 ? 'hoje' : dd <= cfg.aviso ? 'breve' : 'futura';
    return { c, p, id, d, dd, st, k, valor: p ? +p.valor : +c.valor };
  }).sort((a, b) => a.d - b.d || String(a.c.nome).localeCompare(b.c.nome));
}
const entradas = (y, m) => { const k = mk(y, m); return rendas.filter(r => aplica(r, k)).map(r => ({ r, d: naData(r, y, m) })).sort((a, b) => a.d - b.d); };
const quando = it => it.st === 'paga' ? 'paga em ' + brD(it.p.pagoEm) : it.dd < 0 ? (-it.dd === 1 ? 'venceu ontem' : 'atrasada há ' + (-it.dd) + ' dias') : it.dd === 0 ? 'vence hoje' : it.dd === 1 ? 'vence amanhã' : 'vence em ' + it.dd + ' dias';

/* ---------------- tela ---------------- */
const COR = { 'Moradia': '#3b82f6', 'Contas de consumo': '#06b6d4', 'Alimentação': '#f59e0b', 'Transporte': '#8b5cf6', 'Saúde': '#ec4899', 'Educação': '#14b8a6', 'Cartão e dívidas': '#ef4444', 'Lazer': '#22c55e', 'Outros': '#64748b' };
const corCat = c => COR[c] || COR.Outros;
const iniciais = s => String(s || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/ +/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';
const ST_TXT = { paga: 'Paga', atrasada: 'Atrasada', hoje: 'Vence hoje', breve: 'Vence logo', futura: 'Em dia' };
let filtro = 'todas';
function render() {
  const { y, m } = cur, L = itens(y, m), E = entradas(y, m), n = lastDay(y, m), t = hoje(), eMes = y === t.getFullYear() && m === t.getMonth();
  $('#mesNome').textContent = MES[m] + ' ' + y;
  const dm = (y - t.getFullYear()) * 12 + (m - t.getMonth());
  $('#mesSub').textContent = dm === 0 ? 'mês atual' : dm === 1 ? 'próximo mês' : dm === -1 ? 'mês passado' : (dm > 0 ? 'daqui a ' + dm + ' meses' : 'há ' + (-dm) + ' meses') + ' · toque para voltar';
  const ent = E.reduce((s, e) => s + (+e.r.valor || 0), 0), tot = L.reduce((s, i) => s + i.valor, 0), pagas = L.filter(i => i.st === 'paga'), pend = L.filter(i => i.st !== 'paga');
  const pago = pagas.reduce((s, i) => s + i.valor, 0), ap = pend.reduce((s, i) => s + i.valor, 0), sob = ent - tot, pct = tot ? Math.round(pago / tot * 100) : 0;

  $('#hero').classList.toggle('neg-bg', sob < 0);
  $('#heroLbl').textContent = sob < 0 ? 'Vai faltar em ' + MES[m] : 'Sobra prevista em ' + MES[m];
  $('#kSob').textContent = (sob < 0 ? '− ' : '') + fm(Math.abs(sob));
  $('#heroPill').textContent = ent ? Math.round(tot / ent * 100) + '% da renda' : 'cadastre suas entradas';
  $('#barPago').style.width = pct + '%';
  $('#kPagS').textContent = fm(pago) + ' pagos de ' + fm(tot);
  $('#kPctS').textContent = pct + '% pago';
  $('#kEnt').textContent = '+ ' + fm(ent); $('#kEntS').textContent = E.length ? E.length + (E.length > 1 ? ' fontes de renda' : ' fonte de renda') : 'nenhuma entrada';
  $('#kCon').textContent = '− ' + fm(tot); $('#kConS').textContent = L.length + ' conta' + (L.length === 1 ? '' : 's');
  $('#kPag').textContent = fm(ap); $('#kPagN').textContent = pend.length ? pend.length + ' conta' + (pend.length > 1 ? 's' : '') + ' em aberto' : 'nada em aberto';

  const atr = L.filter(i => i.st === 'atrasada'), urg = L.filter(i => i.st === 'hoje' || i.st === 'breve'), al = $('#alerta');
  if (atr.length || urg.length) {
    al.className = 'alerta ' + (atr.length || urg.some(i => i.st === 'hoje') ? 'r' : 'a'); al.style.display = 'block';
    al.textContent = [atr.length ? atr.length + (atr.length > 1 ? ' contas atrasadas: ' : ' conta atrasada: ') + atr.map(i => i.c.nome).join(', ') : '', urg.length ? 'Vencem em até ' + cfg.aviso + ' dias: ' + urg.map(i => i.c.nome + ' (' + pad(i.d.getDate()) + '/' + pad(m + 1) + ')').join(', ') : ''].filter(Boolean).join(' · ');
  } else if (L.length && !pend.length) { al.className = 'alerta g'; al.style.display = 'block'; al.textContent = 'Tudo pago em ' + MES[m] + '. Muito bem!'; }
  else al.style.display = 'none';

  let h = '';
  for (let d = 1; d <= n; d++) {
    const its = L.filter(i => i.d.getDate() === d), es = E.filter(e => e.d.getDate() === d), dt = new Date(y, m, d);
    const tip = [...es.map(e => '+ ' + e.r.nome + ' ' + fm(e.r.valor)), ...its.map(i => i.c.nome + ' ' + fm(i.valor))].join(' · ');
    h += '<div class="dia' + (eMes && d === t.getDate() ? ' hj' : '') + (its.length || es.length ? '' : ' vazio') + '" title="' + esc(tip) + '"><em>' + SEM[dt.getDay()] + '</em><b>' + d + '</b><span class="ds">' + es.map(() => '<i class="ent"></i>').join('') + its.map(i => '<i class="' + i.st + '"></i>').join('') + '</span></div>';
  }
  const s = $('#strip'); s.innerHTML = h;
  if (eMes && !s.dataset.rolou) { const hj = s.querySelector('.hj'); if (hj) { s.scrollLeft = Math.max(0, hj.getBoundingClientRect().left - s.getBoundingClientRect().left - s.clientWidth / 2 + 23); s.dataset.rolou = '1'; } }

  const cont = { todas: L.length, apagar: pend.length, atrasadas: atr.length, pagas: pagas.length };
  document.querySelectorAll('#filtros button').forEach(b => { b.classList.toggle('on', b.dataset.f === filtro); const nome = { todas: 'Todas', apagar: 'A pagar', atrasadas: 'Atrasadas', pagas: 'Pagas' }[b.dataset.f]; b.innerHTML = nome + '<span class="ct">' + cont[b.dataset.f] + '</span>'; });
  const LF = L.filter(i => filtro === 'todas' || (filtro === 'apagar' && i.st !== 'paga') || (filtro === 'atrasadas' && i.st === 'atrasada') || (filtro === 'pagas' && i.st === 'paga'));
  $('#tLista').textContent = 'Vencimentos';
  const ul = $('#lista');
  if (!L.length) ul.innerHTML = '<li class="vazio">' + (contas.length ? 'Nenhuma conta para ' + MES[m] + '.' : 'Nenhuma conta cadastrada ainda. Toque em “+ Nova conta” ou importe o backup em Dados.') + '</li>';
  else if (!LF.length) ul.innerHTML = '<li class="vazio">Nada aqui neste filtro.</li>';
  else ul.innerHTML = LF.map(i => '<li class="row ' + i.st + '"><div class="av-ico" style="background:' + corCat(i.c.categoria) + '">' + esc(iniciais(i.c.nome)) + '<small>' + pad(i.d.getDate()) + '</small></div>' +
    '<div><button class="n" data-ed="' + esc(i.c.id) + '">' + esc(i.c.nome) + '</button><div class="meta"><span class="st ' + i.st + '">' + (i.st === 'futura' || i.st === 'breve' || i.st === 'atrasada' ? esc(quando(i)) : ST_TXT[i.st] + (i.st === 'paga' ? ' em ' + esc(brD(i.p.pagoEm).slice(0, 5)) : '')) + '</span><span>' + esc(i.c.categoria || 'Outros') + (i.c.tipo === 'variavel' ? ' · variável' : '') + (i.c.fim ? ' · até ' + esc(brD(i.c.fim)) : '') + '</span></div></div>' +
    '<div class="r-end"><div class="v money">' + fm(i.valor) + (i.c.tipo === 'variavel' && !i.p ? '<small>estimado</small>' : '') + '</div>' +
    '<div class="act">' + (i.p ? '<button class="b-ic' + (i.p.comprovante ? ' tem' : '') + '" data-comp="' + esc(i.id) + '" title="' + (i.p.comprovante ? 'Ver comprovante' : 'Anexar comprovante') + '" aria-label="' + (i.p.comprovante ? 'Ver comprovante' : 'Anexar comprovante') + '"><svg viewBox="0 0 24 24"><path d="M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7"/></svg></button><button class="b-ic" data-un="' + esc(i.id) + '" title="Desfazer pagamento" aria-label="Desfazer pagamento"><svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg></button>' : '<button class="b-pay" data-pay="' + esc(i.c.id) + '"><svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>Pagar</button>') + '</div></div></li>').join('');

  const k = mk(y, m);
  $('#rendas').innerHTML = rendas.length ? [...rendas].sort((a, b) => (+a.dia) - (+b.dia)).map(r => '<li data-r="' + esc(r.id) + '" class="' + (aplica(r, k) ? '' : 'fora') + '"><span class="rd num">' + pad(r.dia) + '</span><span><span class="rn">' + esc(r.nome) + '</span><span class="rm">' + (r.freq === 'unica' ? 'só em ' + esc(brD(r.mes)) : 'todo mês' + (r.fim ? ' até ' + esc(brD(r.fim)) : '')) + '</span></span><span class="rv money">+ ' + fm(r.valor) + '</span></li>').join('') + '<li class="tot"><span></span><span>Total em ' + MES[m] + '</span><span class="rv money">+ ' + fm(ent) + '</span></li>' : '<li class="vazio" style="cursor:default">Nenhuma entrada ainda. Cadastre os salários e rendas extras.</li>';

  const byC = {}; L.forEach(i => { const c = i.c.categoria || 'Outros'; byC[c] = (byC[c] || 0) + i.valor; });
  const ce = Object.entries(byC).sort((a, b) => b[1] - a[1]);
  if (ce.length && tot) {
    const R = 60, C = 2 * Math.PI * R; let off = 0;
    const arcs = ce.map(([c, v]) => { const len = v / tot * C, seg = '<circle r="' + R + '" cx="75" cy="75" fill="none" stroke="' + corCat(c) + '" stroke-width="20" stroke-dasharray="' + Math.max(0, len - 2).toFixed(2) + ' ' + (C - Math.max(0, len - 2)).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '"/>'; off += len; return seg; }).join('');
    $('#donut').innerHTML = '<svg viewBox="0 0 150 150"><circle r="' + R + '" cx="75" cy="75" fill="none" stroke="var(--card2)" stroke-width="20"/>' + arcs + '</svg><div class="ctr"><b class="money">' + fm(tot) + '</b><small>em contas</small></div>';
    $('#cats').innerHTML = ce.map(([c, v]) => '<li><i style="background:' + corCat(c) + '"></i><span>' + esc(c) + '<em>' + Math.round(v / tot * 100) + '%</em></span><span class="money">' + fm(v) + '</span></li>').join('');
  } else { $('#donut').innerHTML = ''; $('#cats').innerHTML = '<li class="vazio" style="display:block">Aparece quando houver contas no mês.</li>'; }
  $('#cAv').value = String(cfg.aviso || 3);
}
function setStatus(msg) { $('#status').textContent = msg || (pronto() ? 'Sincronizado · ' + contas.length + ' contas · ' + rendas.length + ' entradas' : 'Carregando…'); }

/* ---------------- login ---------------- */
function erroLogin(e) { $('#loginErro').textContent = typeof e === 'string' ? e : traduz(e); }
if (configOk) {
  $('#frmLogin').onsubmit = async e => {
    e.preventDefault(); erroLogin('');
    try { await signInWithEmailAndPassword(auth, $('#lEmail').value.trim(), $('#lSenha').value); } catch (x) { erroLogin(x); }
  };
  $('#lCriar').onclick = async () => {
    erroLogin(''); if (!$('#frmLogin').reportValidity()) return;
    try { const u = await createUserWithEmailAndPassword(auth, $('#lEmail').value.trim(), $('#lSenha').value); await sendEmailVerification(u.user); } catch (x) { erroLogin(x); }
  };
  $('#lEsqueci').onclick = async () => {
    const em = $('#lEmail').value.trim(); if (!em) return erroLogin('Digite seu e-mail primeiro.');
    try { await sendPasswordResetEmail(auth, em); erroLogin('Enviamos um link para redefinir a senha.'); } catch (x) { erroLogin(x); }
  };
  onAuthStateChanged(auth, async user => {
    unsubs.forEach(u => u()); unsubs = [];
    if (!user) { $('#telaApp').hidden = true; $('#fab').hidden = true; $('#telaLogin').hidden = false; $('#loginMsg').textContent = 'Entre com seu e-mail e senha.'; return; }
    if (!user.emailVerified) {
      await user.reload().catch(() => {});
      if (!auth.currentUser?.emailVerified) {
        $('#telaApp').hidden = true; $('#telaLogin').hidden = false;
        $('#loginMsg').textContent = 'Confirme seu e-mail: abra o link que enviamos para ' + user.email + ' (veja também o spam) e depois toque em Entrar.';
        await signOut(auth); return;
      }
    }
    $('#telaLogin').hidden = true; $('#telaApp').hidden = false; $('#fab').hidden = false; $('#quem').textContent = 'Conectado como ' + user.email;
    iniciarDados();
  });
}
$('#btnSair').onclick = () => signOut(auth);

function iniciarDados() {
  carregado = { c: false, p: false, r: false, g: false }; setStatus(); render();
  const err = e => setStatus('Erro: ' + traduz(e));
  const ok = () => { setStatus(); if (pronto()) agendarDepois(); };
  unsubs.push(onSnapshot(col('contas'), s => { contas = s.docs.map(d => ({ ...d.data(), id: d.id })); carregado.c = true; render(); ok(); }, err));
  unsubs.push(onSnapshot(col('pagamentos'), s => { const o = {}; s.docs.forEach(d => (o[d.id] = d.data())); pags = o; carregado.p = true; render(); ok(); }, err));
  unsubs.push(onSnapshot(col('rendas'), s => { rendas = s.docs.map(d => ({ ...d.data(), id: d.id })); carregado.r = true; render(); ok(); }, err));
  if (lista) unsubs.push(...lista.iniciar());
  if (reserva) unsubs.push(...reserva.iniciar());
  unsubs.push(onSnapshot(casaRef(), s => { if (s.exists()) cfg = { ...cfg, ...s.data() }; carregado.g = true; render(); ok(); }, err));
}

/* ---------------- conta: formulário ---------------- */
let edId = null;
$('#fCat').innerHTML = CATS.map(c => '<option>' + c + '</option>').join('');
const tipoHint = () => { const v = radio('tipo') === 'variavel'; $('#fHint').textContent = v ? 'O valor muda todo mês (luz, água, cartão). Informe uma estimativa; o valor real entra ao marcar como paga.' : 'Mesmo valor todo mês.'; $('#fValLab').textContent = v ? 'Valor estimado (R$)' : 'Valor (R$)'; };
document.querySelectorAll('[name=tipo]').forEach(r => (r.onchange = tipoHint));
const freqUI = () => { $('#fPer').style.display = radio('freq') === 'unica' ? 'none' : ''; };
document.querySelectorAll('[name=freq]').forEach(r => (r.onchange = freqUI));
function abrirConta(c, pre) {
  edId = c ? c.id : null; $('#dTit').textContent = c ? 'Editar conta' : 'Nova conta'; $('#fDel').hidden = !c;
  const o = c || (pre ? { nome: pre[0], tipo: pre[1], categoria: pre[2], dia: pre[3] } : {});
  $('#fNome').value = o.nome || ''; $('#fVal').value = fmIn(o.valor); $('#fDia').value = o.dia || ''; $('#fCat').value = o.categoria || 'Outros';
  setRadio('tipo', o.tipo === 'variavel' ? 'variavel' : 'fixa'); setRadio('freq', o.freq === 'unica' ? 'unica' : 'mensal');
  $('#fIni').value = o.inicio || mk(cur.y, cur.m); $('#fFim').value = o.fim || ''; tipoHint(); freqUI(); $('#dlg').showModal();
}
$('#addBtn').onclick = () => abrirConta(); $('#fCanc').onclick = () => $('#dlg').close();
$('#frm').onsubmit = e => {
  e.preventDefault();
  const freq = radio('freq'), old = contas.find(c => c.id === edId);
  const d = { nome: $('#fNome').value.trim().slice(0, 60) || 'Conta', valor: parseVal($('#fVal').value), dia: Math.max(1, Math.min(31, parseInt($('#fDia').value) || 1)), tipo: radio('tipo'), categoria: $('#fCat').value, freq,
    inicio: freq === 'unica' ? '' : ($('#fIni').value || mk(cur.y, cur.m)), fim: freq === 'unica' ? '' : $('#fFim').value,
    mes: freq === 'unica' ? (old?.freq === 'unica' ? old.mes : mk(cur.y, cur.m)) : '', criada: old?.criada || isoD(hoje()) };
  const id = edId || novoId('c'); $('#dlg').close(); salvar(ref('contas', id), d); toast(edId ? 'Conta atualizada.' : 'Conta adicionada.');
};
$('#fDel').onclick = () => {
  const c = contas.find(x => x.id === edId); if (!c) return; $('#dlg').close();
  const { id, ...data } = c; salvar(ref('contas', id), null); toast('“' + c.nome + '” excluída.', () => salvar(ref('contas', id), data));
};

/* ---------------- entradas (rendas) ---------------- */
let rId = null;
const rfreqUI = () => { $('#rPer').style.display = radio('rfreq') === 'unica' ? 'none' : ''; };
document.querySelectorAll('[name=rfreq]').forEach(r => (r.onchange = rfreqUI));
function abrirRenda(r) {
  rId = r ? r.id : null; $('#rTit').textContent = r ? 'Editar entrada' : 'Nova entrada'; $('#rDel').hidden = !r;
  $('#rNome').value = r?.nome || ''; $('#rVal').value = fmIn(r?.valor); $('#rDia').value = r?.dia || '';
  setRadio('rfreq', r?.freq === 'unica' ? 'unica' : 'mensal'); $('#rIni').value = r?.inicio || mk(cur.y, cur.m); $('#rFim').value = r?.fim || ''; rfreqUI(); $('#dlgR').showModal();
}
$('#addRenda').onclick = () => abrirRenda(); $('#rCanc').onclick = () => $('#dlgR').close();
$('#rendas').onclick = e => { const li = e.target.closest('[data-r]'); if (li) abrirRenda(rendas.find(r => r.id === li.dataset.r)); };
$('#frmR').onsubmit = e => {
  e.preventDefault(); const freq = radio('rfreq'), old = rendas.find(r => r.id === rId);
  const d = { nome: $('#rNome').value.trim().slice(0, 60) || 'Entrada', valor: parseVal($('#rVal').value), dia: Math.max(1, Math.min(31, parseInt($('#rDia').value) || 1)), freq,
    inicio: freq === 'unica' ? '' : ($('#rIni').value || mk(cur.y, cur.m)), fim: freq === 'unica' ? '' : $('#rFim').value, mes: freq === 'unica' ? (old?.freq === 'unica' ? old.mes : mk(cur.y, cur.m)) : '' };
  const id = rId || novoId('r'); $('#dlgR').close(); salvar(ref('rendas', id), d); toast(rId ? 'Entrada atualizada.' : 'Entrada adicionada.');
};
$('#rDel').onclick = () => {
  const r = rendas.find(x => x.id === rId); if (!r) return; $('#dlgR').close();
  const { id, ...data } = r; salvar(ref('rendas', id), null); toast('“' + r.nome + '” excluída.', () => salvar(ref('rendas', id), data));
};

/* ---------------- comprovantes ---------------- */
const LIMITE = 880000; // caracteres de base64 por documento (Firestore aceita até ~1 MB)
function carregarImg(file) {
  return new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { ok(im); URL.revokeObjectURL(u); }; im.onerror = () => no(new Error('não consegui abrir a imagem')); im.src = u; });
}
function escala(src, max) {
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, f = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); return c;
}
function comprimir(fontes) {
  let max = 1600, q = 0.78;
  for (let i = 0; i < 10; i++) {
    const urls = fontes.map(f => escala(f, max).toDataURL('image/jpeg', q)), tot = urls.reduce((s, u) => s + u.length, 0);
    if (tot <= LIMITE) return urls;
    if (q > 0.45) q -= 0.12; else { max = Math.round(max * 0.75); q = 0.7; }
  }
  throw new Error('arquivo grande demais mesmo depois de reduzir');
}
async function arquivoParaPaginas(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import('pdfjs-dist');
    const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const telas = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      const pg = await pdf.getPage(i), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(2.5, 1600 / v0.width) });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise; telas.push(c);
    }
    return comprimir(telas);
  }
  return comprimir([await carregarImg(file)]);
}
async function anexar(pagId, file, contaNome) {
  toast('Preparando comprovante…');
  const paginas = await arquivoParaPaginas(file);
  await salvar(ref('comprovantes', pagId), { paginas, nome: file.name.slice(0, 120), conta: contaNome || '', enviadoEm: new Date().toISOString() });
  const p = pags[pagId]; if (p) await salvar(ref('pagamentos', pagId), { ...p, comprovante: true });
  toast('Comprovante salvo.');
}
let compId = null;
async function verComprovante(pagId) {
  compId = pagId; const it = pags[pagId], c = contas.find(x => x.id === it?.contaId);
  $('#cTit').textContent = 'Comprovante · ' + (c?.nome || ''); $('#cImgs').innerHTML = ''; $('#cInfo').textContent = 'Carregando…'; $('#cDel').hidden = true; $('#dlgC').showModal();
  if (!it?.comprovante) { $('#cInfo').textContent = 'Este pagamento ainda não tem comprovante.'; $('#cTroca').textContent = 'Enviar comprovante'; return; }
  $('#cTroca').textContent = 'Enviar outro';
  try {
    const s = await getDoc(ref('comprovantes', pagId));
    if (!s.exists()) { $('#cInfo').textContent = 'Comprovante não encontrado.'; return; }
    const d = s.data(); $('#cDel').hidden = false;
    $('#cInfo').textContent = (d.nome || 'arquivo') + ' · pago em ' + brD(it.pagoEm) + ' · ' + fm(it.valor);
    (d.paginas || []).forEach(u => { if (/^data:image\/(jpeg|png|webp);base64,/.test(u)) { const im = document.createElement('img'); im.src = u; im.alt = 'Comprovante'; $('#cImgs').appendChild(im); } });
  } catch (e) { $('#cInfo').textContent = 'Erro ao abrir: ' + traduz(e); }
}
$('#cFechar').onclick = () => $('#dlgC').close();
$('#cTroca').onclick = () => $('#cArq').click();
$('#cArq').onchange = async () => {
  const f = $('#cArq').files[0]; $('#cArq').value = ''; if (!f || !compId) return;
  const it = pags[compId], c = contas.find(x => x.id === it?.contaId);
  try { await anexar(compId, f, c?.nome); verComprovante(compId); } catch (e) { toast('Erro no comprovante: ' + traduz(e)); }
};
$('#cDel').onclick = async () => {
  if (!compId) return; const p = pags[compId]; $('#dlgC').close();
  salvar(ref('comprovantes', compId), null); if (p) salvar(ref('pagamentos', compId), { ...p, comprovante: false }); toast('Comprovante excluído.');
};

/* ---------------- pagamento ---------------- */
let payIt = null;
$('#lista').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ed) return abrirConta(contas.find(c => c.id === b.dataset.ed));
  if (b.dataset.comp) return verComprovante(b.dataset.comp);
  if (b.dataset.un) {
    const id = b.dataset.un, old = pags[id];
    salvar(ref('pagamentos', id), null);
    toast('Pagamento desfeito.' + (old?.comprovante ? ' O comprovante foi mantido.' : ''), () => salvar(ref('pagamentos', id), old)); return;
  }
  if (b.dataset.pay) {
    payIt = itens(cur.y, cur.m).find(i => i.c.id === b.dataset.pay); if (!payIt) return;
    $('#pTit').textContent = 'Pagar ' + payIt.c.nome; $('#pVal').value = fmIn(payIt.valor); $('#pDt').value = isoD(hoje()); $('#pArq').value = '';
    $('#pOk').disabled = false; $('#dlgP').showModal();
  }
};
$('#pCanc').onclick = () => $('#dlgP').close();
$('#frmP').onsubmit = async e => {
  e.preventDefault(); if (!payIt) return; const it = payIt, file = $('#pArq').files[0];
  const p = { contaId: it.c.id, mes: it.k, valor: parseVal($('#pVal').value), pagoEm: $('#pDt').value || isoD(hoje()), comprovante: false };
  $('#dlgP').close(); salvar(ref('pagamentos', it.id), p); pags[it.id] = p;
  if (file) { try { await anexar(it.id, file, it.c.nome); } catch (x) { toast('Pagamento salvo, mas o comprovante falhou: ' + traduz(x)); } }
  else toast(it.c.nome + ' marcada como paga.');
};

/* ---------------- navegação e config ---------------- */
const mv = k => { let m = cur.m + k, y = cur.y; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } cur = { y, m }; render(); };
$('#prev').onclick = () => mv(-1); $('#next').onclick = () => mv(1);
$('#hojeBtn').onclick = () => { const t = hoje(); cur = { y: t.getFullYear(), m: t.getMonth() }; render(); };
document.addEventListener('keydown', e => { if (e.target.closest('input,select,dialog') || document.body.classList.contains('tabLista') || document.body.classList.contains('tabReserva')) return; if (e.key === 'ArrowLeft') mv(-1); if (e.key === 'ArrowRight') mv(1); });
$('#filtros').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { filtro = b.dataset.f; render(); } };
const aplicaOlho = on => { document.body.classList.toggle('oculto', on); $('#olho').setAttribute('aria-pressed', on); try { localStorage.setItem('olho', on ? '1' : ''); } catch (e) {} };
try { aplicaOlho(!!localStorage.getItem('olho')); } catch (e) {}
$('#olho').onclick = () => aplicaOlho(!document.body.classList.contains('oculto'));
$('#fab').onclick = () => (document.body.classList.contains('tabLista') && lista ? lista.novoItem() : abrirConta());
$('#cAv').onchange = () => { cfg = { ...cfg, aviso: +$('#cAv').value || 3 }; render(); salvar(casaRef(), cfg); agendarDepois(); };

/* ---------------- backup ---------------- */
let pendImport = null;
$('#btnImport').onclick = () => $('#fileImport').click();
$('#fileImport').onchange = async () => {
  const f = $('#fileImport').files[0]; $('#fileImport').value = ''; if (!f) return;
  try {
    const b = JSON.parse(await f.text());
    if (b.app !== 'contas-da-casa' || !Array.isArray(b.contas)) throw new Error('este arquivo não é um backup do Contas da Casa');
    pendImport = b;
    $('#iTxt').textContent = `${b.contas.length} contas, ${(b.pagamentos || []).length} pagamentos e ${(b.rendas || []).length} entradas. Itens com o mesmo código serão substituídos; nada é apagado.`;
    $('#dlgI').showModal();
  } catch (e) { toast('Não consegui ler o backup: ' + (e.message || e)); }
};
$('#iCanc').onclick = () => { pendImport = null; $('#dlgI').close(); };
$('#iOk').onclick = async () => {
  const b = pendImport; if (!b) return; $('#iOk').disabled = true;
  try {
    const ops = [];
    b.contas.forEach(({ id, ...d }) => ops.push([ref('contas', String(id)), d]));
    (b.pagamentos || []).forEach(({ id, ...d }) => ops.push([ref('pagamentos', String(id)), d]));
    (b.rendas || []).forEach(({ id, ...d }) => ops.push([ref('rendas', String(id)), d]));
    if (b.config) ops.push([casaRef(), { ...cfg, ...b.config }]);
    for (let i = 0; i < ops.length; i += 400) { const wb = writeBatch(db); ops.slice(i, i + 400).forEach(([r, d]) => wb.set(r, d)); await wb.commit(); }
    toast('Backup importado: ' + ops.length + ' itens.');
  } catch (e) { toast('Falha ao importar: ' + traduz(e)); }
  $('#iOk').disabled = false; $('#dlgI').close(); pendImport = null;
};
$('#btnExport').hidden = nativo;
$('#btnExport').onclick = () => {
  const strip = o => Object.entries(o).map(([id, d]) => ({ id, ...d }));
  const b = { app: 'contas-da-casa', versao: 1, exportadoEm: isoD(hoje()), config: { aviso: cfg.aviso }, rendas, contas, pagamentos: strip(pags) };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' }));
  a.download = 'backup-contas-da-casa-' + isoD(hoje()) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

/* ---------------- notificações (só no app Android) ---------------- */
let tAg;
function agendarDepois() { clearTimeout(tAg); tAg = setTimeout(agendar, 1500); }
async function estadoLembretes() {
  if (!nativo) { $('#avTxt').textContent = 'Os lembretes tocam no app Android. Aqui no navegador você só acompanha e edita.'; return; }
  let perm = 'prompt', exato = 'granted';
  try { perm = (await LocalNotifications.checkPermissions()).display; } catch (e) {}
  try { exato = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm; } catch (e) {}
  $('#btnNotif').hidden = perm === 'granted'; $('#btnExato').hidden = perm !== 'granted' || exato === 'granted';
  $('#avTxt').textContent = perm === 'granted'
    ? `Notificações ativas: aviso ${cfg.aviso} dia(s) antes e no dia do vencimento, às 9h, e lembrete diário das atrasadas. Abra o app de vez em quando para atualizar os próximos meses.`
    : 'Ative as notificações para receber os avisos de vencimento neste celular.';
}
$('#btnNotif').onclick = async () => { try { await LocalNotifications.requestPermissions(); } catch (e) {} await estadoLembretes(); agendar(); };
$('#btnExato').onclick = async () => { try { await LocalNotifications.changeExactNotificationSetting(); } catch (e) {} estadoLembretes(); };
async function agendar() {
  if (!nativo || !pronto()) return;
  await estadoLembretes();
  let perm; try { perm = (await LocalNotifications.checkPermissions()).display; } catch (e) { return; }
  if (perm !== 'granted') return;
  try {
    const pend = await LocalNotifications.getPending();
    if (pend.notifications.length) await LocalNotifications.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
    const agora = new Date(), t = hoje(), L = [], av = +cfg.aviso || 3;
    const as9 = (d, add = 0) => { const x = new Date(d); x.setDate(x.getDate() + add); x.setHours(9, 0, 0, 0); return x; };
    for (let k = -2; k <= 3; k++) {
      const ref0 = new Date(t.getFullYear(), t.getMonth() + k, 1);
      itens(ref0.getFullYear(), ref0.getMonth()).forEach(i => {
        if (i.st === 'paga') return;
        const corpo = i.c.nome + ' · ' + fm(i.valor) + (i.c.tipo === 'variavel' ? ' (estimado)' : '') + ' · vence ' + pad(i.d.getDate()) + '/' + pad(i.d.getMonth() + 1);
        if (i.dd < 0) {
          for (let n = 0; n < 3; n++) { const at = as9(t, n); if (at > agora) L.push({ at, title: 'Conta atrasada', body: corpo }); }
          return;
        }
        L.push({ at: as9(i.d, -av), title: 'Vence em ' + av + (av === 1 ? ' dia' : ' dias'), body: corpo });
        L.push({ at: as9(i.d), title: 'Vence hoje', body: corpo });
      });
    }
    const futuras = L.filter(n => n.at > agora).sort((a, b) => a.at - b.at).slice(0, 200);
    if (futuras.length) await LocalNotifications.schedule({ notifications: futuras.map((n, ix) => ({ id: 1000 + ix, title: n.title, body: n.body, channelId: 'vencimentos', schedule: { at: n.at, allowWhileIdle: true } })) });
  } catch (e) { console.error(e); }
}
if (nativo) {
  LocalNotifications.createChannel({ id: 'vencimentos', name: 'Vencimentos de contas', description: 'Avisos de contas a pagar', importance: 4, visibility: 1, vibration: true }).catch(() => {});
  App.addListener('appStateChange', s => { if (s.isActive) { render(); reserva?.render(); agendarDepois(); } });
}
estadoLembretes();
render();
