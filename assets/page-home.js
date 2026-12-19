/* Pessoal • Início */
(function () {
  const { h, brl, pct, kpi, progress, api, settings, sum, ym, today, fmtDate, monthLabel } = Dash;

  function loadCachedCot() {
    try {
      const raw = localStorage.getItem('dash.cotacoes.v1');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function alocacao(st, cot, custoVida) {
    const mesesRes = Math.max(1, Number(st.mesesReserva) || 3);
    const metaRes = st.reservaAuto !== false && custoVida > 0
      ? Math.round(custoVida * mesesRes * 100) / 100
      : (Number(st.metaReserva) || 0);
    let reservaBruto = 0, obraDireta = 0, reforma = 0, livre = 0;
    (st.contas || []).forEach((c) => {
      const s = Number(c.saldo) || 0;
      const obj = c.objetivo || 'Livre';
      if (obj === 'Reserva' || obj === 'Reserva + Obra') reservaBruto += s;
      else if (obj === 'Obra') obraDireta += s;
      else if (obj === 'Reforma') reforma += s;
      else livre += s;
    });
    const reserva = metaRes > 0 ? Math.min(reservaBruto, metaRes) : reservaBruto;
    const excedenteObra = metaRes > 0 ? Math.max(0, reservaBruto - metaRes) : 0;
    const obra = obraDireta + excedenteObra;
    const cripto = sum(st.cripto || [], (c) => {
      const p = cot && cot.brl ? Number(cot.brl[String(c.moeda || '').toUpperCase()]) : 0;
      return (isFinite(p) && p > 0 ? p : 0) * (Number(c.quantidade) || 0);
    });
    return { reserva, obra, reforma, livre, cripto, excedenteObra, total: reserva + obra + reforma + livre + cripto, metaRes };
  }

  Dash.boot(async (user) => {
    const app = document.getElementById('app');
    app.replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Pessoal'), h('p', { class: 'muted' }, 'Visão rápida de finanças, imóvel e saúde.'))),
      h('p', { class: 'muted' }, 'Carregando…'));

    const [st, many] = await Promise.all([
      settings.get('personal'),
      api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'cartao_lanc', 'imovel_parcelas', 'saude_balanca'] })
    ]);
    const d = many.data;
    const cot = loadCachedCot();
    const renda = Number(st.renda) || 0;
    const provEsp = sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    const orcado = sum(d.fin_orcamento || [], (r) => r.valor) + provEsp;
    const custoVida = sum((d.fin_orcamento || []).filter((r) => r.tipo !== 'Investimento'), (r) => r.valor) + provEsp;
    const o = alocacao(st, cot, custoVida);
    const sobra = renda - orcado;
    const runway = custoVida > 0 ? o.total / custoVida : 0;
    const reservaRatio = o.metaRes ? o.reserva / o.metaRes : 0;
    const metaRef = Number(st.metaReforma) || 0;

    const mesAtual = ym(today());
    const allLanc = d.cartao_lanc || [];
    const fatMesAtual = allLanc.filter((r) => (r.fatura || ym(r.data)) === mesAtual);
    const refMes = fatMesAtual.length ? mesAtual : (Array.from(new Set(allLanc.map((r) => r.fatura || ym(r.data)))).sort().pop() || mesAtual);
    const cartaoTotal = sum(allLanc.filter((r) => (r.fatura || ym(r.data)) === refMes), (r) => r.valor);

    const pend = (d.imovel_parcelas || []).filter((p) => !p.pago).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const prox = pend[0];
    const bal = (d.saude_balanca || []).filter((b) => (b.pessoa || 'Vinicius') === 'Vinicius').sort((a, b) => String(b.data).localeCompare(String(a.data)));

    const card = (href, title, rows, extra) => h('a', { class: 'card hub-card', href },
      h('h2', {}, title),
      rows.map(([k, v]) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v))),
      extra || null);

    app.replaceChildren(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Olá, ' + (user.name || '').split(' ')[0]),
          h('p', { class: 'muted' }, 'Visão rápida de finanças, imóvel e saúde.'))),
      h('div', { class: 'grid g4' },
        kpi('Patrimônio total', brl(o.total), o.cripto > 0 ? 'contas + cripto (' + brl(o.cripto) + ')' : 'soma das contas cadastradas', 'accent'),
        kpi('Reserva de emergência', pct(Math.min(1, reservaRatio)), brl(o.reserva) + ' de ' + brl(o.metaRes), reservaRatio >= 1 ? 'ok' : 'warn'),
        kpi('Sobra mensal prevista', brl(sobra), 'renda ' + brl(renda) + ' · orçado ' + brl(orcado), sobra >= 0 ? 'ok' : 'err'),
        kpi('Cartão (' + monthLabel(refMes) + ')', brl(cartaoTotal), 'fatura de referência')),
      h('div', { class: 'hub-cards' },
        card('financas/', 'Finanças', [
          ['Custo de vida / mês', brl(custoVida)],
          ['Runway atual', custoVida > 0 ? runway.toFixed(1).replace('.', ',') + ' meses' : '—'],
          ['Provisão da obra', brl(o.obra)],
          ['Fundo de reforma', brl(o.reforma) + (metaRef ? ' / ' + brl(metaRef) : '')]
        ], progress(reservaRatio, reservaRatio >= 1 ? 'ok' : 'warn')),
        card('imovel/', 'Imóvel', [
          ['Próxima parcela', prox ? fmtDate(prox.data) : 'nenhuma'],
          ['Valor', prox ? brl(prox.valor) : '—'],
          ['Parcelas pendentes', String(pend.length)]
        ]),
        card('imovel/simulador-price/', 'Simulador Price', [
          ['Cenário salvo', st.sim ? 'sim' : 'não'],
          ['Amortização extra', st.sim ? brl(st.sim.extra) : '—']
        ]),
        card('saude/', 'Saúde', [
          ['Última pesagem', bal[0] ? fmtDate(bal[0].data) : '—'],
          ['Peso', bal[0] ? bal[0].peso + ' kg' : '—'],
          ['Gordura', bal[0] && bal[0].gordura ? bal[0].gordura + '%' : '—']
        ])));
  });
})();
