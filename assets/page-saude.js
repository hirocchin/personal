/* Pessoal • Saúde (bioimpedância completa + meta de MME, Treinos do mês atual com músculos treinados, Histórico clicável por mês e análise IA) */
(function () {
  const D = Dash;
  const { h, kpi, table, form, section, chart, chartBox, sum, ym, today, monthLabel, fmtDate, toast, busy } = D;
  const S = { bal: D.store('saude_balanca'), tre: D.store('saude_treinos') };

  let data = {}, st = {}, view, current = 'balanca', pessoa = 'Vinicius';
  let treinoBusca = '';
  let exSelecionado = '';
  let histMesAberto = null; // 'YYYY-MM' selecionado na aba Histórico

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

  /** Escurece um hex para criar o tom mais escuro correspondente da linha de meta */
  function darkenHex(hex, factor) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return hex || '#1c7d5c';
    const f = 1 - (factor ?? 0.36);
    const n = parseInt(m[1], 16);
    const r = Math.max(0, Math.round(((n >> 16) & 255) * f));
    const g = Math.max(0, Math.round(((n >> 8) & 255) * f));
    const b = Math.max(0, Math.round((n & 255) * f));
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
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
    return Object.assign({}, b, { _gorduraKg: gorduraKg, _massaMagra: massaMagra, _mmePct: mmePct, _imc: imc });
  }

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
    if (/julia/i.test(p || '')) {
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

  /* ==================== CLASSIFICADOR DE MÚSCULOS TREINADOS (HEVY) ==================== */
  const MUSCLE_ORDER = ['Peito', 'Costas', 'Pernas', 'Ombros', 'Bíceps', 'Tríceps', 'Core', 'Cardio'];

  function classificarExercicio(nome) {
    const n = normStr(nome);
    if (/cardio|run|corrida|esteira|treadmill|bike|bicicleta|elliptical|rowing|erg|pular corda|jump rope|caminhada|walk/.test(n)) return 'Cardio';
    if (/crunch|plank|prancha|abdom|sit up|leg raise|hanging|woodchop|pallof|core|dead bug|russian twist|hollow/.test(n)) return 'Core';
    if (/tricep|pushdown|skullcrusher|frances|corda.*tric|testa|kickback|dip|mergulho|paralela|close grip bench/.test(n)) return 'Tríceps';
    if (/bicep|rosca|curl|hammer|martelo|scott|preacher|concentration/.test(n)) return 'Bíceps';
    if (/shoulder|ombro|deltoid|lateral raise|elevacao lateral|elevacao frontal|front raise|overhead press|desenvolvimento|arnold|face pull|rear delt|crucifixo inverso|shrug|encolhimento/.test(n)) return 'Ombros';
    if (/bench|supino|chest|peito|peitoral|fly|crucifixo|pec deck|voador|push up|flexao|crossover/.test(n)) return 'Peito';
    if (/pulldown|puxada|pull up|barra fixa|chin up|row|remada|lat |dorsal|deadlift|levantamento terra|serrote|pullover|back extension|hiperextensao|lombar/.test(n)) return 'Costas';
    if (/squat|agachamento|leg press|lunge|afundo|bulgar|extensora|leg extension|flexora|leg curl|stiff|rdl|romanian|hip thrust|elevacao pelvica|glute|gluteo|calf|panturrilha|adutor|abdutor|hack|goblet|step up/.test(n)) return 'Pernas';
    return 'Outros';
  }

  /** Calcula séries por grupo muscular para uma lista de treinos (usa exercícios reais se existirem; senão estima pelo split) */
  function agregarMusculos(treinos) {
    const counts = {};
    let usandoReais = 0, usandoEst = 0;
    treinos.forEach((t) => {
      if (Array.isArray(t.detalhes) && t.detalhes.length) {
        usandoReais++;
        t.detalhes.forEach((ex) => {
          const g = classificarExercicio(ex.n || ex.nome || '');
          counts[g] = (counts[g] || 0) + (Number(ex.s) || 0);
        });
      } else {
        usandoEst++;
        const s = Number(t.series) || 0;
        const tit = normStr(t.titulo || '');
        if (!s) return;
        const add = (g, frac) => { counts[g] = (counts[g] || 0) + s * frac; };
        if (/push|\b(a)\b/.test(tit) && !/full/.test(tit)) { add('Peito', 0.45); add('Ombros', 0.3); add('Tríceps', 0.25); }
        else if (/pull|\b(b)\b/.test(tit) && !/full/.test(tit)) { add('Costas', 0.55); add('Bíceps', 0.3); add('Ombros', 0.15); }
        else if (/leg|perna|\b(c)\b/.test(tit)) { add('Pernas', 0.85); add('Core', 0.15); }
        else if (/upper/.test(tit)) { add('Peito', 0.25); add('Costas', 0.25); add('Ombros', 0.2); add('Bíceps', 0.15); add('Tríceps', 0.15); }
        else if (/lower/.test(tit)) { add('Pernas', 0.85); add('Core', 0.15); }
        else if (/core|cardio|\b(d)\b/.test(tit)) { add('Core', 0.55); add('Cardio', 0.45); }
        else if (/full/.test(tit)) { add('Pernas', 0.28); add('Costas', 0.22); add('Peito', 0.2); add('Ombros', 0.12); add('Bíceps', 0.09); add('Tríceps', 0.09); }
        else { add('Outros', 1); }
      }
    });
    const entries = Object.entries(counts)
      .map(([label, val]) => ({ label, val: Math.round(val) }))
      .filter((e) => e.val > 0)
      .sort((a, b) => b.val - a.val);
    return { entries, usandoReais, usandoEst };
  }

  function buildDonutWidget(entries, centerLabel, centerValue, unitSing, unitPlur) {
    const valid = entries
      .map((e) => ({ label: e.label, value: Number(e.value ?? e.val) || 0 }))
      .filter((e) => e.value > 0)
      .sort((a, b) => b.value - a.value);
    if (!valid.length) return { el: h('p', { class: 'muted empty-line' }, 'Sem dados suficientes neste período.'), draw: () => {} };
    const colors = paletteColors();
    const sliceColor = (e, idx) => (e.label === 'Outros' ? '#8b97a8' : colors[idx % colors.length]);
    const total = sum(valid, (e) => e.value);
    const uS = unitSing || 'item';
    const uP = unitPlur || (uS + 's');
    const canvas = h('canvas');
    const stage = h('div', { class: 'donut-stage' },
      canvas,
      h('div', { class: 'donut-center' },
        h('span', { class: 'donut-center-label' }, centerLabel),
        h('span', { class: 'donut-center-val' }, centerValue || String(total))));
    const legend = h('div', { class: 'donut-legend' }, valid.map((e, idx) =>
      h('div', { class: 'donut-row' },
        h('span', { class: 'dot', style: 'background:' + sliceColor(e, idx) }),
        h('span', { class: 'donut-row-name', title: e.label }, e.label),
        h('span', { class: 'donut-row-val' }, e.value + ' ' + (e.value === 1 ? uS : uP)),
        h('span', { class: 'donut-row-pct' }, Math.round(e.value / total * 100) + '%'))));
    const el = h('div', { class: 'donut-layout' }, stage, legend);
    const draw = () => {
      chart(canvas, {
        type: 'doughnut',
        data: {
          labels: valid.map((e) => e.label),
          datasets: [{
            data: valid.map((e) => e.value),
            backgroundColor: valid.map((e, i) => sliceColor(e, i)),
            hoverOffset: 4
          }]
        },
        options: { cutout: '66%', plugins: { legend: { display: false } } }
      });
    };
    return { el, draw };
  }

  function buildExerciseProgressWidget(allT, onSelect) {
    const exMap = {};
    allT.slice().reverse().forEach((t) => {
      (t.detalhes || []).forEach((ex) => {
        const nome = String(ex.n || ex.nome || '').trim();
        if (!nome) return;
        if (!exMap[nome]) exMap[nome] = [];
        exMap[nome].push({ data: t.data, max: Number(ex.max) || 0, rm: Number(ex.rm) || 0, s: Number(ex.s) || 0 });
      });
    });
    const exNames = Object.keys(exMap).sort((a, b) => exMap[b].length - exMap[a].length);
    if (exNames.length && (!exSelecionado || !exMap[exSelecionado])) exSelecionado = exNames[0];

    const cEx = chartBox(235);
    let el = null;
    if (exNames.length) {
      const pts = exMap[exSelecionado] || [];
      const prCarga = Math.max(...pts.map((p) => p.max), 0);
      const prRm = Math.max(...pts.map((p) => p.rm), 0);
      const firstPt = pts[0], lastPt = pts[pts.length - 1];
      const deltaCarga = firstPt && lastPt ? lastPt.max - firstPt.max : 0;
      el = section('Evolução de carga por exercício (Hevy)', [
        h('select', { onchange: (e) => { exSelecionado = e.target.value; onSelect(); } },
          exNames.map((n) => h('option', { value: n, selected: n === exSelecionado }, n + ' (' + exMap[n].length + '×)')))
      ],
        h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Recorde de carga (PR)'), h('div', { class: 'v' }, prCarga ? fmt1(prCarga) + ' kg' : 'peso corporal')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Melhor 1RM estimado'), h('div', { class: 'v' }, prRm ? fmt1(prRm) + ' kg' : '—')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Última carga'), h('div', { class: 'v' }, lastPt && lastPt.max ? fmt1(lastPt.max) + ' kg' : '—'), h('div', { class: 'sub-cell' }, lastPt ? fmtDate(lastPt.data) : '')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Progressão'), h('div', { class: 'v', style: 'color:' + (deltaCarga >= 0 ? 'var(--ok)' : 'var(--warn)') }, (deltaCarga > 0 ? '+' : '') + fmt1(deltaCarga) + ' kg'), h('div', { class: 'sub-cell' }, pts.length + ' sessões'))),
        cEx);
    } else if (allT.length) {
      el = h('div', { class: 'banner' },
        h('b', {}, 'Evolução de cargas (PRs) pronta para ativar: '),
        'seus ', String(allT.length), ' treinos já estão sincronizados no total de séries/volume. Atualize a função ', h('code', {}, 'hevySync_'),
        ' no Apps Script (ou importe o CSV do Hevy) e clique em ', h('b', {}, 'Sincronizar com Hevy'), ' para puxar também os exercícios e cargas de cada treino.');
    }

    const draw = () => {
      if (!exNames.length || !exMap[exSelecionado]) return;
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
    };
    return { el, draw };
  }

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

  const TABS = [
    ['balanca', 'Balança'],
    ['treinos', 'Treinos (mês atual)'],
    ['historico', 'Histórico'],
    ['analise', 'Análise']
  ];

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Saúde'),
          h('p', { class: 'muted' }, 'Bioimpedância completa, treinos do mês atual, músculos trabalhados, histórico mensal e análise por IA.'))),
      D.tabs(TABS, (k) => { current = k; render(); }),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', { cols: ['saude_balanca', 'saude_treinos'] })
    ]);
    st = s;
    data = many.data || {};
    render();
  });

  function render() {
    if (!data.saude_balanca) return;
    ({ balanca: renderBalanca, treinos: renderTreinos, historico: renderHistorico, analise: renderAnalise })[current]();
  }
  document.addEventListener('themechange', () => render());

  function alturaEfetiva(B, sa) {
    return Number((sa && sa.altura) || 0) || Number(((B || []).find((x) => Number(x.altura) > 0) || {}).altura) || 0;
  }

  /** Meta automática de MME para perfil lean shredded (~48% do peso atlético IMC 24 para a altura) quando ainda não personalizada */
  function metaMmeEfetiva(B, sa) {
    if (sa && Number(sa.metaMme) > 0) return { val: Number(sa.metaMme), auto: false };
    const alt = alturaEfetiva(B, sa);
    if (!alt) return { val: 0, auto: false };
    const pesoAtletico = Math.pow(alt / 100, 2) * 24;
    return { val: Math.round(pesoAtletico * 0.48 * 2) / 2, auto: true };
  }

  /* ==================== 1. BALANÇA (BIOIMPEDÂNCIA + META MME) ==================== */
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
    const mmeInfo = pessoa === 'Vinicius' ? metaMmeEfetiva(B, sa) : { val: 0, auto: false };
    const metaMme = mmeInfo.val;

    const c1 = chartBox(260), c2 = chartBox(260);
    const fGord = last ? faixaGordura(last.gordura, pessoa) : null;
    const fVisc = last ? faixaVisceral(last.visceral) : null;
    const fImc = last ? faixaIMC(last._imc) : null;
    const fAgua = last ? faixaAgua(last.agua) : null;
    const fProt = last ? faixaProteina(last.proteina) : null;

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
          kvBox('Músculo esquelético', last.mme != null ? fmt1(last.mme) + ' kg' : '—', (last._mmePct != null ? fmt1(last._mmePct) + '% do peso' : '') + (metaMme ? ' · meta ' + fmt1(metaMme) + ' kg' : '')),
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
        kpi('Músculo esquelético (MME)', last && last.mme != null ? fmt1(last.mme) + ' kg' : '—',
          (last && last._mmePct != null ? fmt1(last._mmePct) + '%' : '') + (dMmePrev ? ' · ' + dMmePrev : '') + (metaMme ? ' · meta ' + fmt1(metaMme) + ' kg' : ''),
          metaMme && last && last.mme >= metaMme ? 'ok' : (last && prev && deltaNum(last.mme, prev.mme) >= 0 ? 'ok' : '')),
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
      const cols = paletteColors();
      const corPeso = cols[0];
      const corMme = cols[1];
      const corGord = cols[2];
      const corMuscTot = cols[5];

      const ds1 = [{ label: 'Peso (kg)', data: B.map((b) => b.peso), color: corPeso }];
      if (metaPeso) ds1.push({ label: 'Meta peso', data: B.map(() => metaPeso), color: darkenHex(corPeso, 0.36), pointRadius: 0, borderDash: [5, 4] });
      if (B.some((b) => b.massaMuscular)) ds1.push({ label: 'Massa muscular total (kg)', data: B.map((b) => b.massaMuscular || null), color: corMuscTot, spanGaps: true });
      if (B.some((b) => b.mme != null && b.mme !== '')) ds1.push({ label: 'Músculo esquelético — MME (kg)', data: B.map((b) => b.mme ?? null), color: corMme, spanGaps: true });
      if (metaMme) ds1.push({ label: 'Meta MME', data: B.map(() => metaMme), color: darkenHex(corMme, 0.34), pointRadius: 0, borderDash: [5, 4] });
      chart(c1.querySelector('canvas'), { type: 'line', data: { labels, datasets: ds1 } });

      const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
      const ds2 = [
        { label: 'Gordura (%)', data: B.map((b) => b.gordura ?? null), color: corGord, yAxisID: 'y', spanGaps: true }
      ];
      if (metaGord) ds2.push({ label: 'Meta gordura (%)', data: B.map(() => metaGord), color: darkenHex(corGord, 0.34), yAxisID: 'y', pointRadius: 0, borderDash: [5, 4] });
      ds2.push({ label: 'Músculo esquelético (kg)', data: B.map((b) => b.mme ?? null), color: corMme, yAxisID: 'y1', spanGaps: true });
      if (metaMme) ds2.push({ label: 'Meta MME', data: B.map(() => metaMme), color: darkenHex(corMme, 0.34), yAxisID: 'y1', pointRadius: 0, borderDash: [5, 4] });
      chart(c2.querySelector('canvas'), {
        type: 'line',
        data: { labels, datasets: ds2 },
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
    const boxes = [['peso', 'Peso (kg)'], ['gordura', 'Gordura corporal (%)'], ['mme', 'Músculo esquelético (kg)'], ['visceral', 'Gordura visceral']].map(([k, t]) => ({ k, t, box: chartBox(220) }));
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
      h('div', { class: 'grid g2' }, boxes.map((b) => section(b.t, null, b.box))));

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
        { name: 'imc', label: 'IMC', type: 'number', value: row.imc, hint: 'Se vazio, calcula pela altura.' },
        { name: 'metabolismo', label: 'Metabolismo basal — TMB (kcal)', type: 'number', value: row.metabolismo },
        { name: 'idadeMetabolica', label: 'Idade metabólica (anos)', type: 'number', value: row.idadeMetabolica },
        { name: 'foto', label: row.fotoId ? 'Trocar foto da balança' : 'Foto / print da balança (opcional)', type: 'file', accept: 'image/*', full: true, hint: 'Salvo em 05_Pessoal/Registros/Balanca.' },
        { name: 'obs', label: 'Observação', type: 'textarea', value: row.obs, full: true }
      ],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v);
        delete out.foto; delete out._gorduraKg; delete out._massaMagra; delete out._mmePct; delete out._imc;
        const p = Number(out.peso) || 0;
        if ((out.gorduraKg === '' || out.gorduraKg == null) && p > 0 && out.gordura !== '' && out.gordura != null) out.gorduraKg = Math.round(p * Number(out.gordura)) / 100;
        if ((out.mmePct === '' || out.mmePct == null) && p > 0 && out.mme !== '' && out.mme != null) out.mmePct = Math.round((Number(out.mme) / p) * 1000) / 10;
        const alt = Number(out.altura) || (out.pessoa === 'Vinicius' ? Number((st.saude || {}).altura) : 0);
        if ((out.imc === '' || out.imc == null) && p > 0 && alt > 0) out.imc = Math.round((p / Math.pow(alt / 100, 2)) * 10) / 10;
        if (v.foto) out.fotoId = (await D.upload('balanca', v.foto, { name: 'balanca_' + (v.pessoa || 'Vinicius').toLowerCase() + '_' + v.data + '.jpg' })).id;
        upsert('saude_balanca', await S.bal.save(out));
        toast('Medição salva.');
        render();
      },
      onDelete: row.id ? async () => { await S.bal.remove(row.id); drop('saude_balanca', row.id); toast('Medição removida.'); render(); } : null
    });
  }

  /* ==================== 2. TREINOS (MÊS ATUAL + MÚSCULOS EM DONUT + SEMANAL + PRs) ==================== */
  function renderTreinos() {
    const mesAtual = ym(today());
    const allT = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const T = allT.filter((t) => ym(t.data) === mesAtual);
    const metaSem = Number((st.saude || {}).metaTreinosSem) || 3;
    const streak = calcStreakSemanas(allT);

    // Métricas semanais (últimas 12 semanas) — preservadas da visão anterior
    const weeks = Array.from({ length: 12 }, (_, i) => weekKey(new Date(Date.now() - (11 - i) * 7 * 864e5).toISOString().slice(0, 10)));
    const volSem = weeks.map((w) => sum(allT.filter((t) => weekKey(t.data) === w), (t) => t.volume));
    const freqSem = weeks.map((w) => allT.filter((t) => weekKey(t.data) === w).length);
    const mediaSem = sum(freqSem) / 12;

    const seriesMes = sum(T, (t) => t.series);
    const volMes = sum(T, (t) => t.volume);
    const durMes = sum(T, (t) => t.duracaoMin);
    const musc = agregarMusculos(T);
    const totalSeriesMusc = sum(musc.entries, (e) => e.val);

    // Gráfico redondo (donut) de músculos treinados no mês com legenda fixa ao lado
    const donutMusc = buildDonutWidget(
      musc.entries.map((e) => ({ label: e.label, value: e.val })),
      'Séries',
      totalSeriesMusc + ' séries',
      'série',
      'séries'
    );

    // Gráfico redondo (donut) de distribuição por tipo de treino no mês com legenda fixa ao lado
    const porSplit = {};
    T.forEach((t) => {
      const k = String(t.titulo || 'Outro').trim();
      porSplit[k] = (porSplit[k] || 0) + 1;
    });
    const donutSplit = buildDonutWidget(
      Object.entries(porSplit).map(([label, value]) => ({ label, value })).slice(0, 8),
      monthLabel(mesAtual),
      T.length + (T.length === 1 ? ' treino' : ' treinos'),
      'treino',
      'treinos'
    );

    const cVol = chartBox(250);
    const cSess = chartBox(250);
    const exWidget = buildExerciseProgressWidget(allT, () => renderTreinos());
    const ult = T[0] || allT[0];

    // Tabela filtrável de sessões do mês atual
    const tbodyWrap = h('div');
    const countLabel = h('span', { class: 'muted small' });
    function drawSessoes() {
      const q = normStr(treinoBusca);
      const list = T.filter((t) => {
        if (!q) return true;
        const exTxt = (t.detalhes || []).map((e) => e.n || e.nome || '').join(' ');
        return normStr((t.titulo || '') + ' ' + fmtDate(t.data) + ' ' + exTxt).includes(q);
      });
      countLabel.textContent = list.length + ' de ' + T.length + (T.length === 1 ? ' sessão' : ' sessões');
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
      ], list, { onEdit: editTreino, empty: T.length ? 'Nenhum treino encontrado para essa busca.' : 'Nenhum treino registrado ainda em ' + monthLabel(mesAtual) + '. Meses anteriores ficam na aba Histórico.' }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', { type: 'search', placeholder: 'Buscar treino, data ou exercício…', value: treinoBusca, oninput: (e) => { treinoBusca = e.target.value; drawSessoes(); } }),
      h('span', { class: 'spacer' }),
      countLabel);

    mount(view,
      h('div', { class: 'summary-strip' },
        h('span', { class: 'summary-chip' }, 'Mês exibido: ', h('b', {}, monthLabel(mesAtual))),
        h('span', { class: 'summary-chip' }, 'Séries no mês: ', h('b', {}, String(seriesMes)), T.length ? ' (média ' + Math.round(seriesMes / T.length) + '/treino)' : ''),
        durMes ? h('span', { class: 'summary-chip' }, 'Tempo no mês: ', h('b', {}, (Math.round(durMes / 60 * 10) / 10).toLocaleString('pt-BR') + ' h')) : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editTreino() }, '+ Manual'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: importarHevy }, 'Importar CSV'),
        h('button', { class: 'btn sm', type: 'button', onclick: (e) => busy(e.target, sincronizar) }, 'Sincronizar com Hevy')),
      h('div', { class: 'grid g4' },
        kpi('Treinos em ' + monthLabel(mesAtual), String(T.length), 'meta ~' + Math.round(metaSem * 4) + '/mês · total geral: ' + allT.length, T.length >= metaSem * 4 ? 'ok' : 'accent'),
        kpi('Média por semana', mediaSem.toLocaleString('pt-BR', { maximumFractionDigits: 1 }), 'últimas 12 sem. · sequência: ' + streak + (streak === 1 ? ' sem.' : ' sem.'), mediaSem >= metaSem ? 'ok' : 'warn'),
        kpi('Volume desta semana', Math.round(volSem[11]).toLocaleString('pt-BR') + ' kg', 'sem. ant.: ' + Math.round(volSem[10]).toLocaleString('pt-BR') + ' kg · mês: ' + Math.round(volMes).toLocaleString('pt-BR') + ' kg'),
        kpi('Último treino', ult ? fmtDate(ult.data) : '—', ult ? ult.titulo + (ult.duracaoMin ? ' · ' + ult.duracaoMin + ' min' : '') : 'sem treinos registrados')),
      h('div', { class: 'grid g2' },
        section('Músculos treinados em ' + monthLabel(mesAtual), [
          musc.usandoEst > 0 && !musc.usandoReais ? h('span', { class: 'tag warn' }, 'estimado pelo split') : h('span', { class: 'tag ok' }, 'exercícios Hevy')
        ],
          donutMusc.el,
          musc.usandoEst > 0 && !musc.usandoReais
            ? h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Clique em "Sincronizar com Hevy" (com o backend atualizado) para contar exatamente as séries de cada exercício.')
            : null),
        section('Distribuição de treinos (' + monthLabel(mesAtual) + ')', null, donutSplit.el)),
      h('div', { class: 'grid g2' },
        section('Volume e frequência semanal (12 sem.)', null, cVol),
        section('Volume por sessão (' + monthLabel(mesAtual) + ')', null, T.length ? cSess : h('p', { class: 'muted empty-line' }, 'Nenhum treino registrado em ' + monthLabel(mesAtual) + ' ainda.'))),
      exWidget.el,
      section('Sessões registradas em ' + monthLabel(mesAtual), [
        h('span', { class: 'tag' }, T.length + (T.length === 1 ? ' sessão' : ' sessões'))
      ],
        h('p', { class: 'muted small', style: 'margin-top:0' }, 'Sincronização automática diária às 6h via API do Hevy (Hevy Pro). Meses anteriores ficam organizados na aba Histórico.'),
        filterBar,
        tbodyWrap));

    drawSessoes();
    donutMusc.draw();
    donutSplit.draw();
    exWidget.draw();

    const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
    chart(cVol.querySelector('canvas'), {
      type: 'bar',
      data: {
        labels: weeks.map(fmtDate),
        datasets: [
          { label: 'Volume (kg)', data: volSem, yAxisID: 'y', borderRadius: 5 },
          { label: 'Treinos/sem.', data: freqSem, type: 'line', yAxisID: 'y1', tension: 0.25 }
        ]
      },
      options: {
        scales: {
          y: { position: 'left', title: { display: true, text: 'Volume (kg)', color: muted } },
          y1: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { stepSize: 1, color: muted }, title: { display: true, text: 'Treinos', color: muted } }
        }
      }
    });

    if (T.length) {
      const crono = T.slice().reverse();
      chart(cSess.querySelector('canvas'), {
        type: 'bar',
        data: {
          labels: crono.map((t) => fmtDate(t.data).slice(0, 5) + ' · ' + (t.titulo || '').slice(0, 12)),
          datasets: [{ label: 'Volume (kg)', data: crono.map((t) => Math.round(t.volume || 0)), borderRadius: 6 }]
        },
        options: { plugins: { legend: { display: false } } }
      });
    }
  }

  /* ==================== 3. HISTÓRICO (EVOLUÇÃO POR MÊS CLICÁVEL + PRs) ==================== */
  function renderHistorico() {
    const allT = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const mesesMap = {};
    allT.forEach((t) => {
      const m = ym(t.data);
      if (!m) return;
      (mesesMap[m] = mesesMap[m] || []).push(t);
    });
    const meses = Object.keys(mesesMap).sort().reverse();
    const mesesCrono = meses.slice(0, 12).reverse();

    const resumoMeses = meses.map((m) => {
      const list = mesesMap[m];
      const musc = agregarMusculos(list);
      const durs = list.map((x) => Number(x.duracaoMin) || 0).filter((v) => v > 0);
      return {
        mes: m,
        treinos: list.length,
        series: sum(list, (x) => x.series),
        volume: Math.round(sum(list, (x) => x.volume)),
        durMedia: durs.length ? Math.round(sum(durs) / durs.length) : 0,
        topMusc: musc.entries[0] ? musc.entries[0].label + ' (' + musc.entries[0].val + 's)' : '—'
      };
    });

    // Painel detalhado do mês clicado (com gráfico redondo de músculos + legenda fixa)
    let detalheMesEl = null;
    let donutDetMusc = null;
    if (histMesAberto && mesesMap[histMesAberto]) {
      const listM = mesesMap[histMesAberto];
      const mInfo = agregarMusculos(listM);
      const totSer = sum(mInfo.entries, (e) => e.val);
      donutDetMusc = buildDonutWidget(
        mInfo.entries.map((e) => ({ label: e.label, value: e.val })),
        'Séries',
        totSer + ' séries',
        'série',
        'séries'
      );
      detalheMesEl = section('Detalhes de ' + monthLabel(histMesAberto), [
        h('span', { class: 'tag info' }, listM.length + ' treinos · ' + sum(listM, (x) => x.series) + ' séries · ' + Math.round(sum(listM, (x) => x.volume)).toLocaleString('pt-BR') + ' kg'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { histMesAberto = null; renderHistorico(); } }, '✕ Fechar mês')
      ],
        h('div', { class: 'grid g2' },
          h('div', {},
            h('div', { class: 'split-heading' }, h('h3', {}, 'Músculos treinados em ' + monthLabel(histMesAberto))),
            donutDetMusc.el),
          h('div', {},
            h('div', { class: 'split-heading' }, h('h3', {}, 'Sessões do mês')),
            table([
              { key: 'data', label: 'Data', fmt: fmtDate },
              { key: 'titulo', label: 'Treino' },
              { key: 'series', label: 'Séries', align: 'right' },
              { key: 'volume', label: 'Volume', align: 'right', fmt: (v) => v ? Math.round(v).toLocaleString('pt-BR') + ' kg' : '—' }
            ], listM, { onEdit: editTreino }))));
    }

    const cEvol = chartBox(250);
    const exWidget = buildExerciseProgressWidget(allT, () => renderHistorico());

    mount(view,
      detalheMesEl,
      mesesCrono.length ? section('Evolução mensal (volume × quantidade de treinos)', [h('span', { class: 'tag' }, allT.length + ' treinos no total')], cEvol) : null,
      section('Histórico por mês (clique em um mês para abrir os detalhes)', null,
        table([
          { key: 'mes', label: 'Mês', render: (r) => h('b', {}, monthLabel(r.mes)) },
          { key: 'treinos', label: 'Treinos', align: 'right' },
          { key: 'series', label: 'Séries', align: 'right' },
          { key: 'volume', label: 'Volume total', align: 'right', fmt: (v) => v.toLocaleString('pt-BR') + ' kg' },
          { key: 'durMedia', label: 'Duração média', align: 'right', fmt: (v) => (v ? v + ' min' : '—') },
          { key: 'topMusc', label: 'Músculo destaque', render: (r) => h('span', { class: 'tag info' }, r.topMusc) },
          { key: 'abrir', label: '', align: 'right', render: (r) => h('button', {
            class: 'btn sm ' + (histMesAberto === r.mes ? '' : 'ghost'),
            type: 'button',
            onclick: () => { histMesAberto = (histMesAberto === r.mes ? null : r.mes); renderHistorico(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
          }, histMesAberto === r.mes ? 'Aberto' : 'Abrir mês →') }
        ], resumoMeses, { empty: 'Nenhum treino registrado ainda.' })),
      exWidget.el);

    if (donutDetMusc) donutDetMusc.draw();
    exWidget.draw();

    if (mesesCrono.length) {
      const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#8b97a8';
      chart(cEvol.querySelector('canvas'), {
        type: 'bar',
        data: {
          labels: mesesCrono.map(monthLabel),
          datasets: [
            { label: 'Volume (kg)', data: mesesCrono.map((m) => Math.round(sum(mesesMap[m], (x) => x.volume))), yAxisID: 'y', borderRadius: 6 },
            { label: 'Treinos/mês', data: mesesCrono.map((m) => mesesMap[m].length), type: 'line', yAxisID: 'y1', tension: 0.25 }
          ]
        },
        options: {
          scales: {
            y: { position: 'left', title: { display: true, text: 'Volume (kg)', color: muted } },
            y1: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { stepSize: 2, color: muted }, title: { display: true, text: 'Treinos', color: muted } }
          }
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
          e.s += 1; if (kg > e.max) e.max = kg; if (rm > e.rm) e.rm = rm; e.vol += kg * reps;
          s.series += 1; s.volume += kg * reps;
        });

        const existing = data.saude_treinos || [];
        const byChave = {}, byDataTit = {};
        existing.forEach((t) => { if (t.chave) byChave[t.chave] = t; byDataTit[t.data + '|' + String(t.titulo || '').toLowerCase()] = t; });
        const toSave = [];
        let novos = 0, atualizados = 0;
        Object.values(sessions).forEach((s) => {
          if (!s.data) return;
          const detalhes = Object.values(s.exMap).map((e) => ({ n: e.n, s: e.s, max: Math.round(e.max * 10) / 10, rm: Math.round(e.rm * 10) / 10, vol: Math.round(e.vol) }));
          const prev = byChave[s.chave] || byDataTit[s.data + '|' + String(s.titulo || '').toLowerCase()];
          if (prev) {
            if (!prev.detalhes || !prev.detalhes.length) { toSave.push(Object.assign({}, prev, { detalhes })); atualizados++; }
            return;
          }
          toSave.push({ data: s.data, titulo: s.titulo, exercicios: detalhes.length, series: s.series, volume: Math.round(s.volume), duracaoMin: s.duracaoMin, chave: s.chave, detalhes });
          novos++;
        });
        if (toSave.length) (await S.tre.saveMany(toSave)).forEach((r) => upsert('saude_treinos', r));
        toast(novos + ' novos e ' + atualizados + ' enriquecidos com exercícios.');
        render();
      }
    });
  }

  /* ==================== 4. ANÁLISE (METAS C/ MME + IA) ==================== */
  function renderAnalise() {
    const sa = st.saude || {};
    const B = sorted('Vinicius').map(enrichBal);
    const last = B[B.length - 1];
    const altEf = alturaEfetiva(B, sa);
    const mmeInfo = metaMmeEfetiva(B, sa);
    const metaMme = mmeInfo.val;
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const trMes = T.filter((t) => t.data >= d30).length;
    const metaSem = Number(sa.metaTreinosSem) || 3;

    const box = h('div', { class: 'ai-box' }, h('p', { class: 'muted' }, 'Usa todos os atributos da bioimpedância (incluindo meta de massa muscular/MME) + histórico, músculos treinados e exercícios do Hevy para gerar recomendações de treino, calorias/macros e hidratação.'));

    mount(view,
      section('Metas de saúde e composição corporal', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editMetas }, 'Editar metas')],
        h('div', { class: 'kv-grid' },
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Altura'), h('div', { class: 'v' }, altEf ? altEf + ' cm' : '—'), h('div', { class: 'sub-cell' }, last && last._imc ? 'IMC atual ' + fmt1(last._imc) : '')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Meta de peso'), h('div', { class: 'v' }, sa.metaPeso ? fmt1(sa.metaPeso) + ' kg' : '—'), h('div', { class: 'sub-cell' }, last && sa.metaPeso ? 'atual ' + fmt1(last.peso) + ' kg (' + deltaStr(last.peso, sa.metaPeso, ' kg') + ')' : 'ref. lean shredded: ~72 kg')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Meta de gordura'), h('div', { class: 'v' }, sa.metaGordura ? fmt1(sa.metaGordura) + '%' : '—'), h('div', { class: 'sub-cell' }, last && sa.metaGordura && last.gordura != null ? 'atual ' + fmt1(last.gordura) + '% (' + deltaStr(last.gordura, sa.metaGordura, ' p.p.') + ')' : 'ref. lean shredded: 11–13%')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Meta de músculo (MME)' + (mmeInfo.auto ? ' · lean shredded' : '')), h('div', { class: 'v' }, metaMme ? fmt1(metaMme) + ' kg' : '—'), h('div', { class: 'sub-cell' }, last && metaMme && last.mme != null ? 'atual ' + fmt1(last.mme) + ' kg (' + deltaStr(last.mme, metaMme, ' kg') + ')' : 'faixa lean shredded (~48% do peso)')),
          h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Meta semanal'), h('div', { class: 'v' }, metaSem + ' treinos/sem.'), h('div', { class: 'sub-cell' }, 'últimos 30d: ' + (trMes / 4.3).toFixed(1).replace('.', ',') + '/sem.')))),
      section('Análise por IA', [h('button', { class: 'btn sm', type: 'button', onclick: () => analisar(box) }, 'Gerar análise')], box));
  }

  async function editMetas() {
    const sa = st.saude || {};
    const B = sorted('Vinicius');
    const altEf = alturaEfetiva(B, sa);
    const mmeEf = metaMmeEfetiva(B, sa).val;
    await form({
      title: 'Metas de saúde e composição corporal',
      fields: [
        { name: 'altura', label: 'Altura (cm)', type: 'number', value: sa.altura || altEf || '' },
        { name: 'metaPeso', label: 'Meta de peso (kg)', type: 'number', value: sa.metaPeso },
        { name: 'metaGordura', label: 'Meta de gordura (%)', type: 'number', value: sa.metaGordura },
        { name: 'metaMme', label: 'Meta de músculo esquelético — MME (kg)', type: 'number', value: sa.metaMme || mmeEf || '', hint: 'Sugerido lean shredded para sua altura: ' + (mmeEf ? fmt1(mmeEf) + ' kg (~48% do peso).' : '35 kg.') },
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
    const musc30 = agregarMusculos(TAll.filter((t) => t.data >= d30));
    const sa = st.saude || {};

    const exMap = {};
    TAll.slice().reverse().forEach((t) => {
      (t.detalhes || []).forEach((ex) => {
        const nome = String(ex.n || ex.nome || '').trim();
        if (!nome) return;
        if (!exMap[nome]) exMap[nome] = [];
        exMap[nome].push({ data: t.data, max: Number(ex.max) || 0, rm: Number(ex.rm) || 0 });
      });
    });
    const topEx = Object.keys(exMap).sort((a, b) => exMap[b].length - exMap[a].length).slice(0, 15).map((n) => {
      const pts = exMap[n];
      const pr = Math.max(...pts.map((p) => p.max), 0);
      return n + ' (' + pts.length + '×): ini ' + fmt1(pts[0].max) + 'kg → atual ' + fmt1(pts[pts.length - 1].max) + 'kg (PR ' + fmt1(pr) + 'kg)';
    });

    const balLinhas = B.map((b) => [
      b.data, 'peso=' + fmt1(b.peso) + 'kg', 'gord=' + fmt1(b.gordura) + '%/' + fmt1(b._gorduraKg) + 'kg',
      b.gorduraSubcutanea != null && b.gorduraSubcutanea !== '' ? 'subcut=' + fmt1(b.gorduraSubcutanea) + '%' : null,
      'MME=' + fmt1(b.mme) + 'kg/' + fmt1(b._mmePct) + '%', b.massaMuscular ? 'muscTotal=' + fmt1(b.massaMuscular) + 'kg' : null,
      b._massaMagra ? 'massaMagra=' + fmt1(b._massaMagra) + 'kg' : null, 'visceral=' + fmt1(b.visceral),
      'agua=' + fmt1(b.agua) + '%', 'proteina=' + fmt1(b.proteina) + '%', 'ossos=' + fmt2(b.ossos) + 'kg',
      'IMC=' + fmt1(b._imc), 'TMB=' + fmt1(b.metabolismo) + 'kcal', 'idadeMet=' + (b.idadeMetabolica || '—'),
      [b.condicao, b.horario, b.obs].filter(Boolean).join(' ')
    ].filter(Boolean).join(' | ')).join('\n');

    const treinoLinhas = T.map((t) => [
      t.data, t.titulo, (t.exercicios || 0) + ' ex', (t.series || 0) + ' séries', Math.round(t.volume || 0) + ' kg', t.duracaoMin ? t.duracaoMin + ' min' : ''
    ].filter(Boolean).join(' | ')).join('\n');

    const prompt = [
      'Você é um educador físico e nutricionista esportivo experiente. Responda em português do Brasil, de forma objetiva, técnica mas prática, sem diagnóstico médico e sem inventar números.',
      '',
      'PERFIL E METAS:',
      '- Altura: ' + (alturaEfetiva(B, sa) || '?') + ' cm',
      '- Meta de peso: ' + (sa.metaPeso || 'não definida') + ' kg | Meta de gordura: ' + (sa.metaGordura || 'não definida') + '% | Meta de MME: ' + (metaMmeEfetiva(B, sa).val || 'não definida') + ' kg (perfil lean shredded) | Meta de treinos: ' + (sa.metaTreinosSem || 3) + '/semana',
      '- Frequência real Hevy: ' + tr30 + ' treinos nos últimos 30d (' + (tr30 / 4.3).toFixed(1) + '/sem), ' + tr90 + ' nos últimos 90d, sequência: ' + streak + ' semanas.',
      musc30.entries.length ? ('- Séries por grupo muscular (30d): ' + musc30.entries.map((e) => e.label + '=' + e.val).join(', ')) : '',
      '',
      'BIOIMPEDÂNCIA:', balLinhas || 'Sem medições.',
      '',
      'TREINOS RECENTES:', treinoLinhas || 'Sem treinos.',
      topEx.length ? ('\nPROGRESSÃO DE CARGAS:\n' + topEx.join('\n')) : '',
      '',
      'ENTREGUE A ANÁLISE EM 5 BLOCOS:',
      '1. Diagnóstico real da composição corporal (gordura, MME, massa magra, visceral, água %, proteína %, TMB, idade metabólica).',
      '2. Estratégia nutricional avançada (TDEE estimado, meta calórica, proteína g/kg e g/dia, carboidratos dia de treino vs descanso, gorduras, fibras e pré/pós-treino).',
      '3. Protocolo de hidratação (meta exata em litros/dia ajustada ao peso, % água corporal e treinos).',
      '4. Análise de treino e equilíbrio muscular (quais grupos estão bem trabalhados vs subtreinados + progressão de cargas).',
      '5. Plano de ação para as próximas 4 semanas (4 a 5 ajustes concretos).'
    ].filter(Boolean).join('\n');
    D.askAI(prompt, box);
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
  function drop(col, id) { data[col] = (data[col] || []).filter((x) => x.id !== id); }
})();
