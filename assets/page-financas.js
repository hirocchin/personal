/* Pessoal • Finanças (visão geral, orçamento, contas esporádicas e cartão) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, ym, today, monthLabel, addMonths, fmtDate, groupBy, toNum, busy, toast } = D;

  const S = {
    orc: D.store('fin_orcamento'), esp: D.store('fin_esporadicas'), lanc: D.store('cartao_lanc'),
    regras: D.store('cartao_regras'), faturas: D.store('cartao_faturas')
  };
  let st = {}, data = {}, user = null, view = null, cartaoMes = ym(today());

  const categorias = () => {
    const set = new Set((data.fin_orcamento || []).map((r) => r.categoria).filter(Boolean));
    ['Outros', 'Sem categoria'].forEach((c) => set.add(c));
    return Array.from(set);
  };
  const provisaoEsp = () => sum(data.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
  const orcado = () => sum(data.fin_orcamento || [], (r) => r.valor) + provisaoEsp();

  async function reload() {
    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'cartao_lanc', 'cartao_regras', 'cartao_faturas', 'caixa'] })
    ]);
    st = s; data = many.data;
  }

  D.boot(async (u) => {
    user = u;
    const app = document.getElementById('app');
    view = h('div', { class: 'grid' });
    app.replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Finanças'), h('p', { class: 'muted' }, 'Orçamento, contas esporádicas e análise da fatura do cartão.'))),
      D.tabs([['visao', 'Visão geral'], ['orcamento', 'Orçamento'], ['esporadicas', 'Contas esporádicas'], ['cartao', 'Cartão de crédito']], (k) => render(k)),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    await reload();
    render(location.hash.slice(1) || 'visao');
  });

  let current = 'visao';
  function render(k) {
    if (k) current = k;
    if (!data.fin_orcamento) return;
    ({ visao: renderVisao, orcamento: renderOrcamento, esporadicas: renderEsporadicas, cartao: renderCartao })[current]();
  }

  /* ---------------- visão geral ---------------- */
  function renderVisao() {
    const renda = Number(st.renda) || 0;
    const sobra = renda - orcado();
    const di = Number(st.saldoDI) || 0, metaRes = Number(st.metaReserva) || 0, metaRef = Number(st.metaReforma) || 0;
    const reserva = metaRes ? di / metaRes : 0;
    const fundo = Math.max(0, di - metaRes);
    const mes = ym(today());

    // Repasses de lucro da Dungeon Co. para Vinicius entram aqui automaticamente
    const repasses = (data.caixa || []).filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && /vin/i.test(r.para || ''))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const repMes = sum(repasses.filter((r) => ym(r.data) === mes), (r) => r.valor);

    const donut = chartBox(240);
    view.replaceChildren(
      h('div', { class: 'grid g4' },
        kpi('Renda mensal', brl(renda), 'base do orçamento'),
        kpi('Orçado', brl(orcado()), 'inclui ' + brl(provisaoEsp()) + ' de provisão'),
        kpi('Sobra prevista', brl(sobra), renda ? pct(sobra / renda) + ' da renda' : '', sobra >= 0 ? 'ok' : 'err'),
        kpi('Repasses da Dungeon Co.', brl(repMes), 'recebidos neste mês', repMes ? 'ok' : '')),
      h('div', { class: 'grid g2' },
        section('Metas', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Editar parâmetros')],
          h('div', {}, h('div', { class: 'row' }, h('b', {}, 'Reserva de emergência'), h('span', { class: 'spacer' }), h('span', { class: 'muted' }, brl(Math.min(di, metaRes)) + ' de ' + brl(metaRes))), progress(reserva, reserva >= 1 ? 'ok' : 'warn')),
          h('div', { style: 'margin-top:14px' }, h('div', { class: 'row' }, h('b', {}, 'Fundo de reforma'), h('span', { class: 'spacer' }), h('span', { class: 'muted' }, brl(fundo) + ' de ' + brl(metaRef))), progress(metaRef ? fundo / metaRef : 0),
            h('p', { class: 'muted small' }, 'O fundo de reforma é o que passa da reserva no saldo DI.')),
          h('div', { class: 'note', style: 'margin-top:12px' }, 'Atualize saldos e renda sempre que receber, em "Editar parâmetros".')),
        section('Para onde vai o orçamento', null, donut)),
      section('Repasses de lucro da Dungeon Co.', null,
        h('p', { class: 'muted small' }, 'Entram aqui sozinhos quando um repasse para Vinicius é registrado no caixa da Dungeon Co. Saldo total: ' + brl((Number(st.saldoCC) || 0) + di + (Number(st.saldoCDB) || 0)) + '.'),
        table([{ key: 'data', label: 'Data', fmt: fmtDate }, { key: 'descricao', label: 'Descrição' }, { key: 'valor', label: 'Valor', align: 'right', fmt: brl }], repasses.slice(0, 12),
          { empty: 'Nenhum repasse registrado ainda.', foot: repasses.length ? h('tr', {}, h('td', { colspan: 2 }, 'Total no ano'), h('td', { class: 'right' }, brl(sum(repasses.filter((r) => String(r.data).slice(0, 4) === mes.slice(0, 4)), (r) => r.valor)))) : null })));

    const rows = (data.fin_orcamento || []).filter((r) => r.valor > 0);
    const labels = rows.map((r) => r.categoria).concat(provisaoEsp() ? ['Esporádicas (provisão)'] : []);
    const vals = rows.map((r) => r.valor).concat(provisaoEsp() ? [provisaoEsp()] : []);
    chart(donut.querySelector('canvas'), { type: 'doughnut', money: true, data: { labels, datasets: [{ data: vals }] }, options: { plugins: { legend: { position: 'right' } } } });
  }

  async function editParams() {
    await form({
      title: 'Parâmetros pessoais', fields: [
        { name: 'renda', label: 'Renda mensal líquida', type: 'number', value: st.renda },
        { name: 'saldoCC', label: 'Saldo conta corrente', type: 'number', value: st.saldoCC },
        { name: 'saldoDI', label: 'Saldo DI (reserva + reforma)', type: 'number', value: st.saldoDI },
        { name: 'saldoCDB', label: 'Saldo CDB', type: 'number', value: st.saldoCDB },
        { name: 'metaReserva', label: 'Meta da reserva de emergência', type: 'number', value: st.metaReserva },
        { name: 'metaReforma', label: 'Meta do fundo de reforma', type: 'number', value: st.metaReforma }],
      onSubmit: async (v) => { st = await D.settings.set('personal', v); toast('Parâmetros salvos.'); render(); }
    });
  }

  /* ---------------- orçamento ---------------- */
  function renderOrcamento() {
    const mes = ym(today());
    const gastoCat = groupBy((data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === mes), (r) => r.categoria || 'Sem categoria');
    const rows = (data.fin_orcamento || []).slice().sort((a, b) => (b.valor || 0) - (a.valor || 0));
    view.replaceChildren(section('Orçamento mensal por categoria', [h('button', { class: 'btn sm', type: 'button', onclick: () => editOrc() }, 'Nova categoria')],
      table([
        { key: 'categoria', label: 'Categoria' },
        { key: 'tipo', label: 'Tipo' },
        { key: 'valor', label: 'Orçado', align: 'right', fmt: brl },
        { key: 'gasto', label: 'Cartão no mês', align: 'right', render: (r) => { const g = sum(gastoCat[r.categoria] || [], (x) => x.valor); return h('span', { class: g > r.valor ? 'tag err' : '' }, g ? brl(g) : '—'); } }
      ], rows, {
        onEdit: editOrc,
        foot: h('tr', {}, h('td', { colspan: 2 }, 'Total'), h('td', { class: 'right' }, brl(sum(rows, (r) => r.valor))), h('td', {}), h('td', {}))
      }),
      h('p', { class: 'muted small' }, 'Use os mesmos nomes de categoria na fatura do cartão para comparar orçado e gasto.')));
  }

  async function editOrc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar categoria' : 'Nova categoria', fields: [
        { name: 'categoria', label: 'Categoria', value: row.categoria, required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Fixo', 'Variável', 'Investimento'], value: row.tipo || 'Fixo' },
        { name: 'valor', label: 'Valor mensal', type: 'number', value: row.valor, required: true }],
      onSubmit: async (v) => { const saved = await S.orc.save(Object.assign({}, row, v)); upsert('fin_orcamento', saved); render(); },
      onDelete: row.id ? async () => { await S.orc.remove(row.id); drop('fin_orcamento', row.id); render(); } : null
    });
  }

  /* ---------------- contas esporádicas ---------------- */
  function renderEsporadicas() {
    const rows = (data.fin_esporadicas || []).slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
    view.replaceChildren(section('Contas esporádicas e irregulares', [h('button', { class: 'btn sm', type: 'button', onclick: () => editEsp() }, 'Nova conta')],
      h('p', { class: 'muted' }, 'Contas que não vêm todo mês ou variam (gás, terapia, IPVA, anuidades). A provisão mensal separa o valor aos poucos.'),
      table([
        { key: 'nome', label: 'Conta' },
        { key: 'valor', label: 'Valor médio', align: 'right', fmt: brl },
        { key: 'vezesAno', label: 'Vezes/ano', align: 'right' },
        { key: 'prov', label: 'Provisão/mês', align: 'right', render: (r) => brl((Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12) },
        { key: 'meses', label: 'Quando' },
        { key: 'ultimo', label: 'Último pagamento', fmt: fmtDate },
        { key: 'pagar', label: '', render: (r) => h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, async () => { const s = await S.esp.save(Object.assign({}, r, { ultimo: today() })); upsert('fin_esporadicas', s); render(); }) }, 'Paguei hoje') }
      ], rows, {
        onEdit: editEsp,
        foot: h('tr', {}, h('td', { colspan: 3 }, 'Provisão mensal total'), h('td', { class: 'right' }, brl(provisaoEsp())), h('td', { colspan: 4 }))
      })));
  }

  async function editEsp(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar conta' : 'Nova conta esporádica', fields: [
        { name: 'nome', label: 'Conta', value: row.nome, required: true },
        { name: 'valor', label: 'Valor médio por ocorrência', type: 'number', value: row.valor, required: true },
        { name: 'vezesAno', label: 'Ocorrências por ano', type: 'number', value: row.vezesAno ?? 12 },
        { name: 'meses', label: 'Quando costuma vir', value: row.meses, placeholder: 'ex.: jan, jul ou toda semana' },
        { name: 'ultimo', label: 'Último pagamento', type: 'date', value: row.ultimo },
        { name: 'obs', label: 'Observação', value: row.obs }],
      onSubmit: async (v) => { const s = await S.esp.save(Object.assign({}, row, v)); upsert('fin_esporadicas', s); render(); },
      onDelete: row.id ? async () => { await S.esp.remove(row.id); drop('fin_esporadicas', row.id); render(); } : null
    });
  }

  /* ---------------- cartão ---------------- */
  function renderCartao() {
    const all = data.cartao_lanc || [];
    const meses = Array.from(new Set(all.map((r) => r.fatura || ym(r.data)).concat([ym(today())]))).sort().reverse();
    if (!meses.includes(cartaoMes)) cartaoMes = meses[0];
    const rows = all.filter((r) => (r.fatura || ym(r.data)) === cartaoMes).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const total = sum(rows, (r) => r.valor);
    const porCat = groupBy(rows, (r) => r.categoria || 'Sem categoria');
    const catTotals = Object.entries(porCat).map(([c, xs]) => [c, sum(xs, (x) => x.valor)]).sort((a, b) => b[1] - a[1]);
    const orcMap = Object.fromEntries((data.fin_orcamento || []).map((r) => [r.categoria, Number(r.valor) || 0]));

    // parcelas que ainda vão cair nos próximos meses
    const futuro = {};
    rows.forEach((r) => {
      const m = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(r.parcela || '');
      if (!m) return;
      const k = +m[1], n = +m[2];
      for (let i = 1; i <= n - k && i <= 24; i++) { const key = addMonths(cartaoMes, i); futuro[key] = (futuro[key] || 0) + (Number(r.valor) || 0); }
    });
    const futKeys = Object.keys(futuro).sort().slice(0, 12);

    const last6 = Array.from({ length: 6 }, (_, i) => addMonths(cartaoMes, i - 5));
    const cats = categorias();
    const fat = (data.cartao_faturas || []).find((f) => f.fatura === cartaoMes);

    const donut = chartBox(260), bars = chartBox(240), fut = chartBox(220);
    const aiBox = h('div', { class: 'ai-box muted' }, 'Peça uma leitura da fatura com base no seu orçamento.');

    view.replaceChildren(
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:200px' }, h('span', {}, 'Fatura'), h('select', { onchange: (e) => { cartaoMes = e.target.value; render(); } }, meses.map((m) => h('option', { value: m, selected: m === cartaoMes }, monthLabel(m))))),
        h('span', { class: 'spacer' }),
        fat && fat.arquivoId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(fat.arquivoId)) }, 'Ver arquivo da fatura') : null,
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => addLanc() }, 'Lançamento manual'),
        h('button', { class: 'btn', type: 'button', onclick: importar }, 'Importar fatura')),
      h('div', { class: 'grid g4' },
        kpi('Total da fatura', brl(total), rows.length + ' lançamentos'),
        kpi('Maior categoria', catTotals[0] ? catTotals[0][0] : '—', catTotals[0] ? brl(catTotals[0][1]) : ''),
        kpi('Parcelado nos próximos meses', brl(sum(Object.values(futuro))), futKeys.length ? 'até ' + monthLabel(futKeys[futKeys.length - 1]) : 'nenhuma parcela'),
        kpi('Sem categoria', String((porCat['Sem categoria'] || []).length), 'lançamentos para revisar', (porCat['Sem categoria'] || []).length ? 'warn' : 'ok')),
      h('div', { class: 'grid g2' },
        section('Gastos por categoria', null, donut),
        section('Últimas 6 faturas', null, bars)),
      section('Orçado × gasto no cartão', null, table([
        { key: 'cat', label: 'Categoria' },
        { key: 'gasto', label: 'Gasto', align: 'right', fmt: brl },
        { key: 'orc', label: 'Orçado', align: 'right', render: (r) => r.orc ? brl(r.orc) : '—' },
        { key: 'dif', label: 'Situação', align: 'right', render: (r) => !r.orc ? h('span', { class: 'tag' }, 'sem orçamento') : h('span', { class: 'tag ' + (r.gasto > r.orc ? 'err' : 'ok') }, r.gasto > r.orc ? 'passou ' + brl(r.gasto - r.orc) : 'sobra ' + brl(r.orc - r.gasto)) }
      ], catTotals.map(([cat, g]) => ({ cat, gasto: g, orc: orcMap[cat] || 0 })))),
      futKeys.length ? section('Compromissos de parcelas', null, fut) : null,
      section('Lançamentos', [h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, reaplicarRegras) }, 'Reaplicar regras')],
        table([
          { key: 'data', label: 'Data', fmt: fmtDate },
          { key: 'descricao', label: 'Descrição' },
          { key: 'parcela', label: 'Parcela' },
          { key: 'categoria', label: 'Categoria', render: (r) => h('select', { onchange: (e) => mudarCategoria(r, e.target.value) }, cats.map((c) => h('option', { value: c, selected: c === (r.categoria || 'Sem categoria') }, c))) },
          { key: 'valor', label: 'Valor', align: 'right', fmt: brl }
        ], rows, { onEdit: addLanc, rowClass: (r) => (r.valor < 0 ? 'dim' : '') })),
      h('div', { class: 'grid g2' },
        section('Regras de categoria', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editRegra() }, 'Nova regra')],
          h('p', { class: 'muted small' }, 'Quando a descrição contém o termo, o lançamento recebe a categoria automaticamente.'),
          table([{ key: 'termo', label: 'Contém' }, { key: 'categoria', label: 'Categoria' }], data.cartao_regras || [], { onEdit: editRegra })),
        section('Análise por IA', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => analisar(aiBox, catTotals, total) }, 'Analisar fatura')], aiBox)));

    chart(donut.querySelector('canvas'), { type: 'doughnut', money: true, data: { labels: catTotals.map((c) => c[0]), datasets: [{ data: catTotals.map((c) => c[1]) }] }, options: { plugins: { legend: { position: 'right' } } } });
    chart(bars.querySelector('canvas'), { type: 'bar', money: true, data: { labels: last6.map(monthLabel), datasets: [{ label: 'Fatura', data: last6.map((m) => sum(all.filter((r) => (r.fatura || ym(r.data)) === m), (r) => r.valor)) }] }, options: { plugins: { legend: { display: false } } } });
    if (futKeys.length) chart(fut.querySelector('canvas'), { type: 'bar', money: true, data: { labels: futKeys.map(monthLabel), datasets: [{ label: 'Parcelas já contratadas', data: futKeys.map((k) => futuro[k]), color: getComputedStyle(document.documentElement).getPropertyValue('--c3').trim() }] }, options: { plugins: { legend: { display: false } } } });
  }

  async function mudarCategoria(r, cat) {
    await busy(null, async () => {
      const s = await S.lanc.save(Object.assign({}, r, { categoria: cat }));
      upsert('cartao_lanc', s);
      const termo = String(r.descricao || '').replace(/\d+\s*\/\s*\d+/, '').trim().split(/\s+/).slice(0, 2).join(' ');
      if (termo && !(data.cartao_regras || []).some((x) => x.termo.toLowerCase() === termo.toLowerCase()) &&
          confirm('Criar regra: descrições com "' + termo + '" viram "' + cat + '"?')) {
        upsert('cartao_regras', await S.regras.save({ termo, categoria: cat }));
      }
      render();
    });
  }

  function categorizar(desc) {
    const d = String(desc || '').toLowerCase();
    const r = (data.cartao_regras || []).find((x) => x.termo && d.includes(String(x.termo).toLowerCase()));
    return r ? r.categoria : 'Sem categoria';
  }

  async function reaplicarRegras() {
    const rows = (data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === cartaoMes);
    const changed = rows.filter((r) => { const c = categorizar(r.descricao); return c !== 'Sem categoria' && c !== r.categoria; }).map((r) => Object.assign({}, r, { categoria: categorizar(r.descricao) }));
    if (!changed.length) return toast('Nada para atualizar.');
    (await S.lanc.saveMany(changed)).forEach((s) => upsert('cartao_lanc', s));
    toast(changed.length + ' lançamentos recategorizados.');
    render();
  }

  async function editRegra(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar regra' : 'Nova regra', fields: [
        { name: 'termo', label: 'Descrição contém', value: row.termo, required: true },
        { name: 'categoria', label: 'Categoria', type: 'select', options: categorias(), value: row.categoria }],
      onSubmit: async (v) => { upsert('cartao_regras', await S.regras.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.regras.remove(row.id); drop('cartao_regras', row.id); render(); } : null
    });
  }

  async function addLanc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar lançamento' : 'Lançamento manual', fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'fatura', label: 'Fatura (mês)', type: 'month', value: row.fatura || cartaoMes },
        { name: 'descricao', label: 'Descrição', value: row.descricao, required: true },
        { name: 'parcela', label: 'Parcela', value: row.parcela, placeholder: 'ex.: 3/10' },
        { name: 'categoria', label: 'Categoria', type: 'select', options: categorias(), value: row.categoria || 'Sem categoria' },
        { name: 'valor', label: 'Valor (negativo para estorno)', type: 'number', value: row.valor, required: true }],
      onSubmit: async (v) => { upsert('cartao_lanc', await S.lanc.save(Object.assign({}, row, v))); cartaoMes = v.fatura || cartaoMes; render(); },
      onDelete: row.id ? async () => { await S.lanc.remove(row.id); drop('cartao_lanc', row.id); render(); } : null
    });
  }

  /* importação: CSV, OFX ou PDF */
  async function importar() {
    let lido = null;
    await form({
      title: 'Importar fatura do cartão', submitLabel: 'Ler arquivo', fields: [
        { name: 'fatura', label: 'Mês da fatura', type: 'month', value: cartaoMes, required: true },
        { name: 'arquivo', label: 'Arquivo (CSV, OFX ou PDF)', type: 'file', accept: '.csv,.ofx,.txt,.pdf', required: true, full: true,
          hint: 'CSV e OFX são lidos aqui mesmo. PDF é lido pela IA no servidor. O arquivo original fica guardado em Faturas_Cartao.' }],
      onSubmit: async (v) => {
        const file = v.arquivo;
        if (!file) throw new Error('Escolha um arquivo.');
        const nome = 'fatura_' + v.fatura + '_' + file.name;
        const saved = await D.upload('faturas', file, { compress: false, name: nome });
        let items;
        if (/\.pdf$/i.test(file.name)) items = (await D.api('parseFatura', { fileId: saved.id })).items || [];
        else {
          let text = await D.fileToText(file);
          if (text.includes('�')) text = await D.fileToText(file, 'iso-8859-1');
          items = /<OFX>|<STMTTRN>/i.test(text) ? parseOFX(text) : parseCSV(text, v.fatura);
        }
        items = normalizar(items, v.fatura);
        if (!items.length) throw new Error('Nenhum lançamento encontrado no arquivo.');
        lido = { items, fatura: v.fatura, saved };
      }
    });
    if (lido) await revisarImportacao(lido.items, lido.fatura, lido.saved);
  }

  function normalizar(items, fatura) {
    const out = items.map((it) => {
      const descricao = String(it.descricao || '').replace(/\s+/g, ' ').trim();
      let parcela = String(it.parcela || '').trim();
      if (!parcela) { const m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(descricao) || /parc\w*\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i.exec(descricao); if (m && +m[1] <= +m[2]) parcela = m[1] + '/' + m[2]; }
      return { data: it.data, descricao, valor: Number(it.valor) || 0, parcela, fatura };
    }).filter((r) => r.descricao && r.valor && r.data && !/pagamento.*(fatura|efetuado)|pagto\s+fatura|pag\s+boleto/i.test(r.descricao));
    const neg = out.filter((r) => r.valor < 0).length;
    if (neg > out.length / 2) out.forEach((r) => { r.valor = -r.valor; }); // alguns bancos exportam compras como negativas
    out.forEach((r) => { r.valor = Math.round(r.valor * 100) / 100; r.categoria = categorizar(r.descricao); r.hash = [r.data, r.descricao.toLowerCase(), r.valor.toFixed(2), r.parcela].join('|'); });
    return out;
  }

  async function revisarImportacao(items, fatura, file) {
    const existentes = new Set((data.cartao_lanc || []).map((r) => r.hash));
    const novos = items.filter((r) => !existentes.has(r.hash));
    const dup = items.length - novos.length;
    const semCat = novos.filter((r) => r.categoria === 'Sem categoria').length;
    let feito = false;
    await form({
      title: monthLabel(fatura) + ': ' + novos.length + ' lançamentos novos, total ' + brl(sum(novos, (r) => r.valor)) +
        (dup ? ' (' + dup + ' já existiam)' : '') + (semCat ? '. ' + semCat + ' ficarão sem categoria para revisar.' : '.'),
      submitLabel: novos.length ? 'Importar' : 'Fechar', fields: [],
      onSubmit: async () => {
        if (!novos.length) return;
        (await S.lanc.saveMany(novos)).forEach((s) => upsert('cartao_lanc', s));
        const prev = (data.cartao_faturas || []).find((f) => f.fatura === fatura) || {};
        upsert('cartao_faturas', await S.faturas.save(Object.assign({}, prev, { fatura, arquivoId: file.id, nome: file.name, total: sum(items, (r) => r.valor) })));
        feito = true;
      }
    });
    cartaoMes = fatura;
    if (feito) toast(novos.length + ' lançamentos importados.');
    render();
  }

  function splitCSVLine(line, sep) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  function parseDate(s, fatura) {
    s = String(s || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    m = /^(\d{1,2})\/(\d{1,2})$/.exec(s);
    if (m && fatura) { let y = +fatura.slice(0, 4); if (+m[2] > +fatura.slice(5, 7)) y -= 1; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return '';
  }

  function parseCSV(text, fatura) {
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (!lines.length) return [];
    const sep = [';', '\t', ','].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
    let header = splitCSVLine(lines[0], sep).map((x) => x.toLowerCase());
    let iD = header.findIndex((x) => /data/.test(x));
    let iT = header.findIndex((x) => /descri|lan[cç]amento|estabelecimento|hist[oó]rico|title/.test(x));
    let iV = header.findIndex((x) => /valor|amount|r\$/.test(x));
    let start = 1;
    if (iD < 0 || iT < 0 || iV < 0) { iD = 0; iT = 1; iV = 2; start = parseDate(splitCSVLine(lines[0], sep)[0], fatura) ? 0 : 1; }
    return lines.slice(start).map((l) => {
      const c = splitCSVLine(l, sep);
      return { data: parseDate(c[iD], fatura), descricao: c[iT], valor: toNum(String(c[iV] || '').replace(/[R$\s]/g, '')) };
    });
  }

  function parseOFX(text) {
    const out = [];
    const re = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi;
    let m;
    while ((m = re.exec(text))) {
      const b = m[1];
      const g = (tag) => { const x = new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i').exec(b); return x ? x[1].trim() : ''; };
      const dt = g('DTPOSTED');
      out.push({ data: dt.slice(0, 4) + '-' + dt.slice(4, 6) + '-' + dt.slice(6, 8), descricao: g('MEMO') || g('NAME'), valor: parseFloat(g('TRNAMT').replace(',', '.')) });
    }
    return out;
  }

  function analisar(box, catTotals, total) {
    const orc = (data.fin_orcamento || []).map((r) => r.categoria + ': ' + brl(r.valor)).join('; ');
    const meses = Array.from({ length: 3 }, (_, i) => addMonths(cartaoMes, -i - 1));
    const media = sum(meses.map((m) => sum((data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === m), (r) => r.valor))) / 3;
    const prompt = 'Você é um consultor financeiro pessoal, direto e prático, escrevendo em português do Brasil. ' +
      'Fatura de ' + monthLabel(cartaoMes) + ': total ' + brl(total) + '. Média das 3 faturas anteriores: ' + brl(media) + '. ' +
      'Gastos por categoria: ' + catTotals.map(([c, v]) => c + ' ' + brl(v)).join('; ') + '. ' +
      'Orçamento mensal: ' + (orc || 'não definido') + '. Renda: ' + brl(st.renda) + '. ' +
      'Diga em até 5 parágrafos curtos onde o dinheiro está indo, o que fugiu do orçamento e 3 ajustes concretos para o próximo mês. Não invente dados.';
    D.askAI(prompt, box);
  }

  /* ---------------- util local ---------------- */
  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
})();
