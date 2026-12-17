/* Pessoal • Finanças (visão geral, orçamento, contas esporádicas e cartão) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, ym, today, monthLabel, addMonths, fmtDate, groupBy, toNum, busy, toast } = D;

  const S = {
    orc: D.store('fin_orcamento'), esp: D.store('fin_esporadicas'), lanc: D.store('cartao_lanc'),
    regras: D.store('cartao_regras'), faturas: D.store('cartao_faturas'), saldos: D.store('fin_saldos')
  };
  let cot = null; // cotações de cripto (BRL), buscadas no servidor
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
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'cartao_lanc', 'cartao_regras', 'cartao_faturas', 'caixa', 'fin_saldos', 'imovel_parcelas', 'imovel_reforma'] })
    ]);
    st = s; data = many.data;
  }

  D.boot(async (u) => {
    user = u;
    const app = document.getElementById('app');
    view = h('div', { class: 'grid' });
    app.replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Finanças'), h('p', { class: 'muted' }, 'Orçamento, contas esporádicas e análise da fatura do cartão.'))),
      D.tabs([['visao', 'Visão geral'], ['orcamento', 'Orçamento'], ['esporadicas', 'Contas esporádicas'], ['cartao', 'Cartão de crédito'], ['plano', 'Plano mensal']], (k) => render(k)),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    await reload();
    render(location.hash.slice(1) || 'visao');
  });

  let current = 'visao';
  function render(k) {
    if (k) current = k;
    if (!data.fin_orcamento) return;
    ({ visao: renderVisao, orcamento: renderOrcamento, esporadicas: renderEsporadicas, cartao: renderCartao, plano: renderPlano })[current]();
  }

  /* ---------------- visão geral ---------------- */
  const OBJ = ['Reserva', 'Obra', 'Reforma', 'Livre'];
  const contas = () => st.contas || [];
  const cripto = () => st.cripto || [];
  const criptoValor = (c) => (cot && cot.brl && cot.brl[c.moeda] ? cot.brl[c.moeda] * (Number(c.quantidade) || 0) : 0);
  const porObjetivo = () => {
    const o = { Reserva: 0, Obra: 0, Reforma: 0, Livre: 0 };
    contas().forEach((c) => { o[c.objetivo || 'Livre'] = (o[c.objetivo || 'Livre'] || 0) + (Number(c.saldo) || 0); });
    o.Cripto = sum(cripto(), criptoValor);
    return o;
  };
  // próxima intermediária (parcela tipo Intermediária ainda não paga) vira a meta da provisão de obra
  const proxIntermediaria = () => (data.imovel_parcelas || []).filter((p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || '')) && !p.pago && p.data >= today())
    .sort((a, b) => String(a.data).localeCompare(String(b.data)))[0];

  function renderVisao() {
    const renda = Number(st.renda) || 0;
    const sobra = renda - orcado();
    const o = porObjetivo();
    const metaRes = Number(st.metaReserva) || 0, metaRef = Number(st.metaReforma) || 0;
    const inter = proxIntermediaria();
    const metaObra = inter ? Number(inter.valor) || 0 : Number(st.metaObra) || 0;
    const total = o.Reserva + o.Obra + o.Reforma + o.Livre + o.Cripto;
    const mes = ym(today());
    const ultimaAtt = contas().map((c) => c.atualizado).filter(Boolean).sort().pop();

    const repasses = (data.caixa || []).filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && /vin/i.test(r.para || ''))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const repMes = sum(repasses.filter((r) => ym(r.data) === mes), (r) => r.valor);

    const meta = (titulo, atual, alvo, nota) => h('div', { style: 'margin-top:12px' },
      h('div', { class: 'row' }, h('b', {}, titulo), h('span', { class: 'spacer' }), h('span', { class: 'muted' }, brl(Math.min(atual, alvo || atual)) + ' de ' + brl(alvo))),
      progress(alvo ? atual / alvo : 0, alvo && atual >= alvo ? 'ok' : 'warn'), nota ? h('p', { class: 'muted small' }, nota) : null);

    const donut = chartBox(240), evol = chartBox(220);
    const hist = (data.fin_saldos || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
    view.replaceChildren(
      h('div', { class: 'grid g4' },
        kpi('Renda mensal', brl(renda), 'base do orçamento'),
        kpi('Orçado', brl(orcado()), 'inclui ' + brl(provisaoEsp()) + ' de provisão'),
        kpi('Sobra prevista', brl(sobra), renda ? pct(sobra / renda) + ' da renda' : '', sobra >= 0 ? 'ok' : 'err'),
        kpi('Patrimônio', brl(total), ultimaAtt ? 'saldos de ' + fmtDate(ultimaAtt) : 'informe os saldos')),
      h('div', { class: 'grid g2' },
        section('Metas', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Editar metas')],
          meta('Reserva de emergência', o.Reserva, metaRes, 'Contas marcadas como Reserva.'),
          meta('Provisão da obra', o.Obra, metaObra, inter ? 'Intermediária de ' + fmtDate(inter.data) + ' (valor corrigido pelo INCC até o vencimento).' : 'Contas marcadas como Obra.'),
          meta('Fundo de reforma', o.Reforma, metaRef, st.metaReformaData ? 'Até ' + fmtDate(st.metaReformaData) + '.' : 'Contas marcadas como Reforma.')),
        section('Onde está o dinheiro', null, donut)),
      section('Contas e investimentos', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editConta() }, 'Nova conta'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editCripto() }, 'Cripto'),
        h('button', { class: 'btn sm', type: 'button', onclick: atualizarSaldos }, 'Atualizar saldos')],
        table([
          { key: 'nome', label: 'Conta' }, { key: 'instituicao', label: 'Instituição' },
          { key: 'objetivo', label: 'Objetivo', render: (r) => h('span', { class: 'tag' }, r.objetivo || 'Livre') },
          { key: 'saldo', label: 'Saldo', align: 'right', fmt: brl },
          { key: 'atualizado', label: 'Atualizado', fmt: fmtDate }
        ], contas(), { onEdit: editConta, empty: 'Nenhuma conta cadastrada.' }),
        cripto().length ? h('div', { style: 'margin-top:10px' },
          table([
            { key: 'moeda', label: 'Cripto' }, { key: 'quantidade', label: 'Quantidade', align: 'right', fmt: (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 10 }) },
            { key: 'preco', label: 'Cotação', align: 'right', render: (r) => (cot && cot.brl[r.moeda] ? brl(cot.brl[r.moeda]) : '—') },
            { key: 'valor', label: 'Valor', align: 'right', render: (r) => (cot ? brl(criptoValor(r)) : '…') }
          ], cripto()),
          h('p', { class: 'muted small' }, cot ? 'Cotação pública da CoinGecko às ' + new Date(cot.at).toLocaleTimeString('pt-BR').slice(0, 5) + '. Só as moedas saem do servidor, nunca as quantidades.' : 'Buscando cotações…')) : null),
      hist.length > 1 ? section('Evolução do patrimônio', null, evol) : null,
      section('Repasses de lucro da Dungeon Co.', null,
        h('p', { class: 'muted small' }, 'Entram aqui sozinhos quando um repasse para Vinicius é registrado no caixa da Dungeon Co. Neste mês: ' + brl(repMes) + '.'),
        table([{ key: 'data', label: 'Data', fmt: fmtDate }, { key: 'descricao', label: 'Descrição' }, { key: 'valor', label: 'Valor', align: 'right', fmt: brl }], repasses.slice(0, 12),
          { empty: 'Nenhum repasse registrado ainda.', foot: repasses.length ? h('tr', {}, h('td', { colspan: 2 }, 'Total no ano'), h('td', { class: 'right' }, brl(sum(repasses.filter((r) => String(r.data).slice(0, 4) === mes.slice(0, 4)), (r) => r.valor)))) : null })));

    const parts = ['Reserva', 'Obra', 'Reforma', 'Livre', 'Cripto'].filter((k) => o[k] > 0);
    chart(donut.querySelector('canvas'), { type: 'doughnut', money: true, data: { labels: parts, datasets: [{ data: parts.map((k) => o[k]) }] }, options: { plugins: { legend: { position: 'right' } } } });
    if (hist.length > 1) chart(evol.querySelector('canvas'), { type: 'line', money: true, data: { labels: hist.map((x) => fmtDate(x.data)), datasets: [{ label: 'Patrimônio', data: hist.map((x) => x.total) }] }, options: { plugins: { legend: { display: false } } } });
    if (cripto().length && !cot) D.api('cotacoes').then((c) => { cot = c; if (current === 'visao') render(); }).catch(() => { cot = { at: new Date().toISOString(), brl: {} }; });
  }

  async function editParams() {
    await form({
      title: 'Renda e metas', fields: [
        { name: 'renda', label: 'Renda mensal de referência', type: 'number', value: st.renda },
        { name: 'metaReserva', label: 'Meta da reserva de emergência', type: 'number', value: st.metaReserva },
        { name: 'metaObra', label: 'Provisão da obra (se não houver intermediária cadastrada)', type: 'number', value: st.metaObra },
        { name: 'metaReforma', label: 'Meta do fundo de reforma', type: 'number', value: st.metaReforma },
        { name: 'metaReformaData', label: 'Prazo da meta de reforma', type: 'date', value: st.metaReformaData }],
      onSubmit: async (v) => { st = await D.settings.set('personal', v); toast('Metas salvas.'); render(); }
    });
  }

  async function editConta(row) {
    const i = row ? contas().indexOf(row) : -1;
    row = row || {};
    await form({
      title: i >= 0 ? 'Editar conta' : 'Nova conta', fields: [
        { name: 'nome', label: 'Conta ou aplicação', value: row.nome, required: true },
        { name: 'instituicao', label: 'Instituição', value: row.instituicao },
        { name: 'objetivo', label: 'Objetivo', type: 'select', options: OBJ, value: row.objetivo || 'Livre' },
        { name: 'saldo', label: 'Saldo atual', type: 'number', value: row.saldo }],
      onSubmit: async (v) => {
        const list = contas().slice(); const item = Object.assign({}, row, v, { atualizado: today() });
        if (i >= 0) list[i] = item; else list.push(item);
        st = await D.settings.set('personal', { contas: list }); render();
      },
      onDelete: i >= 0 ? async () => { const list = contas().slice(); list.splice(i, 1); st = await D.settings.set('personal', { contas: list }); render(); } : null
    });
  }

  async function editCripto() {
    const atual = Object.fromEntries(cripto().map((c) => [c.moeda, c.quantidade]));
    await form({
      title: 'Quantidades em cripto', fields: ['ETH', 'BTC', 'SXT', 'ETHW'].map((m) => ({ name: m, label: m, type: 'number', value: atual[m] ?? '' })),
      onSubmit: async (v) => {
        const list = Object.keys(v).filter((k) => Number(v[k]) > 0).map((k) => ({ moeda: k, quantidade: Number(v[k]) }));
        st = await D.settings.set('personal', { cripto: list }); render();
      }
    });
  }

  async function atualizarSaldos() {
    if (!contas().length) return editConta();
    await form({
      title: 'Saldos de hoje', fields: contas().map((c, i) => ({ name: 'c' + i, label: c.nome + (c.instituicao ? ' (' + c.instituicao + ')' : ''), type: 'number', value: c.saldo })),
      onSubmit: async (v) => {
        const list = contas().map((c, i) => Object.assign({}, c, { saldo: Number(v['c' + i]) || 0, atualizado: today() }));
        st = await D.settings.set('personal', { contas: list });
        const o = porObjetivo();
        const snap = { data: today(), total: o.Reserva + o.Obra + o.Reforma + o.Livre + o.Cripto, reserva: o.Reserva, obra: o.Obra, reforma: o.Reforma, livre: o.Livre, cripto: o.Cripto };
        const prev = (data.fin_saldos || []).find((x) => x.data === snap.data);
        upsert('fin_saldos', await S.saldos.save(Object.assign({}, prev || {}, snap)));
        toast('Saldos atualizados.'); render();
      }
    });
  }

  /* ---------------- plano mensal (calculadora) ---------------- */
  const TIPOS = ['Gasto', 'Livre', 'Reserva', 'Obra', 'Reforma', 'Quitação'];
  const FASES = [['v1', 'Hoje'], ['v2', 'Efetivado'], ['v3', 'No apê']];
  const planoPadrao = () => ({
    renda1: Number(st.renda) || 6000, renda2: Number(st.renda) || 6000, renda3: Number(st.renda) || 6000,
    efetivacao: '2028-01-01', chaves: '2028-06-30', rendimento: 10,
    metaReforma: sum((data.imovel_reforma || []).filter((r) => r.fase === 'Para mudar'), (r) => r.estimado) || Number(st.metaReforma) || 23000,
    linhas: [
      { nome: 'Fixos (psicóloga, Comgás, DAS, seguro, igreja)', tipo: 'Gasto', v1: 727, v2: 727, v3: 727 },
      { nome: 'Moradia (Casaviva e juros de obra / prestação Caixa)', tipo: 'Gasto', v1: 1894, v2: 1150, v3: 1354 },
      { nome: 'Contas do apê (condomínio, IPTU, luz, internet)', tipo: 'Gasto', v1: 0, v2: 0, v3: 500 },
      { nome: 'Cartão essencial (gasolina, mercado, farmácia, assinaturas, academia)', tipo: 'Gasto', v1: 1270, v2: 1270, v3: 1570 },
      { nome: 'Gastos livres (restaurantes, lazer, jogos, compras)', tipo: 'Livre', v1: 650, v2: 750, v3: 800 },
      { nome: 'Contas esporádicas (Claude anual)', tipo: 'Gasto', v1: 104, v2: 104, v3: 104 },
      { nome: 'Provisão da intermediária', tipo: 'Obra', v1: 395, v2: 0, v3: 0 },
      { nome: 'Reserva de emergência', tipo: 'Reserva', v1: 0, v2: 0, v3: 0 },
      { nome: 'Fundo da reforma', tipo: 'Reforma', v1: 960, v2: 2000, v3: 0 },
      { nome: 'Amortização extra (quitação)', tipo: 'Quitação', v1: 0, v2: 0, v3: 900 }
    ]
  });
  let plano = null;

  const ymOf = (d) => String(d || '').slice(0, 7);
  const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
  const mesLabel = (ymStr) => { const [y, m] = ymStr.split('-'); return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m) - 1] + '/' + y; };

  function calcPlano(P) {
    const i = Math.pow(1 + (Number(P.rendimento) || 0) / 100, 1 / 12) - 1;
    const soma = (tipo, fase) => sum(P.linhas.filter((l) => l.tipo === tipo), (l) => l[fase]);
    const faseDe = (mes) => (mes < ymOf(P.efetivacao) ? 'v1' : mes < ymOf(P.chaves) ? 'v2' : 'v3');
    const o = porObjetivo();
    const inter = (data.imovel_parcelas || []).filter((p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || '')) && !p.pago && p.data >= today());
    let reforma = o.Reforma, reserva = o.Reserva, obra = o.Obra, quit = 0;
    const inicio = addMonths(ymOf(today()), 1), fim = ymOf(P.chaves);
    const n = Math.max(0, monthsBetween(inicio, fim)); // aportes até o mês anterior às chaves
    for (let k = 0; k < n; k++) {
      const mes = addMonths(inicio, k), f = faseDe(mes);
      reforma = reforma * (1 + i) + soma('Reforma', f);
      reserva = reserva * (1 + i) + soma('Reserva', f);
      quit = quit * (1 + i) + soma('Quitação', f);
      obra = obra * (1 + i) + soma('Obra', f) - sum(inter.filter((p) => ymOf(p.data) === mes), (p) => p.valor);
    }
    const meta = Number(P.metaReforma) || 0;
    const fator = n ? (Math.pow(1 + i, n) - 1) / (i || 1e-9) : 0;
    const precisa = n ? Math.max(0, (meta - o.Reforma * Math.pow(1 + i, n)) / (fator || 1)) : 0;

    // Price da Caixa a partir das chaves, sem TR
    const sim = st.sim || {};
    const S0 = Number(sim.saldo) || 201284.91, prazo = Number(sim.prazo) || 420;
    const j = Math.pow(1 + (Number(sim.taxaAA) || 7.229) / 100, 1 / 12) - 1;
    const pmt = S0 * j / (1 - Math.pow(1 + j, -prazo));
    const extra = soma('Quitação', 'v3');
    const rodar = (lump, ext) => {
      let s = Math.max(0, S0 - lump), juros = 0, m = 0; const serie = [s];
      while (s > 0.01 && m < prazo) { m++; const jm = s * j; juros += jm; s -= Math.min(pmt - jm, s); if (s > 0) s -= Math.min(ext, s); if (m % 12 === 0) serie.push(s); }
      if (m % 12) serie.push(Math.max(0, s));
      return { meses: m, juros, serie };
    };
    const base = rodar(0, 0), comExtra = rodar(quit, extra);
    return { n, reforma, reserva, obra, quit, meta, precisa, pmt, extra, base, comExtra, fim, sobraObra: obra };
  }

  function renderPlano() {
    plano = plano || JSON.parse(JSON.stringify(st.plano || planoPadrao()));
    const P = plano;
    const pctCells = [];
    const results = h('div', { class: 'grid' });
    const totCells = {}, sobraCells = {};
    const fmtPct = (v, r) => (r ? (v / r * 100).toFixed(1).replace('.', ',') + '%' : '—');
    const rendaDe = (f) => Number(P['renda' + f.slice(1)]) || 0;

    function atualizar() {
      pctCells.forEach(({ el, linha, f }) => { el.textContent = fmtPct(Number(linha[f]) || 0, rendaDe(f)); });
      FASES.forEach(([f]) => {
        const tot = sum(P.linhas, (l) => l[f]); const sobra = rendaDe(f) - tot;
        totCells[f].textContent = brl(tot) + ' · ' + fmtPct(tot, rendaDe(f));
        sobraCells[f].textContent = brl(sobra) + ' · ' + fmtPct(sobra, rendaDe(f));
        sobraCells[f].style.color = sobra < 0 ? 'var(--err)' : '';
      });
      const R = calcPlano(P);
      const anosQ = (m) => (m / 12).toFixed(1).replace('.', ',') + ' anos';
      const quitaEm = mesLabel(addMonths(R.fim, R.comExtra.meses));
      const box = chartBox(240);
      results.replaceChildren(
        h('div', { class: 'grid g4' },
          kpi('Reforma nas chaves', brl(R.reforma), R.meta ? pct(R.reforma / R.meta) + ' da meta de ' + brl(R.meta) : '', R.reforma >= R.meta ? 'ok' : 'warn'),
          kpi('Para bater a meta', brl(R.precisa) + '/mês', 'constante pelos ' + R.n + ' meses antes das chaves'),
          kpi('Reserva nas chaves', brl(R.reserva), st.metaReserva ? pct(R.reserva / st.metaReserva) + ' da meta' : ''),
          kpi('Quitação', quitaEm, anosQ(R.comExtra.meses) + ' em vez de ' + anosQ(R.base.meses), 'ok')),
        h('div', { class: 'grid g2' },
          section('Financiamento a partir das chaves', null,
            h('p', {}, 'Prestação Price estimada: ' + brl(R.pmt) + ' (sem TR, taxa e seguros). Extra por mês no apê: ' + brl(R.extra) + (R.quit > 0 ? '. Amortização à vista nas chaves: ' + brl(R.quit) : '') + '.'),
            h('p', {}, 'Juros totais: ' + brl(R.comExtra.juros) + ' contra ' + brl(R.base.juros) + ' sem extra, uma economia de ' + brl(R.base.juros - R.comExtra.juros) + '.'),
            h('p', { class: 'muted small' }, 'Amortização extra só é permitida depois da obra, reduzindo o prazo. O que for separado como Quitação antes das chaves rende e entra de uma vez na primeira amortização.'),
            R.obra < -1 ? h('p', { class: 'small', style: 'color:var(--err)' }, 'A provisão da obra não cobre a intermediária: faltam ' + brl(-R.obra) + '.') : null),
          section('Saldo devedor por ano', null, box)));
      chart(box.querySelector('canvas'), { type: 'line', money: true, data: {
        labels: R.base.serie.map((_, k) => 'ano ' + k),
        datasets: [{ label: 'Sem extra', data: R.base.serie }, { label: 'Com o plano', data: R.comExtra.serie.concat(Array(Math.max(0, R.base.serie.length - R.comExtra.serie.length)).fill(0)) }] } });
    }

    const campo = (label, key, type) => h('label', { class: 'field' }, h('span', {}, label),
      h('input', { type: type || 'number', value: P[key] ?? '', oninput: (e) => { P[key] = type === 'date' ? e.target.value : toNum(e.target.value); atualizar(); } }));
    const cel = (linha, key) => h('input', { type: 'number', value: linha[key], style: 'min-width:90px;text-align:right', oninput: (e) => { linha[key] = toNum(e.target.value); atualizar(); } });

    const tbody = h('tbody');
    P.linhas.forEach((linha, idx) => {
      const tds = [
        h('td', {}, h('input', { value: linha.nome, oninput: (e) => { linha.nome = e.target.value; } })),
        h('td', {}, h('select', { onchange: (e) => { linha.tipo = e.target.value; atualizar(); } }, TIPOS.map((t) => h('option', { value: t, selected: t === linha.tipo }, t))))
      ];
      FASES.forEach(([f]) => {
        const p = h('td', { class: 'right muted small', style: 'white-space:nowrap' });
        pctCells.push({ el: p, linha, f });
        tds.push(h('td', {}, cel(linha, f)), p);
      });
      tds.push(h('td', {}, h('button', { class: 'btn ghost sm', type: 'button', title: 'Remover', onclick: () => { P.linhas.splice(idx, 1); renderPlano(); } }, '×')));
      tbody.appendChild(h('tr', {}, tds));
    });
    const foot = h('tfoot', {},
      h('tr', {}, h('td', { colspan: 2 }, h('b', {}, 'Total alocado')), FASES.map(([f]) => { totCells[f] = h('td', { colspan: 2, class: 'right' }); return totCells[f]; }), h('td')),
      h('tr', {}, h('td', { colspan: 2 }, h('b', {}, 'Sobra sem destino')), FASES.map(([f]) => { sobraCells[f] = h('td', { colspan: 2, class: 'right' }); return sobraCells[f]; }), h('td')));

    view.replaceChildren(
      section('Premissas', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { plano = JSON.parse(JSON.stringify(planoPadrao())); renderPlano(); } }, 'Restaurar sugestão'),
        h('button', { class: 'btn sm', type: 'button', onclick: async (e) => busy(e.target, async () => { st = await D.settings.set('personal', { plano: P }); toast('Plano salvo.'); }) }, 'Salvar plano')],
        h('div', { class: 'grid g4' },
          campo('Renda hoje (MEI)', 'renda1'), campo('Efetivação', 'efetivacao', 'date'), campo('Renda depois de efetivado', 'renda2'), campo('Renda morando no apê', 'renda3'),
          campo('Entrega das chaves', 'chaves', 'date'), campo('Rendimento líquido (% a.a.)', 'rendimento'), campo('Meta da reforma (R$)', 'metaReforma')),
        h('p', { class: 'muted small' }, 'Os saldos iniciais vêm das contas marcadas como Reforma, Reserva e Obra na Visão geral. A intermediária cadastrada no Imóvel sai da provisão da obra na data dela.')),
      section('Distribuição mensal', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { P.linhas.push({ nome: 'Novo item', tipo: 'Gasto', v1: 0, v2: 0, v3: 0 }); renderPlano(); } }, 'Adicionar item')],
        h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', {}, 'Destino'), FASES.map(([, l]) => [h('th', { class: 'right' }, l), h('th', { class: 'right' }, '%')]), h('th'))),
          tbody, foot)),
        h('p', { class: 'muted small' }, 'A % de cada valor é sobre a renda da mesma fase. "Hoje" vale até a efetivação, "Efetivado" até as chaves e "No apê" depois delas.')),
      results);
    atualizar();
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
        { name: 'arquivo', label: 'Arquivo (XLSX do Itaú, CSV, OFX ou PDF)', type: 'file', accept: '.xlsx,.csv,.ofx,.txt,.pdf', required: true, full: true,
          hint: 'XLSX, CSV e OFX são lidos aqui mesmo. PDF é lido pela IA no servidor. O arquivo original fica guardado em Faturas_Cartao.' }],
      onSubmit: async (v) => {
        const file = v.arquivo;
        if (!file) throw new Error('Escolha um arquivo.');
        const nome = 'fatura_' + v.fatura + '_' + file.name;
        const saved = await D.upload('faturas', file, { compress: false, name: nome });
        let items;
        if (/\.xlsx$/i.test(file.name)) { const r = parseXlsxFatura(await D.readXlsx(file), v.fatura); items = r.items; if (r.fatura) v.fatura = r.fatura; }
        else if (/\.pdf$/i.test(file.name)) items = (await D.api('parseFatura', { fileId: saved.id })).items || [];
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

  const hashLanc = (r) => [r.data, String(r.descricao).toLowerCase(), (Number(r.valor) || 0).toFixed(2), r.parcela || ''].join('|');

  function normalizar(items, fatura) {
    const out = items.map((it) => {
      const descricao = String(it.descricao || '').replace(/\s+/g, ' ').trim();
      let parcela = String(it.parcela || '').trim();
      if (!parcela) { const m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(descricao) || /parc\w*\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i.exec(descricao); if (m && +m[1] <= +m[2]) parcela = m[1] + '/' + m[2]; }
      return { data: it.data, descricao, valor: Number(it.valor) || 0, parcela, fatura };
    }).filter((r) => r.descricao && r.valor && r.data && !/pagamento.*(fatura|efetuado|com saldo)|pagto\s+fatura|pag\s+boleto|controle de saldo/i.test(r.descricao));
    const neg = out.filter((r) => r.valor < 0).length;
    if (neg > out.length / 2) out.forEach((r) => { r.valor = -r.valor; }); // alguns bancos exportam compras como negativas
    out.forEach((r) => { r.valor = Math.round(r.valor * 100) / 100; r.categoria = categorizar(r.descricao); r.hash = hashLanc(r); });
    return out;
  }

  async function revisarImportacao(items, fatura, file) {
    const existentes = new Set((data.cartao_lanc || []).map((r) => r.hash || hashLanc(r)));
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

  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  /** Demonstrativo do Itaú em .xlsx: acha a linha de cabeçalho (Data, Lançamento, Valor) e o mês no título. */
  function parseXlsxFatura(sheets, fatura) {
    const sh = sheets[0]; if (!sh) return { items: [] };
    let mes = '';
    const t = /-\s*([a-zç]+)\s*\/?\s*(\d{4})/i.exec(sh.name || '');
    if (t && MESES.indexOf(t[1].toLowerCase()) >= 0) mes = t[2] + '-' + String(MESES.indexOf(t[1].toLowerCase()) + 1).padStart(2, '0');
    let hi = -1, iD = -1, iT = -1, iP = -1, iV = -1;
    sh.rows.forEach((r, i) => {
      if (hi >= 0) return;
      const low = r.map((x) => String(x).toLowerCase().trim());
      const d = low.indexOf('data'), l = low.findIndex((x) => /lan[cç]amento|descri/.test(x)), v = low.indexOf('valor');
      if (d >= 0 && l >= 0 && v >= 0) { hi = i; iD = d; iT = l; iV = v; iP = low.findIndex((x) => /parcel/.test(x)); }
    });
    if (hi < 0) return { items: [], fatura: mes };
    const items = [];
    for (const r of sh.rows.slice(hi + 1)) {
      const d = r[iD]; if (d === '' || d == null) continue;
      const data = typeof d === 'number' ? D.excelDate(d) : parseDate(d, mes || fatura);
      if (!data) continue;
      const pm = /(\d+)\s*de\s*(\d+)/i.exec(String(r[iP] || ''));
      items.push({ data, descricao: String(r[iT] || ''), valor: typeof r[iV] === 'number' ? r[iV] : toNum(String(r[iV]).replace(/[R$\s]/g, '')), parcela: pm ? pm[1] + '/' + pm[2] : '' });
    }
    return { items, fatura: mes };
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
