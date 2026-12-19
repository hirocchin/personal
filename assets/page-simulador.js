/* Pessoal • Imóvel • Simulador Price (Price × SAC, amortizações extras mensais e periódicas) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, table, section, chart, chartBox, sum, today, ym, monthLabel, addMonths, toast } = D;

  const DEF = {
    saldo: 0,
    taxaAA: 0,
    prazo: 420,
    inicio: ym(today()),
    encargos: 0,
    extra: 0,
    extraInicio: 1,
    aporteRecorrente: 0,
    aporteCadaMeses: 12,
    aporteValor: 0,
    aporteMes: 12,
    cdiLiquidoAA: 10,
    estrategia: 'prazo',
    ver: 'price'
  };

  let sim = Object.assign({}, DEF), st = {}, sobra = null, view;
  let tableMode = 'anual'; // 'anual' | '36' | 'all'

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Simulador Price'),
          h('p', { class: 'muted' }, 'Compare Price e SAC com amortizações extras mensais, periódicas (13º / FGTS) e aporte único.')),
        h('a', { class: 'btn ghost', href: '../' }, 'Voltar ao Imóvel')),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas'] })
    ]);
    st = s;
    sim = Object.assign({}, DEF, s.sim || {});
    const d = many.data;
    if (d.fin_orcamento) {
      sobra = (Number(s.renda) || 0)
        - sum(d.fin_orcamento, (r) => r.valor)
        - sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    }
    document.addEventListener('themechange', () => render());
    render();
  });

  function schedule(system, withExtras) {
    const n = Math.max(1, Math.round(Number(sim.prazo) || 1));
    const taxaAA = Number(sim.taxaAA) || 0;
    const i = taxaAA > 0 ? Math.pow(1 + taxaAA / 100, 1 / 12) - 1 : 0;
    let bal = Math.max(0, Number(sim.saldo) || 0);
    const enc = Math.max(0, Number(sim.encargos) || 0);
    const pmtOf = (pv, m) => (i > 0 ? pv * i / (1 - Math.pow(1 + i, -m)) : pv / m);
    let pmt = pmtOf(bal, n);
    let amortSAC = bal / n;
    const cada = Math.max(1, Math.round(Number(sim.aporteCadaMeses) || 12));
    const recVal = Math.max(0, Number(sim.aporteRecorrente) || 0);
    const rows = [];

    for (let k = 1; k <= n && bal > 0.005; k++) {
      const juros = bal * i;
      let amort = system === 'price' ? Math.max(0, pmt - juros) : amortSAC;
      amort = Math.min(amort, bal);
      bal -= amort;
      let extra = 0;
      if (withExtras && bal > 0) {
        if (k >= (Number(sim.extraInicio) || 1)) extra += Math.max(0, Number(sim.extra) || 0);
        if (recVal > 0 && k % cada === 0) extra += recVal;
        if (k === Math.round(Number(sim.aporteMes) || 0)) extra += Math.max(0, Number(sim.aporteValor) || 0);
        extra = Math.min(extra, bal);
        bal -= extra;
        if (extra > 0 && sim.estrategia === 'parcela' && bal > 0 && n - k > 0) {
          const rest = n - k;
          if (system === 'price') pmt = pmtOf(bal, rest);
          else amortSAC = bal / rest;
        }
      }
      rows.push({
        k,
        mes: addMonths(sim.inicio || ym(today()), k - 1),
        parcela: juros + amort + enc,
        juros,
        amort,
        enc,
        extra,
        saldo: Math.max(0, bal)
      });
    }

    const totalJuros = sum(rows, (r) => r.juros);
    const totalEnc = sum(rows, (r) => r.enc);
    const totalAmort = sum(rows, (r) => r.amort);
    const totalExtras = sum(rows, (r) => r.extra);
    return {
      rows,
      meses: rows.length,
      juros: totalJuros,
      encargos: totalEnc,
      principal: totalAmort + totalExtras,
      extras: totalExtras,
      pago: sum(rows, (r) => r.parcela + r.extra),
      primeira: rows[0] ? rows[0].parcela : 0
    };
  }

  function agruparPorAno(rows) {
    const out = [];
    for (let i = 0; i < rows.length; i += 12) {
      const slice = rows.slice(i, i + 12);
      const ano = Math.floor(i / 12) + 1;
      out.push({
        ano: 'Ano ' + ano,
        periodo: monthLabel(slice[0].mes) + ' – ' + monthLabel(slice[slice.length - 1].mes),
        parcelas: sum(slice, (r) => r.parcela),
        juros: sum(slice, (r) => r.juros),
        amort: sum(slice, (r) => r.amort),
        extra: sum(slice, (r) => r.extra),
        saldo: slice[slice.length - 1].saldo
      });
    }
    return out;
  }

  function field(name, label, type, extra, hint) {
    const input = type === 'select'
      ? h('select', { onchange: (e) => { sim[name] = e.target.value; render(); } },
        extra.map(([v, l]) => h('option', { value: v, selected: String(sim[name]) === v }, l)))
      : h('input', {
        type: type || 'number',
        step: type === 'month' ? null : 'any',
        value: sim[name] ?? '',
        onchange: (e) => { sim[name] = type === 'month' ? e.target.value : Number(e.target.value); render(); }
      });
    return h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
  }

  function render() {
    const cases = {
      price: schedule('price', false),
      priceX: schedule('price', true),
      sac: schedule('sac', false),
      sacX: schedule('sac', true)
    };
    const sel = sim.ver === 'sac' ? cases.sacX : cases.priceX;
    const base = sim.ver === 'sac' ? cases.sac : cases.price;
    const economia = base.juros - sel.juros;
    const mesesEcon = base.meses - sel.meses;
    const taxaAA = Number(sim.taxaAA) || 0;
    const taxaAM = taxaAA > 0 ? (Math.pow(1 + taxaAA / 100, 1 / 12) - 1) * 100 : 0;
    const cdiAA = Number(sim.cdiLiquidoAA) || 0;
    const bateSAC = sim.ver === 'price' && cases.priceX.juros < cases.sac.juros;

    const anosStr = (m) => (m / 12).toFixed(1).replace('.', ',') + ' anos';
    const boxSaldo = chartBox(270);
    const boxComp = chartBox(270);

    const applyPreset = (patch) => { Object.assign(sim, patch); render(); };

    const presets = h('div', { class: 'preset-row' },
      h('span', { class: 'muted small' }, 'Cenários rápidos:'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 0, aporteRecorrente: 0, aporteValor: 0 }) }, 'Sem extra'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 300, aporteRecorrente: 0 }) }, '+R$ 300/mês'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 600, aporteRecorrente: 0 }) }, '+R$ 600/mês'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 1000, aporteRecorrente: 3200, aporteCadaMeses: 12 }) }, 'Planilha (+1k/mês + 3,2k/ano)'),
      sobra !== null && sobra > 0
        ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: Math.round(sobra) }) }, 'Sobra do Orçamento (' + brl(sobra) + ')')
        : null);

    const modeSwitch = h('div', { class: 'seg-switch' },
      [['anual', 'Por ano'], ['36', '36 meses'], ['all', 'Todos os meses']].map(([k, lab]) =>
        h('button', { type: 'button', class: tableMode === k ? 'active' : '', onclick: () => { tableMode = k; render(); } }, lab)));

    const tabelaEvol = tableMode === 'anual'
      ? table([
        { key: 'ano', label: 'Ano' },
        { key: 'periodo', label: 'Período', render: (r) => h('span', { class: 'muted small' }, r.periodo) },
        { key: 'parcelas', label: 'Parcelas no ano', align: 'right', fmt: brl },
        { key: 'juros', label: 'Juros', align: 'right', fmt: brl },
        { key: 'amort', label: 'Amortização', align: 'right', fmt: brl },
        { key: 'extra', label: 'Extras', align: 'right', fmt: (v) => (v ? brl(v) : '—') },
        { key: 'saldo', label: 'Saldo ao fim', align: 'right', fmt: brl }
      ], agruparPorAno(sel.rows), { empty: 'Informe saldo, juros e prazo.' })
      : table([
        { key: 'k', label: '#', align: 'right' },
        { key: 'mes', label: 'Mês', fmt: monthLabel },
        { key: 'parcela', label: 'Parcela', align: 'right', fmt: brl },
        { key: 'juros', label: 'Juros', align: 'right', fmt: brl },
        { key: 'amort', label: 'Amortização', align: 'right', fmt: brl },
        { key: 'extra', label: 'Extra', align: 'right', fmt: (v) => (v ? brl(v) : '—') },
        { key: 'saldo', label: 'Saldo', align: 'right', fmt: brl }
      ], tableMode === 'all' ? sel.rows : sel.rows.slice(0, 36), { empty: 'Informe saldo, juros e prazo.' });

    const arbBanner = taxaAA > 0 && cdiAA > 0
      ? (cdiAA > taxaAA
        ? h('div', { class: 'banner ok', style: 'margin-top:12px' },
          h('b', {}, 'Arbitragem favorável ao CDB/DI: '),
          'rendimento líquido estimado (' + cdiAA.toLocaleString('pt-BR') + '% a.a.) supera o juro do contrato (' + taxaAA.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% a.a., sem TR). ',
          'Acumular o extra no CDB e amortizar 1× ou 2× por ano (reduzindo prazo) captura o spread enquanto abate a dívida.')
        : h('div', { class: 'banner warn', style: 'margin-top:12px' },
          h('b', {}, 'Compensa amortizar todo mês: '),
          'o juro do contrato (' + taxaAA.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% a.a.) supera o rendimento líquido informado (' + cdiAA.toLocaleString('pt-BR') + '% a.a.).'))
      : null;

    mount(view,
      section('Parâmetros do financiamento e extras', [
        h('button', { class: 'btn sm', type: 'button', onclick: (e) => D.busy(e.target, async () => { st = await D.settings.set('personal', { sim }); toast('Cenário salvo.'); }) }, 'Salvar cenário')],
        presets,
        h('div', { class: 'inline-fields' },
          field('saldo', 'Saldo financiado (R$)'),
          field('taxaAA', 'Juros efetivos (% a.a.)', 'number', null, taxaAM ? 'Equiv.: ' + taxaAM.toFixed(4).replace('.', ',') + '% a.m.' : ''),
          field('prazo', 'Prazo (meses)'),
          field('inicio', 'Primeira parcela', 'month'),
          field('encargos', 'Taxas + seguros/mês (R$)', 'number', null, 'Ex.: taxa adm + MIP/DFI.'),
          field('extra', 'Extra mensal (R$)'),
          field('extraInicio', 'Extra a partir da parcela'),
          field('aporteRecorrente', 'Aporte periódico (R$)', 'number', null, 'Ex.: 13º ou FGTS.'),
          field('aporteCadaMeses', 'A cada (meses)', 'number', null, '12 = anual · 24 = FGTS.'),
          field('aporteValor', 'Aporte único (R$)'),
          field('aporteMes', 'Aporte único na parcela'),
          field('cdiLiquidoAA', 'CDI líquido ref. (% a.a.)'),
          field('estrategia', 'Ao amortizar', 'select', [['prazo', 'Reduzir prazo'], ['parcela', 'Reduzir parcela']]),
          field('ver', 'Sistema em foco', 'select', [['price', 'Price'], ['sac', 'SAC']])),
        arbBanner,
        h('p', { class: 'muted small', style: 'margin-bottom:0' }, 'Cálculo nominal sem TR. A amortização extra na Caixa é liberada após a entrega da obra (fase de amortização).')),
      h('div', { class: 'grid g4' },
        kpi('Quitação com extras', sel.meses + ' meses (' + anosStr(sel.meses) + ')', sel.rows.length ? 'termina em ' + monthLabel(sel.rows[sel.rows.length - 1].mes) : '', 'accent'),
        kpi('Tempo economizado', mesesEcon + ' meses', mesesEcon > 0 ? anosStr(mesesEcon) + ' a menos que ' + base.meses + 'm' : 'sem redução de prazo', mesesEcon > 0 ? 'ok' : ''),
        kpi('Juros evitados', brl(economia), 'juros totais ' + brl(sel.juros) + (bateSAC ? ' · mais barato que SAC!' : ''), economia > 0 ? 'ok' : ''),
        kpi('Primeira parcela', brl(sel.primeira), (sim.ver === 'sac' ? 'SAC' : 'Price') + (sim.encargos ? ' (inclui ' + brl(sim.encargos) + ' de encargos)' : ''))),
      h('div', { class: 'grid g2' },
        section('Evolução do saldo devedor', null, boxSaldo),
        section('Composição do total desembolsado', null, boxComp)),
      section('Comparativo Price × SAC', null,
        table([
          { key: 'nome', label: 'Cenário' },
          { key: 'primeira', label: '1ª parcela', align: 'right', fmt: brl },
          { key: 'meses', label: 'Prazo', align: 'right', render: (r) => r.meses + 'm (' + anosStr(r.meses) + ')' },
          { key: 'juros', label: 'Juros totais', align: 'right', fmt: brl },
          { key: 'econ', label: 'Economia vs Price', align: 'right', render: (r) => {
            const d = cases.price.juros - r.juros;
            return d > 1 ? h('span', { class: 'tag ok' }, '−' + brl(d)) : '—';
          } },
          { key: 'extras', label: 'Extras pagos', align: 'right', fmt: brl },
          { key: 'pago', label: 'Total pago', align: 'right', fmt: brl }
        ], [
          Object.assign({ nome: 'Price (sem extra)' }, cases.price),
          Object.assign({ nome: 'Price com extras' }, cases.priceX),
          Object.assign({ nome: 'SAC (sem extra)' }, cases.sac),
          Object.assign({ nome: 'SAC com extras' }, cases.sacX)
        ])),
      section('Cronograma (' + (sim.ver === 'sac' ? 'SAC' : 'Price') + ' com extras)', [modeSwitch], tabelaEvol));

    // Gráfico 1: Saldo devedor ao longo do tempo
    const len = Math.max(cases.price.meses, cases.sac.meses);
    const labels = Array.from({ length: len }, (_, k) => addMonths(sim.inicio || ym(today()), k)).map(monthLabel);
    const serie = (c) => Array.from({ length: len }, (_, k) => (c.rows[k] ? Math.round(c.rows[k].saldo) : (k < c.meses ? null : 0)));
    chart(boxSaldo.querySelector('canvas'), {
      type: 'line',
      money: true,
      data: {
        labels,
        datasets: [
          { label: 'Price', data: serie(cases.price), pointRadius: 0 },
          { label: 'Price + extras', data: serie(cases.priceX), pointRadius: 0 },
          { label: 'SAC', data: serie(cases.sac), pointRadius: 0, borderDash: [4, 4] },
          { label: 'SAC + extras', data: serie(cases.sacX), pointRadius: 0, borderDash: [4, 4] }
        ]
      },
      options: { scales: { x: { ticks: { maxTicksLimit: 10 } } } }
    });

    // Gráfico 2: Composição Principal × Juros × Encargos
    const all4 = [cases.price, cases.priceX, cases.sac, cases.sacX];
    chart(boxComp.querySelector('canvas'), {
      type: 'bar',
      stacked: true,
      money: true,
      data: {
        labels: ['Price', 'Price + extras', 'SAC', 'SAC + extras'],
        datasets: [
          { label: 'Principal (dívida)', data: all4.map((c) => Math.round(c.principal)) },
          { label: 'Juros', data: all4.map((c) => Math.round(c.juros)) },
          { label: 'Taxas e seguros', data: all4.map((c) => Math.round(c.encargos)) }
        ]
      }
    });
    void pct;
  }
})();
