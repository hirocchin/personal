/* Pessoal • Finanças (visão geral, orçamento, cartão de crédito e plano mensal) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, ym, today, monthLabel, addMonths, fmtDate, groupBy, toNum, busy, toast } = D;

  const S = {
    orc: D.store('fin_orcamento'),
    esp: D.store('fin_esporadicas'),
    lanc: D.store('cartao_lanc'),
    regras: D.store('cartao_regras'),
    faturas: D.store('cartao_faturas'),
    saldos: D.store('fin_saldos'),
    notas: D.store('fiscal_notas'),
    modelos: D.store('fiscal_modelos')
  };

  const COT_CACHE_KEY = 'dash.cotacoes.v1';
  const COINGECKO_IDS = {
    ETH: 'ethereum', BTC: 'bitcoin', SXT: 'space-and-time', ETHW: 'ethereum-pow-iou',
    SOL: 'solana', USDT: 'tether', USDC: 'usd-coin', BNB: 'binancecoin',
    ADA: 'cardano', XRP: 'ripple', LINK: 'chainlink', DOGE: 'dogecoin', POL: 'polygon-ecosystem-token'
  };
  const OBJ = ['Reserva', 'Obra', 'Reforma', 'Livre'];
  const TIPOS_APLIC = ['Fundo DI', 'CDB', 'Conta corrente', 'Tesouro', 'ETF', 'Ações / FII', 'Poupança', 'Outro'];
  const CATS_ESSENCIAIS_DEF = new Set(['carro', 'farmácia', 'farmacia', 'assinaturas e software', 'academia', 'mercado', 'saúde', 'saude', 'transporte', 'educação', 'educacao']);

  let cot = loadCachedCot();
  let cotLoading = false;
  let cotError = '';
  let st = {}, stFiscal = {}, data = {}, view = null;
  let current = 'visao';
  let donutMode = 'aplicacao'; // 'aplicacao' | 'objetivo' | 'instituicao'
  let cartaoMes = ym(today());
  let cartaoFiltroTexto = '';
  let cartaoFiltroCat = '__all__';
  let notasAno = today().slice(0, 4);
  let notasFiltroModelo = 'all';
  let plano = null;

  /* ---------------- utilitários ---------------- */
  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function paletteColors() {
    const cs = getComputedStyle(document.documentElement);
    return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => cs.getPropertyValue(v).trim() || '#5eb8a7');
  }

  function loadCachedCot() {
    try {
      const raw = localStorage.getItem(COT_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.brl ? parsed : null;
    } catch (e) { return null; }
  }

  function saveCachedCot(c) {
    try { localStorage.setItem(COT_CACHE_KEY, JSON.stringify(c)); } catch (e) {}
  }

  const contas = () => st.contas || [];
  const cripto = () => st.cripto || [];

  function tipoAplicacao(c) {
    if (c && c.tipo) return c.tipo;
    const n = normStr(c && c.nome);
    if (/cdb|rdb|lci|lca/.test(n)) return 'CDB';
    if (/privilege|fundo|\bdi\b/.test(n)) return 'Fundo DI';
    if (/corrente|conta\b/.test(n)) return 'Conta corrente';
    if (/tesouro|selic|ipca/.test(n)) return 'Tesouro';
    if (/etf|wrld|ivvb|bova/.test(n)) return 'ETF';
    if (/poupanca/.test(n)) return 'Poupança';
    return 'Outro';
  }

  const criptoPreco = (moeda) => {
    const k = String(moeda || '').toUpperCase();
    const v = cot && cot.brl ? cot.brl[k] : null;
    return typeof v === 'number' && isFinite(v) && v > 0 ? v : null;
  };

  const criptoValor = (c) => {
    const p = criptoPreco(c.moeda);
    return p ? p * (Number(c.quantidade) || 0) : 0;
  };

  const provisaoEsp = () => sum(data.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
  const orcado = () => sum(data.fin_orcamento || [], (r) => r.valor) + provisaoEsp();

  function grupoOrcamento(r) {
    const t = r.tipo || '';
    if (t === 'Fixo') return 'Fixo';
    if (t === 'Cartão essencial') return 'Cartão essencial';
    if (t === 'Gasto livre') return 'Gasto livre';
    if (t === 'Investimento') return 'Investimento';
    return CATS_ESSENCIAIS_DEF.has(normStr(r.categoria)) ? 'Cartão essencial' : 'Gasto livre';
  }

  /** Custo de vida mensal = todos os gastos do orçamento (fixos + cartão + livres + provisões anuais), sem contar aportes/investimentos */
  function custoVida() {
    const gastos = sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) !== 'Investimento'), (r) => r.valor);
    return gastos + provisaoEsp();
  }

  function reservaAuto() {
    return st.reservaAuto !== false;
  }

  function mesesReserva() {
    return Math.max(1, Number(st.mesesReserva) || 3);
  }

  function taxaRetiradaAA() {
    const v = Number(st.taxaRetiradaAA);
    return isFinite(v) && v > 0 ? v : 4;
  }

  function metaReservaEfetiva() {
    if (reservaAuto()) {
      const cv = custoVida();
      if (cv > 0) return Math.round(cv * mesesReserva() * 100) / 100;
    }
    return Number(st.metaReserva) || 0;
  }

  function fmtRunway(meses) {
    if (!isFinite(meses) || meses <= 0) return '0 meses';
    if (meses < 1) return Math.round(meses * 30) + ' dias (' + meses.toFixed(1).replace('.', ',') + ' mês)';
    if (meses >= 24) return (meses / 12).toFixed(1).replace('.', ',') + ' anos (' + Math.round(meses) + 'm)';
    return meses.toFixed(1).replace('.', ',') + (meses < 2 ? ' mês' : ' meses');
  }

  /**
   * Regra do Privilège DI (Reserva -> Obra):
   * Todo saldo em contas de "Reserva" preenche primeiro a meta da reserva de emergência (auto = 3× custo de vida).
   * Somente o excedente acima desse piso conta automaticamente para a Provisão da obra.
   * Em caso de saque, o excedente da obra diminui primeiro, preservando o piso da reserva;
   * se cair abaixo do piso, a parcela da obra zera até a reserva ser recomposta.
   */
  function alocacaoPatrimonio() {
    const metaRes = metaReservaEfetiva();
    let reservaBruto = 0, obraDireta = 0, reforma = 0, livre = 0;
    contas().forEach((c) => {
      const sal = Number(c.saldo) || 0;
      const obj = c.objetivo || 'Livre';
      if (obj === 'Reserva' || obj === 'Reserva + Obra') reservaBruto += sal;
      else if (obj === 'Obra') obraDireta += sal;
      else if (obj === 'Reforma') reforma += sal;
      else livre += sal;
    });
    const reserva = metaRes > 0 ? Math.min(reservaBruto, metaRes) : reservaBruto;
    const excedenteObra = metaRes > 0 ? Math.max(0, reservaBruto - metaRes) : 0;
    const faltaReserva = metaRes > 0 ? Math.max(0, metaRes - reservaBruto) : 0;
    const obra = obraDireta + excedenteObra;
    const criptoTotal = sum(cripto(), criptoValor);
    const total = reserva + obra + reforma + livre + criptoTotal;
    return {
      Reserva: reserva, Obra: obra, Reforma: reforma, Livre: livre, Cripto: criptoTotal,
      reservaBruto, obraDireta, excedenteObra, faltaReserva, metaRes, total
    };
  }

  const categorias = () => {
    const set = new Set((data.fin_orcamento || []).map((r) => r.categoria).filter(Boolean));
    (data.cartao_lanc || []).forEach((r) => { if (r.categoria) set.add(r.categoria); });
    ['Outros', 'Sem categoria'].forEach((c) => set.add(c));
    return Array.from(set);
  };

  function naturezaCategoriaCartao(cat) {
    const c = normStr(cat);
    if (!c || c === 'sem categoria') return 'Sem categoria';
    const orcRow = (data.fin_orcamento || []).find((r) => normStr(r.categoria) === c);
    if (orcRow) {
      const g = grupoOrcamento(orcRow);
      if (g === 'Fixo' || g === 'Cartão essencial') return 'Essencial';
      if (g === 'Gasto livre') return 'Livre';
    }
    return CATS_ESSENCIAIS_DEF.has(c) ? 'Essencial' : 'Livre';
  }

  const proxIntermediaria = () => (data.imovel_parcelas || [])
    .filter((p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || '')) && !p.pago && p.data >= today())
    .sort((a, b) => String(a.data).localeCompare(String(b.data)))[0];

  /* ---------------- cotações de cripto (servidor + fallback CoinGecko + Binance) ---------------- */
  async function fetchCotacoes(force) {
    const list = cripto();
    if (!list.length || cotLoading) return;
    const moedas = list.map((c) => String(c.moeda || '').toUpperCase()).filter(Boolean);
    const hasAllFresh = !force && cot && cot.at && (Date.now() - new Date(cot.at).getTime() < 5 * 60e3) && moedas.every((m) => criptoPreco(m));
    if (hasAllFresh) return;

    cotLoading = true;
    cotError = '';
    const merged = Object.assign({}, cot && cot.brl ? cot.brl : {});
    let fonte = '';

    // 1) Tenta servidor (Apps Script)
    try {
      const res = await D.api('cotacoes');
      if (res && res.brl) {
        Object.keys(res.brl).forEach((k) => {
          const v = Number(res.brl[k]);
          if (isFinite(v) && v > 0) merged[k.toUpperCase()] = v;
        });
        if (Object.keys(res.brl).some((k) => Number(res.brl[k]) > 0)) fonte = 'Servidor (CoinGecko)';
      }
    } catch (e) { /* segue para fallback no navegador */ }

    const faltantes = () => moedas.filter((m) => !(typeof merged[m] === 'number' && merged[m] > 0));

    // 2) Fallback direto CoinGecko pelo navegador (evita 429 do IP compartilhado do Apps Script)
    if (faltantes().length) {
      try {
        const ids = faltantes().map((m) => COINGECKO_IDS[m]).filter(Boolean);
        if (ids.length) {
          const r = await fetch('https://api.coingecko.com/api/v3/simple/price?vs_currencies=brl&ids=' + encodeURIComponent(ids.join(',')));
          if (r.ok) {
            const j = await r.json();
            faltantes().forEach((m) => {
              const id = COINGECKO_IDS[m];
              const v = id && j[id] && Number(j[id].brl);
              if (isFinite(v) && v > 0) merged[m] = v;
            });
            if (!fonte && moedas.some((m) => merged[m] > 0)) fonte = 'CoinGecko';
          }
        }
      } catch (e) { /* segue para fallback Binance */ }
    }

    // 3) Segundo fallback: Binance pública (pares BRL ou USDT * USDTBRL)
    if (faltantes().length) {
      try {
        let usdtBrl = null;
        try {
          const ru = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=USDTBRL');
          if (ru.ok) usdtBrl = Number((await ru.json()).price);
        } catch (e) {}
        await Promise.all(faltantes().map(async (m) => {
          if (m === 'USDT' && usdtBrl) { merged[m] = usdtBrl; return; }
          try {
            const rb = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=' + encodeURIComponent(m + 'BRL'));
            if (rb.ok) {
              const p = Number((await rb.json()).price);
              if (isFinite(p) && p > 0) { merged[m] = p; return; }
            }
          } catch (e) {}
          if (usdtBrl) {
            try {
              const r2 = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=' + encodeURIComponent(m + 'USDT'));
              if (r2.ok) {
                const p = Number((await r2.json()).price);
                if (isFinite(p) && p > 0) merged[m] = p * usdtBrl;
              }
            } catch (e) {}
          }
        }));
        if (moedas.some((m) => merged[m] > 0)) fonte = fonte ? fonte + ' + Binance' : 'Binance';
      } catch (e) {}
    }

    cotLoading = false;
    if (moedas.some((m) => merged[m] > 0)) {
      cot = { at: new Date().toISOString(), brl: merged, source: fonte || 'Cache' };
      saveCachedCot(cot);
      if (faltantes().length) cotError = 'Sem cotação para: ' + faltantes().join(', ') + '.';
    } else {
      cotError = 'Não foi possível buscar cotações agora. Tente atualizar novamente.';
    }
    if (current === 'visao') render();
  }

  /* ---------------- carga inicial ---------------- */
  async function reload() {
    const [s, sf, many] = await Promise.all([
      D.settings.get('personal'),
      D.settings.get('fiscal').catch(() => ({})),
      D.api('listMany', { cols: ['fin_orcamento', 'fin_esporadicas', 'cartao_lanc', 'cartao_regras', 'cartao_faturas', 'caixa', 'fin_saldos', 'imovel_parcelas', 'imovel_reforma', 'fiscal_notas', 'fiscal_modelos'] })
    ]);
    st = s;
    stFiscal = sf || {};
    data = many.data;
    const mesesDisp = Array.from(new Set((data.cartao_lanc || []).map((r) => r.fatura || ym(r.data)))).sort().reverse();
    if (mesesDisp.length && !mesesDisp.includes(cartaoMes)) cartaoMes = mesesDisp[0];
  }

  const TABS = [
    ['visao', 'Visão geral'],
    ['orcamento', 'Orçamento'],
    ['cartao', 'Cartão de crédito'],
    ['plano', 'Plano mensal'],
    ['notas', 'Notas fiscais']
  ];

  function resolveTab(k) {
    if (k === 'esporadicas') return 'orcamento';
    return TABS.some((t) => t[0] === k) ? k : 'visao';
  }

  D.boot(async () => {
    const app = document.getElementById('app');
    view = h('div', { class: 'grid' });
    mount(app,
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Finanças'),
          h('p', { class: 'muted' }, 'Patrimônio, metas, orçamento, cartão de crédito, plano mensal e notas fiscais (Inteli / EXEC).'))),
      D.tabs(TABS, (k) => render(k)),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    await reload();
    render(resolveTab(location.hash.slice(1)));
  });

  document.addEventListener('themechange', () => {
    if (data.fin_orcamento) render();
  });

  function render(k) {
    if (k) current = resolveTab(k);
    if (!data.fin_orcamento) return;
    const fn = { visao: renderVisao, orcamento: renderOrcamento, cartao: renderCartao, plano: renderPlano, notas: renderNotas }[current] || renderVisao;
    fn();
  }

  /* ---------------- componente reutilizável de disco com total central e legenda rica ---------------- */
  function buildDonutWidget(entries, centerLabel, centerValue) {
    const valid = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    if (!valid.length) {
      return { el: h('p', { class: 'muted empty-line' }, 'Nenhum valor registrado para exibir no gráfico.'), draw: () => {} };
    }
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
        options: {
          cutout: '68%',
          plugins: { legend: { display: false } }
        }
      });
    };
    return { el, draw };
  }

  /* ---------------- 1. VISÃO GERAL ---------------- */
  function renderVisao() {
    const renda = Number(st.renda) || 0;
    const cv = custoVida();
    const totalOrc = orcado();
    const sobra = renda - totalOrc;
    const o = alocacaoPatrimonio();
    const metaRes = o.metaRes;
    const mRes = mesesReserva();
    const isResAuto = reservaAuto();
    const tsrAA = taxaRetiradaAA();
    const runwayTotal = cv > 0 ? o.total / cv : 0;
    const runwayRes = cv > 0 ? o.reservaBruto / cv : 0;
    const retiradaMensal = o.total * (tsrAA / 100) / 12;
    const patrimonioFire = cv > 0 ? (cv * 12) / (tsrAA / 100) : 0;
    const coberturaTsr = cv > 0 ? retiradaMensal / cv : 0;
    const metaRef = Number(st.metaReforma) || 0;
    const inter = proxIntermediaria();
    const metaObra = inter ? Number(inter.valor) || 0 : Number(st.metaObra) || 0;
    const mesAtual = ym(today());
    const ultimaAtt = contas().map((c) => c.atualizado).filter(Boolean).sort().pop();

    // Fatura mais recente (mês atual ou última importada)
    const allLanc = data.cartao_lanc || [];
    const fatMesAtual = allLanc.filter((r) => (r.fatura || ym(r.data)) === mesAtual);
    const refMesCartao = fatMesAtual.length ? mesAtual : (Array.from(new Set(allLanc.map((r) => r.fatura || ym(r.data)))).sort().pop() || mesAtual);
    const lancRef = allLanc.filter((r) => (r.fatura || ym(r.data)) === refMesCartao);
    const totalCartao = sum(lancRef, (r) => r.valor);
    const semCatCartao = lancRef.filter((r) => !r.categoria || r.categoria === 'Sem categoria').length;

    const repasses = (data.caixa || []).filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && /vin/i.test(r.para || ''))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const repMes = sum(repasses.filter((r) => ym(r.data) === mesAtual), (r) => r.valor);

    const metaCard = (titulo, atual, alvo, nota) => {
      const ratio = alvo > 0 ? atual / alvo : 0;
      const done = alvo > 0 && atual >= alvo;
      const tone = done ? 'ok' : ratio >= 0.5 ? 'warn' : 'err';
      const falta = alvo > 0 ? Math.max(0, alvo - atual) : 0;
      return h('div', { class: 'meta-item' },
        h('div', { class: 'meta-top' },
          h('span', { class: 'meta-title' },
            titulo,
            alvo > 0 ? h('span', { class: 'tag ' + tone }, pct(Math.min(9.99, ratio))) : null),
          h('span', { class: 'meta-vals' }, h('b', {}, brl(atual)), alvo > 0 ? ' de ' + brl(alvo) : '')),
        progress(ratio, done ? 'ok' : 'warn'),
        h('p', { class: 'meta-foot' },
          nota + (alvo > 0 && falta > 0 ? ' Faltam ' + brl(falta) + '.' : (done && atual > alvo ? ' Superou a meta em ' + brl(atual - alvo) + '.' : ''))));
    };

    const nomeRes = contas().filter((c) => c.objetivo === 'Reserva' || c.objetivo === 'Reserva + Obra').map((c) => c.nome).join(' + ') || 'contas de Reserva';

    const tagAutoRes = isResAuto ? ' (' + mRes + '× custo de vida de ' + brl(cv) + ')' : ' (valor manual)';
    const notaReserva = metaRes > 0
      ? (o.excedenteObra > 0
        ? 'Piso automático atingido em ' + nomeRes + tagAutoRes + '. Excedente de ' + brl(o.excedenteObra) + ' vai para Obra.'
        : nomeRes + ' preenche primeiro este piso' + tagAutoRes + ' antes de somar para a Obra.')
      : 'Cadastre seus gastos no Orçamento ou defina a meta em Editar metas.';

    const notaObra = inter
      ? ('Intermediária de ' + fmtDate(inter.data) + ' (corrige pelo INCC). ' +
        (o.excedenteObra > 0
          ? 'Inclui ' + brl(o.excedenteObra) + ' do excedente de ' + nomeRes + (o.obraDireta > 0 ? ' + ' + brl(o.obraDireta) + ' dedicado.' : '.')
          : (metaRes > 0 ? 'Excedente de ' + nomeRes + ' ainda zerado até a reserva atingir ' + brl(metaRes) + '.' : 'Defina a meta da reserva para ativar o excedente automático.')))
      : 'Contas de Obra + excedente acima da Reserva.';

    const notaReforma = st.metaReformaData
      ? 'Prazo: ' + fmtDate(st.metaReformaData) + '. Contas marcadas como Reforma.'
      : 'Contas marcadas como Reforma.';

    // Dados do disco "Onde está o dinheiro" conforme modo selecionado
    let donutEntries = [];
    if (donutMode === 'aplicacao') {
      const porTipo = {};
      contas().forEach((c) => {
        const t = tipoAplicacao(c);
        porTipo[t] = (porTipo[t] || 0) + (Number(c.saldo) || 0);
      });
      if (o.Cripto > 0) porTipo['Cripto'] = o.Cripto;
      donutEntries = Object.entries(porTipo).map(([label, value]) => ({ label, value }));
    } else if (donutMode === 'instituicao') {
      const porInst = {};
      contas().forEach((c) => {
        const inst = c.instituicao || 'Outra';
        porInst[inst] = (porInst[inst] || 0) + (Number(c.saldo) || 0);
      });
      if (o.Cripto > 0) porInst['Cripto'] = o.Cripto;
      donutEntries = Object.entries(porInst).map(([label, value]) => ({ label, value }));
    } else {
      donutEntries = ['Reserva', 'Obra', 'Reforma', 'Livre', 'Cripto'].map((k) => ({ label: k, value: o[k] }));
    }

    const donutWidget = buildDonutWidget(donutEntries, 'Patrimônio', brl(o.total));
    const switcher = h('div', { class: 'seg-switch' },
      [['aplicacao', 'Aplicação'], ['objetivo', 'Objetivo'], ['instituicao', 'Instituição']].map(([k, lab]) =>
        h('button', { type: 'button', class: donutMode === k ? 'active' : '', onclick: () => { donutMode = k; render(); } }, lab)));

    const evol = chartBox(220);
    const hist = (data.fin_saldos || []).slice().sort((a, b) => String(a.data).localeCompare(String(b.data)));

    const cotStatus = cotLoading
      ? 'Atualizando cotações em BRL…'
      : cotError
        ? cotError
        : cot && cot.at
          ? 'Cotação via ' + (cot.source || 'CoinGecko') + ' às ' + new Date(cot.at).toLocaleTimeString('pt-BR').slice(0, 5) + '. Só os símbolos saem do navegador/servidor, nunca suas quantidades.'
          : 'Clique em Atualizar cotações para converter em reais.';

    const criptoBlock = h('div', {},
      h('div', { class: 'split-heading' },
        h('h3', {}, 'Criptomoedas' + (o.Cripto > 0 ? ' · ' + brl(o.Cripto) : '')),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => fetchCotacoes(true)) }, cotLoading ? 'Atualizando…' : 'Atualizar cotações'),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editCriptoItem() }, '+ Nova cripto'))),
      table([
        { key: 'moeda', label: 'Ativo', render: (r) => h('span', { class: 'tag info' }, r.moeda) },
        { key: 'quantidade', label: 'Quantidade', align: 'right', fmt: (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 10 }) },
        { key: 'preco', label: 'Cotação (BRL)', align: 'right', render: (r) => { const p = criptoPreco(r.moeda); return p ? brl(p) : (cotLoading ? '…' : '—'); } },
        { key: 'valor', label: 'Valor (R$)', align: 'right', render: (r) => { const p = criptoPreco(r.moeda); return p ? h('b', {}, brl(criptoValor(r))) : (cotLoading ? '…' : '—'); } },
        { key: 'pct', label: '% Patrim.', align: 'right', render: (r) => (o.total > 0 && criptoPreco(r.moeda) ? pct(criptoValor(r) / o.total, 1) : '—') }
      ], cripto(), { onEdit: editCriptoItem, empty: 'Nenhuma cripto cadastrada.' }),
      h('p', { class: 'small ' + (cotError ? '' : 'muted'), style: cotError ? 'color:var(--warn);margin-top:8px' : 'margin-top:8px' }, cotStatus));

    const autonomiaCard = section('Autonomia financeira · Runway e Taxa Segura de Retirada', [
      h('span', { class: 'tag info' }, 'TSR ' + tsrAA.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '% a.a.'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Ajustar taxas')
    ],
      h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Custo de vida mensal (automático)'),
          h('div', { class: 'v' }, brl(cv)),
          h('div', { class: 'sub-cell' }, renda > 0
            ? 'Renda ' + brl(renda) + ' − gastos ' + brl(cv) + ' = sobra ' + brl(renda - cv) + ' (' + pct(cv / renda) + ' gasto)'
            : 'Soma automática do Orçamento (sem investimentos)')),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Runway (autonomia sem renda)'),
          h('div', { class: 'v', style: 'color:' + (runwayTotal >= mRes ? 'var(--ok)' : 'var(--warn)') }, cv > 0 ? fmtRunway(runwayTotal) : '—'),
          h('div', { class: 'sub-cell' }, cv > 0
            ? 'Patrimônio total ÷ custo de vida · Só Reserva: ' + fmtRunway(runwayRes)
            : 'Cadastre gastos no Orçamento')),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Retirada segura hoje (' + tsrAA.toLocaleString('pt-BR') + '% a.a.)'),
          h('div', { class: 'v' }, brl(retiradaMensal) + '/mês'),
          h('div', { class: 'sub-cell' }, brl(retiradaMensal * 12) + '/ano · cobre ' + (cv > 0 ? pct(coberturaTsr, 2) : '—') + ' do seu custo de vida')),
        h('div', { class: 'kv-box' },
          h('div', { class: 'k' }, 'Meta de Independência (FIRE)'),
          h('div', { class: 'v' }, patrimonioFire > 0 ? brl(patrimonioFire) : '—'),
          h('div', { class: 'sub-cell' }, patrimonioFire > 0
            ? Math.round(12 / (tsrAA / 100)) + '× custo mensal · faltam ' + brl(Math.max(0, patrimonioFire - o.total))
            : 'Cadastre gastos no Orçamento'))),
      patrimonioFire > 0 ? h('div', { class: 'meta-item' },
        h('div', { class: 'meta-top' },
          h('span', { class: 'meta-title' }, 'Progresso para viver de renda (TSR ' + tsrAA.toLocaleString('pt-BR') + '% a.a.)', h('span', { class: 'tag ' + (coberturaTsr >= 1 ? 'ok' : 'info') }, pct(Math.min(1, coberturaTsr), 2))),
          h('span', { class: 'meta-vals' }, h('b', {}, brl(o.total)), ' de ' + brl(patrimonioFire))),
        progress(coberturaTsr, coberturaTsr >= 1 ? 'ok' : '')) : null,
      h('p', { class: 'muted small', style: 'margin:10px 0 0' },
        h('b', {}, 'Runway'), ': quantos meses seu dinheiro atual paga seu custo de vida se a renda zerar hoje (para dinheiro de curto prazo em DI/CDB, esta é a métrica principal). ',
        h('b', {}, 'Taxa Segura de Retirada (TSR)'), ': percentual ', h('b', {}, 'real (acima da inflação)'), ' sacável por ano no longo prazo (ex.: CDB/DI rende ~10% líquido, mas ~4,5–5% é inflação — por isso usa-se 3,5%–4% a.a. real para não perder poder de compra).'));

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Patrimônio total', brl(o.total), (ultimaAtt ? 'saldos de ' + fmtDate(ultimaAtt) : 'atualize os saldos') + (o.Cripto > 0 ? ' · cripto ' + brl(o.Cripto) : ''), 'accent'),
        kpi('Custo de vida mensal', brl(cv), 'renda ' + brl(renda) + (renda ? ' (' + pct(cv / renda) + ' comprometido)' : '')),
        kpi('Sobra prevista', brl(sobra), renda ? pct(sobra / renda) + ' da renda livre p/ metas' : '', sobra >= 0 ? 'ok' : 'err'),
        kpi('Runway atual', cv > 0 ? fmtRunway(runwayTotal) : '—', 'reserva ' + mRes + '×: ' + brl(metaRes) + (semCatCartao ? ' · ' + semCatCartao + ' s/ cat.' : ''), runwayTotal >= mRes ? 'ok' : 'warn')),
      h('div', { class: 'grid g2' },
        section('Metas e cascata Reserva → Obra', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Editar metas')],
          h('div', { class: 'meta-list' },
            metaCard('Reserva de emergência' + (isResAuto ? ' (' + mRes + '×)' : ''), o.Reserva, metaRes, notaReserva),
            metaCard('Provisão da obra', o.Obra, metaObra, notaObra),
            metaCard('Fundo de reforma', o.Reforma, metaRef, notaReforma))),
        section('Onde está o dinheiro', [switcher], donutWidget.el)),
      autonomiaCard,
      section('Contas e investimentos', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editConta() }, '+ Nova conta'),
        h('button', { class: 'btn sm', type: 'button', onclick: atualizarSaldos }, 'Atualizar saldos')],
        table([
          {
            key: 'nome', label: 'Conta / Aplicação', render: (r) => {
              const isRes = r.objetivo === 'Reserva' || r.objetivo === 'Reserva + Obra';
              const sub = isRes && metaRes > 0
                ? (o.excedenteObra > 0
                  ? 'Reserva: ' + brl(o.Reserva) + ' · Excedente p/ Obra: ' + brl(o.excedenteObra)
                  : 'Preenche Reserva até ' + brl(metaRes) + ' antes de somar p/ Obra')
                : '';
              return h('div', {}, r.nome, sub ? h('span', { class: 'sub-cell' }, sub) : null);
            }
          },
          { key: 'instituicao', label: 'Instituição' },
          { key: 'tipo', label: 'Aplicação', render: (r) => h('span', { class: 'tag info' }, tipoAplicacao(r)) },
          { key: 'objetivo', label: 'Objetivo', render: (r) => {
            const obj = r.objetivo || 'Livre';
            const label = obj === 'Reserva' ? 'Reserva → Obra' : obj;
            const tone = obj === 'Reserva' ? 'ok' : obj === 'Obra' || obj === 'Reforma' ? 'warn' : '';
            return h('span', { class: 'tag ' + tone }, label);
          } },
          { key: 'saldo', label: 'Saldo', align: 'right', fmt: brl },
          { key: 'atualizado', label: 'Atualizado', fmt: fmtDate }
        ], contas(), {
          onEdit: editConta,
          empty: 'Nenhuma conta cadastrada.',
          foot: contas().length ? h('tr', {},
            h('td', { colspan: 4 }, 'Subtotal em contas'),
            h('td', { class: 'right' }, brl(sum(contas(), (c) => c.saldo))),
            h('td', { colspan: 2 })) : null
        }),
        criptoBlock),
      hist.length > 1 ? section('Evolução do patrimônio', null, evol) : null,
      (() => {
        const anoAtual = mesAtual.slice(0, 4);
        const extrasMan = (st.entradasExtras || []).map((e) => Object.assign({ _kind: 'extra' }, e));
        const extrasRep = repasses.map((r) => ({ _kind: 'repasse', data: r.data, origem: 'Dungeon Co.', descricao: r.descricao || 'Repasse de lucro', destino: 'Livre', valor: r.valor }));
        const todosExtras = extrasMan.concat(extrasRep).sort((a, b) => String(b.data).localeCompare(String(a.data)));
        const totMes = sum(todosExtras.filter((x) => ym(x.data) === mesAtual), (x) => x.valor);
        const totAno = sum(todosExtras.filter((x) => String(x.data || '').slice(0, 4) === anoAtual), (x) => x.valor);
        return section('Ganhos extras e repasses (Dungeon Co.)', [
          h('span', { class: 'tag ok' }, 'Mês: ' + brl(totMes)),
          h('span', { class: 'tag' }, 'Ano ' + anoAtual + ': ' + brl(totAno)),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editGanhoExtra() }, '+ Ganho extra')
        ],
          h('p', { class: 'muted small', style: 'margin-top:0' }, 'Reúne os ganhos extras lançados aqui ou no Check-in mensal + repasses automáticos do caixa da Dungeon Co.'),
          table([
            { key: 'data', label: 'Data', fmt: fmtDate },
            { key: 'origem', label: 'Origem', render: (r) => h('span', { class: 'tag ' + (r._kind === 'repasse' ? 'ok' : 'info') }, r.origem || 'Outro') },
            { key: 'descricao', label: 'Descrição', render: (r) => r.descricao || '—' },
            { key: 'destino', label: 'Destino', render: (r) => h('span', { class: 'tag' }, r.destino || 'Livre') },
            { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
            { key: 'act', label: '', align: 'right', render: (r) => r._kind === 'extra'
              ? h('button', { class: 'icon-btn sm', type: 'button', title: 'Editar', onclick: () => editGanhoExtra(r) }, '✎')
              : h('span', { class: 'muted small' }, 'auto') }
          ], todosExtras.slice(0, 20), {
            empty: 'Nenhum ganho extra ou repasse registrado ainda.',
            foot: todosExtras.length ? h('tr', {},
              h('td', { colspan: 4 }, 'Total no ano (' + anoAtual + ')'),
              h('td', { class: 'right' }, brl(totAno)),
              h('td', {})) : null
          }));
      })());

    donutWidget.draw();
    if (hist.length > 1) {
      chart(evol.querySelector('canvas'), {
        type: 'line',
        money: true,
        data: { labels: hist.map((x) => fmtDate(x.data)), datasets: [{ label: 'Patrimônio', data: hist.map((x) => x.total), fill: true }] },
        options: { plugins: { legend: { display: false } } }
      });
    }
    if (cripto().length && !cotLoading) fetchCotacoes(false);
  }

  async function editGanhoExtra(row) {
    const isEdit = Boolean(row && row.id);
    row = row || {};
    await form({
      title: isEdit ? 'Editar ganho extra' : 'Registrar ganho extra',
      fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'origem', label: 'De onde veio (origem)', type: 'select', options: ['EXEC', 'Dungeon Co.', 'Freelance', '13º / Bônus', 'Dividendos / Rendimento', 'Reembolso', 'Presente', 'Outro'], value: row.origem || 'EXEC' },
        { name: 'valor', label: 'Valor (R$)', type: 'number', value: row.valor, required: true },
        { name: 'destino', label: 'Destino', type: 'select', options: OBJ, value: row.destino || 'Reforma' },
        { name: 'descricao', label: 'Descrição (opcional)', value: row.descricao || '', full: true }
      ],
      onSubmit: async (v) => {
        const list = (st.entradasExtras || []).slice();
        const item = { id: row.id || D.uid(), data: v.data, origem: v.origem, valor: Number(v.valor) || 0, destino: v.destino, descricao: v.descricao };
        const idx = list.findIndex((x) => x.id === item.id);
        if (idx >= 0) list[idx] = item; else list.push(item);
        st = await D.settings.set('personal', { entradasExtras: list });
        toast('Ganho extra salvo.');
        render();
      },
      onDelete: isEdit ? async () => {
        const list = (st.entradasExtras || []).filter((x) => x.id !== row.id);
        st = await D.settings.set('personal', { entradasExtras: list });
        toast('Ganho extra removido.');
        render();
      } : null
    });
  }

  async function editParams() {
    const cv = custoVida();
    await form({
      title: 'Renda, metas e taxas', fields: [
        { name: 'renda', label: 'Renda mensal de referência (R$)', type: 'number', value: st.renda },
        { name: 'mesesReserva', label: 'Meses da reserva de emergência', type: 'number', value: mesesReserva(), hint: 'Hoje: ' + mesesReserva() + '× ' + brl(cv) + ' = ' + brl(cv * mesesReserva()) + '.' },
        { name: 'reservaAuto', label: 'Calcular reserva automaticamente (× custo de vida)', type: 'checkbox', value: reservaAuto() },
        { name: 'metaReserva', label: 'Piso manual da reserva (só se desmarcar automática)', type: 'number', value: st.metaReserva },
        { name: 'taxaRetiradaAA', label: 'Taxa segura de retirada (% a.a.)', type: 'number', step: 'any', value: taxaRetiradaAA(), hint: 'Padrão de mercado: 4% a.a. (conservador: 3,5%).' },
        { name: 'metaObra', label: 'Provisão da obra (fallback sem intermediária)', type: 'number', value: st.metaObra },
        { name: 'metaReforma', label: 'Meta do fundo de reforma (R$)', type: 'number', value: st.metaReforma },
        { name: 'metaReformaData', label: 'Prazo da meta de reforma', type: 'date', value: st.metaReformaData }],
      onSubmit: async (v) => { st = await D.settings.set('personal', v); toast('Metas e taxas salvas.'); render(); }
    });
  }

  async function editConta(row) {
    const i = row ? contas().indexOf(row) : -1;
    row = row || {};
    await form({
      title: i >= 0 ? 'Editar conta' : 'Nova conta', fields: [
        { name: 'nome', label: 'Conta ou aplicação', value: row.nome, required: true },
        { name: 'instituicao', label: 'Instituição', value: row.instituicao },
        { name: 'tipo', label: 'Tipo de aplicação', type: 'select', options: TIPOS_APLIC, value: tipoAplicacao(row) },
        { name: 'objetivo', label: 'Objetivo', type: 'select', options: OBJ, value: row.objetivo || 'Livre', hint: 'Reserva: o excedente acima da meta de emergência vai para Obra.' },
        { name: 'saldo', label: 'Saldo atual (R$)', type: 'number', value: row.saldo }],
      onSubmit: async (v) => {
        const list = contas().slice();
        const item = Object.assign({}, row, v, { atualizado: today() });
        if (i >= 0) list[i] = item; else list.push(item);
        st = await D.settings.set('personal', { contas: list });
        toast('Conta salva.');
        render();
      },
      onDelete: i >= 0 ? async () => {
        const list = contas().slice();
        list.splice(i, 1);
        st = await D.settings.set('personal', { contas: list });
        toast('Conta removida.');
        render();
      } : null
    });
  }

  async function editCriptoItem(row) {
    const list = cripto();
    const i = row ? list.indexOf(row) : -1;
    row = row || {};
    await form({
      title: i >= 0 ? 'Editar ' + row.moeda : 'Nova criptomoeda',
      fields: [
        { name: 'moeda', label: 'Símbolo (ex.: ETH, BTC, SXT, ETHW, SOL)', value: row.moeda || '', required: true, placeholder: 'ETH' },
        { name: 'quantidade', label: 'Quantidade', type: 'number', step: 'any', value: row.quantidade ?? '', required: true }
      ],
      onSubmit: async (v) => {
        const moeda = String(v.moeda || '').trim().toUpperCase();
        const quantidade = Number(v.quantidade) || 0;
        const next = list.slice();
        if (i >= 0) {
          if (quantidade > 0) next[i] = { moeda, quantidade };
          else next.splice(i, 1);
        } else if (quantidade > 0) {
          const dup = next.findIndex((x) => String(x.moeda).toUpperCase() === moeda);
          if (dup >= 0) next[dup] = { moeda, quantidade };
          else next.push({ moeda, quantidade });
        }
        st = await D.settings.set('personal', { cripto: next });
        toast('Cripto atualizada.');
        render();
        fetchCotacoes(true);
      },
      onDelete: i >= 0 ? async () => {
        const next = list.slice();
        next.splice(i, 1);
        st = await D.settings.set('personal', { cripto: next });
        toast('Cripto removida.');
        render();
      } : null
    });
  }

  async function atualizarSaldos() {
    if (!contas().length && !cripto().length) return editConta();
    const fields = contas().map((c, i) => ({
      name: 'c' + i,
      label: c.nome + (c.instituicao ? ' (' + c.instituicao + ')' : '') + ' · R$',
      type: 'number',
      step: 'any',
      value: c.saldo
    }));
    cripto().forEach((cr, j) => {
      fields.push({
        name: 'cr' + j,
        label: 'Cripto · ' + cr.moeda + ' (quantidade)',
        type: 'number',
        step: 'any',
        value: cr.quantidade,
        hint: criptoPreco(cr.moeda) ? 'Cotação atual: ' + brl(criptoPreco(cr.moeda)) : ''
      });
    });

    await form({
      title: 'Atualizar saldos e criptos de hoje',
      fields,
      onSubmit: async (v) => {
        const listContas = contas().map((c, i) => Object.assign({}, c, { saldo: Number(v['c' + i]) || 0, atualizado: today() }));
        const listCripto = cripto()
          .map((cr, j) => ({ moeda: cr.moeda, quantidade: Number(v['cr' + j]) || 0 }))
          .filter((cr) => cr.quantidade > 0);
        st = await D.settings.set('personal', { contas: listContas, cripto: listCripto });
        if (listCripto.length && (!cot || !listCripto.some((cr) => criptoPreco(cr.moeda)))) {
          await fetchCotacoes(true);
        }
        const o = alocacaoPatrimonio();
        const snap = {
          data: today(),
          total: Math.round(o.total * 100) / 100,
          reserva: Math.round(o.Reserva * 100) / 100,
          obra: Math.round(o.Obra * 100) / 100,
          reforma: Math.round(o.Reforma * 100) / 100,
          livre: Math.round(o.Livre * 100) / 100,
          cripto: Math.round(o.Cripto * 100) / 100
        };
        const prev = (data.fin_saldos || []).find((x) => x.data === snap.data);
        upsert('fin_saldos', await S.saldos.save(Object.assign({}, prev || {}, snap)));
        toast('Saldos e criptos atualizados.');
        render();
      }
    });
  }

  /* ---------------- 2. ORÇAMENTO (UNIFICADO COM PROVISÕES ANUAIS) ---------------- */
  function renderOrcamento() {
    const renda = Number(st.renda) || 0;
    const rows = (data.fin_orcamento || []).slice().sort((a, b) => (b.valor || 0) - (a.valor || 0));
    const fixos = rows.filter((r) => grupoOrcamento(r) === 'Fixo');
    const essenciais = rows.filter((r) => grupoOrcamento(r) === 'Cartão essencial');
    const livres = rows.filter((r) => grupoOrcamento(r) === 'Gasto livre');
    const invest = rows.filter((r) => grupoOrcamento(r) === 'Investimento');
    const espRows = (data.fin_esporadicas || []).slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome)));

    const totFixos = sum(fixos, (r) => r.valor);
    const totEss = sum(essenciais, (r) => r.valor);
    const totLivres = sum(livres, (r) => r.valor);
    const totInv = sum(invest, (r) => r.valor);
    const totEsp = provisaoEsp();
    const totalGeral = totFixos + totEss + totLivres + totInv + totEsp;
    const sobra = renda - totalGeral;

    const colors = paletteColors();
    const base = Math.max(renda, totalGeral, 1);
    const segs = [
      { label: 'Contas fixas', val: totFixos, color: colors[1] },
      { label: 'Cartão essencial', val: totEss, color: colors[2] },
      { label: 'Gastos livres', val: totLivres, color: colors[3] },
      { label: 'Provisões anuais', val: totEsp, color: colors[5] },
      { label: 'Investimento', val: totInv, color: colors[0] },
      { label: 'Sobra', val: Math.max(0, sobra), color: 'var(--ok)' }
    ].filter((s) => s.val > 0);

    const grupoTag = (g) => {
      const cls = g === 'Fixo' ? 'info' : g === 'Cartão essencial' ? 'warn' : g === 'Gasto livre' ? '' : 'ok';
      return h('span', { class: 'tag ' + cls }, g);
    };

    const tabelaGrupo = (titulo, lista, subtitulo) => {
      const tot = sum(lista, (r) => r.valor);
      return section(titulo, [h('span', { class: 'tag' }, brl(tot) + (renda ? ' · ' + pct(tot / renda) : ''))],
        subtitulo ? h('p', { class: 'muted small', style: 'margin-top:0' }, subtitulo) : null,
        table([
          { key: 'categoria', label: 'Item', render: (r) => h('div', {}, r.categoria, r.obs ? h('span', { class: 'sub-cell' }, r.obs) : null) },
          { key: 'tipo', label: 'Classificação', render: (r) => grupoTag(grupoOrcamento(r)) },
          { key: 'valor', label: 'Mensal', align: 'right', fmt: brl },
          { key: 'pct', label: '% Renda', align: 'right', render: (r) => (renda ? pct((Number(r.valor) || 0) / renda, 1) : '—') }
        ], lista, {
          onEdit: editOrc,
          empty: 'Nenhum item neste grupo.'
        }));
    };

    const cv = custoVida();
    const metaResAuto = metaReservaEfetiva();

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Custo de vida mensal', brl(cv), 'fixos ' + brl(totFixos) + ' · cartão ' + brl(totEss + totLivres) + (totEsp ? ' · anuais ' + brl(totEsp) : ''), 'accent'),
        kpi('Reserva automática (' + mesesReserva() + '×)', brl(metaResAuto), reservaAuto() ? 'atualiza junto com o custo de vida' : 'modo manual em Visão geral', 'info'),
        kpi('Cartão planejado', brl(totEss + totLivres), 'essencial ' + brl(totEss) + ' · livre ' + brl(totLivres)),
        kpi('Sobra mensal', brl(sobra), renda ? pct(sobra / renda) + ' da renda de ' + brl(renda) : '', sobra >= 0 ? 'ok' : 'err')),
      section('Distribuição da renda mensal', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editEsp() }, '+ Provisão anual'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => editOrc() }, '+ Novo item')],
        h('div', { class: 'seg-bar' }, segs.map((s) => h('span', { style: 'width:' + (s.val / base * 100).toFixed(2) + '%;background:' + s.color, title: s.label + ': ' + brl(s.val) }))),
        h('div', { class: 'seg-legend' }, segs.map((s) =>
          h('span', { class: 'seg-legend-item' },
            h('span', { class: 'dot', style: 'background:' + s.color }),
            s.label + ': ', h('b', {}, brl(s.val)), ' (' + pct(s.val / base) + ')')))),
      h('div', { class: 'grid g2' },
        tabelaGrupo('Contas fixas (fora do cartão)', fixos, 'Boletos, PIX e débitos recorrentes.'),
        tabelaGrupo('Cartão · Essencial e Livre', essenciais.concat(livres), 'Referência mensal para controle da fatura.')),
      invest.length ? tabelaGrupo('Aportes regulares', invest) : null,
      section('Provisões anuais e esporádicas', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editEsp() }, '+ Nova provisão')],
        h('p', { class: 'muted small', style: 'margin-top:0' }, 'Assinaturas anuais ou gastos que não vêm todo mês, diluídos no orçamento mensal.'),
        table([
          { key: 'nome', label: 'Conta', render: (r) => h('div', {}, r.nome, r.obs ? h('span', { class: 'sub-cell' }, r.obs) : null) },
          { key: 'valor', label: 'Valor/ocorrência', align: 'right', fmt: brl },
          { key: 'vezesAno', label: 'Vezes/ano', align: 'right' },
          { key: 'prov', label: 'Provisão/mês', align: 'right', render: (r) => brl((Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12) },
          { key: 'meses', label: 'Quando' },
          { key: 'ultimo', label: 'Último pagto', fmt: fmtDate },
          { key: 'pagar', label: '', align: 'right', render: (r) => h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, async () => { const s = await S.esp.save(Object.assign({}, r, { ultimo: today() })); upsert('fin_esporadicas', s); toast('Pagamento registrado.'); render(); }) }, 'Paguei hoje') }
        ], espRows, {
          onEdit: editEsp,
          empty: 'Nenhuma provisão anual cadastrada.',
          foot: espRows.length ? h('tr', {}, h('td', { colspan: 3 }, 'Provisão mensal total'), h('td', { class: 'right' }, brl(totEsp)), h('td', { colspan: 4 })) : null
        })));
  }

  async function editOrc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar item do orçamento' : 'Novo item do orçamento', fields: [
        { name: 'categoria', label: 'Nome / Categoria', value: row.categoria, required: true },
        { name: 'tipo', label: 'Grupo', type: 'select', options: ['Fixo', 'Cartão essencial', 'Gasto livre', 'Investimento'], value: row.id ? grupoOrcamento(row) : 'Fixo' },
        { name: 'valor', label: 'Valor mensal (R$)', type: 'number', value: row.valor, required: true },
        { name: 'obs', label: 'Observação (opcional)', value: row.obs, full: true }],
      onSubmit: async (v) => { const saved = await S.orc.save(Object.assign({}, row, v)); upsert('fin_orcamento', saved); toast('Orçamento atualizado.'); render(); },
      onDelete: row.id ? async () => { await S.orc.remove(row.id); drop('fin_orcamento', row.id); toast('Item removido.'); render(); } : null
    });
  }

  async function editEsp(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar provisão anual' : 'Nova provisão anual / esporádica', fields: [
        { name: 'nome', label: 'Conta', value: row.nome, required: true },
        { name: 'valor', label: 'Valor por ocorrência (R$)', type: 'number', value: row.valor, required: true },
        { name: 'vezesAno', label: 'Ocorrências por ano', type: 'number', value: row.vezesAno ?? 1 },
        { name: 'meses', label: 'Quando costuma vir', value: row.meses, placeholder: 'ex.: maio ou jan, jul' },
        { name: 'ultimo', label: 'Último pagamento', type: 'date', value: row.ultimo },
        { name: 'obs', label: 'Observação', value: row.obs, full: true }],
      onSubmit: async (v) => { const s = await S.esp.save(Object.assign({}, row, v)); upsert('fin_esporadicas', s); toast('Provisão salva.'); render(); },
      onDelete: row.id ? async () => { await S.esp.remove(row.id); drop('fin_esporadicas', row.id); toast('Provisão removida.'); render(); } : null
    });
  }

  /* ---------------- 3. CARTÃO DE CRÉDITO ---------------- */
  function renderCartao() {
    const all = data.cartao_lanc || [];
    const meses = Array.from(new Set(all.map((r) => r.fatura || ym(r.data)).concat([ym(today())]))).sort().reverse();
    if (!meses.includes(cartaoMes)) cartaoMes = meses[0];
    const rows = all.filter((r) => (r.fatura || ym(r.data)) === cartaoMes).sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const total = sum(rows, (r) => r.valor);
    const porCat = groupBy(rows, (r) => r.categoria || 'Sem categoria');
    const catTotals = Object.entries(porCat).map(([c, xs]) => [c, sum(xs, (x) => x.valor)]).sort((a, b) => b[1] - a[1]);

    // Separação limpa: Essencial / Obrigatório × Gastos livres × Sem categoria
    const grupos = { Essencial: 0, Livre: 0, 'Sem categoria': 0 };
    const catsPorGrupo = { Essencial: [], Livre: [], 'Sem categoria': [] };
    catTotals.forEach(([cat, val]) => {
      const nat = naturezaCategoriaCartao(cat);
      grupos[nat] = (grupos[nat] || 0) + val;
      catsPorGrupo[nat].push([cat, val]);
    });

    // Referência planejada (do Orçamento ou Plano) para Essencial e Livre
    const refEss = sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Cartão essencial'), (r) => r.valor);
    const refLivre = sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Gasto livre'), (r) => r.valor);

    const last6 = Array.from({ length: 6 }, (_, i) => addMonths(cartaoMes, i - 5));
    const vals6 = last6.map((m) => sum(all.filter((r) => (r.fatura || ym(r.data)) === m), (r) => r.valor));
    const vals6Pos = vals6.filter((v) => v > 0);
    const media6 = vals6Pos.length ? sum(vals6Pos) / vals6Pos.length : 0;

    const cats = categorias();
    const fat = (data.cartao_faturas || []).find((f) => f.fatura === cartaoMes);
    const semCatCount = (porCat['Sem categoria'] || []).length;

    const donutWidget = buildDonutWidget(
      catTotals.filter(([, v]) => v > 0).map(([label, value]) => ({ label, value })),
      monthLabel(cartaoMes),
      brl(total)
    );
    const bars = chartBox(240);
    const aiBox = h('div', { class: 'ai-box muted' }, 'Peça uma leitura da fatura com foco em essenciais × gastos livres.');

    // Barra Essencial vs Livre
    const colors = paletteColors();
    const somaPos = Math.max(0, grupos.Essencial) + Math.max(0, grupos.Livre) + Math.max(0, grupos['Sem categoria']) || 1;
    const natSegs = [
      { label: 'Obrigatórios / Essenciais', val: Math.max(0, grupos.Essencial), color: colors[1] },
      { label: 'Gastos livres', val: Math.max(0, grupos.Livre), color: colors[3] },
      { label: 'Sem categoria', val: Math.max(0, grupos['Sem categoria']), color: 'var(--warn)' }
    ].filter((s) => s.val > 0);

    // Filtragem dinâmica da tabela de lançamentos
    const tbodyWrap = h('div');
    const countLabel = h('span', { class: 'muted small' });

    function renderTabelaLanc() {
      const q = normStr(cartaoFiltroTexto);
      const filtered = rows.filter((r) => {
        const cat = r.categoria || 'Sem categoria';
        if (cartaoFiltroCat === '__sem__' && cat !== 'Sem categoria') return false;
        if (cartaoFiltroCat === '__ess__' && naturezaCategoriaCartao(cat) !== 'Essencial') return false;
        if (cartaoFiltroCat === '__liv__' && naturezaCategoriaCartao(cat) !== 'Livre') return false;
        if (cartaoFiltroCat !== '__all__' && cartaoFiltroCat !== '__sem__' && cartaoFiltroCat !== '__ess__' && cartaoFiltroCat !== '__liv__' && cat !== cartaoFiltroCat) return false;
        if (q && !normStr(r.descricao + ' ' + cat).includes(q)) return false;
        return true;
      });
      countLabel.textContent = filtered.length === rows.length
        ? rows.length + ' lançamentos · Total ' + brl(total)
        : 'Mostrando ' + filtered.length + ' de ' + rows.length + ' · Soma ' + brl(sum(filtered, (r) => r.valor));
      mount(tbodyWrap, table([
        { key: 'data', label: 'Data', fmt: fmtDate },
        { key: 'descricao', label: 'Descrição' },
        { key: 'parcela', label: 'Parcela', render: (r) => r.parcela ? h('span', { class: 'tag' }, r.parcela) : '—' },
        { key: 'nat', label: 'Tipo', render: (r) => {
          const nat = naturezaCategoriaCartao(r.categoria);
          return h('span', { class: 'tag ' + (nat === 'Essencial' ? 'info' : nat === 'Livre' ? '' : 'warn') }, nat);
        } },
        { key: 'categoria', label: 'Categoria', render: (r) => h('select', { onchange: (e) => mudarCategoria(r, e.target.value) }, cats.map((c) => h('option', { value: c, selected: c === (r.categoria || 'Sem categoria') }, c))) },
        { key: 'valor', label: 'Valor', align: 'right', fmt: brl }
      ], filtered, { onEdit: addLanc, empty: 'Nenhum lançamento corresponde ao filtro.', rowClass: (r) => (r.valor < 0 ? 'dim' : '') }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', {
        type: 'search',
        placeholder: 'Buscar descrição ou loja…',
        value: cartaoFiltroTexto,
        oninput: (e) => { cartaoFiltroTexto = e.target.value; renderTabelaLanc(); }
      }),
      h('select', { onchange: (e) => { cartaoFiltroCat = e.target.value; renderTabelaLanc(); } },
        [
          ['__all__', 'Todas as categorias'],
          ['__ess__', 'Somente Essenciais / Obrigatórios'],
          ['__liv__', 'Somente Gastos livres'],
          ['__sem__', 'Somente Sem categoria (' + semCatCount + ')']
        ].concat(cats.map((c) => [c, c])).map(([v, l]) => h('option', { value: v, selected: v === cartaoFiltroCat }, l))),
      h('span', { class: 'spacer' }),
      countLabel);

    mount(view,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:200px' },
          h('span', {}, 'Fatura'),
          h('select', { onchange: (e) => { cartaoMes = e.target.value; render(); } },
            meses.map((m) => h('option', { value: m, selected: m === cartaoMes }, monthLabel(m))))),
        h('span', { class: 'spacer' }),
        fat && fat.arquivoId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(fat.arquivoId)) }, 'Ver arquivo') : null,
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => addLanc() }, 'Lançamento manual'),
        h('button', { class: 'btn', type: 'button', onclick: importar }, 'Importar fatura')),
      h('div', { class: 'grid g4' },
        kpi('Total da fatura', brl(total), rows.length + ' lançamentos' + (media6 ? ' · média ' + brl(media6) : ''), 'accent'),
        kpi('Obrigatórios / Essenciais', brl(grupos.Essencial), (total > 0 ? pct(grupos.Essencial / total) + ' da fatura' : '') + (refEss ? ' · ref. ' + brl(refEss) : ''), refEss && grupos.Essencial > refEss ? 'warn' : 'ok'),
        kpi('Gastos livres', brl(grupos.Livre), (total > 0 ? pct(grupos.Livre / total) + ' da fatura' : '') + (refLivre ? ' · ref. ' + brl(refLivre) : ''), refLivre && grupos.Livre > refLivre ? 'err' : 'ok'),
        kpi('Sem categoria', String(semCatCount), semCatCount ? brl(grupos['Sem categoria']) + ' para revisar' : 'tudo classificado', semCatCount ? 'warn' : 'ok')),
      section('Essenciais × Gastos livres', null,
        h('div', { class: 'seg-bar' }, natSegs.map((s) => h('span', { style: 'width:' + (s.val / somaPos * 100).toFixed(2) + '%;background:' + s.color }))),
        h('div', { class: 'seg-legend', style: 'margin-bottom:12px' }, natSegs.map((s) =>
          h('span', { class: 'seg-legend-item' },
            h('span', { class: 'dot', style: 'background:' + s.color }),
            s.label + ': ', h('b', {}, brl(s.val)), ' (' + pct(s.val / somaPos) + ')'))),
        table([
          { key: 'bloco', label: 'Bloco' },
          { key: 'cats', label: 'Categorias incluídas', render: (r) => h('span', { class: 'muted small' }, r.cats || '—') },
          { key: 'gasto', label: 'Na fatura', align: 'right', fmt: brl },
          { key: 'ref', label: 'Referência', align: 'right', render: (r) => r.ref ? brl(r.ref) : '—' },
          { key: 'status', label: 'Situação', align: 'right', render: (r) => !r.ref ? h('span', { class: 'tag' }, 'livre') : h('span', { class: 'tag ' + (r.gasto > r.ref ? 'err' : 'ok') }, r.gasto > r.ref ? 'passou ' + brl(r.gasto - r.ref) : 'dentro (' + brl(r.ref - r.gasto) + ')') }
        ], [
          { bloco: 'Obrigatórios / Essenciais', cats: catsPorGrupo.Essencial.map(([c, v]) => c + ' (' + brl(v) + ')').join(' · '), gasto: grupos.Essencial, ref: refEss },
          { bloco: 'Gastos livres', cats: catsPorGrupo.Livre.map(([c, v]) => c + ' (' + brl(v) + ')').join(' · '), gasto: grupos.Livre, ref: refLivre }
        ].concat(grupos['Sem categoria'] !== 0 ? [{ bloco: 'Sem categoria', cats: semCatCount + ' lançamentos pendentes', gasto: grupos['Sem categoria'], ref: 0 }] : []))),
      h('div', { class: 'grid g2' },
        section('Gastos por categoria', null, donutWidget.el),
        section('Últimas 6 faturas', media6 ? [h('span', { class: 'tag' }, 'Média: ' + brl(media6))] : null, bars)),
      section('Lançamentos', [h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, reaplicarRegras) }, 'Reaplicar regras')],
        filterBar,
        tbodyWrap),
      h('div', { class: 'grid g2' },
        section('Regras de categoria', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editRegra() }, '+ Nova regra')],
          h('p', { class: 'muted small', style: 'margin-top:0' }, 'Quando a descrição contém o termo, o lançamento recebe a categoria automaticamente.'),
          table([{ key: 'termo', label: 'Contém' }, { key: 'categoria', label: 'Categoria' }], data.cartao_regras || [], { onEdit: editRegra })),
        section('Análise por IA', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => analisar(aiBox, catTotals, total, grupos) }, 'Analisar fatura')], aiBox)));

    renderTabelaLanc();
    donutWidget.draw();
    chart(bars.querySelector('canvas'), {
      type: 'bar',
      money: true,
      data: { labels: last6.map(monthLabel), datasets: [{ label: 'Fatura', data: vals6, borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } } }
    });
  }

  async function mudarCategoria(r, cat) {
    await busy(null, async () => {
      const s = await S.lanc.save(Object.assign({}, r, { categoria: cat }));
      upsert('cartao_lanc', s);
      const termo = String(r.descricao || '').replace(/\d+\s*\/\s*\d+/, '').trim().split(/\s+/).slice(0, 2).join(' ');
      if (termo && !(data.cartao_regras || []).some((x) => x.termo.toLowerCase() === termo.toLowerCase()) &&
          confirm('Criar regra: descrições com "' + termo + '" viram "' + cat + '"?')) {
        upsert('cartao_regras', await S.regras.save({ termo, categoria: cat }));
      }
      render();
    });
  }

  function categorizar(desc) {
    const d = String(desc || '').toLowerCase();
    const r = (data.cartao_regras || []).find((x) => x.termo && d.includes(String(x.termo).toLowerCase()));
    return r ? r.categoria : 'Sem categoria';
  }

  async function reaplicarRegras() {
    const rows = (data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === cartaoMes);
    const changed = rows.filter((r) => { const c = categorizar(r.descricao); return c !== 'Sem categoria' && c !== r.categoria; }).map((r) => Object.assign({}, r, { categoria: categorizar(r.descricao) }));
    if (!changed.length) return toast('Nada para atualizar.');
    (await S.lanc.saveMany(changed)).forEach((s) => upsert('cartao_lanc', s));
    toast(changed.length + ' lançamentos recategorizados.');
    render();
  }

  async function editRegra(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar regra' : 'Nova regra', fields: [
        { name: 'termo', label: 'Descrição contém', value: row.termo, required: true },
        { name: 'categoria', label: 'Categoria', type: 'select', options: categorias(), value: row.categoria }],
      onSubmit: async (v) => { upsert('cartao_regras', await S.regras.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.regras.remove(row.id); drop('cartao_regras', row.id); render(); } : null
    });
  }

  async function addLanc(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar lançamento' : 'Lançamento manual', fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'fatura', label: 'Fatura (mês)', type: 'month', value: row.fatura || cartaoMes },
        { name: 'descricao', label: 'Descrição', value: row.descricao, required: true },
        { name: 'parcela', label: 'Parcela', value: row.parcela, placeholder: 'ex.: 3/10' },
        { name: 'categoria', label: 'Categoria', type: 'select', options: categorias(), value: row.categoria || 'Sem categoria' },
        { name: 'valor', label: 'Valor (negativo para estorno)', type: 'number', value: row.valor, required: true }],
      onSubmit: async (v) => { upsert('cartao_lanc', await S.lanc.save(Object.assign({}, row, v))); cartaoMes = v.fatura || cartaoMes; render(); },
      onDelete: row.id ? async () => { await S.lanc.remove(row.id); drop('cartao_lanc', row.id); render(); } : null
    });
  }

  /* importação: XLSX, CSV, OFX ou PDF */
  async function importar() {
    let lido = null;
    await form({
      title: 'Importar fatura do cartão', submitLabel: 'Ler arquivo', fields: [
        { name: 'fatura', label: 'Mês da fatura', type: 'month', value: cartaoMes, required: true },
        { name: 'arquivo', label: 'Arquivo (XLSX do Itaú, CSV, OFX ou PDF)', type: 'file', accept: '.xlsx,.csv,.ofx,.txt,.pdf', required: true, full: true,
          hint: 'XLSX, CSV e OFX são lidos aqui mesmo. PDF é lido pela IA no servidor. O arquivo original fica guardado em Faturas_Cartao.' }],
      onSubmit: async (v) => {
        const file = v.arquivo;
        if (!file) throw new Error('Escolha um arquivo.');
        const nome = 'fatura_' + v.fatura + '_' + file.name;
        const saved = await D.upload('faturas', file, { compress: false, name: nome });
        let items;
        if (/\.xlsx$/i.test(file.name)) { const r = parseXlsxFatura(await D.readXlsx(file), v.fatura); items = r.items; if (r.fatura) v.fatura = r.fatura; }
        else if (/\.pdf$/i.test(file.name)) items = (await D.api('parseFatura', { fileId: saved.id })).items || [];
        else {
          let text = await D.fileToText(file);
          if (text.includes('\uFFFD')) text = await D.fileToText(file, 'iso-8859-1');
          items = /<OFX>|<STMTTRN>/i.test(text) ? parseOFX(text) : parseCSV(text, v.fatura);
        }
        items = normalizar(items, v.fatura);
        if (!items.length) throw new Error('Nenhum lançamento encontrado no arquivo.');
        lido = { items, fatura: v.fatura, saved };
      }
    });
    if (lido) await revisarImportacao(lido.items, lido.fatura, lido.saved);
  }

  const hashLanc = (r) => [r.data, String(r.descricao).toLowerCase(), (Number(r.valor) || 0).toFixed(2), r.parcela || ''].join('|');

  function normalizar(items, fatura) {
    const out = items.map((it) => {
      const descricao = String(it.descricao || '').replace(/\s+/g, ' ').trim();
      let parcela = String(it.parcela || '').trim();
      if (!parcela) {
        const m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(descricao) || /parc\w*\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i.exec(descricao);
        if (m && +m[1] <= +m[2]) parcela = m[1] + '/' + m[2];
      }
      return { data: it.data, descricao, valor: Number(it.valor) || 0, parcela, fatura };
    }).filter((r) => r.descricao && r.valor && r.data && !/pagamento.*(fatura|efetuado|com saldo)|pagto\s+fatura|pag\s+boleto|controle de saldo/i.test(r.descricao));
    const neg = out.filter((r) => r.valor < 0).length;
    if (neg > out.length / 2) out.forEach((r) => { r.valor = -r.valor; });
    out.forEach((r) => { r.valor = Math.round(r.valor * 100) / 100; r.categoria = categorizar(r.descricao); r.hash = hashLanc(r); });
    return out;
  }

  async function revisarImportacao(items, fatura, file) {
    const existentes = new Set((data.cartao_lanc || []).map((r) => r.hash || hashLanc(r)));
    const novos = items.filter((r) => !existentes.has(r.hash));
    const dup = items.length - novos.length;
    const semCat = novos.filter((r) => r.categoria === 'Sem categoria').length;
    let feito = false;
    await form({
      title: monthLabel(fatura) + ': ' + novos.length + ' lançamentos novos, total ' + brl(sum(novos, (r) => r.valor)) +
        (dup ? ' (' + dup + ' já existiam)' : '') + (semCat ? '. ' + semCat + ' ficarão sem categoria para revisar.' : '.'),
      submitLabel: novos.length ? 'Importar' : 'Fechar', fields: [],
      onSubmit: async () => {
        if (!novos.length) return;
        (await S.lanc.saveMany(novos)).forEach((s) => upsert('cartao_lanc', s));
        const prev = (data.cartao_faturas || []).find((f) => f.fatura === fatura) || {};
        upsert('cartao_faturas', await S.faturas.save(Object.assign({}, prev, { fatura, arquivoId: file.id, nome: file.name, total: sum(items, (r) => r.valor) })));
        feito = true;
      }
    });
    cartaoMes = fatura;
    if (feito) toast(novos.length + ' lançamentos importados.');
    render();
  }

  function splitCSVLine(line, sep) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  function parseDate(s, fatura) {
    s = String(s || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    m = /^(\d{1,2})\/(\d{1,2})$/.exec(s);
    if (m && fatura) { let y = +fatura.slice(0, 4); if (+m[2] > +fatura.slice(5, 7)) y -= 1; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
    return '';
  }

  function parseCSV(text, fatura) {
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (!lines.length) return [];
    const sep = [';', '\t', ','].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
    const header = splitCSVLine(lines[0], sep).map((x) => x.toLowerCase());
    let iD = header.findIndex((x) => /data/.test(x));
    let iT = header.findIndex((x) => /descri|lan[cç]amento|estabelecimento|hist[oó]rico|title/.test(x));
    let iV = header.findIndex((x) => /valor|amount|r\$/.test(x));
    let start = 1;
    if (iD < 0 || iT < 0 || iV < 0) { iD = 0; iT = 1; iV = 2; start = parseDate(splitCSVLine(lines[0], sep)[0], fatura) ? 0 : 1; }
    return lines.slice(start).map((l) => {
      const c = splitCSVLine(l, sep);
      return { data: parseDate(c[iD], fatura), descricao: c[iT], valor: toNum(String(c[iV] || '').replace(/[R$\s]/g, '')) };
    });
  }

  const MESES_NORM = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function parseXlsxFatura(sheets, fatura) {
    const sh = sheets[0]; if (!sh) return { items: [] };
    let mes = '';
    const t = /-\s*([a-zçáéíóúâêôãõ]+)\s*\/?\s*(\d{4})/i.exec(sh.name || '');
    if (t) {
      const idx = MESES_NORM.indexOf(normStr(t[1]));
      if (idx >= 0) mes = t[2] + '-' + String(idx + 1).padStart(2, '0');
    }
    let hi = -1, iD = -1, iT = -1, iP = -1, iV = -1;
    sh.rows.forEach((r, i) => {
      if (hi >= 0) return;
      const low = r.map((x) => String(x).toLowerCase().trim());
      const d = low.indexOf('data'), l = low.findIndex((x) => /lan[cç]amento|descri/.test(x)), v = low.indexOf('valor');
      if (d >= 0 && l >= 0 && v >= 0) { hi = i; iD = d; iT = l; iV = v; iP = low.findIndex((x) => /parcel/.test(x)); }
    });
    if (hi < 0) return { items: [], fatura: mes };
    const items = [];
    for (const r of sh.rows.slice(hi + 1)) {
      const d = r[iD]; if (d === '' || d == null) continue;
      const dt = typeof d === 'number' ? D.excelDate(d) : parseDate(d, mes || fatura);
      if (!dt) continue;
      const pm = /(\d+)\s*de\s*(\d+)/i.exec(String(r[iP] || ''));
      items.push({ data: dt, descricao: String(r[iT] || ''), valor: typeof r[iV] === 'number' ? r[iV] : toNum(String(r[iV]).replace(/[R$\s]/g, '')), parcela: pm ? pm[1] + '/' + pm[2] : '' });
    }
    return { items, fatura: mes };
  }

  function parseOFX(text) {
    const out = [];
    const re = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi;
    let m;
    while ((m = re.exec(text))) {
      const b = m[1];
      const g = (tag) => { const x = new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i').exec(b); return x ? x[1].trim() : ''; };
      const dt = g('DTPOSTED');
      out.push({ data: dt.slice(0, 4) + '-' + dt.slice(4, 6) + '-' + dt.slice(6, 8), descricao: g('MEMO') || g('NAME'), valor: parseFloat(g('TRNAMT').replace(',', '.')) });
    }
    return out;
  }

  function analisar(box, catTotals, total, grupos) {
    const mesesAnt = Array.from({ length: 3 }, (_, i) => addMonths(cartaoMes, -i - 1));
    const totaisAnt = mesesAnt.map((m) => sum((data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === m), (r) => r.valor)).filter((v) => v > 0);
    const media = totaisAnt.length ? sum(totaisAnt) / totaisAnt.length : 0;
    const prompt = 'Você é um consultor financeiro pessoal, direto e prático, escrevendo em português do Brasil. ' +
      'Fatura de ' + monthLabel(cartaoMes) + ': total ' + brl(total) +
      (media ? '. Média das últimas ' + totaisAnt.length + ' faturas anteriores: ' + brl(media) : '') + '. ' +
      'Divisão: Obrigatórios/Essenciais ' + brl(grupos.Essencial) + ', Gastos livres ' + brl(grupos.Livre) +
      (grupos['Sem categoria'] ? ', Sem categoria ' + brl(grupos['Sem categoria']) : '') + '. ' +
      'Gastos por categoria: ' + catTotals.map(([c, v]) => c + ' ' + brl(v)).join('; ') + '. ' +
      'Renda mensal: ' + brl(st.renda) + '. ' +
      'Diga em até 4 parágrafos curtos onde o dinheiro está indo, o equilíbrio entre essenciais e gastos livres e 3 ajustes concretos para o próximo mês. Não invente dados.';
    D.askAI(prompt, box);
  }

  /* ---------------- 4. PLANO MENSAL (BASEADO NO SALÁRIO REAL) ---------------- */
  const TIPOS_PLANO = ['Gasto', 'Livre', 'Reserva', 'Obra', 'Reforma', 'Quitação'];
  const FASES = [['v1', 'Durante a obra'], ['v3', 'No apê']];

  const planoPadrao = () => {
    const rendaReal = Number(st.renda) || 6000;
    const fixosAtual = Math.round(sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Fixo' && !/moradia|casaviva|caixa/i.test(r.categoria || '')), (r) => r.valor)) || 827;
    const espAtual = Math.round(provisaoEsp()) || 104;
    return {
      renda1: rendaReal,
      chaves: (st.imovel && st.imovel.entrega) || '2028-06-30',
      rendimento: 10,
      metaReforma: Number(st.metaReforma) || 45000,
      extrasAteChaves: 0,
      linhas: [
        { nome: 'Fixos em conta (psicóloga, Comgás, DAS, seguro, igreja)', tipo: 'Gasto', v1: fixosAtual, v3: fixosAtual },
        { nome: 'Moradia (Casaviva + juros de obra / prestação Caixa)', tipo: 'Gasto', v1: 1844, v3: 1354 },
        { nome: 'Contas do apê (condomínio, IPTU, luz, internet)', tipo: 'Gasto', v1: 0, v3: 500 },
        { nome: 'Cartão essencial (gasolina 400, farmácia, assinaturas, academia)', tipo: 'Gasto', v1: 840, v3: 1140 },
        { nome: 'Gastos livres (teto único: restaurantes, lazer, compras, jogos)', tipo: 'Livre', v1: 600, v3: 600 },
        { nome: 'Provisões anuais (Claude anual)', tipo: 'Gasto', v1: espAtual, v3: espAtual },
        { nome: 'Reserva de emergência (piso)', tipo: 'Reserva', v1: 420, v3: 0 },
        { nome: 'Provisão da intermediária (Obra)', tipo: 'Obra', v1: 395, v3: 0 },
        { nome: 'Fundo da reforma', tipo: 'Reforma', v1: 970, v3: 0 },
        { nome: 'Amortização extra (quitação)', tipo: 'Quitação', v1: 0, v3: 1475 }
      ]
    };
  };

  const ymOf = (d) => String(d || '').slice(0, 7);
  const monthsBetween = (a, b) => {
    const [y1, m1] = a.split('-').map(Number);
    const [y2, m2] = b.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  };
  const mesLabel = (ymStr) => {
    const [y, m] = ymStr.split('-');
    return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m) - 1] + '/' + y;
  };

  function calcPlano(P) {
    const i = Math.pow(1 + (Number(P.rendimento) || 0) / 100, 1 / 12) - 1;
    const soma = (tipo, fase) => sum(P.linhas.filter((l) => l.tipo === tipo), (l) => l[fase]);
    const o = alocacaoPatrimonio();
    const metaRes = o.metaRes;
    const inter = (data.imovel_parcelas || []).filter((p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || '')) && !p.pago && p.data >= today());

    let reforma = o.Reforma;
    let reservaPool = o.reservaBruto;
    let obraDed = o.obraDireta;
    let quit = 0;

    const inicio = addMonths(ymOf(today()), 1);
    const fim = ymOf(P.chaves);
    const n = Math.max(0, monthsBetween(inicio, fim));
    const extrasMes = n > 0 ? (Number(P.extrasAteChaves) || 0) / n : 0;

    for (let k = 0; k < n; k++) {
      const mes = addMonths(inicio, k);
      reservaPool = reservaPool * (1 + i) + soma('Reserva', 'v1');
      obraDed = obraDed * (1 + i) + soma('Obra', 'v1');
      reforma = reforma * (1 + i) + soma('Reforma', 'v1');
      quit = quit * (1 + i) + soma('Quitação', 'v1');

      if (extrasMes > 0) {
        const deficitRes = metaRes > 0 ? Math.max(0, metaRes - reservaPool) : 0;
        const vaiRes = Math.min(extrasMes, deficitRes);
        reservaPool += vaiRes;
        reforma += (extrasMes - vaiRes);
      }

      const devInter = sum(inter.filter((p) => ymOf(p.data) === mes), (p) => p.valor);
      if (devInter > 0) {
        const usaDed = Math.min(Math.max(0, obraDed), devInter);
        obraDed -= usaDed;
        const rest = devInter - usaDed;
        const exc = metaRes > 0 ? Math.max(0, reservaPool - metaRes) : 0;
        const usaExc = Math.min(exc, rest);
        reservaPool -= usaExc;
        const falta = rest - usaExc;
        if (falta > 0) obraDed -= falta;
      }
    }

    const reservaFinal = metaRes > 0 ? Math.min(reservaPool, metaRes) : reservaPool;
    const excFinal = metaRes > 0 ? Math.max(0, reservaPool - metaRes) : 0;
    const obraFinal = obraDed + excFinal;

    const meta = Number(P.metaReforma) || 0;
    const fator = n > 0 ? (i > 1e-9 ? (Math.pow(1 + i, n) - 1) / i : n) : 0;
    const precisa = n > 0 ? Math.max(0, (meta - o.Reforma * Math.pow(1 + i, n)) / (fator || 1)) : 0;

    // Price da Caixa a partir das chaves (com encargos salvos em st.sim)
    const sim = st.sim || {};
    const S0 = Number(sim.saldo) || 201284.91;
    const prazo = Math.max(1, Number(sim.prazo) || 420);
    const encargos = Number(sim.encargos) || 0;
    const taxaAA = Number(sim.taxaAA) || 7.229;
    const j = taxaAA > 0 ? Math.pow(1 + taxaAA / 100, 1 / 12) - 1 : 0;
    const pmtBase = j > 0 ? S0 * j / (1 - Math.pow(1 + j, -prazo)) : S0 / prazo;
    const pmtTotal = pmtBase + encargos;
    const extra = soma('Quitação', 'v3');

    const rodar = (lump, ext) => {
      let s = Math.max(0, S0 - lump), juros = 0, m = 0;
      const serie = [s];
      while (s > 0.01 && m < prazo) {
        m++;
        const jm = s * j;
        juros += jm;
        const amort = Math.max(0, pmtBase - jm);
        s -= Math.min(amort, s);
        if (s > 0 && ext > 0) s -= Math.min(ext, s);
        if (m % 12 === 0) serie.push(Math.round(s));
      }
      if (m % 12) serie.push(Math.round(Math.max(0, s)));
      return { meses: m, juros, serie };
    };
    const base = rodar(0, 0);
    const comExtra = rodar(quit, extra);
    return {
      n, reforma, reserva: reservaFinal, obra: obraFinal, quit, meta, precisa,
      pmtBase, pmtTotal, encargos, extra, base, comExtra, fim, metaRes
    };
  }

  function sincronizarPlanoComOrcamento(P) {
    const fixos = Math.round(sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Fixo' && !/moradia|casaviva|caixa/i.test(r.categoria || '')), (r) => r.valor));
    const moradia = Math.round(sum((data.fin_orcamento || []).filter((r) => /moradia|casaviva|caixa/i.test(r.categoria || '')), (r) => r.valor));
    const ess = Math.round(sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Cartão essencial'), (r) => r.valor));
    const liv = Math.round(sum((data.fin_orcamento || []).filter((r) => grupoOrcamento(r) === 'Gasto livre'), (r) => r.valor));
    const esp = Math.round(provisaoEsp());
    P.linhas.forEach((l) => {
      const n = normStr(l.nome);
      if (fixos > 0 && /^fixos/.test(n)) { l.v1 = fixos; l.v3 = fixos; }
      else if (moradia > 0 && /^moradia/.test(n)) { l.v1 = moradia; }
      else if (ess > 0 && /cartao essencial/.test(n)) { l.v1 = ess; }
      else if (liv > 0 && /gastos livres/.test(n)) { l.v1 = liv; l.v3 = liv; }
      else if (esp > 0 && /esporad|provis.*anuai/.test(n)) { l.v1 = esp; l.v3 = esp; }
    });
    if (st.renda) P.renda1 = Number(st.renda);
    toast('Valores sincronizados com a renda e o Orçamento atual.');
  }

  function renderPlano() {
    plano = plano || JSON.parse(JSON.stringify(st.plano || planoPadrao()));
    if (plano.extrasAteChaves === undefined) plano.extrasAteChaves = 0;
    if (!plano.renda1 && st.renda) plano.renda1 = Number(st.renda);
    const P = plano;

    const pctCells = [];
    const totCells = {}, sobraCells = {}, phaseEls = {};
    const fmtPct = (v, r) => (r ? (v / r * 100).toFixed(1).replace('.', ',') + '%' : '—');
    const rendaReal = () => Number(P.renda1) || Number(st.renda) || 0;

    const kReforma = kpi('Reforma nas chaves', '—', '');
    const kPrecisa = kpi('Para bater a meta', '—', '');
    const kReserva = kpi('Reserva nas chaves', '—', '');
    const kQuit = kpi('Quitação', '—', '', 'ok');
    const pPrice1 = h('p', {});
    const pPrice2 = h('p', {});
    const pAlertas = h('div', { class: 'grid', style: 'gap:8px;margin-top:8px' });
    const chartWrap = chartBox(240);
    let saldoChart = null;

    function setKpi(card, val, sub, tone) {
      card.className = 'card kpi ' + (tone || '');
      card.querySelector('.kpi-value').textContent = val;
      const s = card.querySelector('.kpi-sub');
      if (s) s.textContent = sub || '';
    }

    function atualizar() {
      const r = rendaReal();
      pctCells.forEach(({ el, linha, f }) => { el.textContent = fmtPct(Number(linha[f]) || 0, r); });
      FASES.forEach(([f]) => {
        const tot = sum(P.linhas, (l) => l[f]);
        const sobra = r - tot;
        totCells[f].textContent = brl(tot) + ' · ' + fmtPct(tot, r);
        sobraCells[f].textContent = brl(sobra) + ' · ' + fmtPct(sobra, r);
        sobraCells[f].style.color = sobra < 0 ? 'var(--err)' : (sobra > 0 ? 'var(--ok)' : '');
        if (phaseEls[f]) {
          phaseEls[f].main.textContent = brl(tot) + ' / ' + brl(r);
          phaseEls[f].sub.textContent = sobra < 0
            ? 'Estoura em ' + brl(-sobra)
            : (sobra > 0 ? 'Sobra sem destino: ' + brl(sobra) : '100% alocado');
          phaseEls[f].sub.style.color = sobra < 0 ? 'var(--err)' : (sobra > 0 ? 'var(--ok)' : 'var(--muted)');
        }
      });

      const R = calcPlano(P);
      const anosQ = (m) => (m / 12).toFixed(1).replace('.', ',') + ' anos';
      const quitaEm = mesLabel(addMonths(R.fim, R.comExtra.meses));

      setKpi(kReforma, brl(R.reforma),
        R.meta ? pct(R.reforma / R.meta) + ' da meta de ' + brl(R.meta) + (R.reforma < R.meta ? ' (faltam ' + brl(R.meta - R.reforma) + ')' : '') : '',
        R.meta && R.reforma >= R.meta ? 'ok' : 'warn');
      setKpi(kPrecisa, brl(R.precisa) + '/mês', 'constante pelos ' + R.n + ' meses até ' + mesLabel(R.fim), '');
      setKpi(kReserva, brl(R.reserva),
        R.metaRes ? pct(R.reserva / R.metaRes) + ' do piso de ' + brl(R.metaRes) : '',
        R.metaRes && R.reserva >= R.metaRes ? 'ok' : 'warn');
      setKpi(kQuit, quitaEm, anosQ(R.comExtra.meses) + ' em vez de ' + anosQ(R.base.meses), 'ok');

      pPrice1.textContent = 'Prestação Price inicial: ' + brl(R.pmtTotal) + ' (' + brl(R.pmtBase) + (R.encargos ? ' + ' + brl(R.encargos) + ' de taxas/seguros' : '') + ', sem TR). Extra mensal no apê: ' + brl(R.extra) + (R.quit > 0 ? '. Amortização à vista nas chaves: ' + brl(R.quit) : '') + '.';
      pPrice2.textContent = 'Juros totais: ' + brl(R.comExtra.juros) + ' contra ' + brl(R.base.juros) + ' sem extra — economia estimada de ' + brl(R.base.juros - R.comExtra.juros) + '.';

      const alertas = [];
      if (R.metaRes > 0 && R.reserva < R.metaRes - 1) {
        alertas.push(h('div', { class: 'banner warn' }, 'Atenção: com os aportes atuais, a reserva chega nas chaves em ', h('b', {}, brl(R.reserva)), ' (abaixo do piso de ', h('b', {}, brl(R.metaRes)), '). Entradas extras (EXEC / Dungeon Co.) completam a reserva primeiro.'));
      }
      if (R.obra < -1) {
        alertas.push(h('div', { class: 'banner err' }, 'Provisão da intermediária insuficiente: faltam ', h('b', {}, brl(-R.obra)), ' para cobrir a intermediária na data de vencimento.'));
      }
      if (R.meta > 0 && R.reforma < R.meta) {
        alertas.push(h('div', { class: 'banner' }, 'Com a renda real atual, faltam ', h('b', {}, brl(R.meta - R.reforma)), ' para bater a meta de reforma de ', h('b', {}, brl(R.meta)), ' até as chaves (a diferença pode vir de EXEC, Dungeon Co. ou cortes).'));
      }
      mount(pAlertas, alertas);

      const labels = R.base.serie.map((_, k) => 'ano ' + k);
      const dBase = R.base.serie;
      const dPlan = R.comExtra.serie.concat(Array(Math.max(0, R.base.serie.length - R.comExtra.serie.length)).fill(0));
      if (!saldoChart) {
        saldoChart = chart(chartWrap.querySelector('canvas'), {
          type: 'line',
          money: true,
          data: { labels, datasets: [{ label: 'Sem extra', data: dBase }, { label: 'Com o plano', data: dPlan }] }
        });
      } else {
        saldoChart.data.labels = labels;
        saldoChart.data.datasets[0].data = dBase;
        saldoChart.data.datasets[1].data = dPlan;
        saldoChart.update('none');
      }
    }

    const campo = (label, key, type, hint) => h('label', { class: 'field' },
      h('span', {}, label),
      h('input', {
        type: type || 'number',
        step: type === 'date' ? null : 'any',
        value: P[key] ?? '',
        oninput: (e) => { P[key] = type === 'date' ? e.target.value : toNum(e.target.value); atualizar(); }
      }),
      hint ? h('small', { class: 'muted' }, hint) : null);

    const cel = (linha, key) => h('input', {
      type: 'number',
      step: 'any',
      value: linha[key] ?? 0,
      style: 'text-align:right',
      oninput: (e) => { linha[key] = toNum(e.target.value); atualizar(); }
    });

    const tbody = h('tbody');
    P.linhas.forEach((linha, idx) => {
      const tds = [
        h('td', { class: 'col-item' }, h('input', { value: linha.nome, oninput: (e) => { linha.nome = e.target.value; } })),
        h('td', { class: 'col-tipo' }, h('select', { onchange: (e) => { linha.tipo = e.target.value; atualizar(); } },
          TIPOS_PLANO.map((t) => h('option', { value: t, selected: t === linha.tipo }, t))))
      ];
      FASES.forEach(([f]) => {
        const p = h('td', { class: 'right muted small', style: 'white-space:nowrap' });
        pctCells.push({ el: p, linha, f });
        tds.push(h('td', { class: 'col-num' }, cel(linha, f)), p);
      });
      tds.push(h('td', {}, h('button', { class: 'btn ghost sm', type: 'button', title: 'Remover', onclick: () => { P.linhas.splice(idx, 1); renderPlano(); } }, '×')));
      tbody.appendChild(h('tr', {}, tds));
    });

    const foot = h('tfoot', {},
      h('tr', {}, h('td', { colspan: 2 }, h('b', {}, 'Total alocado')), FASES.map(([f]) => { totCells[f] = h('td', { colspan: 2, class: 'right' }); return totCells[f]; }), h('td')),
      h('tr', {}, h('td', { colspan: 2 }, h('b', {}, 'Sobra sem destino')), FASES.map(([f]) => { sobraCells[f] = h('td', { colspan: 2, class: 'right' }); return sobraCells[f]; }), h('td')));

    const phaseBar = h('div', { class: 'plano-phase-bar' }, FASES.map(([f, label]) => {
      const main = h('div', { class: 'phase-main' });
      const sub = h('div', { class: 'phase-sub' });
      phaseEls[f] = { main, sub };
      const desc = f === 'v1' ? 'Até ' + fmtDate(P.chaves) : 'A partir das chaves';
      return h('div', { class: 'phase-pill' },
        h('div', { class: 'phase-name' }, label + ' · ' + desc),
        main, sub);
    }));

    mount(view,
      section('Premissas (baseadas no salário real)', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { sincronizarPlanoComOrcamento(P); renderPlano(); } }, 'Puxar do Orçamento'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { plano = JSON.parse(JSON.stringify(planoPadrao())); renderPlano(); } }, 'Restaurar sugestão'),
        h('button', { class: 'btn sm', type: 'button', onclick: async (e) => busy(e.target, async () => { st = await D.settings.set('personal', { plano: P }); toast('Plano salvo.'); }) }, 'Salvar plano')],
        h('div', { class: 'plano-premissas' },
          campo('Renda mensal real (R$)', 'renda1'),
          campo('Entrega das chaves', 'chaves', 'date'),
          campo('Rendimento líquido (% a.a.)', 'rendimento'),
          campo('Meta da reforma (R$)', 'metaReforma'),
          campo('Extras até chaves (EXEC/Dungeon)', 'extrasAteChaves', 'number', 'Opcional: completa eventual déficit da reserva e soma na reforma.')),
        h('p', { class: 'muted small', style: 'margin-bottom:0' }, 'Sem projeção de salário futuro — tudo é calculado sobre a renda real atual e saldos da Visão geral (cascata Reserva → Obra).')),
      h('div', { class: 'grid g4' }, kReforma, kPrecisa, kReserva, kQuit),
      section('Distribuição mensal', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { P.linhas.push({ nome: 'Novo item', tipo: 'Gasto', v1: 0, v3: 0 }); renderPlano(); } }, '+ Adicionar item')],
        phaseBar,
        h('div', { class: 'table-wrap' },
          h('table', { class: 'plano-table' },
            h('thead', {}, h('tr', {},
              h('th', { class: 'col-item' }, 'Item'),
              h('th', { class: 'col-tipo' }, 'Destino'),
              FASES.map(([, l]) => [h('th', { class: 'right col-num' }, l), h('th', { class: 'right' }, '%')]),
              h('th'))),
            tbody, foot))),
      h('div', { class: 'grid g2' },
        section('Financiamento a partir das chaves', null,
          pPrice1, pPrice2,
          h('p', { class: 'muted small' }, 'Amortização extra só é permitida após a obra, reduzindo o prazo. O valor separado como Quitação antes das chaves entra à vista na 1ª amortização.'),
          pAlertas),
        section('Saldo devedor por ano', null, chartWrap)));

    atualizar();
  }

  /* ---------------- 5. NOTAS FISCAIS (MEI: INTELI, EXEC E DEMAIS SERVIÇOS PESSOAIS) ---------------- */
  const TETOS_MEI = { 2026: 81000, 2027: 110000, 2028: 140000 };
  const tetoMEI = (a) => Number((stFiscal.tetos || {})[a]) || TETOS_MEI[a] || Number(stFiscal.tetoAnual) || 81000;

  function isNotaDungeon(n) {
    if (!n) return false;
    if (n.escopo === 'dungeon') return true;
    if (n.escopo === 'pessoal') return false;
    const txt = [n.modelo, n.nome, n.tomador, n.descricao, n.texto].filter(Boolean).join(' ');
    return /dungeon/i.test(txt);
  }

  function renderNotas() {
    const todas = data.fiscal_notas || [];
    const notasPessoais = todas.filter((n) => !isNotaDungeon(n));
    const notasDungeonAno = todas.filter((n) => isNotaDungeon(n) && String(n.emissao || '').slice(0, 4) === notasAno);
    const anos = Array.from(new Set(notasPessoais.map((n) => String(n.emissao || '').slice(0, 4)).concat([today().slice(0, 4)]))).filter(Boolean).sort().reverse();
    if (!anos.includes(notasAno)) notasAno = anos[0];

    const doAno = notasPessoais.filter((n) => String(n.emissao || '').slice(0, 4) === notasAno).sort((a, b) => String(b.emissao).localeCompare(String(a.emissao)));
    const modelosUsados = Array.from(new Set(doAno.map((n) => n.modelo).filter(Boolean))).sort();
    const exibidas = notasFiltroModelo === 'all' ? doAno : doAno.filter((n) => n.modelo === notasFiltroModelo);

    const teto = tetoMEI(notasAno);
    const totalPessoal = sum(doAno, (n) => n.valor);
    const totalDungeon = sum(notasDungeonAno, (n) => n.valor);
    const totalCnpj = totalPessoal + totalDungeon;
    const mesesPassados = notasAno === today().slice(0, 4) ? Number(today().slice(5, 7)) : 12;
    const projecao = mesesPassados ? (totalCnpj / mesesPassados) * 12 : 0;
    const ratio = teto > 0 ? totalCnpj / teto : 0;
    const meses = Array.from({ length: 12 }, (_, i) => notasAno + '-' + String(i + 1).padStart(2, '0'));
    const box = chartBox(240);

    const modSwitch = modelosUsados.length > 1 ? h('div', { class: 'seg-switch' },
      [['all', 'Todos (' + doAno.length + ')']].concat(modelosUsados.map((m) => [m, m])).map(([k, lab]) =>
        h('button', { type: 'button', class: notasFiltroModelo === k ? 'active' : '', onclick: () => { notasFiltroModelo = k; render(); } }, lab))) : null;

    const per = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const preencher = (t) => String(t || '').replace(/\{PERIODO\}/g, per);
    const modelosPessoais = (data.fiscal_modelos || []).filter((m) => !isNotaDungeon(m));

    mount(view,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:140px' },
          h('span', {}, 'Ano'),
          h('select', { onchange: (e) => { notasAno = e.target.value; notasFiltroModelo = 'all'; render(); } },
            anos.map((a) => h('option', { value: a, selected: a === notasAno }, a)))),
        h('span', { class: 'spacer' }),
        h('a', { class: 'btn ghost sm', href: 'https://www.nfse.gov.br/EmissorNacional', target: '_blank', rel: 'noopener' }, 'Emissor Nacional ↗'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: editTetoMEI }, 'Teto do MEI'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => editNotaFiscal() }, '+ Registrar nota')),
      h('div', { class: 'grid g4' },
        kpi('Faturado pessoal (' + notasAno + ')', brl(totalPessoal), doAno.length + ' notas (Inteli / EXEC)', 'accent'),
        kpi('Uso do teto MEI', pct(ratio, 1), 'teto ' + brl(teto) + (totalDungeon > 0 ? ' · inclui ' + brl(totalDungeon) + ' Dungeon' : ''), ratio >= 1 ? 'err' : ratio >= 0.8 ? 'warn' : 'ok'),
        kpi('Projeção anual (CNPJ)', brl(projecao), 'no ritmo atual (' + mesesPassados + 'm)', projecao > teto ? 'err' : projecao > teto * 0.8 ? 'warn' : 'ok'),
        kpi('Margem até o teto', brl(Math.max(0, teto - totalCnpj)), projecao > teto ? 'atenção ao desenquadramento' : 'folga disponível', ratio >= 0.85 ? 'warn' : 'ok')),
      section('Termômetro do teto MEI (' + notasAno + ')', [
        h('span', { class: 'tag ' + (ratio >= 1 ? 'err' : ratio >= 0.8 ? 'warn' : 'ok') }, pct(ratio, 1) + ' usado')
      ],
        progress(ratio, ratio >= 1 ? 'err' : ratio >= 0.8 ? 'warn' : 'ok'),
        h('div', { style: 'margin-top:14px' }, box),
        h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Notas de prestação de serviços pessoais (Inteli mensal, EXEC, etc.). Notas exclusivas da marca ficam em Dungeon Co. › Fiscal.')),
      section('Notas fiscais pessoais (' + notasAno + ')', [modSwitch],
        table([
          { key: 'numero', label: 'Nº' },
          { key: 'emissao', label: 'Emissão', fmt: fmtDate },
          { key: 'modelo', label: 'Modelo', render: (n) => n.modelo ? h('span', { class: 'tag info' }, n.modelo) : '—' },
          { key: 'descricao', label: 'Descrição' },
          { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
          { key: 'pdf', label: 'PDF', render: (n) => (n.pdfId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(n.pdfId)) }, 'Abrir') : '—') }
        ], exibidas, {
          onEdit: editNotaFiscal,
          empty: 'Nenhuma nota registrada em ' + notasAno + '.',
          foot: exibidas.length ? h('tr', {},
            h('td', { colspan: 4 }, 'Total exibido (' + exibidas.length + ' notas)'),
            h('td', { class: 'right' }, brl(sum(exibidas, (n) => n.valor))),
            h('td', { colspan: 2 })) : null
        })),
      section('Modelos prontos para o Emissor Nacional', [h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editModeloFiscal() }, '+ Novo modelo')],
        h('p', { class: 'muted small', style: 'margin-top:0' }, 'Use {PERIODO} no texto para preencher automaticamente o mês atual. Clique em ⧉ para copiar cada campo.'),
        modelosPessoais.length ? modelosPessoais.map((m) => h('div', { class: 'card', style: 'margin-top:12px' },
          h('div', { class: 'card-head' }, h('h3', {}, m.nome), h('div', { class: 'row' },
            h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editModeloFiscal(m) }, 'Editar'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => editNotaFiscal(null, Object.assign({}, m, { texto: preencher(m.texto) })) }, 'Registrar nota com este modelo'))),
          [['Tomador', m.tomador], ['Documento do tomador', m.documento], ['Código de tributação', m.codigo], ['Valor padrão', m.valor ? brl(m.valor) : ''], ['Descrição', preencher(m.texto)]]
            .filter((x) => x[1]).map(([k, v]) => h('div', { class: 'list-item' }, h('span', { class: 'muted', style: 'min-width:170px' }, k), h('span', { style: 'flex:1' }, v),
              h('button', { class: 'icon-btn sm', type: 'button', title: 'Copiar', onclick: () => D.copy(String(v)) }, '⧉')))))
          : h('p', { class: 'muted' }, 'Nenhum modelo cadastrado ainda.')));

    let acc = 0;
    chart(box.querySelector('canvas'), {
      type: 'bar',
      money: true,
      data: {
        labels: meses.map(monthLabel),
        datasets: [
          { label: 'No mês', data: meses.map((m) => sum(doAno.filter((n) => ym(n.emissao) === m), (n) => n.valor)), borderRadius: 5 },
          { label: 'Acumulado', type: 'line', data: meses.map((m) => (acc += sum(doAno.filter((n) => ym(n.emissao) === m), (n) => n.valor))) },
          { label: 'Teto MEI', type: 'line', data: meses.map(() => teto), pointRadius: 0, borderDash: [4, 4] }
        ]
      }
    });
  }

  async function editTetoMEI() {
    await form({
      title: 'Teto anual do MEI em ' + notasAno,
      fields: [{ name: 'teto', label: 'Teto de ' + notasAno + ' (R$)', type: 'number', value: tetoMEI(notasAno) }],
      onSubmit: async (v) => {
        stFiscal = await D.settings.set('fiscal', { tetos: Object.assign({}, stFiscal.tetos || {}, { [notasAno]: Number(v.teto) }) });
        toast('Teto do MEI atualizado.');
        render();
      }
    });
  }

  async function editNotaFiscal(row, preset) {
    row = row || {};
    const m = Object.assign({}, preset || {});
    const modelosPessoais = (data.fiscal_modelos || []).filter((x) => !isNotaDungeon(x));
    await form({
      title: row.id ? 'Editar nota fiscal' : 'Registrar nota fiscal emitida',
      fields: [
        { name: 'numero', label: 'Número', value: row.numero },
        { name: 'emissao', label: 'Emissão', type: 'date', value: row.emissao || today(), required: true },
        { name: 'modelo', label: 'Modelo', type: 'select', options: [''].concat(modelosPessoais.map((x) => x.nome)), value: row.modelo || m.nome || '' },
        { name: 'tomador', label: 'Tomador', value: row.tomador || m.tomador },
        { name: 'valor', label: 'Valor (R$)', type: 'number', value: row.valor ?? m.valor, required: true },
        { name: 'descricao', label: 'Descrição do serviço', type: 'textarea', value: row.descricao || m.texto, full: true },
        { name: 'pdf', label: row.pdfId ? 'Trocar PDF' : 'PDF da nota (opcional)', type: 'file', accept: 'application/pdf', full: true, hint: 'Fica salvo na pasta Notas Fiscais do Drive.' }
      ],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v, { escopo: 'pessoal' });
        delete out.pdf;
        if (v.pdf) out.pdfId = (await D.upload('notas', v.pdf, { compress: false, name: 'NF_' + (v.numero || 'sn') + '_' + v.emissao + '.pdf' })).id;
        upsert('fiscal_notas', await S.notas.save(out));
        toast('Nota fiscal salva.');
        render();
      },
      onDelete: row.id ? async () => { await S.notas.remove(row.id); drop('fiscal_notas', row.id); toast('Nota excluída.'); render(); } : null
    });
  }

  async function editModeloFiscal(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar modelo de nota' : 'Novo modelo de nota',
      fields: [
        { name: 'nome', label: 'Nome do modelo', value: row.nome, required: true },
        { name: 'tomador', label: 'Tomador (razão social)', value: row.tomador },
        { name: 'documento', label: 'CNPJ/CPF do tomador', value: row.documento },
        { name: 'codigo', label: 'Código de tributação / NBS', value: row.codigo },
        { name: 'valor', label: 'Valor padrão (R$)', type: 'number', value: row.valor },
        { name: 'texto', label: 'Descrição do serviço', type: 'textarea', value: row.texto, full: true }
      ],
      onSubmit: async (v) => { upsert('fiscal_modelos', await S.modelos.save(Object.assign({}, row, v, { escopo: 'pessoal' }))); toast('Modelo salvo.'); render(); },
      onDelete: row.id ? async () => { await S.modelos.remove(row.id); drop('fiscal_modelos', row.id); toast('Modelo excluído.'); render(); } : null
    });
  }

  /* ---------------- util local ---------------- */
  function upsert(col, row) {
    const arr = data[col] || (data[col] = []);
    const i = arr.findIndex((x) => x.id === row.id);
    if (i >= 0) arr[i] = row; else arr.push(row);
  }
  function drop(col, id) {
    data[col] = (data[col] || []).filter((x) => x.id !== id);
  }
})();
