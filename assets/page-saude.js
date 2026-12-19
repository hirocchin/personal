/* Pessoal • Saúde (bioimpedância completa, treinos do Hevy com PRs/cargas e análise por IA) */
(function () {
  const D = Dash;
  const { h, kpi, progress, table, form, section, chart, chartBox, sum, today, fmtDate, toast, busy } = D;
  const S = { bal: D.store('saude_balanca'), tre: D.store('saude_treinos') };

  let data = {}, st = {}, view, current = 'balanca', pessoa = 'Vinicius';
  let treinoBusca = '';
  let exSelecionado = '';

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function paletteColors() {
    const cs = getComputedStyle(document.documentElement);
    return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => cs.getPropertyValue(v).trim() || '#3ecf9e');
  }

  const quem = (b) => b.pessoa || 'Vinicius';
  function listaPessoas() {
    const set = new Set(['Vinicius', 'Julia']);
    (data.saude_balanca || []).forEach((b) => { if (b.pessoa) set.add(b.pessoa); });
    return Array.from(set);
  }

  const fmt1 = (v) => (v === '' || v === null || v === undefined || !isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  const fmt2 = (v) => (v === '' || v === null || v === undefined || !isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
  const deltaNum = (a, b) => {
    if (a === '' || b === '' || a == null || b == null) return null;
    const d = Number(a) - Number(b);
    return isFinite(d) ? d : null;
  };
  const deltaStr = (a, b, suf) => {
    const d = deltaNum(a, b);
    if (d === null) return '';
    return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + (suf || '');
  };
  const sorted = (p) => (data.saude_balanca || [])
    .filter((b) => quem(b) === (p || 'Vinicius'))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)));

  /** Enriquece uma medição com métricas derivadas quando não vieram explícitas da balança */
  function enrichBal(b) {
    if (!b) return null;
    const peso = Number(b.peso) || 0;
    const gordPct = b.gordura !== '' && b.gordura != null ? Number(b.gordura) : null;
    const gorduraKg = b.gorduraKg !== '' && b.gorduraKg != null
      ? Number(b.gorduraKg)
      : (peso > 0 && gordPct !== null ? Math.round(peso * gordPct) / 100 : null);
    const massaMagra = peso > 0 && gorduraKg !== null ? Math.round((peso - gorduraKg) * 10) / 10 : null;
    const mme = b.mme !== '' && b.mme != null ? Number(b.mme) : null;
    const mmePct = b.mmePct !== '' && b.mmePct != null
      ? Number(b.mmePct)
      : (peso > 0 && mme !== null ? Math.round((mme / peso) * 1000) / 10 : null);
    const alturaCm = Number(b.altura) || (quem(b) === 'Vinicius' ? Number((st.saude || {}).altura) : 0) || 0;
    const imc = b.imc !== '' && b.imc != null
      ? Number(b.imc)
      : (peso > 0 && alturaCm > 0 ? Math.round((peso / Math.pow(alturaCm / 100, 2)) * 10) / 10 : null);
    return Object.assign({}, b, {
      _gorduraKg: gorduraKg,
      _massaMagra: massaMagra,
      _mmePct: mmePct,
      _imc: imc
    });
  }

  /** Classificações educativas de referência (adulto geral, sem diagnóstico médico) */
  function faixaIMC(v) {
    if (v == null) return null;
    if (v < 18.5) return { txt: 'Abaixo', tone: 'warn' };
    if (v < 25) return { txt: 'Normal', tone: 'ok' };
    if (v < 30) return { txt: 'Sobrepeso', tone: 'warn' };
    return { txt: 'Elevado', tone: 'err' };
  }
  function faixaVisceral(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (n <= 9) return { txt: 'Saudável (≤ 9)', tone: 'ok' };
    if (n <= 14) return { txt: 'Atenção (10–14)', tone: 'warn' };
    return { txt: 'Alto (≥ 15)', tone: 'err' };
  }
  function faixaGordura(v, p) {
    if (v == null || v === '') return null;
    const n = Number(v);
    const fem = /julia/i.test(p || '');
    if (fem) {
      if (n < 16) return { txt: 'Baixa', tone: 'info' };
      if (n <= 28) return { txt: 'Saudável', tone: 'ok' };
      if (n <= 33) return { txt: 'Atenção', tone: 'warn' };
      return { txt: 'Alta', tone: 'err' };
    }
    if (n < 8) return { txt: 'Muito baixa', tone: 'info' };
    if (n <= 20) return { txt: 'Saudável (≤ 20%)', tone: 'ok' };
    if (n <= 25) return { txt: 'Atenção (20–25%)', tone: 'warn' };
    return { txt: 'Alta (> 25%)', tone: 'err' };
  }
  function faixaAgua(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (n < 50) return { txt: 'Baixa (< 50%)', tone: 'warn' };
    if (n <= 65) return { txt: 'Ideal (50–65%)', tone: 'ok' };
    return { txt: 'Alta', tone: 'info' };
  }
  function faixaProteina(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (n < 16) return { txt: 'Baixa (< 16%)', tone: 'warn' };
    if (n <= 20) return { txt: 'Ideal (16–20%)', tone: 'ok' };
    return { txt: 'Ótima (> 20%)', tone: 'ok' };
  }

  function buildDonutWidget(entries, centerLabel, centerValue) {
    const valid = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    if (!valid.length) return { el: h('p', { class: 'muted empty-line' }, 'Sem dados suficientes.'), draw: () => {} };
    const colors = paletteColors();
    const total = sum(valid, (e) => e.value);
    const canvas = h('canvas');
    const stage = h('div', { class: 'donut-stage' },
      canvas,
      h('div', { class: 'donut-center' },
        h('span', { class: 'donut-center-label' }, centerLabel),
        h('span', { class: 'donut-center-val' }, centerValue || String(total))));
    const legend = h('div', { class: 'donut-legend' }, valid.map((e, idx) =>
      h('div', { class: 'donut-row' },
        h('span', { class: 'dot', style: 'background:' + colors[idx % colors.length] }),
        h('span', { class: 'donut-row-name', title: e.label }, e.label),
        h('span', { class: 'donut-row-val' }, e.value + (e.value === 1 ? ' treino' : ' treinos')),
        h('span', { class: 'donut-row-pct' }, Math.round(e.value / total * 100) + '%'))));
    const el = h('div', { class: 'donut-layout' }, stage, legend);
    const draw = () => {
      chart(canvas, {
        type: 'doughnut',
        data: {
          labels: valid.map((e) => e.label),
          datasets: [{ data: valid.map((e) => e.value), backgroundColor: valid.map((_, i) => colors[i % colors.length]), hoverOffset: 4 }]
        },
        options: { cutout: '68%', plugins: { legend: { display: false } } }
      });
    };
    return { el, draw };
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Saúde'),
          h('p', { class: 'muted' }, 'Bioimpedância completa, histórico e evolução de cargas do Hevy e análise por IA.'))),
      D.tabs([['balanca', 'Balança'], ['treinos', 'Treinos'], ['analise', 'Análise']], (k) => { current = k; render(); }),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['saude_balanca', 'saude_treinos'] })
    ]);
    st = s;
    data = many.data;
    render();
  });

  function render() {
    if (!data.saude_balanca) return;
    ({ balanca: renderBalanca, treinos: renderTreinos, analise: renderAnalise })[current]();
  }
  document.addEventListener('themechange', () => render());

  /* ==================== 1. BALANÇA (BIOIMPEDÂNCIA) ==================== */
  function renderBalanca() {
    const pessoas = listaPessoas();
    const switcher = h('div', { class: 'row' },
      h('div', { class: 'seg-switch' },
        pessoas.concat(['Comparar']).map((p) =>
          h('button', { type: 'button', class: p === pessoa ? 'active' : '', onclick: () => { pessoa = p; render(); } }, p))),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', type: 'button', onclick: () => editBal() }, '+ Nova medição'));

    if (pessoa === 'Comparar') return renderComparar(switcher);

    const B = sorted(pessoa).map(enrichBal);
    const last = B[B.length - 1];
    const prev = B[B.length - 2];
    const first = B[0];
    const sa = st.saude || {};
    const metaPeso = pessoa === 'Vinicius' ? Number(sa.metaPeso) || 0 : 0;
    const metaGord = pessoa === 'Vinicius' ? Number(sa.metaGordura) || 0 : 0;

    const c1 = chartBox(260), c2 = chartBox(260);
    const fGord = last ? faixaGordura(last.gordura, pessoa) : null;
    const fVisc = last ? faixaVisceral(last.visceral) : null;
    const fImc = last ? faixaIMC(last._imc) : null;
    const fAgua = last ? faixaAgua(last.agua) : null;
    const fProt = last ? faixaProteina(last.proteina) : null;

    // Composição visual da última medição
    let raioX = null;
    if (last) {
      const peso = Number(last.peso) || 0;
      const gKg = last._gorduraKg || 0;
      const ossoKg = Number(last.ossos) || 0;
      const mmeKg = Number(last.mme) || 0;
      const restoMagro = Math.max(0, peso - gKg - mmeKg - ossoKg);
      const colors = paletteColors();
      const segs = [
        { label: 'Músculo esquelético', val: mmeKg, color: colors[0] },
        { label: 'Demais tecidos/água', val: restoMagro, color: colors[1] },
        { label: 'Massa gorda', val: gKg, color: colors[2] },
        { label: 'Massa óssea', val: ossoKg, color: colors[3] }
      ].filter((s) => s.val > 0);
      const basePeso = Math.max(peso, sum(segs, (s) => s.val), 1);

      const kvBox = (label, val, sub, badge) => h('div', { class: 'kv-box' },
        h('div', { class: 'k' }, label),
        h('div', { class: 'v', style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' },
          val,
          badge ? h('span', { class: 'tag ' + badge.tone }, badge.txt) : null),
        sub ? h('div', { class: 'sub-cell' }, sub) : null);

      raioX = section('Raio-X completo da última bioimpedância (' + fmtDate(last.data) + ')', [
        last.condicao ? h('span', { class: 'tag info' }, last.condicao + (last.horario ? ' · ' + last.horario : '')) : null,
        last.fotoId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(last.fotoId)) }, 'Ver foto') : null,
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editBal(last) }, 'Editar')
      ],
        segs.length > 1 ? h('div', { style: 'margin-bottom:14px' },
          h('div', { class: 'seg-bar' }, segs.map((s) => h('span', { style: 'width:' + (s.val / basePeso * 100).toFixed(2) + '%;background:' + s.color }))),
          h('div', { class: 'seg-legend' }, segs.map((s) =>
            h('span', { class: 'seg-legend-item' },
              h('span', { class: 'dot', style: 'background:' + s.color }),
              s.label + ': ', h('b', {}, fmt1(s.val) + ' kg'), ' (' + Math.round(s.val / basePeso * 100) + '%)')))) : null,
        h('div', { class: 'kv-grid' },
          kvBox('IMC', fmt1(last._imc), last.altura || sa.altura ? 'altura ' + (last.altura || sa.altura) + ' cm' : 'informe altura em Análise', fImc),
          kvBox('Massa gorda', last._gorduraKg != null ? fmt1(last._gorduraKg) + ' kg' : '—', last.gordura != null ? fmt1(last.gordura) + '% do peso' + (last.gorduraSubcutanea ? ' · subcutânea ' + fmt1(last.gorduraSubcutanea) + '%' : '') : ''),
          kvBox('Massa livre de gordura', last._massaMagra != null ? fmt1(last._massaMagra) + ' kg' : '—', last.massaMuscular ? 'massa muscular total: ' + fmt1(last.massaMuscular) + ' kg' : 'peso menos gordura'),
          kvBox('Músculo esquelético', last.mme != null ? fmt1(last.mme) + ' kg' : '—', last._mmePct != null ? fmt1(last._mmePct) + '% do peso corporal' : ''),
          kvBox('Água corporal', last.agua != null ? fmt1(last.agua) + '%' : '—', prev ? deltaStr(last.agua, prev.agua, ' p.p. vs anterior') : '', fAgua),
          kvBox('Proteína', last.proteina != null ? fmt1(last.proteina) + '%' : '—', prev ? deltaStr(last.proteina, prev.proteina, ' p.p. vs anterior') : '', fProt),
          kvBox('Metabolismo basal (TMB)', last.metabolismo != null ? Math.round(last.metabolismo).toLocaleString('pt-BR') + ' kcal' : '—', 'gasto calórico em repouso/dia'),
          kvBox('Idade metabólica', last.idadeMetabolica != null ? last.idadeMetabolica + ' anos' : '—', last.ossos != null ? 'massa óssea: ' + fmt2(last.ossos) + ' kg' : '')),
        last.obs ? h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Obs.: ' + last.obs) : null);
    }

    const dPesoPrev = last && prev ? deltaStr(last.peso, prev.peso, ' kg vs anterior') : '';
    const dPesoIni = last && first && B.length > 2 ? ' · ' + deltaStr(last.peso, first.peso, ' kg total') : '';
    const dGordPrev = last && prev ? deltaStr(last.gordura, prev.gordura, ' p.p.') : '';
    const dMmePrev = last && prev ? deltaStr(last.mme, prev.mme, ' kg') : '';

    mount(view,
      switcher,
      h('div', { class: 'grid g4' },
        kpi('Peso', last ? fmt1(last.peso) + ' kg' : '—',
          (dPesoPrev + dPesoIni) || (metaPeso ? 'meta ' + fmt1(metaPeso) + ' kg' : 'registre a 1ª medição'),
          metaPeso && last ? (Math.abs(last.peso - metaPeso) <= 1.5 ? 'ok' : 'accent') : 'accent'),
        kpi('Gordura corporal', last && last.gordura != null ? fmt1(last.gordura) + '%' : '—',
          (last && last._gorduraKg != null ? fmt1(last._gorduraKg) + ' kg' : '') + (dGordPrev ? ' · ' + dGordPrev : '') + (metaGord ? ' · meta ' + fmt1(metaGord) + '%' : ''),
          fGord ? fGord.tone : ''),
        kpi('Músculo esquelético', last && last.mme != null ? fmt1(last.mme) + ' kg' : '—',
          (last && last._mmePct != null ? fmt1(last._mmePct) + '%' : '') + (dMmePrev ? ' · ' + dMmePrev : ''),
          last && prev && deltaNum(last.mme, prev.mme) >= 0 ? 'ok' : ''),
        kpi('Gordura visceral', last && last.visceral != null ? fmt1(last.visceral) : '—',
          (fVisc ? fVisc.txt : '') + (last ? ' · ' + fmtDate(last.data) : ''),
          fVisc ? fVisc.tone : '')),
      raioX,
      B.length > 1 ? h('div', { class: 'grid g2' },
        section('Evolução do peso e massa muscular (kg)', null, c1),
        section('Gordura (%) × Músculo esquelético (kg)', null, c2)) : null,
      section('Histórico de medições (' + pessoa + ')', [h('span', { class: 'tag' }, B.length + (B.length === 1 ? ' medição' : ' medições'))],
        table([
          { key: 'data', label: 'Data', render: (r) => h('div', {}, fmtDate(r.data), (r.condicao || r.horario) ? h('span', { class: 'sub-cell' }, [r.condicao, r.horario].filter(Boolean).join(' · ')) : null) },
          { key: 'peso', label: 'Peso', align: 'right', render: (r) => h('b', {}, fmt1(r.peso) + ' kg') },
          { key: 'gordura', label: 'Gordura', align: 'right', render: (r) => r.gordura != null ? h('div', {}, fmt1(r.gordura) + '%', r._gorduraKg != null ? h('span', { class: 'sub-cell' }, fmt1(r._gorduraKg) + ' kg') : null) : '—' },
          { key: 'mme', label: 'MME', align: 'right', render: (r) => r.mme != null ? h('div', {}, fmt1(r.mme) + ' kg', r._mmePct != null ? h('span', { class: 'sub-cell' }, fmt1(r._mmePct) + '%') : null) : '—' },
          { key: 'massaMuscular', label: 'Musc. total', align: 'right', fmt: (v) => v ? fmt1(v) + ' kg' : '—' },
          { key: 'visceral', label: 'Visc.', align: 'right', fmt: fmt1 },
          { key: 'agua', label: 'Água %', align: 'right', fmt: fmt1 },
          { key: 'proteina', label: 'Prot. %', align: 'right', fmt: fmt1 },
          { key: 'imc', label: 'IMC', align: 'right', render: (r) => fmt1(r._imc) },
          { key: 'metabolismo', label: 'TMB', align: 'right', fmt: (v) => v ? Math.round(v) : '—' },
          { key: 'idadeMetabolica', label: 'Id. Met.', align: 'right', fmt: (v) => v ? v + 'a' : '—' },
          { key: 'foto', label: 'Foto', render: (r) => (r.fotoId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(r.fotoId)) }, 'Ver') : '—') }
        ], B.slice().reverse(), { onEdit: editBal, empty: 'Nenhuma medição de ' + pessoa + ' ainda.' })));

    if (B.length > 1) {
      const labels = B.map((b) => fmtDate(b.data));
      const ds1 = [{ label: 'Peso (kg)', data: B.map((b) => b.peso) }];
      if (B.some((b) => b.massaMuscular)) ds1.push({ label: 'Massa muscular (kg)', data: B.map((b) => b.massaMuscular || null), spanGaps: true });
      if (metaPeso) ds1.push({ label: 'Meta peso', data: B.map(() => metaPeso), pointRadius: 0, borderDash: [4, 4] });
      chart(c1.querySelector('canvas'), { type: 'line', data: { labels, datasets: ds1 } });

      const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
      chart(c2.querySelector('canvas'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            { label: 'Gordura (%)', data: B.map((b) => b.gordura ?? null), yAxisID: 'y', spanGaps: true },
            { label: 'Músculo esquelético (kg)', data: B.map((b) => b.mme ?? null), yAxisID: 'y1', spanGaps: true }
          ]
        },
        options: {
          scales: {
            y: { position: 'left', title: { display: true, text: 'Gordura %', color: muted } },
            y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { color: muted }, title: { display: true, text: 'MME (kg)', color: muted } }
          }
        }
      });
    }
  }

  function renderComparar(switcher) {
    const pessoas = listaPessoas();
    const ser = pessoas.map((p) => ({ p, B: sorted(p).map(enrichBal) }));
    const datas = Array.from(new Set(ser.flatMap((x) => x.B.map((b) => b.data)))).sort();
    const linha = (B, key) => datas.map((d) => { const b = B.find((x) => x.data === d); return b && b[key] !== '' && b[key] != null ? Number(b[key]) : null; });
    const boxes = [
      ['peso', 'Peso (kg)'],
      ['gordura', 'Gordura corporal (%)'],
      ['mme', 'Músculo esquelético (kg)'],
      ['visceral', 'Gordura visceral']
    ].map(([k, t]) => ({ k, t, box: chartBox(220) }));
    const ultimo = (B) => B[B.length - 1] || {};
    const primeiro = (B) => B[0] || {};

    mount(view,
      switcher,
      section('Comparativo de composição corporal', null, table([
        { key: 'p', label: 'Pessoa' },
        { key: 'n', label: 'Medições', align: 'right' },
        { key: 'peso', label: 'Peso atual', align: 'right' },
        { key: 'dp', label: 'Δ peso', align: 'right' },
        { key: 'gord', label: 'Gordura atual', align: 'right' },
        { key: 'dg', label: 'Δ gordura', align: 'right' },
        { key: 'mme', label: 'MME atual', align: 'right' }
      ], ser.map(({ p, B }) => ({
        p, n: B.length,
        peso: fmt1(ultimo(B).peso) + (ultimo(B).peso ? ' kg' : ''),
        dp: deltaStr(ultimo(B).peso, primeiro(B).peso, ' kg') || '—',
        gord: ultimo(B).gordura != null ? fmt1(ultimo(B).gordura) + '%' : '—',
        dg: deltaStr(ultimo(B).gordura, primeiro(B).gordura, ' p.p.') || '—',
        mme: ultimo(B).mme != null ? fmt1(ultimo(B).mme) + ' kg' : '—'
      })))),
      h('div', { class: 'grid g2' }, boxes.map((b) => section(b.t, null, b.box))),
      h('p', { class: 'muted small' }, 'Os Δ contam da primeira à última medição de cada pessoa.'));

    boxes.forEach((b) => chart(b.box.querySelector('canvas'), {
      type: 'line',
      data: { labels: datas.map(fmtDate), datasets: ser.map(({ p, B }) => ({ label: p, data: linha(B, b.k), spanGaps: true })) }
    }));
  }

  async function editBal(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar medição de bioimpedância' : 'Nova medição de bioimpedância',
      fields: [
        { name: 'pessoa', label: 'Pessoa', type: 'select', options: listaPessoas(), value: row.pessoa || (pessoa === 'Comparar' ? 'Vinicius' : pessoa) },
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'horario', label: 'Horário', type: 'time', value: row.horario || '' },
        { name: 'condicao', label: 'Condição', type: 'select', options: ['Jejum matinal', 'Fora do jejum', 'Pós-treino'], value: row.condicao || 'Jejum matinal' },
        { name: 'peso', label: 'Peso (kg)', type: 'number', value: row.peso, required: true },
        { name: 'gordura', label: 'Gordura corporal (%)', type: 'number', value: row.gordura },
        { name: 'gorduraKg', label: 'Massa gorda (kg)', type: 'number', value: row.gorduraKg, hint: 'Se vazio, calcula de Peso × Gordura %.' },
        { name: 'gorduraSubcutanea', label: 'Gordura subcutânea (%)', type: 'number', value: row.gorduraSubcutanea },
        { name: 'mme', label: 'Músculo esquelético — MME (kg)', type: 'number', value: row.mme },
        { name: 'mmePct', label: 'Músculo esquelético (%)', type: 'number', value: row.mmePct, hint: 'Se vazio, calcula de MME ÷ Peso.' },
        { name: 'massaMuscular', label: 'Massa muscular total (kg)', type: 'number', value: row.massaMuscular },
        { name: 'visceral', label: 'Gordura visceral', type: 'number', value: row.visceral },
        { name: 'agua', label: 'Água corporal (%)', type: 'number', value: row.agua },
        { name: 'proteina', label: 'Proteína (%)', type: 'number', value: row.proteina },
        { name: 'ossos', label: 'Massa óssea (kg)', type: 'number', value: row.ossos },
        { name: 'imc', label: 'IMC', type: 'number', value: row.imc, hint: 'Se vazio, calcula automaticamente pela altura.' },
        { name: 'metabolismo', label: 'Metabolismo basal — TMB (kcal)', type: 'number', value: row.metabolismo },
        { name: 'idadeMetabolica', label: 'Idade metabólica (anos)', type: 'number', value: row.idadeMetabolica },
        { name: 'foto', label: row.fotoId ? 'Trocar foto da balança' : 'Foto / print da balança (opcional)', type: 'file', accept: 'image/*', full: true, hint: 'Salvo em 05_Pessoal/Registros/Balanca.' },
        { name: 'obs', label: 'Observação', type: 'textarea', value: row.obs, full: true }
      ],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v);
        delete out.foto;
        delete out._gorduraKg; delete out._massaMagra; delete out._mmePct; delete out._imc;
        // Preenche derivados automaticamente quando em branco
        const p = Number(out.peso) || 0;
        if ((out.gorduraKg === '' || out.gorduraKg == null) && p > 0 && out.gordura !== '' && out.gordura != null) {
          out.gorduraKg = Math.round(p * Number(out.gordura)) / 100;
        }
        if ((out.mmePct === '' || out.mmePct == null) && p > 0 && out.mme !== '' && out.mme != null) {
          out.mmePct = Math.round((Number(out.mme) / p) * 1000) / 10;
        }
        const alt = Number(out.altura) || (out.pessoa === 'Vinicius' ? Number((st.saude || {}).altura) : 0);
        if ((out.imc === '' || out.imc == null) && p > 0 && alt > 0) {
          out.imc = Math.round((p / Math.pow(alt / 100, 2)) * 10) / 10;
        }
        if (v.foto) {
          out.fotoId = (await D.upload('balanca', v.foto, { name: 'balanca_' + (v.pessoa || 'Vinicius').toLowerCase() + '_' + v.data + '.jpg' })).id;
        }
        upsert('saude_balanca', await S.bal.save(out));
        toast('Medição salva.');
        render();
      },
      onDelete: row.id ? async () => { await S.bal.remove(row.id); drop('saude_balanca', row.id); toast('Medição removida.'); render(); } : null
    });
  }

  /* ==================== 2. TREINOS (HEVY) ==================== */
  const weekKey = (iso) => {
    const d = new Date(iso + 'T12:00:00');
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return d.toISOString().slice(0, 10);
  };

  function calcStreakSemanas(T) {
    if (!T.length) return 0;
    const wks = new Set(T.map((t) => weekKey(t.data)));
    let cur = weekKey(today());
    // Se ainda não treinou nesta semana, começa conferindo a semana passada
    if (!wks.has(cur)) cur = weekKey(new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10));
    let streak = 0;
    while (wks.has(cur)) {
      streak++;
      const dt = new Date(cur + 'T12:00:00');
      dt.setDate(dt.getDate() - 7);
      cur = dt.toISOString().slice(0, 10);
    }
    return streak;
  }

  function renderTreinos() {
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const hoje = today();
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const weeks = Array.from({ length: 12 }, (_, i) => weekKey(new Date(Date.now() - (11 - i) * 7 * 864e5).toISOString().slice(0, 10)));
    const vol = weeks.map((w) => sum(T.filter((t) => weekKey(t.data) === w), (t) => t.volume));
    const freq = weeks.map((w) => T.filter((t) => weekKey(t.data) === w).length);
    const streak = calcStreakSemanas(T);
    const metaSem = Number((st.saude || {}).metaTreinosSem) || 3;
    const tr30 = T.filter((t) => t.data >= d30 && t.data <= hoje).length;
    const mediaSem = sum(freq) / 12;

    // Distribuição por split/título
    const porSplit = {};
    T.forEach((t) => {
      const k = String(t.titulo || 'Outro').trim();
      porSplit[k] = (porSplit[k] || 0) + 1;
    });
    const donutSplit = buildDonutWidget(
      Object.entries(porSplit).map(([label, value]) => ({ label, value })).slice(0, 8),
      'Total',
      T.length + ' treinos'
    );

    // Exercícios detalhados (quando hevySync atualizado ou CSV importado salvou `detalhes`)
    const exMap = {};
    T.slice().reverse().forEach((t) => {
      (t.detalhes || []).forEach((ex) => {
        const nome = String(ex.n || ex.nome || '').trim();
        if (!nome) return;
        if (!exMap[nome]) exMap[nome] = [];
        exMap[nome].push({ data: t.data, max: Number(ex.max) || 0, rm: Number(ex.rm) || 0, s: Number(ex.s) || 0, vol: Number(ex.vol) || 0 });
      });
    });
    const exNames = Object.keys(exMap).sort((a, b) => exMap[b].length - exMap[a].length);
    if (exNames.length && (!exSelecionado || !exMap[exSelecionado])) exSelecionado = exNames[0];

    const cVol = chartBox(250);
    const cEx = chartBox(240);

    let exCard = null;
    if (exNames.length) {
      const pts = exMap[exSelecionado] || [];
      const prCarga = Math.max(...pts.map((p) => p.max), 0);
      const prRm = Math.max(...pts.map((p) => p.rm), 0);
      const firstPt = pts[0], lastPt = pts[pts.length - 1];
      const deltaCarga = firstPt && lastPt ? lastPt.max - firstPt.max : 0;
      exCard = section('Evolução de carga por exercício (Hevy)', [
        h('select', { onchange: (e) => { exSelecionado = e.target.value; render(); } },
          exNames.map((n) => h('option', { value: n, selected: n === exSelecionado }, n + ' (' + exMap[n].length + '×)')))
      ],
        h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Recorde de carga (PR)'), h('div', { class: 'v' }, prCarga ? fmt1(prCarga) + ' kg' : 'peso corporal')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Melhor 1RM estimado'), h('div', { class: 'v' }, prRm ? fmt1(prRm) + ' kg' : '—')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Última carga'), h('div', { class: 'v' }, lastPt && lastPt.max ? fmt1(lastPt.max) + ' kg' : '—'), h('div', { class: 'sub-cell' }, lastPt ? fmtDate(lastPt.data) : '')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Progressão'), h('div', { class: 'v', style: 'color:' + (deltaCarga >= 0 ? 'var(--ok)' : 'var(--warn)') }, (deltaCarga > 0 ? '+' : '') + fmt1(deltaCarga) + ' kg'), h('div', { class: 'sub-cell' }, pts.length + ' sessões'))),
        cEx);
    } else {
      exCard = h('div', { class: 'banner' },
        h('b', {}, 'Evolução de cargas (PRs) pronta para ativar: '),
        'seus ', String(T.length), ' treinos já estão sincronizados no total de séries/volume. Atualize a função ', h('code', {}, 'hevySync_'),
        ' no Apps Script (ou importe o CSV do Hevy) e clique em ', h('b', {}, 'Sincronizar com Hevy'), ' para puxar também os exercícios e cargas de cada treino.');
    }

    // Tabela filtrável de sessões
    const tbodyWrap = h('div');
    const countLabel = h('span', { class: 'muted small' });
    function drawSessoes() {
      const q = normStr(treinoBusca);
      const list = T.filter((t) => {
        if (!q) return true;
        const exTxt = (t.detalhes || []).map((e) => e.n || e.nome || '').join(' ');
        return normStr((t.titulo || '') + ' ' + fmtDate(t.data) + ' ' + exTxt).includes(q);
      });
      countLabel.textContent = list.length + ' de ' + T.length + ' sessões';
      mount(tbodyWrap, table([
        { key: 'data', label: 'Data', fmt: fmtDate },
        { key: 'titulo', label: 'Treino', render: (r) => h('div', {},
          h('b', {}, r.titulo || 'Treino'),
          r.detalhes && r.detalhes.length
            ? h('span', { class: 'sub-cell' }, r.detalhes.slice(0, 4).map((e) => (e.n || e.nome) + (e.max ? ' (' + fmt1(e.max) + 'kg)' : '')).join(' · ') + (r.detalhes.length > 4 ? ' …' : ''))
            : null) },
        { key: 'exercicios', label: 'Exercícios', align: 'right' },
        { key: 'series', label: 'Séries', align: 'right' },
        { key: 'volume', label: 'Volume', align: 'right', fmt: (v) => v ? Math.round(v).toLocaleString('pt-BR') + ' kg' : '—' },
        { key: 'duracaoMin', label: 'Duração', align: 'right', fmt: (v) => (v ? v + ' min' : '—') }
      ], list.slice(0, 80), { onEdit: editTreino, empty: 'Nenhum treino encontrado.' }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', { type: 'search', placeholder: 'Buscar treino, data ou exercício…', value: treinoBusca, oninput: (e) => { treinoBusca = e.target.value; drawSessoes(); } }),
      h('span', { class: 'spacer' }),
      countLabel);

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Treinos (30 dias)', String(tr30), 'total registrado: ' + T.length + ' treinos', tr30 >= metaSem * 4 ? 'ok' : 'accent'),
        kpi('Média por semana', mediaSem.toLocaleString('pt-BR', { maximumFractionDigits: 1 }), 'últimas 12 sem. · sequência: ' + streak + (streak === 1 ? ' sem.' : ' sem.'), mediaSem >= metaSem ? 'ok' : 'warn'),
        kpi('Volume desta semana', Math.round(vol[11]).toLocaleString('pt-BR') + ' kg', 'semana anterior: ' + Math.round(vol[10]).toLocaleString('pt-BR') + ' kg'),
        kpi('Último treino', T[0] ? fmtDate(T[0].data) : '—', T[0] ? T[0].titulo + (T[0].duracaoMin ? ' · ' + T[0].duracaoMin + ' min' : '') : '')),
      h('div', { class: 'grid g2' },
        section('Volume e frequência semanal (12 sem.)', null, cVol),
        section('Distribuição de treinos', null, donutSplit.el)),
      exCard,
      section('Sessões registradas', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editTreino() }, '+ Manual'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: importarHevy }, 'Importar CSV'),
        h('button', { class: 'btn sm', type: 'button', onclick: (e) => busy(e.target, sincronizar) }, 'Sincronizar com Hevy')],
        h('p', { class: 'muted small', style: 'margin-top:0' }, 'Sincronização automática diária às 6h via API do Hevy (Hevy Pro). Clique em Sincronizar para atualizar agora.'),
        filterBar,
        tbodyWrap));

    drawSessoes();
    donutSplit.draw();

    const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
    chart(cVol.querySelector('canvas'), {
      type: 'bar',
      data: {
        labels: weeks.map(fmtDate),
        datasets: [
          { label: 'Volume (kg)', data: vol, yAxisID: 'y', borderRadius: 5 },
          { label: 'Treinos/sem.', data: freq, type: 'line', yAxisID: 'y1', tension: 0.25 }
        ]
      },
      options: {
        scales: {
          y: { position: 'left', title: { display: true, text: 'Volume (kg)', color: muted } },
          y1: { position: 'right', beginAtZero: true, suggestedMax: 5, grid: { drawOnChartArea: false }, ticks: { stepSize: 1, color: muted }, title: { display: true, text: 'Treinos', color: muted } }
        }
      }
    });

    if (exNames.length && exMap[exSelecionado]) {
      const pts = exMap[exSelecionado];
      chart(cEx.querySelector('canvas'), {
        type: 'line',
        data: {
          labels: pts.map((p) => fmtDate(p.data)),
          datasets: [
            { label: 'Carga máx. (kg)', data: pts.map((p) => p.max) },
            { label: '1RM estimado (kg)', data: pts.map((p) => p.rm), borderDash: [4, 4] }
          ]
        }
      });
    }
  }

  async function editTreino(row) {
    row = row || {};
    const detTxt = (row.detalhes || []).map((e) => (e.n || e.nome) + ': ' + e.s + ' séries · máx ' + fmt1(e.max) + ' kg (1RM ' + fmt1(e.rm) + ' kg)').join('\n');
    const fields = [
      { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
      { name: 'titulo', label: 'Treino', value: row.titulo, required: true },
      { name: 'exercicios', label: 'Exercícios', type: 'number', value: row.exercicios },
      { name: 'series', label: 'Séries', type: 'number', value: row.series },
      { name: 'volume', label: 'Volume (kg)', type: 'number', value: row.volume },
      { name: 'duracaoMin', label: 'Duração (min)', type: 'number', value: row.duracaoMin }
    ];
    if (detTxt) fields.push({ name: '_det', label: 'Exercícios registrados (somente leitura)', type: 'textarea', rows: Math.min(8, (row.detalhes || []).length + 1), value: detTxt, full: true });
    await form({
      title: row.id ? 'Editar treino' : 'Registrar treino',
      fields,
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v);
        delete out._det;
        upsert('saude_treinos', await S.tre.save(out));
        toast('Treino salvo.');
        render();
      },
      onDelete: row.id ? async () => { await S.tre.remove(row.id); drop('saude_treinos', row.id); toast('Treino removido.'); render(); } : null
    });
  }

  async function sincronizar() {
    const r = await D.api('hevySync');
    data.saude_treinos = await S.tre.list();
    const parts = [];
    if (r.novos) parts.push(r.novos + ' novos');
    if (r.atualizados) parts.push(r.atualizados + ' atualizados com exercícios');
    toast(parts.length ? 'Hevy sincronizado: ' + parts.join(', ') + '.' : 'Nada novo no Hevy.');
    render();
  }

  function parseHevyDate(s) {
    s = String(s || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[0];
    const months = { jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12 };
    m = /^(\d{1,2})\s+([A-Za-zç]{3})\w*\s+(\d{4})/.exec(s);
    if (m && months[m[2].toLowerCase()]) return m[3] + '-' + String(months[m[2].toLowerCase()]).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    const d = new Date(s); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  }
  function minutesBetween(a, b) {
    const pa = Date.parse(String(a).replace(',', '')), pb = Date.parse(String(b).replace(',', ''));
    return isFinite(pa) && isFinite(pb) && pb > pa ? Math.round((pb - pa) / 6e4) : '';
  }

  async function importarHevy() {
    await form({
      title: 'Importar treinos do Hevy (CSV)',
      submitLabel: 'Importar',
      fields: [{ name: 'arquivo', label: 'workout_data.csv', type: 'file', accept: '.csv', required: true, full: true, hint: 'Também preenche os exercícios e cargas (PRs) dos treinos já existentes.' }],
      onSubmit: async (v) => {
        const text = await D.fileToText(v.arquivo);
        const lines = text.replace(/\r/g, '').split('\n').filter(Boolean);
        const split = (l) => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
        const head = split(lines[0]).map((x) => x.trim().toLowerCase());
        const ix = (n) => head.indexOf(n);
        if (ix('title') < 0 || ix('start_time') < 0) throw new Error('Arquivo não parece ser o workout_data.csv do Hevy.');
        const sessions = {};
        lines.slice(1).forEach((l) => {
          const c = split(l);
          const key = c[ix('title')] + '|' + c[ix('start_time')];
          const s = sessions[key] || (sessions[key] = {
            titulo: c[ix('title')], data: parseHevyDate(c[ix('start_time')]),
            duracaoMin: minutesBetween(c[ix('start_time')], c[ix('end_time')]),
            exMap: {}, series: 0, volume: 0, chave: key
          });
          if (ix('set_type') >= 0 && /warm/i.test(c[ix('set_type')])) return;
          const exName = c[ix('exercise_title')] || 'Exercício';
          const kg = parseFloat(c[ix('weight_kg')]) || 0;
          const reps = parseFloat(c[ix('reps')]) || 0;
          const rm = kg > 0 ? (reps <= 1 ? kg : kg * (1 + Math.min(reps, 15) / 30)) : 0;
          const e = s.exMap[exName] || (s.exMap[exName] = { n: exName, s: 0, max: 0, rm: 0, vol: 0 });
          e.s += 1;
          if (kg > e.max) e.max = kg;
          if (rm > e.rm) e.rm = rm;
          e.vol += kg * reps;
          s.series += 1;
          s.volume += kg * reps;
        });

        const existing = data.saude_treinos || [];
        const byChave = {}, byDataTit = {};
        existing.forEach((t) => {
          if (t.chave) byChave[t.chave] = t;
          byDataTit[t.data + '|' + String(t.titulo || '').toLowerCase()] = t;
        });

        const toSave = [];
        let novos = 0, atualizados = 0;
        Object.values(sessions).forEach((s) => {
          if (!s.data) return;
          const detalhes = Object.values(s.exMap).map((e) => ({
            n: e.n, s: e.s, max: Math.round(e.max * 10) / 10, rm: Math.round(e.rm * 10) / 10, vol: Math.round(e.vol)
          }));
          const prev = byChave[s.chave] || byDataTit[s.data + '|' + String(s.titulo || '').toLowerCase()];
          if (prev) {
            if (!prev.detalhes || !prev.detalhes.length) {
              toSave.push(Object.assign({}, prev, { detalhes }));
              atualizados++;
            }
            return;
          }
          toSave.push({
            data: s.data, titulo: s.titulo, exercicios: detalhes.length,
            series: s.series, volume: Math.round(s.volume), duracaoMin: s.duracaoMin,
            chave: s.chave, detalhes
          });
          novos++;
        });
        if (toSave.length) (await S.tre.saveMany(toSave)).forEach((r) => upsert('saude_treinos', r));
        toast(novos + ' novos e ' + atualizados + ' enriquecidos com exercícios.');
        render();
      }
    });
  }

  /* ==================== 3. ANÁLISE ==================== */
  function renderAnalise() {
    const sa = st.saude || {};
    const B = sorted('Vinicius').map(enrichBal);
    const last = B[B.length - 1];
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const trMes = T.filter((t) => t.data >= d30).length;
    const metaSem = Number(sa.metaTreinosSem) || 3;

    const box = h('div', { class: 'ai-box' }, h('p', { class: 'muted' }, 'Usa todos os atributos da bioimpedância (peso, gordura %/kg, subcutânea, MME %/kg, massa muscular/magra, visceral, água %, proteína %, ossos, IMC, TMB, idade metabólica e horário/condição) + histórico e exercícios do Hevy para gerar recomendações detalhadas de treino, calorias/macros e hidratação.'));

    mount(view,
      section('Metas de saúde', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editMetas }, 'Editar metas')],
        h('div', { class: 'grid g4' },
          kpi('Altura', sa.altura ? sa.altura + ' cm' : '—', last && last._imc ? 'IMC atual ' + fmt1(last._imc) : ''),
          kpi('Meta de peso', sa.metaPeso ? fmt1(sa.metaPeso) + ' kg' : '—', last && sa.metaPeso ? 'atual ' + fmt1(last.peso) + ' kg (' + deltaStr(last.peso, sa.metaPeso, ' kg') + ')' : ''),
          kpi('Meta de gordura', sa.metaGordura ? fmt1(sa.metaGordura) + '%' : '—', last && sa.metaGordura && last.gordura != null ? 'atual ' + fmt1(last.gordura) + '% (' + deltaStr(last.gordura, sa.metaGordura, ' p.p.') + ')' : ''),
          kpi('Meta semanal', metaSem + ' treinos/sem.', 'últimos 30d: ' + (trMes / 4.3).toFixed(1).replace('.', ',') + '/sem.', trMes / 4.3 >= metaSem ? 'ok' : 'warn'))),
      section('Análise por IA', [h('button', { class: 'btn sm', type: 'button', onclick: () => analisar(box) }, 'Gerar análise')], box));
  }

  async function editMetas() {
    const sa = st.saude || {};
    await form({
      title: 'Metas de saúde',
      fields: [
        { name: 'altura', label: 'Altura (cm)', type: 'number', value: sa.altura },
        { name: 'metaPeso', label: 'Meta de peso (kg)', type: 'number', value: sa.metaPeso },
        { name: 'metaGordura', label: 'Meta de gordura (%)', type: 'number', value: sa.metaGordura },
        { name: 'metaTreinosSem', label: 'Meta de treinos por semana', type: 'number', value: sa.metaTreinosSem ?? 3 }
      ],
      onSubmit: async (v) => { st = await D.settings.set('personal', { saude: v }); toast('Metas salvas.'); render(); }
    });
  }

  function analisar(box) {
    const B = sorted('Vinicius').map(enrichBal).slice(-12);
    const TAll = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const T = TAll.slice(0, 20);
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const d90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    const tr30 = TAll.filter((t) => t.data >= d30).length;
    const tr90 = TAll.filter((t) => t.data >= d90).length;
    const streak = calcStreakSemanas(TAll);
    const sa = st.saude || {};

    // Resumo de progressão de cargas nos principais exercícios (quando `detalhes` existir)
    const exMap = {};
    TAll.slice().reverse().forEach((t) => {
      (t.detalhes || []).forEach((ex) => {
        const nome = String(ex.n || ex.nome || '').trim();
        if (!nome) return;
        if (!exMap[nome]) exMap[nome] = [];
        exMap[nome].push({ data: t.data, max: Number(ex.max) || 0, rm: Number(ex.rm) || 0, s: Number(ex.s) || 0 });
      });
    });
    const topEx = Object.keys(exMap)
      .sort((a, b) => exMap[b].length - exMap[a].length)
      .slice(0, 15)
      .map((n) => {
        const pts = exMap[n];
        const ini = pts[0], fim = pts[pts.length - 1];
        const pr = Math.max(...pts.map((p) => p.max), 0);
        return n + ' (' + pts.length + '×): ini ' + fmt1(ini.max) + 'kg → atual ' + fmt1(fim.max) + 'kg (PR ' + fmt1(pr) + 'kg, 1RM ' + fmt1(fim.rm) + 'kg)';
      });

    const balLinhas = B.map((b) => [
      b.data,
      'peso=' + fmt1(b.peso) + 'kg',
      'gord=' + fmt1(b.gordura) + '%/' + fmt1(b._gorduraKg) + 'kg',
      b.gorduraSubcutanea != null && b.gorduraSubcutanea !== '' ? 'subcut=' + fmt1(b.gorduraSubcutanea) + '%' : null,
      'MME=' + fmt1(b.mme) + 'kg/' + fmt1(b._mmePct) + '%',
      b.massaMuscular ? 'muscTotal=' + fmt1(b.massaMuscular) + 'kg' : null,
      b._massaMagra ? 'massaMagra=' + fmt1(b._massaMagra) + 'kg' : null,
      'visceral=' + fmt1(b.visceral),
      'agua=' + fmt1(b.agua) + '%',
      'proteina=' + fmt1(b.proteina) + '%',
      'ossos=' + fmt2(b.ossos) + 'kg',
      'IMC=' + fmt1(b._imc),
      'TMB=' + fmt1(b.metabolismo) + 'kcal',
      'idadeMet=' + (b.idadeMetabolica || '—'),
      [b.condicao, b.horario, b.obs].filter(Boolean).join(' ')
    ].filter(Boolean).join(' | ')).join('\n');

    const treinoLinhas = T.map((t) => {
      const base = [
        t.data,
        t.titulo,
        (t.exercicios || 0) + ' ex',
        (t.series || 0) + ' séries',
        Math.round(t.volume || 0) + ' kg',
        t.duracaoMin ? t.duracaoMin + ' min' : ''
      ].filter(Boolean).join(' | ');
      const det = (t.detalhes || []).length
        ? ' :: ' + t.detalhes.map((e) => (e.n || e.nome) + '(' + e.s + 's, máx ' + fmt1(e.max) + 'kg)').join(', ')
        : '';
      return base + det;
    }).join('\n');

    const prompt = [
      'Você é um educador físico e nutricionista esportivo experiente. Responda em português do Brasil, de forma objetiva, técnica mas prática, sem diagnóstico médico e sem inventar números que não estejam nos dados.',
      '',
      'PERFIL E METAS:',
      '- Altura: ' + (sa.altura || '?') + ' cm',
      '- Meta de peso: ' + (sa.metaPeso || 'não definida') + ' kg | Meta de gordura: ' + (sa.metaGordura || 'não definida') + '% | Meta de treinos: ' + (sa.metaTreinosSem || 3) + '/semana',
      '- Frequência real Hevy: ' + tr30 + ' treinos nos últimos 30 dias (' + (tr30 / 4.3).toFixed(1) + '/sem), ' + tr90 + ' nos últimos 90 dias (' + (tr90 / 12.8).toFixed(1) + '/sem), sequência atual: ' + streak + ' semanas.',
      '',
      'BIOIMPEDÂNCIA (ordem cronológica):',
      balLinhas || 'Sem medições.',
      '',
      'TREINOS RECENTES (Hevy):',
      treinoLinhas || 'Sem treinos.',
      topEx.length ? ('\nPROGRESSÃO NOS PRINCIPAIS EXERCÍCIOS:\n' + topEx.join('\n')) : '',
      '',
      'ENTREGUE A ANÁLISE ESTRUTURADA EM 5 BLOCOS:',
      '1. Diagnóstico real da composição corporal: tendência de gordura (kg e %), preservação/ganho de MME e massa magra, visceral, água %, proteína %, TMB e idade metabólica (descontando oscilações de horário/jejum).',
      '2. Estratégia nutricional avançada (calorias e macros): estime o TDEE a partir da TMB medida + frequência real de treinos; proponha alvo calórico diário, proteína (g/kg e g/dia), carboidratos (dia de treino vs descanso), gorduras, fibras e timing pré/pós-treino alinhados à meta.',
      '3. Protocolo de hidratação (água): meta diária em litros baseada no peso, no % de água corporal da balança e no tempo de treino; distribuição ao longo do dia, impacto na síntese proteica/performance e na precisão da bioimpedância.',
      '4. Análise dos treinos (Hevy): consistência, volume semanal, equilíbrio entre splits/grupos musculares e progressão de cargas/PRs (se houver exercícios detalhados).',
      '5. Plano de ação para as próximas 4 semanas: 4 a 5 ajustes concretos, mensuráveis e priorizados.'
    ].filter(Boolean).join('\n');

    D.askAI(prompt, box);
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
})();
