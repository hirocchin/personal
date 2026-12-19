/* Pessoal • Saúde (balança de bioimpedância e treinos do Hevy) */
(function () {
  const D = Dash;
  const { h, brl, kpi, table, form, section, chart, chartBox, sum, today, fmtDate, toast, busy } = D;
  void brl;
  const S = { bal: D.store('saude_balanca'), tre: D.store('saude_treinos') };
  let data = {}, st = {}, view, current = 'balanca', pessoa = 'Vinicius';
  const PESSOAS = ['Vinicius', 'Julia'];
  const quem = (b) => b.pessoa || 'Vinicius';

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Saúde'), h('p', { class: 'muted' }, 'Histórico da balança de bioimpedância e volume de treino do Hevy.'))),
      D.tabs([['balanca', 'Balança'], ['treinos', 'Treinos'], ['analise', 'Análise']], (k) => { current = k; render(); }),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('personal'), D.api('listMany', { cols: ['saude_balanca', 'saude_treinos'] })]);
    st = s; data = many.data;
    render();
  });

  function render() {
    if (!data.saude_balanca) return;
    ({ balanca: renderBalanca, treinos: renderTreinos, analise: renderAnalise })[current]();
  }
  document.addEventListener('themechange', () => render());

  const fmt1 = (v) => (v === '' || v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  const delta = (a, b) => { if (a === '' || b === '' || a == null || b == null) return ''; const d = Number(a) - Number(b); return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 1 }); };
  const sorted = (p) => (data.saude_balanca || []).filter((b) => quem(b) === (p || 'Vinicius')).sort((a, b) => String(a.data).localeCompare(String(b.data)));

  function renderBalanca() {
    const seletor = h('div', { class: 'row' }, PESSOAS.concat(['Comparar']).map((p) =>
      h('button', { class: 'btn sm ' + (p === pessoa ? '' : 'ghost'), type: 'button', onclick: () => { pessoa = p; render(); } }, p)));
    if (pessoa === 'Comparar') return renderComparar(seletor);
    const B = sorted(pessoa);
    const last = B[B.length - 1], prev = B[B.length - 2];
    const c1 = chartBox(260), c2 = chartBox(260);
    view.replaceChildren(
      seletor,
      h('div', { class: 'grid g4' },
        kpi('Peso', last ? fmt1(last.peso) + ' kg' : '—', prev ? delta(last.peso, prev.peso) + ' kg desde ' + fmtDate(prev.data) : ''),
        kpi('Gordura corporal', last ? fmt1(last.gordura) + '%' : '—', prev ? delta(last.gordura, prev.gordura) + ' p.p.' : ''),
        kpi('Músculo esquelético', last ? fmt1(last.mme) + ' kg' : '—', prev ? delta(last.mme, prev.mme) + ' kg' : ''),
        kpi('Gordura visceral', last ? fmt1(last.visceral) : '—', last ? fmtDate(last.data) : '')),
      h('div', { class: 'grid g2' }, section('Peso', null, c1), section('Composição', null, c2)),
      section('Medições de ' + pessoa, [h('button', { class: 'btn sm', type: 'button', onclick: () => editBal() }, 'Nova medição')],
        table([
          { key: 'data', label: 'Data', fmt: fmtDate },
          { key: 'peso', label: 'Peso (kg)', align: 'right', fmt: fmt1 },
          { key: 'gordura', label: 'Gordura %', align: 'right', fmt: fmt1 },
          { key: 'mme', label: 'Músculo (kg)', align: 'right', fmt: fmt1 },
          { key: 'visceral', label: 'Visceral', align: 'right', fmt: fmt1 },
          { key: 'agua', label: 'Água %', align: 'right', fmt: fmt1 },
          { key: 'metabolismo', label: 'TMB (kcal)', align: 'right', fmt: fmt1 },
          { key: 'foto', label: 'Foto', render: (r) => (r.fotoId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(r.fotoId)) }, 'Ver') : '—') }
        ], B.slice().reverse(), { onEdit: editBal, empty: 'Nenhuma medição de ' + pessoa + ' ainda.' })));
    const labels = B.map((b) => fmtDate(b.data));
    const metaPeso = pessoa === 'Vinicius' && st.saude && st.saude.metaPeso;
    chart(c1.querySelector('canvas'), { type: 'line', data: { labels, datasets: [{ label: 'Peso (kg)', data: B.map((b) => b.peso) }].concat(metaPeso ? [{ label: 'Meta', data: B.map(() => metaPeso), pointRadius: 0, borderDash: [4, 4] }] : []) } });
    chart(c2.querySelector('canvas'), { type: 'line', data: { labels, datasets: [{ label: 'Gordura %', data: B.map((b) => b.gordura) }, { label: 'Músculo (kg)', data: B.map((b) => b.mme) }] } });
  }

  /* Comparativo: cada pessoa como uma linha, no tempo real (datas diferentes não se perdem) */
  function renderComparar(seletor) {
    const ser = PESSOAS.map((p) => ({ p, B: sorted(p) }));
    const datas = Array.from(new Set(ser.flatMap((x) => x.B.map((b) => b.data)))).sort();
    const linha = (B, key) => datas.map((d) => { const b = B.find((x) => x.data === d); return b && b[key] !== '' && b[key] != null ? Number(b[key]) : null; });
    const boxes = [['peso', 'Peso (kg)'], ['gordura', 'Gordura corporal (%)'], ['mme', 'Músculo esquelético (kg)'], ['visceral', 'Gordura visceral']].map(([k, t]) => ({ k, t, box: chartBox(220) }));
    const ultimo = (B) => B[B.length - 1] || {};
    const primeiro = (B) => B[0] || {};
    view.replaceChildren(seletor,
      section('Resumo', null, table([
        { key: 'p', label: 'Pessoa' },
        { key: 'n', label: 'Medições', align: 'right' },
        { key: 'peso', label: 'Peso atual', align: 'right' },
        { key: 'dp', label: 'Δ peso', align: 'right' },
        { key: 'gord', label: 'Gordura atual', align: 'right' },
        { key: 'dg', label: 'Δ gordura', align: 'right' }
      ], ser.map(({ p, B }) => ({ p, n: B.length, peso: fmt1(ultimo(B).peso), dp: delta(ultimo(B).peso, primeiro(B).peso) || '—', gord: fmt1(ultimo(B).gordura), dg: delta(ultimo(B).gordura, primeiro(B).gordura) || '—' })))),
      h('div', { class: 'grid g2' }, boxes.map((b) => section(b.t, null, b.box))),
      h('p', { class: 'muted small' }, 'Os Δ contam da primeira à última medição de cada pessoa. Só Vinicius tem treinos registrados, então a comparação é de composição corporal.'));
    boxes.forEach((b) => chart(b.box.querySelector('canvas'), { type: 'line', data: { labels: datas.map(fmtDate), datasets: ser.map(({ p, B }) => ({ label: p, data: linha(B, b.k), spanGaps: true })) } }));
  }

  async function editBal(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar medição' : 'Nova medição', fields: [
        { name: 'pessoa', label: 'Pessoa', type: 'select', options: PESSOAS, value: row.pessoa || (pessoa === 'Comparar' ? 'Vinicius' : pessoa) },
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'condicao', label: 'Condição', type: 'select', options: ['Jejum matinal', 'Fora do jejum', 'Pós-treino'], value: row.condicao },
        { name: 'peso', label: 'Peso (kg)', type: 'number', value: row.peso, required: true },
        { name: 'gordura', label: 'Gordura corporal (%)', type: 'number', value: row.gordura },
        { name: 'mme', label: 'Massa muscular esquelética (kg)', type: 'number', value: row.mme },
        { name: 'visceral', label: 'Gordura visceral', type: 'number', value: row.visceral },
        { name: 'agua', label: 'Água (%)', type: 'number', value: row.agua },
        { name: 'proteina', label: 'Proteína (%)', type: 'number', value: row.proteina },
        { name: 'imc', label: 'IMC', type: 'number', value: row.imc },
        { name: 'metabolismo', label: 'Metabolismo basal (kcal)', type: 'number', value: row.metabolismo },
        { name: 'idadeMetabolica', label: 'Idade metabólica', type: 'number', value: row.idadeMetabolica },
        { name: 'ossos', label: 'Massa óssea (kg)', type: 'number', value: row.ossos },
        { name: 'foto', label: row.fotoId ? 'Trocar foto da balança' : 'Foto da balança (opcional)', type: 'file', accept: 'image/*', full: true, hint: 'A foto vai para 05_Pessoal/Registros/Balanca.' },
        { name: 'obs', label: 'Observação', type: 'textarea', value: row.obs, full: true }],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v);
        delete out.foto;
        if (v.foto) out.fotoId = (await D.upload('balanca', v.foto, { name: 'balanca_' + (v.pessoa || 'Vinicius').toLowerCase() + '_' + v.data + '.jpg' })).id;
        upsert('saude_balanca', await S.bal.save(out)); render();
      },
      onDelete: row.id ? async () => { await S.bal.remove(row.id); drop('saude_balanca', row.id); render(); } : null
    });
  }

  /* ---------- treinos ---------- */
  const weekKey = (iso) => { const d = new Date(iso + 'T12:00:00'); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0, 10); };

  function renderTreinos() {
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const hoje = today();
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const weeks = Array.from({ length: 12 }, (_, i) => weekKey(new Date(Date.now() - (11 - i) * 7 * 864e5).toISOString().slice(0, 10)));
    const vol = weeks.map((w) => sum(T.filter((t) => weekKey(t.data) === w), (t) => t.volume));
    const freq = weeks.map((w) => T.filter((t) => weekKey(t.data) === w).length);
    const c = chartBox(260);
    view.replaceChildren(
      h('div', { class: 'grid g4' },
        kpi('Treinos em 30 dias', String(T.filter((t) => t.data >= d30 && t.data <= hoje).length)),
        kpi('Média por semana', (sum(freq) / 12).toLocaleString('pt-BR', { maximumFractionDigits: 1 }), 'últimas 12 semanas'),
        kpi('Volume desta semana', Math.round(vol[11]).toLocaleString('pt-BR') + ' kg', 'semana anterior ' + Math.round(vol[10]).toLocaleString('pt-BR') + ' kg'),
        kpi('Último treino', T[0] ? fmtDate(T[0].data) : '—', T[0] ? T[0].titulo : '')),
      section('Volume semanal', null, c),
      section('Sessões', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editTreino() }, 'Registro manual'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: importarHevy }, 'Importar CSV'),
        h('button', { class: 'btn sm', type: 'button', onclick: (e) => busy(e.target, sincronizar) }, 'Sincronizar com Hevy')],
        h('p', { class: 'muted small' }, 'Os treinos do Hevy entram sozinhos uma vez por dia. O botão busca na hora. Treinos repetidos são ignorados.'),
        table([
          { key: 'data', label: 'Data', fmt: fmtDate }, { key: 'titulo', label: 'Treino' },
          { key: 'exercicios', label: 'Exercícios', align: 'right' }, { key: 'series', label: 'Séries', align: 'right' },
          { key: 'volume', label: 'Volume (kg)', align: 'right', fmt: (v) => Math.round(v || 0).toLocaleString('pt-BR') },
          { key: 'duracaoMin', label: 'Duração', align: 'right', fmt: (v) => (v ? v + ' min' : '—') }
        ], T.slice(0, 60), { onEdit: editTreino })));
    chart(c.querySelector('canvas'), { type: 'bar', data: { labels: weeks.map(fmtDate), datasets: [{ label: 'Volume (kg)', data: vol }] }, options: { plugins: { legend: { display: false } } } });
  }

  async function editTreino(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar treino' : 'Registrar treino', fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'titulo', label: 'Treino', value: row.titulo, required: true },
        { name: 'exercicios', label: 'Exercícios', type: 'number', value: row.exercicios },
        { name: 'series', label: 'Séries', type: 'number', value: row.series },
        { name: 'volume', label: 'Volume (kg)', type: 'number', value: row.volume },
        { name: 'duracaoMin', label: 'Duração (min)', type: 'number', value: row.duracaoMin }],
      onSubmit: async (v) => { upsert('saude_treinos', await S.tre.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.tre.remove(row.id); drop('saude_treinos', row.id); render(); } : null
    });
  }

  async function sincronizar() {
    const r = await D.api('hevySync');
    data.saude_treinos = await S.tre.list();
    toast(r.novos ? r.novos + ' treinos novos do Hevy.' : 'Nada novo no Hevy.');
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
      title: 'Importar treinos do Hevy', submitLabel: 'Importar', fields: [{ name: 'arquivo', label: 'workout_data.csv', type: 'file', accept: '.csv', required: true, full: true }],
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
          const s = sessions[key] || (sessions[key] = { titulo: c[ix('title')], data: parseHevyDate(c[ix('start_time')]), duracaoMin: minutesBetween(c[ix('start_time')], c[ix('end_time')]), ex: new Set(), series: 0, volume: 0, chave: key });
          if (ix('set_type') >= 0 && /warm/i.test(c[ix('set_type')])) return;
          s.ex.add(c[ix('exercise_title')]);
          s.series += 1;
          s.volume += (parseFloat(c[ix('weight_kg')]) || 0) * (parseFloat(c[ix('reps')]) || 0);
        });
        const known = new Set((data.saude_treinos || []).map((t) => t.chave));
        const novos = Object.values(sessions).filter((s) => s.data && !known.has(s.chave)).map((s) => ({ data: s.data, titulo: s.titulo, exercicios: s.ex.size, series: s.series, volume: Math.round(s.volume), duracaoMin: s.duracaoMin, chave: s.chave }));
        if (novos.length) (await S.tre.saveMany(novos)).forEach((r) => upsert('saude_treinos', r));
        toast(novos.length + ' treinos novos importados.');
        render();
      }
    });
  }

  /* ---------- análise ---------- */
  function renderAnalise() {
    const sa = st.saude || {};
    const box = h('div', { class: 'ai-box' }, h('p', { class: 'muted' }, 'A análise usa suas últimas medições e o volume de treino recente.'));
    view.replaceChildren(
      section('Metas', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editMetas }, 'Editar metas')],
        h('div', { class: 'grid g3' }, kpi('Altura', sa.altura ? sa.altura + ' cm' : '—'), kpi('Meta de peso', sa.metaPeso ? sa.metaPeso + ' kg' : '—'), kpi('Meta de gordura', sa.metaGordura ? sa.metaGordura + '%' : '—'))),
      section('Análise por IA', [h('button', { class: 'btn sm', type: 'button', onclick: () => analisar(box) }, 'Gerar análise')], box));
  }

  async function editMetas() {
    const sa = st.saude || {};
    await form({ title: 'Metas de saúde', fields: [
      { name: 'altura', label: 'Altura (cm)', type: 'number', value: sa.altura },
      { name: 'metaPeso', label: 'Meta de peso (kg)', type: 'number', value: sa.metaPeso },
      { name: 'metaGordura', label: 'Meta de gordura (%)', type: 'number', value: sa.metaGordura }],
    onSubmit: async (v) => { st = await D.settings.set('personal', { saude: v }); render(); } });
  }

  function analisar(box) {
    const B = sorted().slice(-10);
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data))).slice(0, 20);
    const sa = st.saude || {};
    const prompt = 'Você é um educador físico e nutricionista esportivo. Escreva em português do Brasil, de forma objetiva, sem diagnóstico médico. ' +
      'Altura ' + (sa.altura || '?') + ' cm. Metas: peso ' + (sa.metaPeso || '?') + ' kg, gordura ' + (sa.metaGordura || '?') + '%. ' +
      'Medições (data, peso kg, gordura %, músculo kg, visceral, condição): ' + B.map((b) => [b.data, b.peso, b.gordura, b.mme, b.visceral, b.condicao].join(' / ')).join('; ') + '. ' +
      'Treinos recentes (data, treino, séries, volume kg): ' + T.map((t) => [t.data, t.titulo, t.series, t.volume].join(' / ')).join('; ') + '. ' +
      'Diga a tendência real (considerando que medições fora do jejum oscilam), o que está funcionando, e 4 ajustes práticos de treino e alimentação para as próximas 4 semanas. Não invente números.';
    D.askAI(prompt, box);
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
})();
