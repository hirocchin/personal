/* Pessoal • Início (dashboard executivo unificado + acesso ao Check-in mensal e Dungeon Co.) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, section, chart, chartBox, api, settings, sum, ym, today, fmtDate, monthLabel } = D;

  let st = {}, d = {}, userObj = null, patMode = 'composicao';

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function paletteColors() {
    const cs = getComputedStyle(document.documentElement);
    return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => cs.getPropertyValue(v).trim() || '#3ecf9e');
  }

  function loadCachedCot() {
    try {
      const raw = localStorage.getItem('dash.cotacoes.v1');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function fmtRunway(meses) {
    if (!isFinite(meses) || meses <= 0) return '0 meses';
    if (meses < 1) return Math.round(meses * 30) + ' dias';
    if (meses >= 24) return (meses / 12).toFixed(1).replace('.', ',') + ' anos';
    return meses.toFixed(1).replace('.', ',') + (meses < 2 ? ' mês' : ' meses');
  }

  const weekKey = (iso) => {
    const dt = new Date(iso + 'T12:00:00');
    const day = (dt.getDay() + 6) % 7;
    dt.setDate(dt.getDate() - day);
    return dt.toISOString().slice(0, 10);
  };

  function alocacao(stObj, cot, custoVida) {
    const mesesRes = Math.max(1, Number(stObj.mesesReserva) || 3);
    const metaRes = stObj.reservaAuto !== false && custoVida > 0
      ? Math.round(custoVida * mesesRes * 100) / 100
      : (Number(stObj.metaReserva) || 0);
    let reservaBruto = 0, obraDireta = 0, reforma = 0, livre = 0;
    (stObj.contas || []).forEach((c) => {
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
    const cripto = sum(stObj.cripto || [], (c) => {
      const p = cot && cot.brl ? Number(cot.brl[String(c.moeda || '').toUpperCase()]) : 0;
      return (isFinite(p) && p > 0 ? p : 0) * (Number(c.quantidade) || 0);
    });
    return {
      Reserva: reserva, Obra: obra, Reforma: reforma, Livre: livre, Cripto: cripto,
      reservaBruto, excedenteObra, total: reserva + obra + reforma + livre + cripto, metaRes, mesesRes
    };
  }

  function buildDonutWidget(entries, centerLabel, centerValue) {
    const valid = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    if (!valid.length) return { el: h('p', { class: 'muted empty-line' }, 'Nenhum saldo registrado ainda.'), draw: () => {} };
    const colors = paletteColors();
    const total = sum(valid, (e) => e.value);
    const canvas = h('canvas');
    const stage = h('div', { class: 'donut-stage' },
      canvas,
      h('div', { class: 'donut-center' },
        h('span', { class: 'donut-center-label' }, centerLabel),
        h('span', { class: 'donut-center-val' }, centerValue || brl(total))));
    const legend = h('div', { class: 'donut-legend' }, valid.map((e, idx) =>
      h('div', { class: 'donut-row' },
        h('span', { class: 'dot', style: 'background:' + colors[idx % colors.length] }),
        h('span', { class: 'donut-row-name', title: e.label }, e.label),
        h('span', { class: 'donut-row-val' }, brl(e.value)),
        h('span', { class: 'donut-row-pct' }, pct(total ? e.value / total : 0, 1)))));
    const el = h('div', { class: 'donut-layout' }, stage, legend);
    const draw = () => {
      chart(canvas, {
        type: 'doughnut',
        money: true,
        data: {
          labels: valid.map((e) => e.label),
          datasets: [{ data: valid.map((e) => e.value), backgroundColor: valid.map((_, i) => colors[i % colors.length]), hoverOffset: 4 }]
        },
        options: { cutout: '68%', plugins: { legend: { display: false } } }
      });
    };
    return { el, draw };
  }

  D.boot(async (user) => {
    userObj = user;
    const app = document.getElementById('app');
    mount(app,
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Pessoal'), h('p', { class: 'muted' }, 'Carregando painel geral…'))));

    const [s, many] = await Promise.all([
      settings.get('personal'),
      api('listMany', {
        cols: ['fin_orcamento', 'fin_esporadicas', 'fin_saldos', 'cartao_lanc', 'imovel_parcelas', 'imovel_reforma', 'saude_balanca', 'saude_treinos', 'caixa']
      })
    ]);
    st = s;
    d = many.data || {};
    document.addEventListener('themechange', () => render());
    render();
  });

  function render() {
    const app = document.getElementById('app');
    const mesAtual = ym(today());
    const anoAtual = mesAtual.slice(0, 4);
    const cot = loadCachedCot();

    // --- Finanças ---
    const renda = Number(st.renda) || 0;
    const provEsp = sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    const orcado = sum(d.fin_orcamento || [], (r) => r.valor) + provEsp;
    const custoVida = sum((d.fin_orcamento || []).filter((r) => r.tipo !== 'Investimento'), (r) => r.valor) + provEsp;
    const sobra = renda - orcado;
    const o = alocacao(st, cot, custoVida);
    const runway = custoVida > 0 ? o.total / custoVida : 0;
    const reservaRatio = o.metaRes ? o.Reserva / o.metaRes : 0;
    const hist = (d.fin_saldos || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));

    // --- Ganhos extras + Dungeon Co. ---
    const extras = (st.entradasExtras || []).slice();
    const extrasMes = sum(extras.filter((e) => ym(e.data) === mesAtual), (e) => e.valor);
    const extrasAno = sum(extras.filter((e) => String(e.data || '').slice(0, 4) === anoAtual), (e) => e.valor);
    const repasses = (d.caixa || []).filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && /vin/i.test(r.para || ''));
    const repMes = sum(repasses.filter((r) => ym(r.data) === mesAtual), (r) => r.valor);
    const repAno = sum(repasses.filter((r) => String(r.data || '').slice(0, 4) === anoAtual), (r) => r.valor);

    // --- Cartão ---
    const allLanc = d.cartao_lanc || [];
    const fatMesAtual = allLanc.filter((r) => (r.fatura || ym(r.data)) === mesAtual);
    const refMes = fatMesAtual.length ? mesAtual : (Array.from(new Set(allLanc.map((r) => r.fatura || ym(r.data)))).sort().pop() || mesAtual);
    const lancRef = allLanc.filter((r) => (r.fatura || ym(r.data)) === refMes);
    const cartaoTotal = sum(lancRef, (r) => r.valor);
    const semCat = lancRef.filter((r) => !r.categoria || r.categoria === 'Sem categoria').length;

    // --- Imóvel ---
    const P = (d.imovel_parcelas || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const isConst = (p) => /construtora/i.test(p.tipo || '');
    const isCaixaObra = (p) => /caixa.*obra/i.test(p.tipo || '');
    const isInterm = (p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || ''));
    const pagoConst = sum(P.filter((p) => p.pago && isConst(p)), (p) => p.valor);
    const pendConst = sum(P.filter((p) => !p.pago && isConst(p)), (p) => p.valor);
    const pagoCaixaObra = sum(P.filter((p) => p.pago && isCaixaObra(p)), (p) => p.valor);
    const refPago = sum(d.imovel_reforma || [], (r) => r.pago);
    const imovelJaPago = pagoConst + pagoCaixaObra + refPago;
    const totalConst = pagoConst + pendConst;
    const proxParc = P.find((p) => !p.pago);
    const proxInter = P.find((p) => !p.pago && isInterm(p) && p.data >= today());
    const metaObra = proxInter ? Number(proxInter.valor) || 0 : Number(st.metaObra) || 0;
    const metaRef = Number(st.metaReforma) || 0;
    const im = st.imovel || {};
    const financiado = Number(im.financiadoCaixa) || Number((st.sim || {}).saldo) || 0;
    const liberado = Number(im.liberadoCaixa) || 0;

    // --- Saúde ---
    const bal = (d.saude_balanca || []).filter((b) => (b.pessoa || 'Vinicius') === 'Vinicius').sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const lastBal = bal[bal.length - 1];
    const prevBal = bal[bal.length - 2];
    const T = (d.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const tr30 = T.filter((t) => t.data >= d30).length;
    const weeks8 = Array.from({ length: 8 }, (_, i) => weekKey(new Date(Date.now() - (7 - i) * 7 * 864e5).toISOString().slice(0, 10)));
    const vol8 = weeks8.map((w) => sum(T.filter((t) => weekKey(t.data) === w), (t) => t.volume));
    const freq8 = weeks8.map((w) => T.filter((t) => weekKey(t.data) === w).length);

    // --- Status do Check-in do mês ---
    const okSaldos = (st.contas || []).some((c) => ym(c.atualizado) === mesAtual) || hist.some((x) => ym(x.data) === mesAtual);
    const okCartao = fatMesAtual.length > 0;
    const okImovel = ym(im.extratoDataBase) === mesAtual || P.some((p) => p.pago && ym(p.data) === mesAtual);
    const okBalanca = lastBal && ym(lastBal.data) === mesAtual;
    const okTreinos = T.some((t) => ym(t.data) === mesAtual);
    const feitosMes = [okSaldos, okCartao, okImovel, okBalanca, okTreinos].filter(Boolean).length;

    const metaRow = (titulo, atual, alvo, nota, tone) => {
      const ratio = alvo > 0 ? atual / alvo : 0;
      const t = tone || (ratio >= 1 ? 'ok' : ratio >= 0.5 ? 'warn' : 'info');
      return h('div', { class: 'meta-item' },
        h('div', { class: 'meta-top' },
          h('span', { class: 'meta-title' }, titulo, alvo > 0 ? h('span', { class: 'tag ' + t }, pct(Math.min(9.99, ratio))) : null),
          h('span', { class: 'meta-vals' }, h('b', {}, brl(atual)), alvo > 0 ? ' de ' + brl(alvo) : '')),
        progress(ratio, t === 'info' ? '' : t),
        nota ? h('p', { class: 'meta-foot' }, nota) : null);
    };

    const donutPat = buildDonutWidget(
      ['Reserva', 'Obra', 'Reforma', 'Livre', 'Cripto'].map((k) => ({ label: k, value: o[k] })),
      'Patrimônio',
      brl(o.total)
    );
    const boxEvol = chartBox(220);
    const boxTreinos = chartBox(215);

    const patSwitch = hist.length > 1 ? h('div', { class: 'seg-switch' },
      [['composicao', 'Composição'], ['evolucao', 'Evolução']].map(([k, lab]) =>
        h('button', { type: 'button', class: patMode === k ? 'active' : '', onclick: () => { patMode = k; render(); } }, lab))) : null;

    const fmt1 = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
    const dPeso = lastBal && prevBal ? (Number(lastBal.peso) - Number(prevBal.peso)) : null;

    mount(app,
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Olá, ' + ((userObj && userObj.name) || '').split(' ')[0]),
          h('p', { class: 'muted' }, 'Painel geral de ' + monthLabel(mesAtual) + ' · finanças, imóvel, saúde e negócios.')),
        h('div', { class: 'row' },
          h('a', { class: 'btn ghost sm', href: 'vivario/' }, 'Vivário Axie'),
          h('a', { class: 'btn ghost sm', href: '/dungeon-co/' }, 'Dungeon Co. ↗'),
          h('a', { class: 'btn sm', href: 'checkin/' },
            'Check-in mensal',
            h('span', { class: 'tag ' + (feitosMes === 5 ? 'ok' : ''), style: 'margin-left:8px;background:rgba(0,0,0,0.18);color:inherit' }, feitosMes + '/5')))),
      h('div', { class: 'grid g4' },
        kpi('Patrimônio líquido', brl(o.total),
          'sobra mensal ' + brl(sobra) + (o.Cripto > 0 ? ' · cripto ' + brl(o.Cripto) : ''), 'accent'),
        kpi('Runway & Reserva (' + o.mesesRes + '×)', custoVida > 0 ? fmtRunway(runway) : '—',
          'reserva ' + pct(Math.min(1, reservaRatio)) + ' (' + brl(o.Reserva) + ' / ' + brl(o.metaRes) + ')',
          reservaRatio >= 1 ? 'ok' : 'warn'),
        kpi('Imóvel já pago', brl(imovelJaPago),
          'construtora ' + pct(totalConst ? pagoConst / totalConst : 0, 1) + (proxParc ? ' · próx. ' + fmtDate(proxParc.data) : ''),
          'ok'),
        kpi('Saúde · ' + (lastBal ? fmt1(lastBal.peso) + ' kg' : '—'),
          lastBal && lastBal.gordura != null ? fmt1(lastBal.gordura) + '% gord.' : 'Sem pesagem',
          tr30 + ' treinos em 30d' + (lastBal && lastBal.mme ? ' · MME ' + fmt1(lastBal.mme) + ' kg' : ''),
          tr30 >= 12 ? 'ok' : '')),
      h('div', { class: 'grid g2' },
        section('Patrimônio financeiro', [patSwitch, h('a', { class: 'btn ghost sm', href: 'financas/' }, 'Finanças →')],
          patMode === 'evolucao' && hist.length > 1 ? boxEvol : donutPat.el),
        section('Saúde · Treinos (8 sem.) e bioimpedância', [h('a', { class: 'btn ghost sm', href: 'saude/' }, 'Saúde →')],
          h('div', { class: 'summary-strip', style: 'margin-bottom:12px' },
            h('span', { class: 'summary-chip' }, 'Peso: ', h('b', {}, lastBal ? fmt1(lastBal.peso) + ' kg' : '—'),
              dPeso !== null ? ' (' + (dPeso > 0 ? '+' : '') + dPeso.toFixed(1).replace('.', ',') + ')' : ''),
            h('span', { class: 'summary-chip' }, 'Gordura: ', h('b', {}, lastBal && lastBal.gordura != null ? fmt1(lastBal.gordura) + '%' : '—')),
            h('span', { class: 'summary-chip' }, 'MME: ', h('b', {}, lastBal && lastBal.mme != null ? fmt1(lastBal.mme) + ' kg' : '—')),
            h('span', { class: 'summary-chip' }, 'Visceral: ', h('b', {}, lastBal && lastBal.visceral != null ? fmt1(lastBal.visceral) : '—'))),
          boxTreinos)),
      h('div', { class: 'grid g2' },
        section('Metas financeiras e obra', [h('a', { class: 'btn ghost sm', href: 'imovel/' }, 'Imóvel →')],
          h('div', { class: 'meta-list' },
            metaRow('Reserva de emergência (' + o.mesesRes + '× custo de vida)', o.Reserva, o.metaRes,
              o.excedenteObra > 0 ? 'Piso atingido · excedente de ' + brl(o.excedenteObra) + ' somado na Obra.' : 'Custo de vida mensal: ' + brl(custoVida) + '.'),
            metaRow('Provisão da obra (intermediária)', o.Obra, metaObra,
              proxInter ? 'Vence em ' + fmtDate(proxInter.data) + '.' : 'Excedente da reserva + contas de Obra.'),
            metaRow('Fundo de reforma', o.Reforma + refPago, metaRef,
              st.metaReformaData ? 'Meta até ' + fmtDate(st.metaReformaData) + '.' : ''),
            financiado > 0 ? metaRow('Evolução de obra (liberação Caixa)', liberado, financiado,
              liberado > 0 ? 'Construtora já paga: ' + pct(totalConst ? pagoConst / totalConst : 0, 1) + '.' : 'Importe o Extrato PDF no Check-in ou em Imóvel.', 'info') : null)),
        section('Mês atual · Cartão, Extras e Atalhos', [h('a', { class: 'btn ghost sm', href: 'checkin/' }, 'Atualizar mês →')],
          h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
            h('div', { class: 'kv-box' },
              h('div', { class: 'k' }, 'Custo de vida / Renda'),
              h('div', { class: 'v' }, brl(custoVida)),
              h('div', { class: 'sub-cell' }, 'renda ' + brl(renda) + ' · sobra ' + brl(sobra))),
            h('div', { class: 'kv-box' },
              h('div', { class: 'k' }, 'Cartão (' + monthLabel(refMes) + ')'),
              h('div', { class: 'v' }, brl(cartaoTotal)),
              h('div', { class: 'sub-cell' }, lancRef.length + ' lançamentos' + (semCat ? ' · ' + semCat + ' s/ cat.' : ' · ok'))),
            h('div', { class: 'kv-box' },
              h('div', { class: 'k' }, 'Ganhos extras (' + anoAtual + ')'),
              h('div', { class: 'v', style: 'color:var(--ok)' }, brl(extrasAno + repAno)),
              h('div', { class: 'sub-cell' }, 'neste mês: ' + brl(extrasMes + repMes) + (repAno > 0 ? ' · Dungeon ' + brl(repAno) : ''))),
            h('div', { class: 'kv-box' },
              h('div', { class: 'k' }, 'Próxima parcela imóvel'),
              h('div', { class: 'v' }, proxParc ? brl(proxParc.valor) : '—'),
              h('div', { class: 'sub-cell' }, proxParc ? fmtDate(proxParc.data) + ' · ' + (proxParc.tipo || '') : 'tudo pago'))),
          h('div', { class: 'row', style: 'gap:8px' },
            h('a', { class: 'btn sm', href: 'checkin/' }, 'Check-in mensal (' + feitosMes + '/5)'),
            h('a', { class: 'btn ghost sm', href: 'imovel/simulador-price/' }, 'Simulador Price'),
            h('a', { class: 'btn ghost sm', href: 'financas/#cartao' }, 'Fatura do cartão'),
            h('a', { class: 'btn ghost sm', href: 'vivario/' }, 'Vivário Axie'),
            h('a', { class: 'btn ghost sm', href: '/dungeon-co/' }, 'Dungeon Co. ↗')))));

    if (patMode === 'evolucao' && hist.length > 1) {
      chart(boxEvol.querySelector('canvas'), {
        type: 'line',
        money: true,
        data: { labels: hist.map((x) => fmtDate(x.data)), datasets: [{ label: 'Patrimônio', data: hist.map((x) => x.total), fill: true }] },
        options: { plugins: { legend: { display: false } } }
      });
    } else {
      donutPat.draw();
    }

    const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
    chart(boxTreinos.querySelector('canvas'), {
      type: 'bar',
      data: {
        labels: weeks8.map(fmtDate),
        datasets: [
          { label: 'Volume (kg)', data: vol8, yAxisID: 'y', borderRadius: 5 },
          { label: 'Treinos', data: freq8, type: 'line', yAxisID: 'y1', tension: 0.25 }
        ]
      },
      options: {
        scales: {
          y: { position: 'left', ticks: { color: muted } },
          y1: { position: 'right', beginAtZero: true, suggestedMax: 5, grid: { drawOnChartArea: false }, ticks: { stepSize: 1, color: muted } }
        }
      }
    });
  }
})();
