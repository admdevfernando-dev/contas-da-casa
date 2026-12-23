// Aba "Lista de compras": itens por seção com marcação, busca, item novo,
// "Nova compra" (desmarca tudo) e leitura do recibo por foto (Firebase AI Logic / Gemini).
// Dados: casas/<CASA_ID>/lista/<item> e o campo rodadaLista no documento da casa.
// Um item está "pego" quando pegoNa === rodadaLista; "Nova compra" soma 1 na rodada.
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const SEC = ['Hortifrúti', 'Mercearia', 'Pães, biscoitos e lanches', 'Carnes, frios e congelados', 'Bebidas', 'Limpeza', 'Higiene', 'Outros'];
const BASE = {
  'Hortifrúti': ['Limão taiti', 'Cenoura', 'Batata', 'Alho', 'Cebola'],
  'Mercearia': ['Arroz Camil 5 kg', 'Feijão Broto Legal 1 kg', 'Feijão preto Camil 1 kg', 'Açúcar cristal 5 kg', 'Óleo de soja Vitaliv', 'Óleo misto soja e oliva', 'Farinha de trigo 5 kg', 'Macarrão Camil com ovos', 'Molho de tomate Fugini', 'Tempero Sazon', 'Farofa pronta', 'Palmito', 'Maionese Heinz', 'Maionese Hellmann’s', 'Creme culinário', 'Leite condensado Moça', 'Creme de avelã Ferrero', 'Mistura para bolo Itaiquara'],
  'Pães, biscoitos e lanches': ['Pão de forma Panco', 'Bisnaguito Pullman', 'Bolinho Kim mini (chocolate e baunilha)', 'Bolo S. Boys (laranja e formigueiro)', 'Biscoito Marilan', 'Cookie Bauducco', 'Wafer Bauducco', 'Biscoito Vitarella', 'Biscoito Teens', 'Biscoito Montevergine', 'Amendoim Hitt Nuts', 'Salgadinhos Elma Chips', 'Yokitos', 'Chocolate Suflair', 'Chocolate Laka Oreo'],
  'Carnes, frios e congelados': ['Linguiça calabresa Perdigão 2,5 kg', 'Linguiça fininha Seara', 'Bacon Seara', 'Hambúrguer Sadia', 'Nuggets Aurora (tradicional e queijo)', 'Tekitos Seara', 'Filé de sassami', 'Margarina Qualy', 'Requeijão Itambé', 'Ovos brancos (20)', 'Leite longa vida Tirol', 'Açaí Nuty'],
  'Bebidas': ['Coca-Cola lata', 'Pepsi lata', 'Guaraná Antarctica zero', 'Fanta mini e Fanta uva', 'Sprite mini', 'Tubaína Schin', 'Red Bull', 'Bebida Maguary (manga e uva)', 'Refresco Maguary goiaba', 'Suco Nutrinectar', 'Suco Maratá manga', 'Água mineral pequena (Pedra Bela)', 'Água mineral 1,5 L (Levity)'],
  'Limpeza': ['Detergente Ypê', 'Limpador multiuso Ypê', 'Limpa casa perfumado', 'Água sanitária 5 L', 'Álcool 1 L', 'Alvejante em pó', 'Sabão em pasta Cristal', 'Sabão em pó Tixan 4 kg', 'Amaciante Downy', 'Palha de aço Assolan', 'Inseticida Proinset', 'Saco de lixo', 'Papel alumínio'],
  'Higiene': ['Papel higiênico Max', 'Creme dental Colgate', 'Antisséptico bucal Plax', 'Sabonete Protex', 'Aparelho de barbear', 'Gel de cabelo Kings', 'Kit Elseve', 'Desodorante Above']
};
// Modelos tentados, em ordem, para ler o recibo.
const MODELOS = ['gemini-flash-latest', 'gemini-2.5-flash'];

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
const secOk = s => (SEC.includes(s) ? s : 'Outros');
const novoId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hojeIso = () => new Date().toISOString().slice(0, 10);
const baseItens = () => { let n = 0; const r = []; SEC.forEach(s => (BASE[s] || []).forEach(nome => { n++; r.push({ id: 'b' + String(n).padStart(3, '0'), nome, secao: s, ordem: n, pegoNa: 0, criado: hojeIso() }); })); return r; };
const dados = it => { const { id, ...d } = it; return d; };

