/* Pessoal • Check-in mensal (preenchimento unificado que alimenta Finanças, Imóvel e Saúde) */
(function () {
  const D = Dash;
  const { h, brl, pct, progress, table, form, section, sum, ym, today, fmtDate, monthLabel, toNum, toast, busy } = D;

  const S = {
    saldos: D.store('fin_saldos'),
    lanc: D.store('cartao_lanc'),
    parc: D.store('imovel_parcelas'),
    bal: D.store('saude_balanca'),
    tre: D.store('saude_treinos')
  };

  const ORIGENS_EXTRA = ['EXEC', 'Dungeon Co.', 'Freelance', '13º / Bônus', 'Dividendos / Rendimento', 'Reembolso', 'Presente', 'Outro'];
  const DESTINOS_EXTRA = ['Reserva', 'Reforma', 'Obra', 'Livre'];
  const COT_CACHE_KEY = 'dash.cotacoes.v1';

  let st = {}, data = {}, view = null;
  let refMes = ym(today());
  let extrasEscopo = 'mes'; // 'mes' | 'ano'

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function loadCachedCot() {
    try {
      const raw = localStorage.getItem(COT_CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function custoVidaAtual() {
    const provEsp = sum(data.fin_esporadicas || [], (r) => (Number(r.valor) || 0) * (Number(r.vezesAno) || 0) / 12);
    const gastos = sum((data.fin_orcamento || []).filter((r) => r.tipo !== 'Investimento'), (r) => r.valor);
    return gastos + provEsp;
  }

  function alocacaoAtual(stObj, cot) {
    const cv = custoVidaAtual();
    const mesesRes = Math.max(1, Number(stObj.mesesReserva) || 3);
    const metaRes = stObj.reservaAuto !== false && cv > 0
      ? Math.round(cv * mesesRes * 100) / 100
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
    const Reserva = metaRes > 0 ? Math.min(reservaBruto, metaRes) : reservaBruto;
    const excedenteObra = metaRes > 0 ? Math.max(0, reservaBruto - metaRes) : 0;
    const Obra = obraDireta + excedenteObra;
    const Cripto = sum(stObj.cripto || [], (c) => {
      const p = cot && cot.brl ? Number(cot.brl[String(c.moeda || '').toUpperCase()]) : 0;
      return (isFinite(p) && p > 0 ? p : 0) * (Number(c.quantidade) || 0);
    });
    return { Reserva, Obra, Reforma: reforma, Livre: livre, Cripto, total: Reserva + Obra + reforma + livre + Cripto };
  }

  const isConstrutora = (p) => /construtora/i.test(p.tipo || '');
  const isIntermediaria = (p) => /interm/i.test((p.tipo || '') + ' ' + (p.descricao || ''));
  const isCaixaObra = (p) => /caixa.*obra/i.test(p.tipo || '');

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Check-in mensal'),
          h('p', { class: 'muted' }, 'Atualize tudo em um só lugar: renda/extras, contas, cripto, cartão, imóvel e saúde.')),
        h('div', { class: 'row' },
          h('a', { class: 'btn ghost sm', href: '../' }, '← Voltar ao Início'))),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando dados…'));

    const [s, many] = await Promise.all([
      D.settings.get('personal'),
      D.api('listMany', {
        cols: ['fin_orcamento', 'fin_esporadicas', 'fin_saldos', 'cartao_lanc', 'imovel_parcelas', 'saude_balanca', 'saude_treinos', 'caixa']
      })
    ]);
    st = s;
    data = many.data || {};
    render();
  });

  function render() {
    const anoRef = refMes.slice(0, 4);
    const cot = loadCachedCot();
    const contas = st.contas || [];
    const cripto = st.cripto || [];
    const extras = (st.entradasExtras || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const repasses = (data.caixa || []).filter((r) => r.tipo === 'Saída' && r.categoria === 'Repasse' && /vin/i.test(r.para || ''));

    // --- Status de cada bloco no mês selecionado ---
    const okSaldos = contas.some((c) => ym(c.atualizado) === refMes) || (data.fin_saldos || []).some((x) => ym(x.data) === refMes);
    const lancMes = (data.cartao_lanc || []).filter((r) => (r.fatura || ym(r.data)) === refMes);
    const semCatMes = lancMes.filter((r) => !r.categoria || r.categoria === 'Sem categoria').length;
    const okCartao = lancMes.length > 0;
    const im = st.imovel || {};
    const P = data.imovel_parcelas || [];
    const okImovel = ym(im.extratoDataBase) === refMes || P.some((p) => p.pago && ym(p.data) === refMes);
    const balMes = (data.saude_balanca || []).filter((b) => (b.pessoa || 'Vinicius') === 'Vinicius' && ym(b.data) === refMes);
    const okBalanca = balMes.length > 0;
    const treMes = (data.saude_treinos || []).filter((t) => ym(t.data) === refMes);
    const okTreinos = treMes.length > 0;

    const checks = [
      { n: 'Contas e cripto', ok: okSaldos },
      { n: 'Fatura do cartão', ok: okCartao },
      { n: 'Imóvel (PDF / Caixa)', ok: okImovel },
      { n: 'Balança (bioimpedância)', ok: okBalanca },
      { n: 'Treinos (Hevy)', ok: okTreinos }
    ];
    const feitos = checks.filter((c) => c.ok).length;

    const statusTag = (ok, txtOk, txtPend) => h('span', { class: 'tag ' + (ok ? 'ok' : 'warn') }, ok ? ('✓ ' + (txtOk || 'Atualizado')) : (txtPend || 'Pendente neste mês'));

    /* -------- Barra superior de progresso do check-in -------- */
    const barraProgresso = section('Progresso de ' + monthLabel(refMes), [
      h('label', { class: 'row', style: 'gap:6px;font-size:12.5px;color:var(--muted)' },
        'Mês:',
        h('input', { type: 'month', value: refMes, style: 'width:auto;padding:5px 10px', onchange: (e) => { if (e.target.value) { refMes = e.target.value; render(); } } })),
      h('span', { class: 'tag ' + (feitos === checks.length ? 'ok' : 'info') }, feitos + '/' + checks.length + ' concluídos')
    ],
      progress(feitos / checks.length, feitos === checks.length ? 'ok' : 'warn'),
      h('div', { class: 'summary-strip', style: 'margin-top:12px' },
        checks.map((c) => h('span', { class: 'summary-chip' },
          h('span', { style: 'color:' + (c.ok ? 'var(--ok)' : 'var(--warn)') }, c.ok ? '✓' : '○'), ' ', c.n))));

    /* -------- Bloco 1: Renda & Ganhos extras -------- */
    const extrasMes = extras.filter((e) => ym(e.data) === refMes);
    const extrasAno = extras.filter((e) => String(e.data || '').slice(0, 4) === anoRef);
    const repMesVal = sum(repasses.filter((r) => ym(r.data) === refMes), (r) => r.valor);
    const repAnoVal = sum(repasses.filter((r) => String(r.data || '').slice(0, 4) === anoRef), (r) => r.valor);
    const extrasLista = extrasEscopo === 'mes' ? extrasMes : extrasAno;

    const inpRenda = h('input', { type: 'number', step: 'any', value: st.renda ?? '' });
    const inExData = h('input', { type: 'date', value: refMes === ym(today()) ? today() : (refMes + '-15') });
    const inExOrig = h('select', {}, ORIGENS_EXTRA.map((o) => h('option', { value: o }, o)));
    const inExDest = h('select', {}, DESTINOS_EXTRA.map((o) => h('option', { value: o }, o)));
    const inExDesc = h('input', { type: 'text', placeholder: 'Ex.: projeto EXEC, bônus, venda…' });
    const inExVal = h('input', { type: 'number', step: 'any', placeholder: '0,00' });

    const blocoRenda = section('1. Renda e ganhos extras', [
      h('span', { class: 'tag ok' }, 'Extras ' + monthLabel(refMes) + ': ' + brl(sum(extrasMes, (e) => e.valor) + repMesVal)),
      h('span', { class: 'tag' }, 'Total ' + anoRef + ': ' + brl(sum(extrasAno, (e) => e.valor) + repAnoVal))
    ],
      h('div', { class: 'inline-fields', style: 'margin-bottom:14px' },
        h('label', { class: 'field' }, h('span', {}, 'Renda mensal fixa (R$)'), inpRenda),
        h('div', { class: 'field', style: 'justify-content:flex-end' },
          h('span', {}, '\u00A0'),
          h('button', {
            class: 'btn ghost sm',
            type: 'button',
            onclick: (e) => busy(e.target, async () => {
              st = await D.settings.set('personal', { renda: toNum(inpRenda.value) });
              toast('Renda atualizada.');
              render();
            })
          }, 'Salvar renda'))),
      h('div', { class: 'split-heading' },
        h('h3', {}, 'Ganhou a mais neste mês? Registre aqui'),
        h('div', { class: 'seg-switch' },
          [['mes', monthLabel(refMes) + ' (' + extrasMes.length + ')'], ['ano', 'Ano ' + anoRef + ' (' + extrasAno.length + ')']].map(([k, lab]) =>
            h('button', { type: 'button', class: extrasEscopo === k ? 'active' : '', onclick: () => { extrasEscopo = k; render(); } }, lab)))),
      h('div', { class: 'inline-fields', style: 'margin-bottom:12px' },
        h('label', { class: 'field' }, h('span', {}, 'Data'), inExData),
        h('label', { class: 'field' }, h('span', {}, 'De onde veio (origem)'), inExOrig),
        h('label', { class: 'field' }, h('span', {}, 'Descrição'), inExDesc),
        h('label', { class: 'field' }, h('span', {}, 'Valor (R$)'), inExVal),
        h('label', { class: 'field' }, h('span', {}, 'Destino'), inExDest),
        h('div', { class: 'field', style: 'justify-content:flex-end' },
          h('span', {}, '\u00A0'),
          h('button', {
            class: 'btn sm',
            type: 'button',
            onclick: (e) => busy(e.target, async () => {
              const valor = toNum(inExVal.value);
              if (!(valor > 0)) return toast('Informe um valor maior que zero.', 'err');
              const item = {
                id: D.uid(),
                data: inExData.value || today(),
                origem: inExOrig.value,
                descricao: inExDesc.value.trim(),
                valor: Math.round(valor * 100) / 100,
                destino: inExDest.value
              };
              const next = (st.entradasExtras || []).concat([item]);
              st = await D.settings.set('personal', { entradasExtras: next });
              toast('Ganho extra registrado (' + brl(item.valor) + ').');
              render();
            })
          }, '+ Adicionar extra'))),
      table([
        { key: 'data', label: 'Data', fmt: fmtDate },
        { key: 'origem', label: 'Origem', render: (r) => h('span', { class: 'tag info' }, r.origem || 'Outro') },
        { key: 'descricao', label: 'Descrição', render: (r) => r.descricao || '—' },
        { key: 'destino', label: 'Destino', render: (r) => h('span', { class: 'tag' }, r.destino || 'Livre') },
        { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
        { key: 'del', label: '', align: 'right', render: (r) => h('button', {
          class: 'btn ghost sm',
          type: 'button',
          title: 'Remover',
          onclick: (e) => busy(e.target, async () => {
            const next = (st.entradasExtras || []).filter((x) => x.id !== r.id);
            st = await D.settings.set('personal', { entradasExtras: next });
            toast('Ganho extra removido.');
            render();
          })
        }, '×') }
      ], extrasLista, { empty: 'Nenhum ganho extra lançado neste período.' }),
      repMesVal > 0 ? h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Repasses da Dungeon Co. registrados no caixa em ' + monthLabel(refMes) + ': ' + brl(repMesVal) + ' (somados automaticamente no topo).') : null);

    /* -------- Bloco 2: Saldos das Contas & Cripto -------- */
    const contaInputs = contas.map((c) => ({ c, el: h('input', { type: 'number', step: 'any', value: c.saldo ?? 0 }) }));
    const criptoInputs = cripto.map((cr) => ({ cr, el: h('input', { type: 'number', step: 'any', value: cr.quantidade ?? 0 }) }));

    const blocoSaldos = section('2. Contas, investimentos e cripto', [
      statusTag(okSaldos, 'Atualizado em ' + monthLabel(refMes)),
      h('a', { class: 'btn ghost sm', href: '../financas/' }, 'Abrir Finanças →')
    ],
      h('div', { class: 'inline-fields', style: 'margin-bottom:12px' },
        contaInputs.map(({ c, el }) => h('label', { class: 'field' },
          h('span', {}, c.nome + (c.instituicao ? ' (' + c.instituicao + ')' : '')),
          el,
          h('small', { class: 'muted' }, (c.objetivo || 'Livre') + (c.atualizado ? ' · att. ' + fmtDate(c.atualizado) : '')))),
        criptoInputs.map(({ cr, el }) => {
          const p = cot && cot.brl ? Number(cot.brl[String(cr.moeda || '').toUpperCase()]) : 0;
          return h('label', { class: 'field' },
            h('span', {}, 'Cripto · ' + cr.moeda + ' (qtd.)'),
            el,
            h('small', { class: 'muted' }, p > 0 ? '≈ ' + brl(p * (Number(cr.quantidade) || 0)) : 'quantidade da carteira'));
        })),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn sm',
          type: 'button',
          onclick: (e) => busy(e.target, async () => {
            const listContas = contaInputs.map(({ c, el }) => Object.assign({}, c, { saldo: toNum(el.value), atualizado: today() }));
            const listCripto = criptoInputs.map(({ cr, el }) => ({ moeda: cr.moeda, quantidade: toNum(el.value) })).filter((x) => x.quantidade > 0);
            st = await D.settings.set('personal', { contas: listContas, cripto: listCripto });
            const o = alocacaoAtual(st, loadCachedCot());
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
            toast('Saldos, criptos e snapshot de hoje salvos.');
            render();
          })
        }, 'Salvar saldos e gravar snapshot de hoje'),
        h('span', { class: 'muted small' }, 'Alimenta Visão geral, evolução do patrimônio, Runway e cascata Reserva → Obra.')));

    /* -------- Bloco 3: Cartão de crédito -------- */
    const blocoCartao = section('3. Cartão de crédito (' + monthLabel(refMes) + ')', [
      statusTag(okCartao, lancMes.length + ' lançamentos · ' + brl(sum(lancMes, (r) => r.valor)), 'Sem fatura importada'),
      h('a', { class: 'btn sm', href: '../financas/#cartao' }, 'Importar / revisar fatura →')
    ],
      h('p', { class: 'muted small', style: 'margin:0' },
        okCartao
          ? 'Fatura de ' + monthLabel(refMes) + ' somando ' + brl(sum(lancMes, (r) => r.valor)) + (semCatMes ? '. Há ' + semCatMes + ' lançamentos sem categoria para classificar.' : '. Todos os lançamentos estão categorizados.')
          : 'Baixe o XLSX/CSV/OFX/PDF da fatura do cartão e importe na aba Finanças › Cartão de crédito.'));

    /* -------- Bloco 4: Imóvel (Casaviva PDF + Caixa obra) -------- */
    const pagoConst = sum(P.filter((p) => p.pago && isConstrutora(p)), (p) => p.valor);
    const pendConst = sum(P.filter((p) => !p.pago && isConstrutora(p)), (p) => p.valor);
    const inCxData = h('input', { type: 'date', value: refMes + '-28' });
    const inCxVal = h('input', { type: 'number', step: 'any', placeholder: 'Ex.: 720,00' });
    const inCxPago = h('input', { type: 'checkbox', checked: true });

    const blocoImovel = section('4. Imóvel (Casaviva + Caixa obra)', [
      statusTag(okImovel, im.extratoDataBase ? 'Extrato ' + fmtDate(im.extratoDataBase) : 'Atualizado'),
      h('button', { class: 'btn sm', type: 'button', onclick: importarExtratoPDF }, 'Importar Extrato PDF (Casaviva)')
    ],
      h('div', { class: 'summary-strip', style: 'margin-bottom:14px' },
        h('span', { class: 'summary-chip' }, 'Construtora paga: ', h('b', {}, brl(pagoConst))),
        h('span', { class: 'summary-chip' }, 'A pagar: ', h('b', {}, brl(pendConst))),
        im.liberadoCaixa ? h('span', { class: 'summary-chip' }, 'Liberado Caixa: ', h('b', {}, brl(im.liberadoCaixa))) : null,
        im.extratoDataBase ? h('span', { class: 'summary-chip' }, 'Último PDF: ', h('b', {}, fmtDate(im.extratoDataBase))) : null),
      h('div', { class: 'split-heading' }, h('h3', {}, 'Lançar boleto de juros de obra (Caixa) do mês')),
      h('div', { class: 'inline-fields' },
        h('label', { class: 'field' }, h('span', {}, 'Vencimento'), inCxData),
        h('label', { class: 'field' }, h('span', {}, 'Valor do boleto (R$)'), inCxVal),
        h('label', { class: 'field' }, h('span', {}, 'Já pago?'), h('div', { class: 'row', style: 'height:38px' }, inCxPago, h('span', { class: 'small muted' }, 'Marcar como pago'))),
        h('div', { class: 'field', style: 'justify-content:flex-end' },
          h('span', {}, '\u00A0'),
          h('button', {
            class: 'btn ghost sm',
            type: 'button',
            onclick: (e) => busy(e.target, async () => {
              const valor = toNum(inCxVal.value);
              if (!(valor > 0)) return toast('Informe o valor do boleto.', 'err');
              const row = {
                data: inCxData.value || today(),
                tipo: 'Caixa (obra)',
                descricao: 'Encargos de obra (Ag Prestação Habitacional)',
                valor: Math.round(valor * 100) / 100,
                pago: !!inCxPago.checked
              };
              upsert('imovel_parcelas', await S.parc.save(row));
              toast('Boleto Caixa (obra) salvo.');
              render();
            })
          }, '+ Salvar boleto Caixa'))));

    /* -------- Bloco 5: Saúde (Bioimpedância + Hevy) -------- */
    const B = (data.saude_balanca || []).filter((b) => (b.pessoa || 'Vinicius') === 'Vinicius').sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const lastB = B[B.length - 1];
    const T = (data.saude_treinos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));

    const bIn = {
      data: h('input', { type: 'date', value: today() }),
      horario: h('input', { type: 'time', value: '' }),
      condicao: h('select', {}, ['Jejum matinal', 'Fora do jejum', 'Pós-treino'].map((x) => h('option', { value: x }, x))),
      peso: h('input', { type: 'number', step: 'any', placeholder: lastB ? String(lastB.peso) : 'kg' }),
      gordura: h('input', { type: 'number', step: 'any', placeholder: '%' }),
      mme: h('input', { type: 'number', step: 'any', placeholder: 'kg' }),
      massaMuscular: h('input', { type: 'number', step: 'any', placeholder: 'kg' }),
      visceral: h('input', { type: 'number', step: 'any', placeholder: 'índice' }),
      agua: h('input', { type: 'number', step: 'any', placeholder: '%' }),
      proteina: h('input', { type: 'number', step: 'any', placeholder: '%' }),
      metabolismo: h('input', { type: 'number', step: 'any', placeholder: 'kcal' }),
      idadeMetabolica: h('input', { type: 'number', step: 'any', placeholder: 'anos' }),
      ossos: h('input', { type: 'number', step: 'any', placeholder: 'kg' }),
      gorduraSubcutanea: h('input', { type: 'number', step: 'any', placeholder: '%' }),
      foto: h('input', { type: 'file', accept: 'image/*' })
    };

    const blocoSaude = section('5. Saúde (Bioimpedância + Hevy)', [
      statusTag(okBalanca, 'Pesagem em ' + monthLabel(refMes), 'Sem pesagem no mês'),
      statusTag(okTreinos, treMes.length + ' treinos no mês', 'Sem treinos no mês'),
      h('button', {
        class: 'btn sm',
        type: 'button',
        onclick: (e) => busy(e.target, async () => {
          const r = await D.api('hevySync');
          data.saude_treinos = await S.tre.list();
          const parts = [];
          if (r.novos) parts.push(r.novos + ' novos');
          if (r.atualizados) parts.push(r.atualizados + ' atualizados');
          toast(parts.length ? 'Hevy: ' + parts.join(', ') + '.' : 'Hevy já está em dia.');
          render();
        })
      }, 'Sincronizar Hevy')
    ],
      h('div', { class: 'summary-strip', style: 'margin-bottom:14px' },
        h('span', { class: 'summary-chip' }, 'Última pesagem: ', h('b', {}, lastB ? fmtDate(lastB.data) + ' (' + lastB.peso + ' kg · ' + (lastB.gordura ?? '—') + '%)' : 'nenhuma')),
        h('span', { class: 'summary-chip' }, 'Último treino Hevy: ', h('b', {}, T[0] ? fmtDate(T[0].data) + ' · ' + T[0].titulo : 'nenhum'))),
      h('div', { class: 'inline-fields', style: 'margin-bottom:12px' },
        h('label', { class: 'field' }, h('span', {}, 'Data'), bIn.data),
        h('label', { class: 'field' }, h('span', {}, 'Horário'), bIn.horario),
        h('label', { class: 'field' }, h('span', {}, 'Condição'), bIn.condicao),
        h('label', { class: 'field' }, h('span', {}, 'Peso (kg) *'), bIn.peso),
        h('label', { class: 'field' }, h('span', {}, 'Gordura (%)'), bIn.gordura),
        h('label', { class: 'field' }, h('span', {}, 'MME (kg)'), bIn.mme),
        h('label', { class: 'field' }, h('span', {}, 'Musc. total (kg)'), bIn.massaMuscular),
        h('label', { class: 'field' }, h('span', {}, 'Visceral'), bIn.visceral),
        h('label', { class: 'field' }, h('span', {}, 'Água (%)'), bIn.agua),
        h('label', { class: 'field' }, h('span', {}, 'Proteína (%)'), bIn.proteina),
        h('label', { class: 'field' }, h('span', {}, 'TMB (kcal)'), bIn.metabolismo),
        h('label', { class: 'field' }, h('span', {}, 'Idade met.'), bIn.idadeMetabolica),
        h('label', { class: 'field' }, h('span', {}, 'Ossos (kg)'), bIn.ossos),
        h('label', { class: 'field' }, h('span', {}, 'Subcutânea (%)'), bIn.gorduraSubcutanea),
        h('label', { class: 'field' }, h('span', {}, 'Foto da balança (opcional)'), bIn.foto)),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn sm',
          type: 'button',
          onclick: (e) => busy(e.target, async () => {
            const peso = toNum(bIn.peso.value);
            if (!(peso > 0)) return toast('Informe o peso para salvar a medição.', 'err');
            const numOrEmpty = (el) => (el.value === '' ? '' : toNum(el.value));
            const out = {
              pessoa: 'Vinicius',
              data: bIn.data.value || today(),
              horario: bIn.horario.value || '',
              condicao: bIn.condicao.value,
              peso,
              gordura: numOrEmpty(bIn.gordura),
              mme: numOrEmpty(bIn.mme),
              massaMuscular: numOrEmpty(bIn.massaMuscular),
              visceral: numOrEmpty(bIn.visceral),
              agua: numOrEmpty(bIn.agua),
              proteina: numOrEmpty(bIn.proteina),
              metabolismo: numOrEmpty(bIn.metabolismo),
              idadeMetabolica: numOrEmpty(bIn.idadeMetabolica),
              ossos: numOrEmpty(bIn.ossos),
              gorduraSubcutanea: numOrEmpty(bIn.gorduraSubcutanea)
            };
            if (out.gordura !== '') out.gorduraKg = Math.round(peso * out.gordura) / 100;
            if (out.mme !== '') out.mmePct = Math.round((out.mme / peso) * 1000) / 10;
            const alt = Number((st.saude || {}).altura) || 0;
            if (alt > 0) out.imc = Math.round((peso / Math.pow(alt / 100, 2)) * 10) / 10;
            const f = bIn.foto.files && bIn.foto.files[0];
            if (f) out.fotoId = (await D.upload('balanca', f, { name: 'balanca_vinicius_' + out.data + '.jpg' })).id;
            upsert('saude_balanca', await S.bal.save(out));
            toast('Medição da balança salva.');
            render();
          })
        }, 'Salvar medição da balança'),
        h('a', { class: 'btn ghost sm', href: '../saude/' }, 'Ver gráficos de Saúde →')));

    mount(view, barraProgresso, blocoRenda, blocoSaldos, blocoCartao, blocoImovel, blocoSaude);
  }

  /* ---------------- Importador de Extrato PDF (Casaviva / Exto) ---------------- */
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
    const grabNum = (re) => { const m = re.exec(fullText); return m ? toNum(m[1]) : null; };
    const grabDate = (re) => { const m = re.exec(fullText); return m ? brDateToISO(m[1]) : ''; };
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
      if (cod === 'C') return;
      const nums = tail.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g) || [];
      if (nums.length < 3) return;
      const valPago = toNum(nums[nums.length - 1]);
      const valPresente = toNum(nums[nums.length - 2]);
      const valCorrigido = toNum(nums[nums.length - 3]);
      const pago = Boolean(pagBr) || valPago > 0;
      const valor = Math.round((pago ? (valPago > 0 ? valPago : valCorrigido) : (valCorrigido > 0 ? valCorrigido : valPresente)) * 100) / 100;
      const dataIso = brDateToISO(vencBr);
      const pagIso = pagBr ? brDateToISO(pagBr) : '';
      const [kNum, nNum] = seq.split('/').map((x) => parseInt(x, 10));
      const tipo = cod === 'I' ? 'Construtora (intermediária)' : 'Construtora';
      const descricao = cod === 'S'
        ? (nNum === 1 ? 'Sinal' : 'Entrada ' + kNum + '/' + nNum)
        : cod === 'I' ? 'Intermediária ' + dataIso.slice(0, 4) : 'Mensal ' + kNum + '/' + nNum;
      parcelas.push({ parcelaId: parcId, seq: seq + '-' + cod, data: dataIso, dataPagamento: pagIso, tipo, descricao, valor, pago });
    });
    return { meta, parcelas };
  }

  async function importarExtratoPDF() {
    let parsed = null;
    await form({
      title: 'Importar Extrato de Cliente (PDF Casaviva)',
      submitLabel: 'Ler PDF',
      fields: [{ name: 'arquivo', label: 'PDF do Extrato', type: 'file', accept: '.pdf', required: true, full: true, hint: 'Lido 100% no seu navegador.' }],
      onSubmit: async (v) => {
        try {
          if (!v.arquivo) throw new Error('Escolha o PDF do extrato.');
          const lines = await extractPdfLines(v.arquivo);
          const res = parseExtratoCasaviva(lines);
          if (!res.parcelas.length) throw new Error('Não encontrei parcelas no formato do Extrato Casaviva.');
          parsed = res;
        } catch (err) {
          toast(err.message || 'Erro ao ler PDF.', 'err');
          return false;
        }
      }
    });
    if (!parsed) return;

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
        const descLimpa = /corrige pelo INCC/i.test(match.descricao || '') ? (it.pago ? it.descricao : it.descricao + ' (INCC)') : match.descricao;
        if (mudouValor || mudouPago || faltaMeta || descLimpa !== match.descricao) {
          toSave.push(Object.assign({}, match, { descricao: descLimpa, valor: it.valor, pago: it.pago, parcelaId: it.parcelaId, dataPagamento: it.dataPagamento || match.dataPagamento || '' }));
          atualizadas++;
        } else semMudanca++;
      } else {
        toSave.push({ data: it.data, tipo: it.tipo, descricao: it.descricao, valor: it.valor, pago: it.pago, parcelaId: it.parcelaId, dataPagamento: it.dataPagamento });
        novas++;
      }
    });

    const m = parsed.meta;
    const resumo = [
      (m.dataBase ? 'Data base ' + fmtDate(m.dataBase) + ' · ' : '') + parsed.parcelas.length + ' parcelas.',
      atualizadas + ' para atualizar, ' + novas + ' novas, ' + semMudanca + ' iguais.',
      m.totalPago !== null ? 'Pago ' + brl(m.totalPago) + ' · A pagar ' + brl(m.totalAPagar || 0) + '.' : '',
      m.liberadoCaixa !== null ? 'Repasse Caixa: ' + brl(m.liberadoCaixa) + (m.financiadoCaixa ? ' de ' + brl(m.financiadoCaixa) : '') + '.' : ''
    ].filter(Boolean).join(' ');

    await form({
      title: 'Confirmar importação do extrato',
      submitLabel: 'Aplicar atualizações',
      fields: [{ name: 'info', label: 'Resumo encontrado no PDF', type: 'textarea', rows: 4, value: resumo, full: true }],
      onSubmit: async () => {
        if (toSave.length) (await S.parc.saveMany(toSave)).forEach((r) => upsert('imovel_parcelas', r));
        const patchIm = Object.assign({}, st.imovel || {});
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
})();
