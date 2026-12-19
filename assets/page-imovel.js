/* Pessoal • Imóvel (resumo, parcelas e reforma) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, ym, today, monthLabel, addMonths, fmtDate, groupBy, toast } = D;
  const S = { parc: D.store('imovel_parcelas'), ref: D.store('imovel_reforma') };
  let st = {}, data = {}, view, current = 'resumo';

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Imóvel'), h('p', { class: 'muted' }, 'Parcelas da construtora e da Caixa, reforma e custo total.')),
        h('a', { class: 'btn ghost', href: 'simulador-price/' }, 'Abrir simulador Price')),
      D.tabs([['resumo', 'Resumo'], ['parcelas', 'Parcelas'], ['reforma', 'Reforma']], (k) => { current = k; render(); }),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('personal'), D.api('listMany', { cols: ['imovel_parcelas', 'imovel_reforma'] })]);
    st = s; data = many.data;
    render();
  });

  function render() {
    if (!data.imovel_parcelas) return;
    ({ resumo: renderResumo, parcelas: renderParcelas, reforma: renderReforma })[current]();
  }
  document.addEventListener('themechange', () => render());

  const im = () => st.imovel || {};

  function renderResumo() {
    const P = data.imovel_parcelas || [];
    const pago = sum(P.filter((p) => p.pago), (p) => p.valor);
    const pend = P.filter((p) => !p.pago).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const aPagar = sum(pend, (p) => p.valor);
    const R = data.imovel_reforma || [];
    const refEst = sum(R, (r) => r.estimado);
    const contrato = Number(im().valorContrato) || 0;
    const box = chartBox(280);

    view.replaceChildren(...[
      h('div', { class: 'grid g4' },
        kpi('Valor de contrato', brl(contrato), im().entrega ? 'chaves em ' + fmtDate(im().entrega) : 'defina a entrega'),
        kpi('Já pago', brl(pago), P.filter((p) => p.pago).length + ' parcelas'),
        kpi('A pagar (registrado)', brl(aPagar), pend[0] ? 'próxima ' + fmtDate(pend[0].data) + ' • ' + brl(pend[0].valor) : 'nenhuma pendente', pend.length ? 'warn' : 'ok'),
        kpi('Custo com reforma', brl(pago + aPagar + refEst), 'parcelas + reforma estimada')),
      section('Parcelas por mês', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Dados do imóvel')], box,
        h('p', { class: 'muted small' }, 'Pagas em cor cheia, pendentes por tipo. O financiamento da Caixa depois das chaves fica no simulador.')),
      im().obs ? section('Anotações', null, h('p', {}, im().obs)) : null
    ].filter(Boolean));

    const keys = Array.from(new Set(P.map((p) => ym(p.data)))).sort();
    const tipos = Array.from(new Set(P.map((p) => p.tipo || 'Outro')));
    const ds = [{ label: 'Pago', data: keys.map((k) => sum(P.filter((p) => p.pago && ym(p.data) === k), (p) => p.valor)) }]
      .concat(tipos.map((t) => ({ label: t + ' (pendente)', data: keys.map((k) => sum(P.filter((p) => !p.pago && (p.tipo || 'Outro') === t && ym(p.data) === k), (p) => p.valor)) })));
    chart(box.querySelector('canvas'), { type: 'bar', stacked: true, money: true, data: { labels: keys.map(monthLabel), datasets: ds } });
  }

  async function editParams() {
    await form({
      title: 'Dados do imóvel', fields: [
        { name: 'valorContrato', label: 'Valor de contrato', type: 'number', value: im().valorContrato },
        { name: 'entrega', label: 'Previsão de entrega das chaves', type: 'date', value: im().entrega },
        { name: 'obs', label: 'Anotações', type: 'textarea', value: im().obs, full: true }],
      onSubmit: async (v) => { st = await D.settings.set('personal', { imovel: Object.assign({}, im(), v) }); render(); }
    });
  }

  function renderParcelas() {
    const P = (data.imovel_parcelas || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const porTipo = groupBy(P, (p) => p.tipo || 'Outro');
    view.replaceChildren(
      section('Parcelas', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: gerarSerie }, 'Gerar série com reajuste'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => editParc() }, 'Nova parcela')],
        h('div', { class: 'row', style: 'margin-bottom:8px' }, Object.entries(porTipo).map(([t, xs]) => h('span', { class: 'tag' }, t + ': ' + brl(sum(xs, (x) => x.valor))))),
        table([
          { key: 'data', label: 'Vencimento', fmt: fmtDate },
          { key: 'tipo', label: 'Tipo' },
          { key: 'descricao', label: 'Descrição' },
          { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
          { key: 'pago', label: 'Situação', render: (p) => h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => D.busy(e.target, async () => { upsert('imovel_parcelas', await S.parc.save(Object.assign({}, p, { pago: !p.pago }))); render(); }) }, p.pago ? '✓ Pago' : 'Marcar pago') }
        ], P, { onEdit: editParc, rowClass: (p) => (p.pago ? 'dim' : (p.data < today() ? 'alert' : '')) })));
  }

  async function editParc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar parcela' : 'Nova parcela', fields: [
        { name: 'data', label: 'Vencimento', type: 'date', value: row.data || today(), required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Construtora', 'Construtora (intermediária)', 'Caixa (obra)', 'Caixa (financiamento)', 'Taxas e seguros', 'Mudança e condomínio', 'Outro'], value: row.tipo },
        { name: 'descricao', label: 'Descrição', value: row.descricao },
        { name: 'valor', label: 'Valor', type: 'number', value: row.valor, required: true },
        { name: 'pago', label: 'Pago', type: 'checkbox', value: row.pago }],
      onSubmit: async (v) => { upsert('imovel_parcelas', await S.parc.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.parc.remove(row.id); drop('imovel_parcelas', row.id); render(); } : null
    });
  }

  async function gerarSerie() {
    await form({
      title: 'Gerar série de parcelas', submitLabel: 'Gerar', fields: [
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Construtora', 'Caixa (obra)', 'Taxas e seguros', 'Outro'] },
        { name: 'inicio', label: 'Primeiro vencimento', type: 'date', value: today(), required: true },
        { name: 'meses', label: 'Quantidade de meses', type: 'number', value: 12, required: true },
        { name: 'valor', label: 'Valor da primeira', type: 'number', required: true },
        { name: 'reajuste', label: 'Reajuste mensal estimado (%)', type: 'number', value: 0, hint: 'Ex.: INCC médio. Serve para projetar o aumento das parcelas.' },
        { name: 'descricao', label: 'Descrição', value: '' }],
      onSubmit: async (v) => {
        const rows = [];
        const [y, m, d] = v.inicio.split('-').map(Number);
        for (let i = 0; i < Math.min(240, v.meses); i++) {
          const dt = new Date(y, m - 1 + i, Math.min(d, 28));
          rows.push({ data: dt.toISOString().slice(0, 10), tipo: v.tipo, descricao: (v.descricao ? v.descricao + ' ' : '') + (i + 1) + '/' + v.meses,
            valor: Math.round(v.valor * Math.pow(1 + (Number(v.reajuste) || 0) / 100, i) * 100) / 100, pago: false });
        }
        (await S.parc.saveMany(rows)).forEach((r) => upsert('imovel_parcelas', r));
        toast(rows.length + ' parcelas geradas.'); render();
      }
    });
  }

  function renderReforma() {
    const R = (data.imovel_reforma || []).slice();
    const est = sum(R, (r) => r.estimado), pago = sum(R, (r) => r.pago);
    const meta = Number(st.metaReforma) || 0;
    const f1 = sum(R.filter((r) => (r.fase || 'Para mudar') === 'Para mudar'), (r) => r.estimado);
    view.replaceChildren(
      h('div', { class: 'grid g4' },
        kpi('Estimado', brl(est), R.length + ' etapas'),
        kpi('Fase 1 (para mudar)', brl(f1), 'o resto fica para depois das chaves', meta && f1 > meta ? 'warn' : 'ok'),
        kpi('Já gasto', brl(pago), est ? pct(pago / est) + ' do estimado' : ''),
        kpi('Meta do fundo', brl(meta), meta ? (est > meta ? 'estimativa passa a meta em ' + brl(est - meta) : 'cabe na meta') : 'defina em Finanças', est > meta && meta ? 'warn' : 'ok')),
      section('Etapas da reforma', [h('button', { class: 'btn sm', type: 'button', onclick: () => editRef() }, 'Nova etapa')],
        progress(est ? pago / est : 0),
        table([
          { key: 'etapa', label: 'Etapa' },
          { key: 'fase', label: 'Fase', render: (r) => h('span', { class: 'tag' }, r.fase || 'Para mudar') },
          { key: 'status', label: 'Status', render: (r) => h('span', { class: 'tag ' + (r.status === 'Concluída' ? 'ok' : r.status === 'Em andamento' ? 'warn' : '') }, r.status || 'Planejada') },
          { key: 'estimado', label: 'Estimado', align: 'right', fmt: brl },
          { key: 'pago', label: 'Gasto', align: 'right', fmt: brl }
        ], R, { onEdit: editRef, foot: h('tr', {}, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'right' }, brl(est)), h('td', { class: 'right' }, brl(pago)), h('td', {})) })));
  }

  async function editRef(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar etapa' : 'Nova etapa', fields: [
        { name: 'etapa', label: 'Etapa', value: row.etapa, required: true },
        { name: 'fase', label: 'Fase', type: 'select', options: ['Para mudar', 'Depois'], value: row.fase || 'Para mudar' },
        { name: 'status', label: 'Status', type: 'select', options: ['Planejada', 'Em andamento', 'Concluída'], value: row.status },
        { name: 'estimado', label: 'Estimado', type: 'number', value: row.estimado },
        { name: 'pago', label: 'Gasto até agora', type: 'number', value: row.pago },
        { name: 'obs', label: 'Observações', type: 'textarea', value: row.obs, full: true }],
      onSubmit: async (v) => { upsert('imovel_reforma', await S.ref.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.ref.remove(row.id); drop('imovel_reforma', row.id); render(); } : null
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
  void addMonths;
})();
