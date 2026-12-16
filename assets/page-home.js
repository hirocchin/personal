/* Pessoal • Início */
(function () {
  const { h, brl, pct, kpi, progress, api, settings, sum, ym, today, fmtDate } = Dash;

  Dash.boot(async (user) => {
    const app = document.getElementById('app');
    app.replaceChildren(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Pessoal'), h('p', { class: 'muted' }, 'Visão rápida de finanças, imóvel e saúde.'))),
      h('p', { class: 'muted' }, 'Carregando…'));

    const [st, many] = await Promise.all([
      settings.get('personal'),
      api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'cartao_lanc', 'imovel_parcelas', 'saude_balanca'] })
    ]);
    const d = many.data;
    const renda = Number(st.renda) || 0;
    const orcado = sum(d.fin_orcamento || [], (r) => r.valor) + sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    const sobra = renda - orcado;
    const di = Number(st.saldoDI) || 0, metaRes = Number(st.metaReserva) || 0, metaRef = Number(st.metaReforma) || 0;
    const reservaOk = metaRes ? Math.min(1, di / metaRes) : 0;
    const fundoReforma = Math.max(0, di - metaRes);
    const mes = ym(today());
    const cartaoMes = sum((d.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === mes), (r) => r.valor);
    const pend = (d.imovel_parcelas || []).filter((p) => !p.pago).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const prox = pend[0];
    const bal = (d.saude_balanca || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));

    const card = (href, title, rows, extra) => h('a', { class: 'card hub-card', href }, h('h2', {}, title), rows.map(([k, v]) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v))), extra || null);

    app.replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Olá, ' + (user.name || '').split(' ')[0]), h('p', { class: 'muted' }, 'Visão rápida de finanças, imóvel e saúde.'))),
      h('div', { class: 'grid g4' },
        kpi('Sobra mensal prevista', brl(sobra), 'renda ' + brl(renda) + ' menos orçado', sobra >= 0 ? 'ok' : 'err'),
        kpi('Reserva de emergência', pct(reservaOk), brl(di) + ' de ' + brl(metaRes), reservaOk >= 1 ? 'ok' : 'warn'),
        kpi('Fundo de reforma', brl(fundoReforma), metaRef ? pct(fundoReforma / metaRef) + ' da meta' : 'defina a meta'),
        kpi('Cartão no mês', brl(cartaoMes), 'fatura ' + mes.split('-').reverse().join('/'))),
      h('div', { class: 'hub-cards' },
        card('financas/', 'Finanças', [['Orçado por mês', brl(orcado)], ['Contas esporádicas', String((d.fin_esporadicas || []).length)], ['Lançamentos do cartão', String((d.cartao_lanc || []).length)]], progress(reservaOk, reservaOk >= 1 ? 'ok' : 'warn')),
        card('imovel/', 'Imóvel', [['Próxima parcela', prox ? fmtDate(prox.data) : 'nenhuma'], ['Valor', prox ? brl(prox.valor) : '—'], ['Parcelas pendentes', String(pend.length)]]),
        card('imovel/simulador-price/', 'Simulador Price', [['Cenário salvo', st.sim ? 'sim' : 'não'], ['Amortização extra', st.sim ? brl(st.sim.extra) : '—']]),
        card('saude/', 'Saúde', [['Última pesagem', bal[0] ? fmtDate(bal[0].data) : '—'], ['Peso', bal[0] ? bal[0].peso + ' kg' : '—'], ['Gordura', bal[0] && bal[0].gordura ? bal[0].gordura + '%' : '—']])));
  });
})();
