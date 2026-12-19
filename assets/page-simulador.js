/* Pessoal • Imóvel • Simulador Price (Price × SAC com amortização extra) */
(function () {
  const D = Dash;
  const { h, brl, kpi, table, section, chart, chartBox, sum, today, ym, monthLabel, addMonths, toast } = D;

  const DEF = { saldo: 0, taxaAA: 0, prazo: 360, inicio: ym(today()), encargos: 0, extra: 0, extraInicio: 1, aporteValor: 0, aporteMes: 12, estrategia: 'prazo', ver: 'price' };
  let sim = Object.assign({}, DEF), st = {}, sobra = null, view;

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Simulador Price'), h('p', { class: 'muted' }, 'Compare Price e SAC e veja quanto a amortização extra encurta o financiamento.')),
        h('a', { class: 'btn ghost', href: '../' }, 'Voltar ao Imóvel')),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('personal'), D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas'] })]);
    st = s;
    sim = Object.assign({}, DEF, s.sim || {});
    const d = many.data;
    if (d.fin_orcamento) sobra = (Number(s.renda) || 0) - sum(d.fin_orcamento, (r) => r.valor) - sum(d.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    document.addEventListener('themechange', () => render());
    render();
  });

  function schedule(system, withExtras) {
    const n = Math.max(1, Math.round(Number(sim.prazo) || 1));
    const i = Math.pow(1 + (Number(sim.taxaAA) || 0) / 100, 1 / 12) - 1;
    let bal = Number(sim.saldo) || 0;
    const enc = Number(sim.encargos) || 0;
    const pmtOf = (pv, m) => (i > 0 ? pv * i / (1 - Math.pow(1 + i, -m)) : pv / m);
    let pmt = pmtOf(bal, n);
    let amortSAC = bal / n;
    const rows = [];
    for (let k = 1; k <= n && bal > 0.005; k++) {
      const juros = bal * i;
      let amort = system === 'price' ? pmt - juros : amortSAC;
      amort = Math.min(amort, bal);
      bal -= amort;
      let extra = 0;
      if (withExtras && bal > 0) {
        if (k >= (Number(sim.extraInicio) || 1)) extra += Number(sim.extra) || 0;
        if (k === Math.round(Number(sim.aporteMes) || 0)) extra += Number(sim.aporteValor) || 0;
        extra = Math.min(extra, bal);
        bal -= extra;
        if (extra > 0 && sim.estrategia === 'parcela' && bal > 0) {
          const rest = n - k;
          if (system === 'price') pmt = pmtOf(bal, rest); else amortSAC = bal / rest;
        }
      }
      rows.push({ k, mes: addMonths(sim.inicio || ym(today()), k - 1), parcela: juros + amort + enc, juros, amort, extra, saldo: Math.max(0, bal) });
    }
    return { rows, meses: rows.length, juros: sum(rows, (r) => r.juros), pago: sum(rows, (r) => r.parcela + r.extra), primeira: rows[0] ? rows[0].parcela : 0, extras: sum(rows, (r) => r.extra) };
  }

  function field(name, label, type, extra) {
    const input = type === 'select'
      ? h('select', { onchange: (e) => { sim[name] = e.target.value; render(true); } }, extra.map(([v, l]) => h('option', { value: v, selected: String(sim[name]) === v }, l)))
      : h('input', { type: type || 'number', step: 'any', value: sim[name], onchange: (e) => { sim[name] = type === 'month' ? e.target.value : Number(e.target.value); render(true); } });
    return h('label', { class: 'field' }, h('span', {}, label), input);
  }

  function render() {
    const cases = {
      price: schedule('price', false), priceX: schedule('price', true),
      sac: schedule('sac', false), sacX: schedule('sac', true)
    };
    const sel = sim.ver === 'sac' ? cases.sacX : cases.priceX;
    const base = sim.ver === 'sac' ? cases.sac : cases.price;
    const economia = base.juros - sel.juros;
    const box = chartBox(300);
    const showAll = view.dataset.all === '1';

    view.replaceChildren(
      section('Parâmetros', [
        sobra !== null ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { sim.extra = Math.max(0, Math.round(sobra)); render(); } }, 'Usar sobra do Finance Control (' + brl(sobra) + ')') : null,
        h('button', { class: 'btn sm', type: 'button', onclick: (e) => D.busy(e.target, async () => { st = await D.settings.set('personal', { sim }); toast('Cenário salvo.'); }) }, 'Salvar cenário')],
        h('div', { class: 'inline-fields' },
          field('saldo', 'Saldo financiado'), field('taxaAA', 'Juros ao ano (%)'), field('prazo', 'Prazo (meses)'),
          field('inicio', 'Primeira parcela', 'month'), field('encargos', 'Seguros e taxa mensal'),
          field('extra', 'Amortização extra mensal'), field('extraInicio', 'Extra a partir da parcela'),
          field('aporteValor', 'Aporte único'), field('aporteMes', 'Aporte na parcela'),
          field('estrategia', 'Ao amortizar', 'select', [['prazo', 'Reduzir prazo'], ['parcela', 'Reduzir parcela']]),
          field('ver', 'Sistema em foco', 'select', [['price', 'Price'], ['sac', 'SAC']])),
        h('p', { class: 'muted small' }, 'Cálculo simplificado, sem TR. Juros convertidos de ano para mês por taxa equivalente.')),
      h('div', { class: 'grid g4' },
        kpi('Quitação com extras', sel.meses + ' meses', sel.rows.length ? 'até ' + monthLabel(sel.rows[sel.rows.length - 1].mes) : ''),
        kpi('Meses economizados', String(base.meses - sel.meses), 'contra ' + base.meses + ' sem extra', base.meses > sel.meses ? 'ok' : ''),
        kpi('Juros evitados', brl(economia), 'juros totais ' + brl(sel.juros), economia > 0 ? 'ok' : ''),
        kpi('Primeira parcela', brl(sel.primeira), (sim.ver === 'sac' ? 'SAC' : 'Price') + ' com encargos')),
      section('Comparativo', null, table([
        { key: 'nome', label: 'Cenário' },
        { key: 'primeira', label: '1ª parcela', align: 'right', fmt: brl },
        { key: 'meses', label: 'Meses', align: 'right' },
        { key: 'juros', label: 'Juros totais', align: 'right', fmt: brl },
        { key: 'extras', label: 'Extras pagos', align: 'right', fmt: brl },
        { key: 'pago', label: 'Total desembolsado', align: 'right', fmt: brl }
      ], [Object.assign({ nome: 'Price' }, cases.price), Object.assign({ nome: 'Price com extras' }, cases.priceX), Object.assign({ nome: 'SAC' }, cases.sac), Object.assign({ nome: 'SAC com extras' }, cases.sacX)])),
      section('Saldo devedor ao longo do tempo', null, box),
      section('Tabela mês a mês (' + (sim.ver === 'sac' ? 'SAC' : 'Price') + ' com extras)', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { view.dataset.all = showAll ? '' : '1'; render(); } }, showAll ? 'Mostrar 36 meses' : 'Mostrar tudo')],
        table([
          { key: 'k', label: '#', align: 'right' }, { key: 'mes', label: 'Mês', fmt: monthLabel },
          { key: 'parcela', label: 'Parcela', align: 'right', fmt: brl }, { key: 'juros', label: 'Juros', align: 'right', fmt: brl },
          { key: 'amort', label: 'Amortização', align: 'right', fmt: brl }, { key: 'extra', label: 'Extra', align: 'right', fmt: (v) => (v ? brl(v) : '—') },
          { key: 'saldo', label: 'Saldo', align: 'right', fmt: brl }
        ], showAll ? sel.rows : sel.rows.slice(0, 36), { empty: 'Informe saldo, juros e prazo.' })));

    const len = Math.max(cases.price.meses, cases.sac.meses);
    const labels = Array.from({ length: len }, (_, k) => addMonths(sim.inicio || ym(today()), k)).map(monthLabel);
    const serie = (c) => Array.from({ length: len }, (_, k) => (c.rows[k] ? Math.round(c.rows[k].saldo) : (k < c.meses ? null : 0)));
    chart(box.querySelector('canvas'), { type: 'line', money: true, data: { labels, datasets: [
      { label: 'Price', data: serie(cases.price), pointRadius: 0 }, { label: 'Price com extras', data: serie(cases.priceX), pointRadius: 0 },
      { label: 'SAC', data: serie(cases.sac), pointRadius: 0 }, { label: 'SAC com extras', data: serie(cases.sacX), pointRadius: 0 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 12 } } } } });
  }
})();