export function criarLista({ db, app, casaId, toast, traduz }) {
  const col = () => collection(db, 'casas', casaId, 'lista');
  const ref = id => doc(db, 'casas', casaId, 'lista', id);
  const casaRef = () => doc(db, 'casas', casaId);

  let itens = [], rodada = 1, prontoI = false, prontoR = false, doCache = true, filtro = 'todos', busca = '';
  const pronto = () => prontoI && prontoR;
  const pego = it => +it.pegoNa > 0 && +it.pegoNa === rodada;

  /* ---------- desenho ---------- */
  function contagem() {
    const tot = itens.length, np = itens.filter(pego).length;
    $('#lsCount').textContent = pronto() ? np + ' de ' + tot : '—';
    $('#lsCountS').textContent = tot && np === tot ? 'tudo pego' : 'itens pegos';
    $('#lsBar').style.width = (tot ? (np / tot) * 100 : 0).toFixed(1) + '%';
    const ct = { todos: tot, faltam: tot - np, pegos: np };
    document.querySelectorAll('#lsFiltros button').forEach(b => {
      b.classList.toggle('on', b.dataset.lf === filtro);
      b.innerHTML = { todos: 'Todos', faltam: 'Faltam', pegos: 'Pegos' }[b.dataset.lf] + '<span class="ct">' + (pronto() ? ct[b.dataset.lf] : 0) + '</span>';
    });
    document.querySelectorAll('#lsLista [data-sec]').forEach(el => {
      const daSec = itens.filter(i => secOk(i.secao) === el.dataset.sec);
      el.textContent = daSec.filter(pego).length + ' de ' + daSec.length;
    });
  }
  function render() {
    contagem();
    const box = $('#lsLista'), q = norm(busca);
    if (!pronto()) { box.innerHTML = ''; return; }
    if (!itens.length) {
      box.innerHTML = '<section class="card vazio">A lista está vazia.' + (!doCache ? '<br><button class="pri" id="lsBase" style="margin-top:12px">Carregar a lista base (84 itens)</button>' : '') + '</section>';
      return;
    }
    const vis = itens.filter(it => (!q || norm(it.nome).includes(q)) && (filtro === 'todos' || (filtro === 'pegos') === pego(it)));
    const grupos = {}; vis.forEach(it => { const s = secOk(it.secao); (grupos[s] = grupos[s] || []).push(it); });
    let h = '';
    SEC.forEach(s => {
      const g = grupos[s]; if (!g) return;
      g.sort((a, b) => (+a.ordem || 0) - (+b.ordem || 0) || String(a.nome).localeCompare(b.nome, 'pt'));
      h += '<section class="card ls-sec"><div class="card-h"><h2>' + esc(s) + '</h2><span class="pill ls-pill num" data-sec="' + esc(s) + '"></span></div>' +
        g.map(it => { const p = pego(it); return '<div class="ls-row' + (p ? ' ok' : '') + '"><label class="ls-it"><input type="checkbox" data-id="' + esc(it.id) + '"' + (p ? ' checked' : '') + '><span class="ls-n">' + esc(it.nome) + '</span></label><button type="button" class="ls-ed" data-ed="' + esc(it.id) + '" aria-label="Editar ' + esc(it.nome) + '">⋯</button></div>'; }).join('') +
        '</section>';
    });
    const exato = q && itens.some(it => norm(it.nome) === q);
    if (!vis.length) h = '<section class="card vazio">' + (q ? 'Nenhum item com “' + esc(busca.trim()) + '”' + (filtro !== 'todos' ? ' neste filtro' : '') + '.' : filtro === 'faltam' ? 'Nada faltando. Tudo pego!' : 'Nenhum item marcado como pego ainda.') + '</section>';
    if (q && !exato) h += '<button class="soft wide" data-addq="1">+ Adicionar “' + esc(busca.trim()) + '” à lista</button>';
    box.innerHTML = h;
    contagem();
  }
  function status(msg) { $('#lsStatus').textContent = msg || (pronto() ? 'Sincronizado entre os aparelhos. Toque no item para marcar.' : 'Carregando a lista…'); }

  /* ---------- gravação ---------- */
  async function put(id, data) {
    try { if (data) await setDoc(ref(id), data); else await deleteDoc(ref(id)); return true; }
    catch (e) { toast('Não foi possível salvar: ' + traduz(e)); return false; }
  }
  async function setRodada(n) {
    const old = rodada; rodada = n; render();
    try { await setDoc(casaRef(), { rodadaLista: n }, { merge: true }); return true; }
    catch (e) { rodada = old; render(); toast('Não foi possível salvar: ' + traduz(e)); return false; }
  }

  /* ---------- marcar, editar, adicionar ---------- */
  $('#lsLista').addEventListener('change', e => {
    const c = e.target.closest('input[data-id]'); if (!c || !pronto()) return;
    const it = itens.find(i => i.id === c.dataset.id); if (!it) return;
    const novo = { ...it, pegoNa: c.checked ? rodada : 0 };
    itens = itens.map(i => (i.id === it.id ? novo : i));
    c.closest('.ls-row').classList.toggle('ok', c.checked); contagem(); put(it.id, dados(novo));
  });
  $('#lsLista').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ed) return abrirItem(itens.find(i => i.id === b.dataset.ed));
    if (b.dataset.addq) return abrirItem(null, busca.trim());
    if (b.id === 'lsBase') return carregaBase(b);
  });
  $('#liSec').innerHTML = SEC.map(s => '<option>' + esc(s) + '</option>').join('');
  let edItem = null;
  function abrirItem(it, nome) {
    edItem = it || null; $('#liTit').textContent = it ? 'Editar item' : 'Novo item'; $('#liDel').hidden = !it;
    $('#liNome').value = it ? it.nome : nome || ''; $('#liSec').value = it ? secOk(it.secao) : 'Outros'; $('#dlgLi').showModal();
  }
  $('#lsAdd').onclick = () => abrirItem(null, busca.trim());
  $('#liCanc').onclick = () => $('#dlgLi').close();
  $('#frmLi').onsubmit = e => {
    e.preventDefault(); const nome = $('#liNome').value.trim().slice(0, 80); if (!nome) return; const secao = $('#liSec').value;
    const dup = itens.find(i => norm(i.nome) === norm(nome) && (!edItem || i.id !== edItem.id));
    $('#dlgLi').close();
    if (dup) { busca = dup.nome; $('#lsBusca').value = dup.nome; render(); return toast('“' + dup.nome + '” já está na lista.'); }
    if (edItem) { const novo = { ...edItem, nome, secao }; itens = itens.map(i => (i.id === edItem.id ? novo : i)); render(); put(edItem.id, dados(novo)); toast('Item atualizado.'); }
    else {
      const id = novoId(), d = { nome, secao, ordem: Date.now(), pegoNa: 0, criado: hojeIso() }; itens.push({ ...d, id });
      if (busca) { busca = ''; $('#lsBusca').value = ''; } render(); put(id, d); toast('“' + nome + '” adicionado em ' + secao + '.');
    }
  };
  $('#liDel').onclick = () => {
    const it = edItem; if (!it) return; $('#dlgLi').close(); itens = itens.filter(i => i.id !== it.id); render(); put(it.id, null);
    toast('“' + it.nome + '” removido da lista.', () => { itens.push(it); render(); put(it.id, dados(it)); });
  };

  /* ---------- busca e filtro ---------- */
  $('#lsBusca').addEventListener('input', e => { busca = e.target.value; render(); });
  $('#lsBusca').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  $('#lsFiltros').onclick = e => { const b = e.target.closest('[data-lf]'); if (b) { filtro = b.dataset.lf; render(); } };

  /* ---------- nova compra ---------- */
  $('#lsNova').onclick = async () => {
    if (!pronto()) return; const old = rodada, np = itens.filter(pego).length;
    if (!np) return toast('Nenhum item marcado. A lista já está pronta para a próxima compra.');
    if (await setRodada(old + 1)) toast((np === 1 ? 'Desmarquei 1 item.' : 'Desmarquei os ' + np + ' itens.') + ' Lista pronta para a próxima compra.', () => setRodada(old));
  };

  /* ---------- lista base ---------- */
  async function carregaBase(b) {
    if (itens.length) return; b.disabled = true; b.textContent = 'Carregando…';
    try { const wb = writeBatch(db); baseItens().forEach(it => wb.set(ref(it.id), dados(it))); await wb.commit(); toast('Lista base carregada: 84 itens.'); }
    catch (e) { b.disabled = false; b.textContent = 'Carregar a lista base (84 itens)'; toast('Não foi possível carregar: ' + traduz(e)); }
  }

  /* ---------- recibo por foto ---------- */
  let achados = [], cancelado = false;
  function carregarImg(file) {
    return new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { ok(im); URL.revokeObjectURL(u); }; im.onerror = () => no(new Error('não consegui abrir a foto')); im.src = u; });
  }
  async function paraBase64(file) {
    const im = await carregarImg(file), w = im.naturalWidth, h = im.naturalHeight;
    const k = Math.min(1, Math.sqrt(4e6 / (w * h)), 3200 / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }
  const acha = nome => { const n = norm(nome); return n ? itens.find(i => norm(i.nome) === n) : null; };
  async function lerRecibo(imgs) {
    const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');
    const ai = getAI(app, { backend: new GoogleAIBackend() });
    const prompt = 'Você lê fotos de cupom fiscal de supermercado brasileiro. Pode haver mais de uma foto do mesmo cupom.\n' +
      'Extraia SOMENTE os produtos comprados. Ignore totais, subtotais, descontos, formas de pagamento, impostos, CPF, cabeçalho e rodapé.\n' +
      'Para cada produto devolva:\n' +
      '- "nome": nome legível em português, curto, com a marca quando houver e o tamanho quando importar (ex.: "Arroz Camil 5 kg"). Expanda as abreviações do cupom.\n' +
      '- "secao": exatamente uma destas: ' + SEC.join(' | ') + '.\n' +
      '- "existente": se for o mesmo produto de um item da lista abaixo, copie o nome exato desse item; senão "".\n' +
      '- "qtd": quantidade comprada (número; 1 se não der para saber).\n' +
      'Junte linhas repetidas do mesmo produto somando a quantidade.\n' +
      'Lista atual: ' + JSON.stringify(itens.map(i => i.nome)) + '\n' +
      'Responda só com JSON: {"legivel":true,"itens":[{"nome":"","secao":"","existente":"","qtd":1}]}\n' +
      'Se a imagem não for um cupom de compra ou estiver ilegível, responda {"legivel":false,"itens":[]}.';
    const partes = [prompt, ...imgs.map(data => ({ inlineData: { data, mimeType: 'image/jpeg' } }))];
    let ultimo;
    for (const m of MODELOS) {
      try {
        const model = getGenerativeModel(ai, { model: m, generationConfig: { responseMimeType: 'application/json' } });
        const r = await model.generateContent(partes);
        const txt = r.response.text().trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
        return JSON.parse(txt);
      } catch (e) { ultimo = e; if (/api-not-enabled|not been used|is disabled|PERMISSION_DENIED|permission-denied/i.test((e?.code || '') + ' ' + (e?.message || ''))) break; }
    }
    throw ultimo;
  }
  $('#lsFoto').onclick = () => $('#lsFile').click();
  $('#lsFile').onchange = async e => {
    const fs = [...e.target.files].slice(0, 4); e.target.value = ''; if (!fs.length || !pronto()) return;
    achados = []; cancelado = false; $('#lrLista').innerHTML = ''; $('#lrOk').hidden = true; $('#lrPegoL').hidden = true;
    $('#lrMsg').textContent = 'Lendo o recibo… isso leva alguns segundos.'; $('#dlgLr').showModal();
    try {
      const imgs = await Promise.all(fs.map(paraBase64));
      const r = await lerRecibo(imgs); if (cancelado) return;
      const lst = Array.isArray(r?.itens) ? r.itens : [], vistos = new Set();
      lst.forEach(x => {
        const nome = String(x?.nome || '').trim().slice(0, 80); if (!nome) return;
        const ex = acha(x.existente) || acha(nome), k = ex ? 'e:' + ex.id : 'n:' + norm(nome); if (vistos.has(k)) return; vistos.add(k);
        achados.push({ nome: ex ? ex.nome : nome, secao: secOk(String(x?.secao || '')), ex: ex ? ex.id : null, qtd: Math.max(1, Math.round(+x?.qtd || 1)) });
      });
      if (!achados.length) { $('#lrMsg').textContent = r && r.legivel === false ? 'Não consegui ler um cupom nessa foto. Tente uma foto mais de perto, reta e com boa luz.' : 'Não encontrei produtos nesse recibo.'; return; }
      const nn = achados.filter(a => !a.ex).length, ne = achados.length - nn;
      $('#lrMsg').textContent = 'Encontrei ' + achados.length + ' produto' + (achados.length > 1 ? 's' : '') + ': ' + nn + ' novo' + (nn === 1 ? '' : 's') + ' e ' + ne + (ne === 1 ? ' que já está' : ' que já estão') + ' na lista. Desmarque o que não quiser.';
      $('#lrLista').innerHTML = achados.map((a, i) => '<li><label class="ls-it"><input type="checkbox" data-r="' + i + '" checked><span>' + esc(a.nome) + (a.qtd > 1 ? ' <span class="mute num">×' + a.qtd + '</span>' : '') + '<em>' + (a.ex ? 'já está na lista' : 'novo · ' + esc(a.secao)) + '</em></span></label></li>').join('');
      $('#lrOk').hidden = false; $('#lrPegoL').hidden = false;
    } catch (err) {
      if (cancelado) return;
      const t = (err?.code || '') + ' ' + (err?.message || '');
      $('#lrMsg').textContent = /api-not-enabled|not been used|is disabled|PERMISSION_DENIED|permission-denied/i.test(t)
        ? 'A leitura por foto ainda não está ativada no Firebase. No Console do Firebase, abra AI Logic, toque em Começar e escolha a Gemini Developer API (tem uso gratuito). Depois tente de novo.'
        : /quota|429|resource-exhausted|RESOURCE_EXHAUSTED/i.test(t) ? 'O limite gratuito de leituras acabou por hoje. Tente de novo mais tarde.'
        : 'Não consegui ler o recibo agora (' + (err?.message || err).toString().slice(0, 120) + '). Tente de novo.';
    }
  };
  $('#lrCanc').onclick = () => { cancelado = true; $('#dlgLr').close(); };
  $('#frmLr').onsubmit = async e => {
    e.preventDefault(); const marcar = $('#lrPego').checked;
    const sel = [...document.querySelectorAll('#lrLista input[data-r]:checked')].map(c => achados[+c.dataset.r]).filter(Boolean);
    $('#dlgLr').close(); if (!sel.length) return;
    const wb = writeBatch(db); let novos = 0, marc = 0, base = Date.now();
    sel.forEach(a => {
      if (a.ex) { const it = itens.find(i => i.id === a.ex); if (!it || !marcar || pego(it)) return; const nv = { ...it, pegoNa: rodada }; itens = itens.map(i => (i.id === it.id ? nv : i)); wb.set(ref(it.id), dados(nv)); marc++; }
      else { const id = novoId() + novos, d = { nome: a.nome, secao: a.secao, ordem: base++, pegoNa: marcar ? rodada : 0, criado: hojeIso() }; itens.push({ ...d, id }); wb.set(ref(id), d); novos++; if (marcar) marc++; }
    });
    render();
    try { await wb.commit(); toast((novos ? novos + (novos > 1 ? ' itens novos adicionados' : ' item novo adicionado') : 'Nenhum item novo') + (marcar ? ' · ' + marc + ' marcado' + (marc === 1 ? '' : 's') + ' como pego' + (marc === 1 ? '' : 's') : '') + '.'); }
    catch (x) { toast('Não foi possível salvar: ' + traduz(x)); }
  };

  /* ---------- abas ---------- */
  function aba(n) {
    if (!['contas', 'lista', 'reserva'].includes(n)) n = 'contas';
    const l = n === 'lista'; document.body.classList.toggle('tabLista', l); document.body.classList.toggle('tabReserva', n === 'reserva');
    $('#vContas').hidden = n !== 'contas'; $('#vLista').hidden = !l; $('#vReserva').hidden = n !== 'reserva';
    if (n === 'reserva') document.dispatchEvent(new Event('aba-reserva'));
    document.querySelectorAll('#abas button').forEach(b => { const on = b.dataset.aba === n; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    try { localStorage.setItem('aba', n); } catch (e) {} if (l) render();
  }
  $('#abas').onclick = e => { const b = e.target.closest('[data-aba]'); if (b) aba(b.dataset.aba); };
  let ini = 'contas'; try { ini = localStorage.getItem('aba') || 'contas'; } catch (e) {} aba(ini);

  return {
    novoItem: () => abrirItem(null, busca.trim()),
    iniciar() {
      prontoI = prontoR = false; itens = []; status(); render();
      const err = e => status('Erro ao ler a lista: ' + traduz(e));
      return [
        onSnapshot(col(), { includeMetadataChanges: true }, s => { itens = s.docs.map(d => ({ ...d.data(), id: d.id })); doCache = s.metadata.fromCache; prontoI = true; status(); render(); }, err),
        onSnapshot(casaRef(), s => { rodada = s.exists() ? +s.data().rodadaLista || 1 : 1; prontoR = true; status(); render(); }, err)
      ];
    }
  };
}
