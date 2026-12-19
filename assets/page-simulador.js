/* Pessoal • Simulador Price (Price × SAC, custo total com construtora, projeção pós-prazo do contrato e drawer ⚙) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, table, section, chart, chartBox, sum, today, ym, monthLabel, addMonths, fmtDate, toast } = D;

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
    valorizacaoAA: 5, // Base real FipeZAP SP 2024–2026 (~4,8% a.a.)
    anosVenda: 10,    // Prazo mínimo de venda livre no contrato (10 anos pós-chaves / HIS-2)
    corretagemPct: 6,
    reformaSim: null, // null = usa soma atual de imovel_reforma
    estrategia: 'prazo',
    ver: 'price'
  };

  const ICON_GEAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

  let sim = Object.assign({}, DEF), st = {}, dbData = {}, sobra = null, view;
  let tableMode = 'anual'; // 'anual' | '36' | 'all'
  let drawerOpen = false;
  let contractLocked = true;
  let drawerEl = null, backdropEl = null;

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function monthsBetweenDates(isoA, isoB) {
    if (!isoA || !isoB) return 0;
    const [y1, m1] = ym(isoA).split('-').map(Number);
    const [y2, m2] = ym(isoB).split('-').map(Number);
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1));
  }

  const isConstrutora = (p) => /construtora/i.test(p.tipo || '');
  const isCaixaObra = (p) => /caixa.*obra/i.test(p.tipo || '');

  /** Custos reais e projetados vindos automaticamente da aba Imóvel */
  function custosObraAtual() {
    const P = dbData.imovel_parcelas || [];
    const R = dbData.imovel_reforma || [];
    const im = st.imovel || {};
    const inccPct = Number(im.inccEstimado ?? 0.5) || 0;

    const constPago = sum(P.filter((p) => p.pago && isConstrutora(p)), (p) => p.valor);
    const constPendBase = sum(P.filter((p) => !p.pago && isConstrutora(p)), (p) => p.valor);
    const constPendINCC = sum(P.filter((p) => !p.pago && isConstrutora(p)), (p) => {
      const base = Number(p.valor) || 0;
      return inccPct > 0 ? base * Math.pow(1 + inccPct / 100, monthsBetweenDates(today(), p.data)) : base;
    });
    const caixaObraPago = sum(P.filter((p) => p.pago && isCaixaObra(p)), (p) => p.valor);
    const caixaObraPend = sum(P.filter((p) => !p.pago && isCaixaObra(p)), (p) => p.valor);
    const reformaDb = sum(R, (r) => r.estimado) || Number(st.metaReforma) || 0;
    const reformaUsada = sim.reformaSim !== null && sim.reformaSim !== '' && sim.reformaSim !== undefined
      ? Math.max(0, Number(sim.reformaSim) || 0)
      : reformaDb;
    const valorCompra = Number(im.valorContrato) || 0;
    const valorMercadoAtual = Number(im.valorMercado) || valorCompra;
    const area = Number(im.area) || 0;
    const primeiraData = P.map((p) => p.data).filter(Boolean).sort()[0] || '';
    const dataAssinatura = im.assinatura || primeiraData || today();
    const dataChaves = im.entrega || (sim.inicio ? sim.inicio + '-01' : today());

    return {
      constPago,
      constPendBase,
      constPendINCC,
      constTotal: constPago + constPendINCC,
      caixaObraTotal: caixaObraPago + caixaObraPend,
      reformaDb,
      reformaUsada,
      inccPct,
      valorCompra,
      valorMercadoAtual,
      area,
      dataAssinatura,
      dataChaves,
      nPendConst: P.filter((p) => !p.pago && isConstrutora(p)).length
    };
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Simulador Price'),
          h('p', { class: 'muted' }, 'Custo total com construtora, comparativo contra SAC e projeção real de valorização pós-prazo do contrato.'))),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));

    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'imovel_parcelas', 'imovel_reforma'] })
    ]);
    st = s;
    dbData = many.data || {};
    sim = Object.assign({}, DEF, s.sim || {});
    contractLocked = Boolean(Number(sim.saldo) > 0 && Number(sim.taxaAA) > 0);

    if (dbData.fin_orcamento) {
      sobra = (Number(s.renda) || 0)
        - sum(dbData.fin_orcamento, (r) => r.valor)
        - sum(dbData.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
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
      const val = opts.value !== undefined ? opts.value : (sim[name] ?? '');
      input = h('input', {
        type,
        step: type === 'month' ? null : 'any',
        disabled,
        placeholder: opts.placeholder || '',
        value: val,
        onchange: (e) => {
          if (opts.allowEmpty && e.target.value === '') sim[name] = null;
          else sim[name] = type === 'month' ? e.target.value : Number(e.target.value);
          render();
        }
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
    const obra = custosObraAtual();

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
            drawerField('extra', 'Extra mensal (R$)', 'Valor adicional pago todo mês direto no saldo devedor, além da parcela normal.'),
            drawerField('extraInicio', 'Começa na parcela #', 'Número do mês do financiamento em que você começa o extra mensal (1 = desde o primeiro mês após as chaves).'),
            drawerField('aporteRecorrente', 'Aporte periódico (R$)', 'Valor extra recorrente (ex.: 13º salário anual ou FGTS a cada 2 anos), somado ao extra mensal no mês em que cair.'),
            drawerField('aporteCadaMeses', 'A cada (meses)', 'Intervalo do aporte periódico: 12 para anual (13º/bônus) ou 24 para usar o FGTS.'),
            drawerField('aporteValor', 'Aporte único (R$)', 'Um pagamento avulso único (ex.: sobra da reforma, bônus ou venda de um bem).'),
            drawerField('aporteMes', 'Parcela do aporte único', 'Número do mês em que esse pagamento único será feito.'),
            drawerField('cdiLiquidoAA', 'CDI líquido ref. (% a.a.)', 'Rendimento líquido estimado das suas aplicações (CDB/DI) para avaliar se vale amortizar todo mês ou acumular e amortizar 1–2×/ano.'),
            drawerField('estrategia', 'Ao amortizar', 'Reduzir prazo (recomendado): mantém a parcela e elimina o máximo de juros. Reduzir parcela: abaixa o boleto mensal mantendo o prazo.', {
              type: 'select',
              options: [['prazo', 'Reduzir prazo'], ['parcela', 'Reduzir parcela']]
            }),
            drawerField('ver', 'Sistema em foco', 'Escolhe qual sistema (Price ou SAC) aparece nos indicadores do topo e no cronograma. O gráfico sempre compara os dois.', {
              type: 'select',
              options: [['price', 'Price'], ['sac', 'SAC']],
              full: true
            }))),
        h('div', { class: 'drawer-group' },
          h('div', { class: 'drawer-group-head' },
            h('h3', {}, 'Valorização real e venda pós-contrato')),
          h('div', { class: 'drawer-grid' },
            drawerField('valorizacaoAA', 'Valorização base (% a.a.)', 'Taxa anual nominal aplicada desde a compra na planta. Referência real FipeZAP SP (2024–2026): ~4,8% a.a. (6,56% em 2024, 4,56% em 2025, 3,30% em 2026).'),
            drawerField('anosVenda', 'Prazo mínimo venda (anos)', 'Anos após a entrega das chaves para venda livre (ex.: 10 anos após o Habite-se no contrato HIS-2).'),
            drawerField('corretagemPct', 'Corretagem venda (%)', 'Percentual descontado do preço de venda para imobiliária/corretagem (padrão de mercado: 6%).'),
            drawerField('reformaSim', 'Reforma no custo (R$)', 'Valor de reforma considerado na conta. Deixe vazio para puxar automaticamente o total da aba Imóvel › Reforma (' + brl(obra.reformaDb) + ').', {
              allowEmpty: true,
              value: sim.reformaSim === null ? '' : sim.reformaSim,
              placeholder: String(Math.round(obra.reformaDb))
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

  /** Calcula exatamente quanto saiu do bolso e qual o saldo devedor na data da venda (mês M pós-chaves) */
  function situacaoNaVenda(sched, mesVenda) {
    if (!sched.rows.length) return { pagoAteVenda: 0, saldoNaVenda: Number(sim.saldo) || 0 };
    const corte = sched.rows.slice(0, mesVenda);
    const pagoAteVenda = sum(corte, (r) => r.parcela + r.extra);
    const saldoNaVenda = sched.meses <= mesVenda ? 0 : corte[corte.length - 1].saldo;
    return { pagoAteVenda, saldoNaVenda };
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

    // Custos integrados da aba Imóvel
    const obra = custosObraAtual();
    const totalImovelFin = obra.constTotal + obra.caixaObraTotal + sel.pago;
    const totalAllInFim = totalImovelFin + obra.reformaUsada;
    const diffVsSac = cases.sac.pago - sel.pago; // > 0 = mais barato que a SAC!
    const bateSAC = diffVsSac > 0;

    // Venda livre pós-prazo do contrato (10 anos pós-chaves = HIS-2 → valorização desde a assinatura!)
    const anosPosChaves = Math.max(1, Number(sim.anosVenda) || 10);
    const mesVenda = Math.round(anosPosChaves * 12);
    const dataVendaYm = addMonths(ym(obra.dataChaves), mesVenda);
    const mesesDesdeCompra = monthsBetweenDates(obra.dataAssinatura, dataVendaYm + '-01');
    const anosDesdeCompra = mesesDesdeCompra / 12;
    const corrPct = Math.max(0, Math.min(50, Number(sim.corretagemPct) || 6));
    const taxaBase = Number(sim.valorizacaoAA) || 5;

    const naVenda = situacaoNaVenda(sel, mesVenda);
    const bolsoAteVenda = obra.constTotal + obra.caixaObraTotal + naVenda.pagoAteVenda + obra.reformaUsada;

    const cenariosVenda = [
      { nome: 'Conservador (ritmo recente)', taxa: 3.5 },
      { nome: 'Base real FipeZAP SP', taxa: taxaBase },
      { nome: 'Otimista (eixo metrô / alta demanda)', taxa: 6.5 }
    ].map((c) => {
      const valEstimado = obra.valorCompra * Math.pow(1 + c.taxa / 100, anosDesdeCompra);
      const liquidoConta = valEstimado * (1 - corrPct / 100) - naVenda.saldoNaVenda;
      const lucro = liquidoConta - bolsoAteVenda;
      const roi = bolsoAteVenda > 0 ? lucro / bolsoAteVenda : 0;
      return Object.assign({}, c, { valEstimado, liquidoConta, lucro, roi, m2: obra.area > 0 ? valEstimado / obra.area : 0 });
    });
    const baseCenario = cenariosVenda[1];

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

    const vereditoCard = section(
      'Custo total e projeção de valorização (' + monthLabel(dataVendaYm) + ' · fim do prazo HIS-2)',
      [
        h('span', { class: 'tag ' + (bateSAC ? 'ok' : 'err') },
          bateSAC ? '✓ ' + brl(diffVsSac) + ' mais barato que a SAC' : '⚠ ' + brl(-diffVsSac) + ' acima da SAC'),
        obra.valorCompra > 0
          ? h('span', { class: 'tag ' + (baseCenario.lucro >= 0 ? 'ok' : 'warn') },
            baseCenario.lucro >= 0
              ? '✓ Lucro base (' + taxaBase + '% a.a.): +' + brl(baseCenario.lucro)
              : '⚠ Resultado base (' + taxaBase + '% a.a.): ' + brl(baseCenario.lucro))
          : null
      ],
      h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Total pago (Construtora + Financiamento)'),
          h('div', { class: 'v' }, brl(totalImovelFin)),
          h('div', { class: 'sub-cell' }, 'Construtora ' + brl(obra.constTotal) + ' + Caixa ' + brl(sel.pago + obra.caixaObraTotal))),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Total que sai do bolso até ' + monthLabel(dataVendaYm)),
          h('div', { class: 'v' }, brl(bolsoAteVenda)),
          h('div', { class: 'sub-cell' },
            'Inclui reforma (' + brl(obra.reformaUsada) + ')' +
            (naVenda.saldoNaVenda > 0 ? ' · saldo devedor lá: ' + brl(naVenda.saldoNaVenda) : ' · imóvel já quitado!'))),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Valor estimado em ' + monthLabel(dataVendaYm) + ' (Base SP)'),
          h('div', { class: 'v' }, obra.valorCompra > 0 ? brl(baseCenario.valEstimado) : '—'),
          h('div', { class: 'sub-cell' },
            obra.valorCompra > 0
              ? anosDesdeCompra.toFixed(1).replace('.', ',') + ' anos a ' + taxaBase + '% a.a. desde ' + fmtDate(obra.dataAssinatura) + (baseCenario.m2 ? ' · ' + brl(baseCenario.m2) + '/m²' : '')
              : 'Defina valor de contrato na aba Imóvel')),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Lucro líquido na venda (Base SP)'),
          h('div', { class: 'v', style: 'color:' + (baseCenario.lucro >= 0 ? 'var(--ok)' : 'var(--warn)') },
            obra.valorCompra > 0 ? (baseCenario.lucro >= 0 ? '+' : '') + brl(baseCenario.lucro) + ' (' + pct(baseCenario.roi, 1) + ')' : '—'),
          h('div', { class: 'sub-cell' },
            'Cai na conta: ' + brl(baseCenario.liquidoConta) + ' (já descontando ' + corrPct + '% corretagem' + (naVenda.saldoNaVenda > 0 ? ' e quitação' : '') + ')'))),
      obra.valorCompra > 0 ? table([
        { key: 'nome', label: 'Cenário de valorização (ref. FipeZAP SP)' },
        { key: 'taxa', label: 'Taxa a.a.', align: 'right', fmt: (v) => v.toFixed(1).replace('.', ',') + '%' },
        { key: 'valEstimado', label: 'Imóvel em ' + monthLabel(dataVendaYm), align: 'right', fmt: brl },
        { key: 'm2', label: 'R$/m²', align: 'right', render: (r) => (r.m2 ? brl(r.m2) : '—') },
        { key: 'liquidoConta', label: 'Líquido na mão', align: 'right', fmt: brl },
        { key: 'lucro', label: 'Lucro líquido real', align: 'right', render: (r) => h('span', { class: 'tag ' + (r.lucro >= 0 ? 'ok' : 'warn') }, (r.lucro >= 0 ? '+' : '') + brl(r.lucro) + ' (' + pct(r.roi, 1) + ')') }
      ], cenariosVenda) : null,
      h('div', { class: 'split-heading' }, h('h3', {}, 'Composição do custo total (atualiza com a aba Imóvel)')),
      table([
        { key: 'parte', label: 'Componente' },
        { key: 'nota', label: 'Origem', render: (r) => h('span', { class: 'muted small' }, r.nota) },
        { key: 'val', label: 'Valor', align: 'right', fmt: brl },
        { key: 'p', label: '% All-In', align: 'right', render: (r) => (totalAllInFim > 0 ? pct(r.val / totalAllInFim, 1) : '—') }
      ], [
        { parte: 'Construtora — já pago', nota: 'Parcelas marcadas como pagas na aba Imóvel', val: obra.constPago },
        { parte: 'Construtora — parcelas futuras', nota: obra.nPendConst + ' pendentes' + (obra.inccPct > 0 ? ' c/ ' + obra.inccPct + '% INCC/mês (base ' + brl(obra.constPendBase) + ')' : ''), val: obra.constPendINCC },
        { parte: 'Encargos de obra (Caixa)', nota: 'Boletos de obra registrados na aba Imóvel', val: obra.caixaObraTotal },
        { parte: 'Financiamento (' + (sim.ver === 'sac' ? 'SAC' : 'Price') + ' com extras)', nota: sel.meses + ' parcelas (' + brl(sel.principal) + ' principal + ' + brl(sel.juros) + ' juros + ' + brl(sel.encargos) + ' taxas)', val: sel.pago },
        { parte: 'Reforma', nota: sim.reformaSim !== null ? 'Valor ajustado em ⚙' : 'Soma atual de Imóvel › Reforma', val: obra.reformaUsada }
      ], {
        foot: h('tr', {},
          h('td', { colspan: 2 }, 'Custo total ao fim do financiamento (c/ reforma)'),
          h('td', { class: 'right' }, brl(totalAllInFim)),
          h('td', { class: 'right' }, '100%'))
      }),
      h('p', { class: 'muted small', style: 'margin:10px 0 0' },
        'Referência de mercado: Índice FipeZAP São Paulo variou +6,56% (2024), +4,56% (2025) e +3,30% (2026) — média ~4,8% a.a. O lucro acima é apenas patrimonial na venda em ' + monthLabel(dataVendaYm) + ', sem somar o aluguel economizado morando no imóvel.'));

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
      h('div', { class: 'grid g3' },
        kpi('Quitação com extras', sel.meses + ' meses (' + anosStr(sel.meses) + ')', sel.rows.length ? 'termina em ' + monthLabel(sel.rows[sel.rows.length - 1].mes) : '', 'accent'),
        kpi('Tempo economizado', mesesEcon + ' meses', mesesEcon > 0 ? anosStr(mesesEcon) + ' a menos que ' + base.meses + 'm' : 'sem redução de prazo', mesesEcon > 0 ? 'ok' : ''),
        kpi('Juros evitados', brl(economia), 'juros totais ' + brl(sel.juros) + ' · 1ª parcela ' + brl(sel.primeira), economia > 0 ? 'ok' : '')),
      h('div', { class: 'grid g3' },
        kpi('Total pago (só financiamento)', brl(sel.pago),
          (bateSAC ? '−' + brl(diffVsSac) + ' vs SAC' : '+' + brl(-diffVsSac) + ' acima da SAC') + ' · principal ' + brl(sel.principal) + ' + juros ' + brl(sel.juros),
          bateSAC ? 'ok' : 'warn'),
        kpi('Total pago (Construtora + Caixa + Financ.)', brl(totalImovelFin),
          'Construtora ' + brl(obra.constTotal) + ' (' + brl(obra.constPago) + ' pago + ' + brl(obra.constPendINCC) + ' prev.) · Obra Caixa ' + brl(obra.caixaObraTotal),
          'accent'),
        kpi('Total geral c/ reforma', brl(totalAllInFim),
          'inclui reforma (' + brl(obra.reformaUsada) + ') · ' + (sim.ver === 'sac' ? 'SAC' : 'Price') + (sim.encargos ? ' c/ ' + brl(sim.encargos) + '/mês de encargos' : ''))),
      vereditoCard,
      arbBanner,
      h('div', { class: 'grid g2' },
        section('Evolução do saldo devedor', null, boxSaldo),
        section('Composição do total pago (financiamento)', null, boxComp)),
      section('Comparativo Price × SAC (com construtora e reforma)', null,
        table([
          { key: 'nome', label: 'Cenário' },
          { key: 'primeira', label: '1ª parcela', align: 'right', fmt: brl },
          { key: 'meses', label: 'Prazo', align: 'right', render: (r) => r.meses + 'm (' + anosStr(r.meses) + ')' },
          { key: 'juros', label: 'Juros totais', align: 'right', fmt: brl },
          { key: 'econ', label: 'Vs SAC sem extra', align: 'right', render: (r) => {
            const d = cases.sac.pago - r.pago;
            if (Math.abs(d) < 1) return h('span', { class: 'tag' }, 'referência');
            return d > 0 ? h('span', { class: 'tag ok' }, '−' + brl(d)) : h('span', { class: 'tag err' }, '+' + brl(-d));
          } },
          { key: 'pago', label: 'Total Financiamento', align: 'right', fmt: brl },
          { key: 'lucroVenda', label: 'Lucro em ' + monthLabel(dataVendaYm) + ' (Base)', align: 'right', render: (r) => {
            if (!obra.valorCompra) return '—';
            const nv = situacaoNaVenda(r, mesVenda);
            const b = obra.constTotal + obra.caixaObraTotal + nv.pagoAteVenda + obra.reformaUsada;
            const l = baseCenario.valEstimado * (1 - corrPct / 100) - nv.saldoNaVenda - b;
            return h('span', { class: 'tag ' + (l >= 0 ? 'ok' : 'warn') }, (l >= 0 ? '+' : '') + brl(l));
          } }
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
