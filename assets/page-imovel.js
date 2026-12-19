/* Pessoal • Imóvel (quanto já pagou, quanto falta, progressão, parcelas e reforma) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, ym, today, monthLabel, fmtDate, toast, busy } = D;
  const S = { parc: D.store('imovel_parcelas'), ref: D.store('imovel_reforma') };

  let st = {}, data = {}, view, current = 'resumo';
  let chartScope = 'pend'; // 'pend' | 'all'
  let filtroStatus = 'all';
  let filtroTipo = 'all';
  let filtroBusca = '';
  let filtroFaseRef = 'all';

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function monthsUntil(isoDate) {
    if (!isoDate) return null;
    const [y1, m1] = ym(today()).split('-').map(Number);
    const [y2, m2] = ym(isoDate).split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  }

  const isConstrutora = (p) => /construtora/i.test(p.tipo || '');
  const isIntermediaria = (p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || ''));
  const isCaixaObra = (p) => /caixa.*obra/i.test(p.tipo || '');

  function valorProjetadoINCC(p, taxaMensalPct) {
    const base = Number(p.valor) || 0;
    if (!taxaMensalPct || p.pago || !isConstrutora(p)) return base;
    const m = Math.max(0, monthsUntil(p.data) || 0);
    return base * Math.pow(1 + taxaMensalPct / 100, m);
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Imóvel'),
          h('p', { class: 'muted' }, 'Quanto já foi pago, quanto falta pagar, progressão da obra e planejamento da reforma.'))),
      D.tabs([['resumo', 'Resumo'], ['parcelas', 'Parcelas'], ['reforma', 'Reforma']], (k) => { current = k; render(); }),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['imovel_parcelas', 'imovel_reforma'] })
    ]);
    st = s; data = many.data;
    render();
  });

  function render() {
    if (!data.imovel_parcelas) return;
    const fn = { resumo: renderResumo, parcelas: renderParcelas, reforma: renderReforma }[current] || renderResumo;
    fn();
  }
  document.addEventListener('themechange', () => render());

  const im = () => st.imovel || {};

  /* ---------------- 1. RESUMO ---------------- */
  function renderResumo() {
    const P = (data.imovel_parcelas || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const R = data.imovel_reforma || [];
    const info = im();
    const inccPct = Number(info.inccEstimado ?? 0.5) || 0;

    const constPagas = P.filter((p) => p.pago && isConstrutora(p));
    const constPend = P.filter((p) => !p.pago && isConstrutora(p));
    const caixaPagas = P.filter((p) => p.pago && isCaixaObra(p));
    const caixaPend = P.filter((p) => !p.pago && isCaixaObra(p));
    const outrasPagas = P.filter((p) => p.pago && !isConstrutora(p) && !isCaixaObra(p));

    const pagoConst = sum(constPagas, (p) => p.valor);
    const aPagarConst = sum(constPend, (p) => p.valor);
    const aPagarConstINCC = sum(constPend, (p) => valorProjetadoINCC(p, inccPct));
    const totalConst = pagoConst + aPagarConst;
    const ultimaConst = constPend[constPend.length - 1];

    const pagoCaixa = sum(caixaPagas, (p) => p.valor);
    const refTotal = sum(R, (r) => r.estimado);
    const refFase1 = sum(R.filter((r) => (r.fase || 'Para mudar') === 'Para mudar'), (r) => r.estimado);
    const refPago = sum(R, (r) => r.pago);

    const totalJaPago = pagoConst + pagoCaixa + sum(outrasPagas, (p) => p.valor) + refPago;

    const contrato = Number(info.valorContrato) || 0;
    const financiado = Number(info.financiadoCaixa) || Number((st.sim || {}).saldo) || 0;
    const liberado = Number(info.liberadoCaixa) || 0;
    const aLiberar = Math.max(0, financiado - liberado);
    const valorMercado = Number(info.valorMercado) || contrato;

    const faltaTotalContrato = aPagarConst + financiado;
    const patrimonioLiquido = Math.max(0, valorMercado - faltaTotalContrato);
    const custoTotalSemJurosFin = totalConst + financiado + pagoCaixa + refTotal;
    const resultadoMercado = valorMercado - (totalConst + financiado);

    const mesesChaves = monthsUntil(info.entrega);
    const area = Number(info.area) || 0;
    const saldoRefContas = sum((st.contas || []).filter((c) => c.objetivo === 'Reforma'), (c) => c.saldo);
    const metaRef = Number(st.metaReforma) || 0;

    const metaRow = (titulo, atual, alvo, nota, tone) => {
      const ratio = alvo > 0 ? atual / alvo : 0;
      const t = tone || (ratio >= 1 ? 'ok' : ratio >= 0.5 ? 'warn' : 'info');
      return h('div', { class: 'meta-item' },
        h('div', { class: 'meta-top' },
          h('span', { class: 'meta-title' }, titulo, alvo > 0 ? h('span', { class: 'tag ' + t }, pct(Math.min(1, ratio), 1)) : null),
          h('span', { class: 'meta-vals' }, h('b', {}, brl(atual)), alvo > 0 ? ' de ' + brl(alvo) : '')),
        progress(ratio, t === 'info' ? '' : t),
        nota ? h('p', { class: 'meta-foot' }, nota) : null);
    };

    const boxProg = chartBox(260);
    const boxFluxo = chartBox(260);

    const scopeSwitch = h('div', { class: 'seg-switch' },
      [['pend', 'Falta pagar'], ['all', 'Histórico completo']].map(([k, lab]) =>
        h('button', { type: 'button', class: chartScope === k ? 'active' : '', onclick: () => { chartScope = k; render(); } }, lab)));

    const kvItems = [
      ['Valor do contrato', contrato ? brl(contrato) : '—'],
      ['Valor estimado de mercado', valorMercado ? brl(valorMercado) + (valorMercado !== contrato ? ' (' + (valorMercado > contrato ? '+' : '') + brl(valorMercado - contrato) + ')' : '') : '—'],
      ['Área privativa', area ? area.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' m²' + (valorMercado ? ' · ' + brl(valorMercado / area) + '/m²' : '') : '—'],
      ['Assinatura → Chaves', (info.assinatura ? fmtDate(info.assinatura) : '—') + ' → ' + (info.entrega ? fmtDate(info.entrega) : '—')],
      ['Falta na construtora', brl(aPagarConst) + (inccPct > 0 && aPagarConst > 0 ? ' (~' + brl(aPagarConstINCC) + ' c/ INCC)' : '')],
      ['Dívida Caixa (pós-chaves)', financiado ? brl(financiado) : '—']
    ];

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Já pago até hoje', brl(totalJaPago), 'construtora ' + brl(pagoConst) + (pagoCaixa ? ' · obra Caixa ' + brl(pagoCaixa) : ''), 'ok'),
        kpi('Falta pagar (construtora)', brl(aPagarConst),
          constPend.length
            ? constPend.length + ' parcelas' + (ultimaConst ? ' até ' + monthLabel(ym(ultimaConst.data)) : '') + (inccPct > 0 ? ' · ~' + brl(aPagarConstINCC) + ' c/ INCC' : '')
            : 'construtora quitada',
          constPend.length ? 'warn' : 'ok'),
        kpi('Saldo a financiar (Caixa)', brl(financiado),
          liberado > 0 && financiado > 0
            ? pct(liberado / financiado, 1) + ' liberado na obra (' + brl(liberado) + ')'
            : (mesesChaves > 0 ? 'inicia após as chaves (' + mesesChaves + 'm)' : 'informe repasse em Editar'),
          'accent'),
        kpi('Patrimônio já seu no imóvel', brl(patrimonioLiquido),
          valorMercado > contrato
            ? 'valorização ' + brl(valorMercado - contrato) + ' · resultado vs contrato ' + (resultadoMercado >= 0 ? '+' : '') + brl(resultadoMercado)
            : 'valor de mercado (' + brl(valorMercado) + ') menos saldo devedor',
          resultadoMercado >= 0 ? 'ok' : '')),
      section('Progressão do pagamento e da obra', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Editar dados'),
        h('button', { class: 'btn sm', type: 'button', onclick: importarExtratoPDF }, 'Importar Extrato PDF')],
        h('div', { class: 'meta-list' },
          metaRow('Construtora (entrada + mensais + intermediárias)', pagoConst, totalConst,
            constPend.length
              ? 'Já pagou ' + pct(totalConst ? pagoConst / totalConst : 0, 1) + '. Faltam ' + brl(aPagarConst) + (inccPct > 0 ? ' (~' + brl(aPagarConstINCC) + ' projetado com ' + inccPct.toLocaleString('pt-BR') + '% INCC/mês)' : '') + '.'
              : 'Todas as parcelas da construtora estão pagas.', 'ok'),
          metaRow('Evolução de obra · Liberação da Caixa', liberado, financiado,
            financiado > 0
              ? (liberado > 0
                ? 'Já liberado: ' + brl(liberado) + ' · A liberar até as chaves: ' + brl(aLiberar) + '. Juros de obra pagos até agora: ' + brl(pagoCaixa) + '.'
                : 'Informe "Já liberado pela Caixa" em Editar dados do imóvel (do extrato da Casaviva) para acompanhar o avanço da construção.')
              : 'Configure o valor financiado em Editar dados do imóvel.', liberado > 0 ? 'info' : 'warn'),
          metaRow('Fundo de reforma', saldoRefContas + refPago, metaRef || refTotal,
            'Fase 1 (para mudar): ' + brl(refFase1) + ' · Escopo completo: ' + brl(refTotal) + (custoTotalSemJurosFin ? ' · Custo total projetado (imóvel + reforma): ' + brl(custoTotalSemJurosFin) + '.' : '.'), 'warn'))),
      h('div', { class: 'grid g2' },
        section('Progressão acumulada (pago × planejado)', null, boxProg),
        section('Desembolso mensal (obra)', [scopeSwitch], boxFluxo)),
      section('Ficha do contrato e valorização', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Editar dados')],
        h('div', { class: 'kv-grid' }, kvItems.map(([k, v]) => h('div', { class: 'kv-box' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
        (!info.assinatura || !info.liberadoCaixa)
          ? h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Dica: clique em Importar Extrato PDF acima para preencher automaticamente a data de assinatura, área privativa e valor já liberado pela Caixa.')
          : null,
        info.obs ? h('div', { class: 'banner', style: 'margin-top:12px' }, info.obs) : null));

    // Gráfico 1: Progressão acumulada de pagamentos (realizado vs projetado)
    const allKeys = Array.from(new Set(P.map((p) => ym(p.data)))).sort();
    const curYm = ym(today());
    let accPago = 0, accPrev = 0;
    const serPago = [], serPrev = [];
    allKeys.forEach((k) => {
      const doMesPago = sum(P.filter((p) => p.pago && ym(p.data) === k), (p) => p.valor);
      const doMesTodos = sum(P.filter((p) => ym(p.data) === k), (p) => valorProjetadoINCC(p, inccPct));
      accPago += doMesPago;
      accPrev += doMesTodos;
      serPago.push(k <= curYm ? Math.round(accPago) : null);
      serPrev.push(Math.round(accPrev));
    });
    if (allKeys.length) {
      chart(boxProg.querySelector('canvas'), {
        type: 'line',
        money: true,
        data: {
          labels: allKeys.map(monthLabel),
          datasets: [
            { label: 'Já pago (acumulado)', data: serPago, fill: true },
            { label: 'Previsto total (c/ INCC)', data: serPrev, borderDash: [4, 4], pointRadius: 0 }
          ]
        },
        options: { scales: { x: { ticks: { maxTicksLimit: 9 } } } }
      });
    }

    // Gráfico 2: Desembolso mensal (barras empilhadas)
    const baseList = chartScope === 'pend' ? P.filter((p) => !p.pago) : P;
    const keys = Array.from(new Set(baseList.map((p) => ym(p.data)))).sort();
    const ds = [];
    if (chartScope === 'all') {
      ds.push({ label: 'Construtora (pago)', data: keys.map((k) => sum(baseList.filter((p) => p.pago && isConstrutora(p) && ym(p.data) === k), (p) => p.valor)) });
      ds.push({ label: 'Caixa obra (pago)', data: keys.map((k) => sum(baseList.filter((p) => p.pago && isCaixaObra(p) && ym(p.data) === k), (p) => p.valor)) });
    }
    ds.push({ label: 'Construtora (pendente)', data: keys.map((k) => sum(baseList.filter((p) => !p.pago && isConstrutora(p) && !isIntermediaria(p) && ym(p.data) === k), (p) => p.valor)) });
    ds.push({ label: 'Intermediária', data: keys.map((k) => sum(baseList.filter((p) => !p.pago && isIntermediaria(p) && ym(p.data) === k), (p) => p.valor)) });
    ds.push({ label: 'Caixa obra', data: keys.map((k) => sum(baseList.filter((p) => !p.pago && isCaixaObra(p) && ym(p.data) === k), (p) => p.valor)) });
    const nonEmptyDs = ds.filter((d) => d.data.some((v) => v > 0));
    if (keys.length && nonEmptyDs.length) {
      chart(boxFluxo.querySelector('canvas'), {
        type: 'bar',
        stacked: true,
        money: true,
        data: { labels: keys.map(monthLabel), datasets: nonEmptyDs },
        options: { scales: { x: { ticks: { maxTicksLimit: 10 } } } }
      });
    }
  }

  async function editParams() {
    const info = im();
    await form({
      title: 'Dados do imóvel e evolução de obra', fields: [
        { name: 'valorContrato', label: 'Valor de contrato (R$)', type: 'number', value: info.valorContrato },
        { name: 'valorMercado', label: 'Valor estimado de mercado (R$)', type: 'number', value: info.valorMercado ?? info.valorContrato, hint: 'Usado para acompanhar valorização e patrimônio líquido.' },
        { name: 'area', label: 'Área privativa (m²)', type: 'number', value: info.area },
        { name: 'assinatura', label: 'Data de assinatura', type: 'date', value: info.assinatura },
        { name: 'entrega', label: 'Previsão de entrega das chaves', type: 'date', value: info.entrega },
        { name: 'financiadoCaixa', label: 'Valor financiado Caixa (R$)', type: 'number', value: info.financiadoCaixa ?? (st.sim && st.sim.saldo) },
        { name: 'liberadoCaixa', label: 'Já liberado pela Caixa (extrato)', type: 'number', value: info.liberadoCaixa, hint: 'Veja "Total Pago Financiamento" no extrato da construtora.' },
        { name: 'inccEstimado', label: 'INCC mensal estimado (% a.m.)', type: 'number', value: info.inccEstimado ?? 0.5, hint: 'Projeta correção das parcelas pendentes da construtora.' },
        { name: 'obs', label: 'Anotações e regras do contrato', type: 'textarea', value: info.obs, full: true }],
      onSubmit: async (v) => {
        st = await D.settings.set('personal', { imovel: Object.assign({}, info, v) });
        toast('Dados do imóvel salvos.');
        render();
      }
    });
  }

  /* ---------------- 2. PARCELAS ---------------- */
  function renderParcelas() {
    const P = (data.imovel_parcelas || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const inccPct = Number(im().inccEstimado ?? 0.5) || 0;
    const pagoConst = sum(P.filter((p) => p.pago && isConstrutora(p)), (p) => p.valor);
    const pendConst = P.filter((p) => !p.pago && isConstrutora(p));
    const aPagarConst = sum(pendConst, (p) => p.valor);
    const aPagarConstINCC = sum(pendConst, (p) => valorProjetadoINCC(p, inccPct));
    const pagoCaixa = sum(P.filter((p) => p.pago && isCaixaObra(p)), (p) => p.valor);
    const prox = P.find((p) => !p.pago);

    const tbodyWrap = h('div');
    const countLabel = h('span', { class: 'muted small' });

    function drawTable() {
      const q = normStr(filtroBusca);
      const list = P.filter((p) => {
        if (filtroStatus === 'pend' && p.pago) return false;
        if (filtroStatus === 'pago' && !p.pago) return false;
        if (filtroTipo === 'construtora' && !isConstrutora(p)) return false;
        if (filtroTipo === 'interm' && !isIntermediaria(p)) return false;
        if (filtroTipo === 'caixa' && !isCaixaObra(p)) return false;
        if (q && !normStr((p.descricao || '') + ' ' + (p.tipo || '') + ' ' + fmtDate(p.data)).includes(q)) return false;
        return true;
      });
      countLabel.textContent = list.length + ' de ' + P.length + ' parcelas · Soma ' + brl(sum(list, (x) => x.valor));
      mount(tbodyWrap, table([
        { key: 'data', label: 'Vencimento', fmt: fmtDate },
        { key: 'tipo', label: 'Tipo', render: (p) => {
          const cls = isIntermediaria(p) ? 'warn' : isCaixaObra(p) ? 'info' : '';
          return h('span', { class: 'tag ' + cls }, p.tipo || 'Outro');
        } },
        { key: 'descricao', label: 'Descrição' },
        { key: 'valor', label: 'Valor atual', align: 'right', fmt: brl },
        { key: 'proj', label: 'Est. c/ INCC', align: 'right', render: (p) => (!p.pago && isConstrutora(p) && inccPct > 0 ? h('span', { class: 'muted' }, brl(valorProjetadoINCC(p, inccPct))) : '—') },
        { key: 'pago', label: 'Situação', align: 'right', render: (p) => h('button', {
          class: 'btn sm ' + (p.pago ? 'ghost' : ''),
          type: 'button',
          onclick: (e) => busy(e.target, async () => {
            upsert('imovel_parcelas', await S.parc.save(Object.assign({}, p, { pago: !p.pago })));
            render();
          })
        }, p.pago ? '✓ Pago' : 'Marcar pago') }
      ], list, {
        onEdit: editParc,
        empty: 'Nenhuma parcela encontrada para este filtro.',
        rowClass: (p) => (p.pago ? 'dim' : (p.data < today() ? 'alert' : ''))
      }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', { type: 'search', placeholder: 'Buscar parcela ou mês…', value: filtroBusca, oninput: (e) => { filtroBusca = e.target.value; drawTable(); } }),
      h('select', { onchange: (e) => { filtroStatus = e.target.value; drawTable(); } },
        [['all', 'Todas as situações'], ['pend', 'Somente pendentes'], ['pago', 'Somente pagas']].map(([v, l]) => h('option', { value: v, selected: v === filtroStatus }, l))),
      h('select', { onchange: (e) => { filtroTipo = e.target.value; drawTable(); } },
        [['all', 'Todos os tipos'], ['construtora', 'Construtora (todas)'], ['interm', 'Intermediárias'], ['caixa', 'Caixa (obra)']].map(([v, l]) => h('option', { value: v, selected: v === filtroTipo }, l))),
      h('span', { class: 'spacer' }),
      countLabel);

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Construtora paga', brl(pagoConst), P.filter((p) => p.pago && isConstrutora(p)).length + ' parcelas pagas', 'ok'),
        kpi('Construtora a pagar', brl(aPagarConst), inccPct > 0 ? '~' + brl(aPagarConstINCC) + ' com ' + inccPct + '% INCC/mês' : pendConst.length + ' pendentes', pendConst.length ? 'warn' : 'ok'),
        kpi('Caixa (obra) pago', brl(pagoCaixa), P.filter((p) => p.pago && isCaixaObra(p)).length + ' boletos pagos'),
        kpi('Próximo vencimento', prox ? fmtDate(prox.data) : '—', prox ? brl(prox.valor) + ' · ' + (prox.tipo || '') : 'tudo pago', prox && prox.data < today() ? 'err' : '')),
      section('Cronograma de parcelas', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: reajustarINCC }, 'Reajustar pendentes (INCC)'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: gerarSerie }, 'Gerar série'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editParc() }, '+ Nova parcela'),
        h('button', { class: 'btn sm', type: 'button', onclick: importarExtratoPDF }, 'Importar Extrato PDF')],
        filterBar,
        tbodyWrap));

    drawTable();
  }

  async function reajustarINCC() {
    const pendentes = (data.imovel_parcelas || []).filter((p) => !p.pago && isConstrutora(p));
    if (!pendentes.length) return toast('Não há parcelas pendentes da construtora.');
    await form({
      title: 'Aplicar correção mensal (INCC) nas pendentes',
      submitLabel: 'Aplicar em ' + pendentes.length + ' parcelas',
      fields: [
        { name: 'pct', label: 'Variação do mês (%)', type: 'number', step: 'any', value: im().inccEstimado ?? 0.5, required: true, hint: 'Multiplica o valor das ' + pendentes.length + ' parcelas pendentes da construtora por (1 + %/100).' }
      ],
      onSubmit: async (v) => {
        const fator = 1 + (Number(v.pct) || 0) / 100;
        if (fator <= 0) throw new Error('Percentual inválido.');
        const updated = pendentes.map((p) => Object.assign({}, p, { valor: Math.round((Number(p.valor) || 0) * fator * 100) / 100 }));
        (await S.parc.saveMany(updated)).forEach((r) => upsert('imovel_parcelas', r));
        toast(updated.length + ' parcelas reajustadas em ' + v.pct + '%.');
        render();
      }
    });
  }

  async function editParc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar parcela' : 'Nova parcela', fields: [
        { name: 'data', label: 'Vencimento', type: 'date', value: row.data || today(), required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Construtora', 'Construtora (intermediária)', 'Caixa (obra)', 'Caixa (financiamento)', 'Taxas e seguros', 'Mudança e condomínio', 'Outro'], value: row.tipo || 'Construtora' },
        { name: 'descricao', label: 'Descrição', value: row.descricao },
        { name: 'valor', label: 'Valor (R$)', type: 'number', value: row.valor, required: true },
        { name: 'pago', label: 'Pago', type: 'checkbox', value: row.pago }],
      onSubmit: async (v) => { upsert('imovel_parcelas', await S.parc.save(Object.assign({}, row, v))); toast('Parcela salva.'); render(); },
      onDelete: row.id ? async () => { await S.parc.remove(row.id); drop('imovel_parcelas', row.id); toast('Parcela excluída.'); render(); } : null
    });
  }

  async function gerarSerie() {
    await form({
      title: 'Gerar série de parcelas', submitLabel: 'Gerar', fields: [
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Construtora', 'Caixa (obra)', 'Taxas e seguros', 'Outro'] },
        { name: 'inicio', label: 'Primeiro vencimento', type: 'date', value: today(), required: true },
        { name: 'meses', label: 'Quantidade de meses', type: 'number', value: 12, required: true },
        { name: 'valor', label: 'Valor da primeira (R$)', type: 'number', required: true },
        { name: 'reajuste', label: 'Reajuste mensal estimado (%)', type: 'number', value: 0, hint: 'Ex.: INCC médio.' },
        { name: 'descricao', label: 'Descrição', value: '' }],
      onSubmit: async (v) => {
        const rows = [];
        const [y, m, d] = v.inicio.split('-').map(Number);
        for (let i = 0; i < Math.min(240, v.meses); i++) {
          const dt = new Date(y, m - 1 + i, Math.min(d, 28));
          rows.push({
            data: dt.toISOString().slice(0, 10),
            tipo: v.tipo,
            descricao: (v.descricao ? v.descricao + ' ' : '') + (i + 1) + '/' + v.meses,
            valor: Math.round(v.valor * Math.pow(1 + (Number(v.reajuste) || 0) / 100, i) * 100) / 100,
            pago: false
          });
        }
        (await S.parc.saveMany(rows)).forEach((r) => upsert('imovel_parcelas', r));
        toast(rows.length + ' parcelas geradas.');
        render();
      }
    });
  }

  /* ---------------- 3. REFORMA ---------------- */
  function renderReforma() {
    const R = (data.imovel_reforma || []).slice();
    const est = sum(R, (r) => r.estimado);
    const pago = sum(R, (r) => r.pago);
    const meta = Number(st.metaReforma) || 0;
    const f1 = sum(R.filter((r) => (r.fase || 'Para mudar') === 'Para mudar'), (r) => r.estimado);
    const f2 = sum(R.filter((r) => r.fase === 'Depois'), (r) => r.estimado);
    const filtered = filtroFaseRef === 'all' ? R : R.filter((r) => (r.fase || 'Para mudar') === filtroFaseRef);

    const faseSwitch = h('div', { class: 'seg-switch' },
      [['all', 'Todas (' + R.length + ')'], ['Para mudar', 'Fase 1 · Para mudar'], ['Depois', 'Fase 2 · Depois']].map(([k, lab]) =>
        h('button', { type: 'button', class: filtroFaseRef === k ? 'active' : '', onclick: () => { filtroFaseRef = k; render(); } }, lab)));

    const totalBase = Math.max(est, 1);

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Total estimado', brl(est), R.length + ' etapas no escopo completo', 'accent'),
        kpi('Fase 1 (para mudar)', brl(f1), est ? pct(f1 / est) + ' do total' : '', 'ok'),
        kpi('Fase 2 (depois)', brl(f2), est ? pct(f2 / est) + ' do total (ex.: marcenaria)' : ''),
        kpi('Meta do fundo', meta ? brl(meta) : '—', meta ? (est > meta ? 'escopo total passa em ' + brl(est - meta) : 'folga de ' + brl(meta - est) + ' sobre total') : 'defina em Finanças', meta && est > meta ? 'warn' : 'ok')),
      section('Composição do orçamento de reforma', null,
        h('div', { class: 'seg-bar' },
          f1 > 0 ? h('span', { style: 'width:' + (f1 / totalBase * 100).toFixed(2) + '%;background:var(--c1)' }) : null,
          f2 > 0 ? h('span', { style: 'width:' + (f2 / totalBase * 100).toFixed(2) + '%;background:var(--c2)' }) : null),
        h('div', { class: 'seg-legend' },
          h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:var(--c1)' }), 'Fase 1 (Para mudar): ', h('b', {}, brl(f1))),
          h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:var(--c2)' }), 'Fase 2 (Depois): ', h('b', {}, brl(f2))),
          h('span', { class: 'seg-legend-item' }, 'Já executado: ', h('b', {}, brl(pago) + (est ? ' (' + pct(pago / est) + ')' : ''))))),
      section('Etapas da reforma', [faseSwitch, h('button', { class: 'btn sm', type: 'button', onclick: () => editRef() }, '+ Nova etapa')],
        table([
          { key: 'etapa', label: 'Etapa', render: (r) => h('div', {}, r.etapa, r.obs ? h('span', { class: 'sub-cell' }, r.obs) : null) },
          { key: 'fase', label: 'Fase', render: (r) => h('span', { class: 'tag ' + ((r.fase || 'Para mudar') === 'Para mudar' ? 'info' : '') }, r.fase || 'Para mudar') },
          { key: 'status', label: 'Status', render: (r) => h('span', { class: 'tag ' + (r.status === 'Concluída' ? 'ok' : r.status === 'Em andamento' ? 'warn' : '') }, r.status || 'Planejada') },
          { key: 'estimado', label: 'Estimado', align: 'right', fmt: brl },
          { key: 'pago', label: 'Gasto', align: 'right', fmt: brl }
        ], filtered, {
          onEdit: editRef,
          empty: 'Nenhuma etapa nesta fase.',
          foot: filtered.length ? h('tr', {},
            h('td', { colspan: 3 }, 'Total exibido'),
            h('td', { class: 'right' }, brl(sum(filtered, (r) => r.estimado))),
            h('td', { class: 'right' }, brl(sum(filtered, (r) => r.pago))),
            h('td', {})) : null
        })));
  }

  async function editRef(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar etapa' : 'Nova etapa', fields: [
        { name: 'etapa', label: 'Etapa', value: row.etapa, required: true },
        { name: 'fase', label: 'Fase', type: 'select', options: ['Para mudar', 'Depois'], value: row.fase || 'Para mudar' },
        { name: 'status', label: 'Status', type: 'select', options: ['Planejada', 'Em andamento', 'Concluída'], value: row.status || 'Planejada' },
        { name: 'estimado', label: 'Estimado (R$)', type: 'number', value: row.estimado },
        { name: 'pago', label: 'Gasto até agora (R$)', type: 'number', value: row.pago },
        { name: 'obs', label: 'Observações', type: 'textarea', value: row.obs, full: true }],
      onSubmit: async (v) => { upsert('imovel_reforma', await S.ref.save(Object.assign({}, row, v))); toast('Etapa salva.'); render(); },
      onDelete: row.id ? async () => { await S.ref.remove(row.id); drop('imovel_reforma', row.id); toast('Etapa excluída.'); render(); } : null
    });
  }

  /* ---------------- IMPORTADOR DE EXTRATO PDF (CASAVIVA / EXTO) ---------------- */
  function brDateToISO(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim());
    return m ? (m[3] + '-' + m[2] + '-' + m[1]) : '';
  }

  async function extractPdfLines(file) {
    if (!window.pdfjsLib) throw new Error('Leitor de PDF não carregou. Recarregue a página.');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/personal/assets/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const allLines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const rows = [];
      tc.items.forEach((it) => {
        const text = String(it.str || '').trim();
        if (!text) return;
        const x = it.transform[4], y = it.transform[5];
        let row = rows.find((r) => Math.abs(r.y - y) <= 3);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, text });
      });
      rows.sort((a, b) => b.y - a.y);
      rows.forEach((r) => {
        r.items.sort((a, b) => a.x - b.x);
        allLines.push(r.items.map((i) => i.text).join(' '));
      });
    }
    return allLines;
  }

  function parseExtratoCasaviva(lines) {
    const fullText = lines.join('\n');
    const grabNum = (re) => {
      const m = re.exec(fullText);
      return m ? D.toNum(m[1]) : null;
    };
    const grabDate = (re) => {
      const m = re.exec(fullText);
      return m ? brDateToISO(m[1]) : '';
    };

    const meta = {
      valorContrato: grabNum(/Valor\s+(?:Original\s+)?do\s+Contrato:\s*([\d.]+,\d{2})/i),
      area: grabNum(/[ÁA]rea:\s*([\d.]+,\d{2})/i),
      assinatura: grabDate(/Data\s+Assinatura:\s*(\d{2}\/\d{2}\/\d{4})/i),
      dataBase: grabDate(/Data\s+Base:\s*(\d{2}\/\d{2}\/\d{4})/i),
      totalPago: grabNum(/Total\s+Pago:\s*([\d.]+,\d{2})/i),
      totalAPagar: grabNum(/Total\s+a\s+Pagar:\s*([\d.]+,\d{2})/i),
      liberadoCaixa: grabNum(/Total\s+Pago\s+Financiamento:\s*([\d.]+,\d{2})/i),
      aLiberarCaixa: grabNum(/Total\s+a\s+Pagar\s+Financiamento:\s*([\d.]+,\d{2})/i)
    };
    if (meta.liberadoCaixa !== null && meta.aLiberarCaixa !== null) {
      meta.financiadoCaixa = Math.round((meta.liberadoCaixa + meta.aLiberarCaixa) * 100) / 100;
    }

    const parcelas = [];
    const rowRe = /(\d{3}\/\d{3})-([SMIC])\s+(\d{4,})\s+(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}\/\d{2}\/\d{4}))?\s+(.+)$/;
    lines.forEach((line) => {
      const m = rowRe.exec(line);
      if (!m) return;
      const [, seq, cod, parcId, vencBr, pagBr, tail] = m;
      if (cod === 'C') return; // repasses do financiamento Caixa à construtora (já entram em liberadoCaixa)
      const nums = tail.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g) || [];
      if (nums.length < 3) return;
      const valPago = D.toNum(nums[nums.length - 1]);
      const valPresente = D.toNum(nums[nums.length - 2]);
      const valCorrigido = D.toNum(nums[nums.length - 3]);
      const pago = Boolean(pagBr) || valPago > 0;
      const valor = Math.round((pago ? (valPago > 0 ? valPago : valCorrigido) : (valCorrigido > 0 ? valCorrigido : valPresente)) * 100) / 100;
      const dataIso = brDateToISO(vencBr);
      const pagIso = pagBr ? brDateToISO(pagBr) : '';
      const [kNum, nNum] = seq.split('/').map((x) => parseInt(x, 10));
      const tipo = cod === 'I' ? 'Construtora (intermediária)' : 'Construtora';
      const descricao = cod === 'S'
        ? (nNum === 1 ? 'Sinal' : 'Entrada ' + kNum + '/' + nNum)
        : cod === 'I'
          ? 'Intermediária ' + dataIso.slice(0, 4)
          : 'Mensal ' + kNum + '/' + nNum;
      parcelas.push({ parcelaId: parcId, seq: seq + '-' + cod, data: dataIso, dataPagamento: pagIso, tipo, descricao, valor, pago });
    });

    return { meta, parcelas };
  }

  async function importarExtratoPDF() {
    let parsed = null;
    await form({
      title: 'Importar Extrato de Cliente (PDF Casaviva / Exto)',
      submitLabel: 'Ler PDF',
      fields: [
        {
          name: 'arquivo',
          label: 'PDF do Extrato de Cliente',
          type: 'file',
          accept: '.pdf',
          required: true,
          full: true,
          hint: 'Lido 100% no seu navegador (nada é enviado para fora). Atualiza parcelas pagas, valores corrigidos pelo INCC e o total liberado pela Caixa.'
        }
      ],
      onSubmit: async (v) => {
        try {
          if (!v.arquivo) throw new Error('Escolha o PDF do extrato.');
          const lines = await extractPdfLines(v.arquivo);
          const res = parseExtratoCasaviva(lines);
          if (!res.parcelas.length) throw new Error('Não encontrei linhas de parcelas no formato do Extrato de Cliente Casaviva.');
          parsed = res;
        } catch (err) {
          toast(err.message || 'Erro ao ler o PDF.', 'err');
          return false;
        }
      }
    });
    if (!parsed) return;

    // Matching inteligente contra imovel_parcelas existentes (sem duplicar e preservando Caixa obra)
    const existentes = (data.imovel_parcelas || []).slice();
    const usedIds = new Set();
    const toSave = [];
    let atualizadas = 0, novas = 0, semMudanca = 0;

    parsed.parcelas.forEach((it) => {
      let match = existentes.find((e) => !usedIds.has(e.id) && e.parcelaId && String(e.parcelaId) === String(it.parcelaId));
      if (!match) {
        const itInterm = isIntermediaria(it);
        match = existentes.find((e) => !usedIds.has(e.id) && isConstrutora(e) && isIntermediaria(e) === itInterm && String(e.data) === String(it.data));
      }
      if (match) {
        usedIds.add(match.id);
        const mudouValor = Math.abs((Number(match.valor) || 0) - it.valor) > 0.005;
        const mudouPago = Boolean(match.pago) !== Boolean(it.pago);
        const faltaMeta = !match.parcelaId || (it.dataPagamento && !match.dataPagamento);
        const descLimpa = /corrige pelo INCC/i.test(match.descricao || '')
          ? (it.pago ? it.descricao : it.descricao + ' (INCC)')
          : match.descricao;
        if (mudouValor || mudouPago || faltaMeta || descLimpa !== match.descricao) {
          toSave.push(Object.assign({}, match, {
            descricao: descLimpa,
            valor: it.valor,
            pago: it.pago,
            parcelaId: it.parcelaId,
            dataPagamento: it.dataPagamento || match.dataPagamento || ''
          }));
          atualizadas++;
        } else {
          semMudanca++;
        }
      } else {
        toSave.push({
          data: it.data,
          tipo: it.tipo,
          descricao: it.descricao,
          valor: it.valor,
          pago: it.pago,
          parcelaId: it.parcelaId,
          dataPagamento: it.dataPagamento
        });
        novas++;
      }
    });

    const m = parsed.meta;
    const resumo = [
      (m.dataBase ? 'Data base ' + fmtDate(m.dataBase) + ' · ' : '') + parsed.parcelas.length + ' parcelas lidas.',
      atualizadas + ' para atualizar, ' + novas + ' novas, ' + semMudanca + ' já iguais.',
      m.totalPago !== null ? 'Construtora: Pago ' + brl(m.totalPago) + ' · A pagar ' + brl(m.totalAPagar || 0) + '.' : '',
      m.liberadoCaixa !== null ? 'Repasse Caixa: ' + brl(m.liberadoCaixa) + (m.financiadoCaixa ? ' de ' + brl(m.financiadoCaixa) + ' (' + pct(m.liberadoCaixa / m.financiadoCaixa, 1) + ')' : '') + '.' : ''
    ].filter(Boolean).join(' ');

    await form({
      title: 'Confirmar importação do extrato',
      submitLabel: 'Aplicar atualizações',
      fields: [{ name: 'info', label: 'Resumo encontrado no PDF', type: 'textarea', rows: 4, value: resumo, full: true }],
      onSubmit: async () => {
        if (toSave.length) {
          (await S.parc.saveMany(toSave)).forEach((r) => upsert('imovel_parcelas', r));
        }
        const patchIm = Object.assign({}, im());
        if (m.valorContrato) patchIm.valorContrato = m.valorContrato;
        if (m.area) patchIm.area = m.area;
        if (m.assinatura) patchIm.assinatura = m.assinatura;
        if (m.liberadoCaixa !== null) patchIm.liberadoCaixa = m.liberadoCaixa;
        if (m.financiadoCaixa) patchIm.financiadoCaixa = m.financiadoCaixa;
        if (m.dataBase) patchIm.extratoDataBase = m.dataBase;
        st = await D.settings.set('personal', { imovel: patchIm });
        toast('Extrato aplicado: ' + atualizadas + ' atualizadas, ' + novas + ' novas.');
        render();
      }
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
})();
