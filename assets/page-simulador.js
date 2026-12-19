/* Pessoal • Simulador Price (Price × SAC com parâmetros em drawer lateral ⚙) */
(function () {
  const D = Dash;
  const { h, brl, kpi, table, section, chart, chartBox, sum, today, ym, monthLabel, addMonths, toast } = D;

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

  const ICON_GEAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

  let sim = Object.assign({}, DEF), st = {}, sobra = null, view;
  let tableMode = 'anual'; // 'anual' | '36' | 'all'
  let drawerOpen = false;
  let contractLocked = true;
  let drawerEl = null, backdropEl = null;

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
          h('p', { class: 'muted' }, 'Compare Price e SAC e simule amortizações extras para pagar menos juros.'))),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));

    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas'] })
    ]);
    st = s;
    sim = Object.assign({}, DEF, s.sim || {});
    contractLocked = Boolean(Number(sim.saldo) > 0 && Number(sim.taxaAA) > 0);

    const d = many.data;
    if (d.fin_orcamento) {
      sobra = (Number(s.renda) || 0)
        - sum(d.fin_orcamento, (r) => r.valor)
        - sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    }

    ensureDrawerChrome();
    document.addEventListener('themechange', () => render());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawerOpen) setDrawer(false); });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.info-wrap')) {
        document.querySelectorAll('.info-wrap.open').forEach((w) => w.classList.remove('open'));
      }
    });
    render();
  });

  function ensureDrawerChrome() {
    if (drawerEl) return;
    backdropEl = h('div', { class: 'drawer-backdrop', onclick: () => setDrawer(false) });
    drawerEl = h('aside', { class: 'drawer', 'aria-label': 'Parâmetros do financiamento' });
    const fab = h('button', {
      class: 'fab-gear',
      type: 'button',
      title: 'Abrir parâmetros do financiamento',
      onclick: () => setDrawer(!drawerOpen)
    }, h('span', { html: ICON_GEAR }), 'Parâmetros');
    document.body.append(backdropEl, drawerEl, fab);
  }

  function setDrawer(open) {
    drawerOpen = !!open;
    if (drawerEl) drawerEl.classList.toggle('open', drawerOpen);
    if (backdropEl) backdropEl.classList.toggle('open', drawerOpen);
    if (drawerOpen) renderDrawer();
  }

  function infoTip(text) {
    const wrap = h('span', { class: 'info-wrap' });
    const btn = h('button', {
      type: 'button',
      class: 'info-btn',
      'aria-label': 'Mais informações',
      onclick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const wasOpen = wrap.classList.contains('open');
        document.querySelectorAll('.info-wrap.open').forEach((w) => w.classList.remove('open'));
        if (!wasOpen) wrap.classList.add('open');
      }
    }, 'i');
    const pop = h('span', { class: 'info-pop', role: 'tooltip' }, text);
    wrap.append(btn, pop);
    return wrap;
  }

  function drawerField(name, label, tip, opts) {
    opts = opts || {};
    const type = opts.type || 'number';
    const disabled = !!opts.locked;
    let input;
    if (type === 'select') {
      input = h('select', {
        disabled,
        onchange: (e) => { sim[name] = e.target.value; render(); }
      }, (opts.options || []).map(([v, l]) => h('option', { value: v, selected: String(sim[name]) === v }, l)));
    } else {
      input = h('input', {
        type,
        step: type === 'month' ? null : 'any',
        disabled,
        value: sim[name] ?? '',
        onchange: (e) => { sim[name] = type === 'month' ? e.target.value : Number(e.target.value); render(); }
      });
    }
    return h('label', { class: 'field' + (opts.full ? ' full' : '') },
      h('span', { class: 'field-head' }, label, tip ? infoTip(tip) : null),
      input);
  }

  function renderDrawer() {
    if (!drawerEl) return;
    const taxaAA = Number(sim.taxaAA) || 0;
    const taxaAM = taxaAA > 0 ? (Math.pow(1 + taxaAA / 100, 1 / 12) - 1) * 100 : 0;

    mount(drawerEl,
      h('div', { class: 'drawer-head' },
        h('div', { class: 'row' }, h('span', { html: ICON_GEAR }), h('h2', {}, 'Parâmetros do simulador')),
        h('button', { class: 'icon-btn', type: 'button', title: 'Fechar', onclick: () => setDrawer(false) }, '✕')),
      h('div', { class: 'drawer-body' },
        h('div', { class: 'drawer-group' },
          h('div', { class: 'drawer-group-head' },
            h('h3', {}, 'Dados fixos do contrato'),
            h('button', {
              class: 'btn ghost sm',
              type: 'button',
              onclick: () => { contractLocked = !contractLocked; renderDrawer(); }
            }, contractLocked ? '🔒 Destravar' : '🔓 Travar')),
          h('div', { class: 'drawer-grid' },
            drawerField('saldo', 'Saldo financiado (R$)', 'Valor total financiado junto à Caixa no contrato. Não muda durante a obra.', { locked: contractLocked }),
            drawerField('taxaAA', 'Juros efetivos (% a.a.)', 'Taxa de juros efetiva anual do contrato' + (taxaAM ? ' (equivalente a ' + taxaAM.toFixed(4).replace('.', ',') + '% ao mês).' : '.') + ' Fixa no contrato, sem considerar a TR.', { locked: contractLocked }),
            drawerField('prazo', 'Prazo (meses)', 'Quantidade total de meses do financiamento contratado (ex.: 420 meses = 35 anos).', { locked: contractLocked }),
            drawerField('inicio', 'Primeira parcela', 'Mês previsto para a 1ª parcela de amortização após a entrega das chaves.', { type: 'month', locked: contractLocked }),
            drawerField('encargos', 'Taxas + seguros/mês (R$)', 'Soma fixa mensal da taxa administrativa (ex.: R$ 25) + seguros obrigatórios MIP e DFI (ex.: R$ 43,22).', { locked: contractLocked, full: true }))),
        h('div', { class: 'drawer-group' },
          h('div', { class: 'drawer-group-head' },
            h('h3', {}, 'Amortização extra e simulação')),
          h('div', { class: 'drawer-grid' },
            drawerField('extra', 'Extra mensal (R$)', 'Valor adicional que você paga todo mês direto no saldo devedor, além da parcela normal.'),
            drawerField('extraInicio', 'Começa na parcela #', 'Em qual mês do financiamento você começa a pagar o extra mensal (1 = já no primeiro mês após as chaves).'),
            drawerField('aporteRecorrente', 'Aporte periódico (R$)', 'Valor extra recorrente (ex.: 13º salário anual ou saque do FGTS a cada 2 anos), somado ao extra mensal no mês em que cair.'),
            drawerField('aporteCadaMeses', 'A cada (meses)', 'Intervalo do aporte periódico: 12 para anual (13º/bônus) ou 24 para usar o FGTS.'),
            drawerField('aporteValor', 'Aporte único (R$)', 'Um pagamento avulso único (ex.: sobra da reforma, bônus ou venda de um bem).'),
            drawerField('aporteMes', 'Parcela do aporte único', 'Número do mês em que esse pagamento único será feito.'),
            drawerField('cdiLiquidoAA', 'CDI líquido ref. (% a.a.)', 'Rendimento líquido estimado das suas aplicações (ex.: CDB/DI). Serve para comparar se vale amortizar todo mês ou juntar e amortizar 1–2×/ano.'),
            drawerField('estrategia', 'Ao amortizar', 'Reduzir prazo (recomendado): mantém a parcela igual e elimina o máximo de juros. Reduzir parcela: abaixa o boleto mensal mantendo o prazo.', {
              type: 'select',
              options: [['prazo', 'Reduzir prazo'], ['parcela', 'Reduzir parcela']]
            }),
            drawerField('ver', 'Sistema em foco', 'Escolhe qual sistema (Price ou SAC) aparece nos indicadores do topo e na tabela de cronograma. O gráfico sempre compara os dois.', {
              type: 'select',
              options: [['price', 'Price'], ['sac', 'SAC']],
              full: true
            })))),
      h('div', { class: 'drawer-foot' },
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => setDrawer(false) }, 'Fechar'),
        h('button', { class: 'btn sm', type: 'button', onclick: salvarCenario }, 'Salvar cenário')));
  }

  async function salvarCenario(e) {
    await D.busy(e && e.target, async () => {
      st = await D.settings.set('personal', { sim });
      toast('Cenário salvo.');
    });
  }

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

    return {
      rows,
      meses: rows.length,
      juros: sum(rows, (r) => r.juros),
      encargos: sum(rows, (r) => r.enc),
      principal: sum(rows, (r) => r.amort + r.extra),
      extras: sum(rows, (r) => r.extra),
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
    const cdiAA = Number(sim.cdiLiquidoAA) || 0;
    const bateSAC = sim.ver === 'price' && cases.priceX.juros < cases.sac.juros;

    const anosStr = (m) => (m / 12).toFixed(1).replace('.', ',') + ' anos';
    const boxSaldo = chartBox(270);
    const boxComp = chartBox(270);

    const applyPreset = (patch) => {
      Object.assign(sim, patch);
      render();
      if (drawerOpen) renderDrawer();
    };

    const summaryStrip = h('div', { class: 'summary-strip' },
      h('span', { class: 'summary-chip' }, 'Saldo: ', h('b', {}, brl(sim.saldo))),
      h('span', { class: 'summary-chip' }, 'Juros: ', h('b', {}, taxaAA.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% a.a.')),
      h('span', { class: 'summary-chip' }, 'Extra mensal: ', h('b', {}, brl(sim.extra))),
      Number(sim.aporteRecorrente) > 0
        ? h('span', { class: 'summary-chip' }, 'Periódico: ', h('b', {}, brl(sim.aporteRecorrente) + ' / ' + (sim.aporteCadaMeses || 12) + 'm'))
        : null,
      h('span', { class: 'summary-chip' }, 'Modo: ', h('b', {}, (sim.ver === 'sac' ? 'SAC' : 'Price') + ' · ' + (sim.estrategia === 'parcela' ? 'reduzir parcela' : 'reduzir prazo'))),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => setDrawer(true) }, h('span', { html: ICON_GEAR, style: 'vertical-align:-3px;margin-right:5px' }), 'Ajustar parâmetros'),
      h('button', { class: 'btn sm', type: 'button', onclick: salvarCenario }, 'Salvar cenário'));

    const presets = h('div', { class: 'preset-row', style: 'margin-bottom:0' },
      h('span', { class: 'muted small' }, 'Testar rápido:'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 0, aporteRecorrente: 0, aporteValor: 0 }) }, 'Sem extra'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 300, aporteRecorrente: 0 }) }, '+R$ 300/mês'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 600, aporteRecorrente: 0 }) }, '+R$ 600/mês'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: 1000, aporteRecorrente: 3200, aporteCadaMeses: 12 }) }, 'Planilha (+1k/mês + 3,2k/ano)'),
      sobra !== null && sobra > 0
        ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => applyPreset({ extra: Math.round(sobra), aporteRecorrente: 0 }) }, 'Sobra do Orçamento (' + brl(sobra) + ')')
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
      ], agruparPorAno(sel.rows), { empty: 'Abra Parâmetros (⚙) para configurar o financiamento.' })
      : table([
        { key: 'k', label: '#', align: 'right' },
        { key: 'mes', label: 'Mês', fmt: monthLabel },
        { key: 'parcela', label: 'Parcela', align: 'right', fmt: brl },
        { key: 'juros', label: 'Juros', align: 'right', fmt: brl },
        { key: 'amort', label: 'Amortização', align: 'right', fmt: brl },
        { key: 'extra', label: 'Extra', align: 'right', fmt: (v) => (v ? brl(v) : '—') },
        { key: 'saldo', label: 'Saldo', align: 'right', fmt: brl }
      ], tableMode === 'all' ? sel.rows : sel.rows.slice(0, 36), { empty: 'Abra Parâmetros (⚙) para configurar o financiamento.' });

    const arbBanner = taxaAA > 0 && cdiAA > 0
      ? (cdiAA > taxaAA
        ? h('div', { class: 'banner ok' },
          h('b', {}, 'Arbitragem favorável ao CDB/DI: '),
          'rendimento líquido (' + cdiAA.toLocaleString('pt-BR') + '% a.a.) supera o juro do contrato (' + taxaAA.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% a.a., sem TR). ',
          'Juntar o extra no CDB e amortizar 1–2× por ano (reduzindo prazo) rende a diferença enquanto encurta a dívida.')
        : h('div', { class: 'banner warn' },
          h('b', {}, 'Compensa amortizar todo mês: '),
          'o juro do contrato (' + taxaAA.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% a.a.) supera o rendimento líquido informado (' + cdiAA.toLocaleString('pt-BR') + '% a.a.).'))
      : null;

    mount(view,
      summaryStrip,
      presets,
      h('div', { class: 'grid g4' },
        kpi('Quitação com extras', sel.meses + ' meses (' + anosStr(sel.meses) + ')', sel.rows.length ? 'termina em ' + monthLabel(sel.rows[sel.rows.length - 1].mes) : '', 'accent'),
        kpi('Tempo economizado', mesesEcon + ' meses', mesesEcon > 0 ? anosStr(mesesEcon) + ' a menos que ' + base.meses + 'm' : 'sem redução de prazo', mesesEcon > 0 ? 'ok' : ''),
        kpi('Juros evitados', brl(economia), 'juros totais ' + brl(sel.juros) + (bateSAC ? ' · mais barato que SAC!' : ''), economia > 0 ? 'ok' : ''),
        kpi('Primeira parcela', brl(sel.primeira), (sim.ver === 'sac' ? 'SAC' : 'Price') + (sim.encargos ? ' (inclui ' + brl(sim.encargos) + ' de encargos)' : ''))),
      arbBanner,
      h('div', { class: 'grid g2' },
        section('Evolução do saldo devedor', null, boxSaldo),
        section('Composição do total pago', null, boxComp)),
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
  }
})();
