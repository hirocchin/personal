/**
 * Vivário Axie — Módulo Google Apps Script (Mentor de Execução Atômica v2)
 * =========================================================================
 * Cole este arquivo como `Vivario.gs` no projeto do Google Apps Script do hub `personal`.
 * Zero segredos ou dados pessoais ficam no código; tudo vem das Propriedades do Script.
 *
 * PASSO 1 — Configurações do Projeto -> Propriedades do script:
 *   - GEMINI_API_KEY              (obrigatória p/ IA real dos 5 Axies; padrão gemini-2.5-flash)
 *   - VIVARIO_TODO_FILE_ID        (ID do TODO.md na raiz do Google Drive, leitura automática)
 *   - VIVARIO_HARNESS_FILE_ID     (ID do harness_estado-atual.md no Drive, leitura automática)
 *   - VIVARIO_INTELI_CALENDAR_ID  (opcional: ID da agenda institucional, somente leitura)
 *   - VIVARIO_AUTO_LEVEL1         (opcional: "true" para Jesus remanejar [Vivário] sozinho em conflitos)
 *   - VIVARIO_NTFY_TOPIC          (opcional: nome secreto do seu tópico no app ntfy.sh p/ push no celular)
 *   - VIVARIO_EMAIL_NOTIFY        (opcional: "true" para enviar aviso curto por e-mail quando houver alerta)
 *   - VIVARIO_APP_URL             (opcional: URL do seu Vivário p/ abrir ao tocar na notificação push)
 *   - VIVARIO_MODEL               (opcional: padrão "gemini-2.5-flash")
 *
 * PASSO 2 — No switch(action) do seu doPost(e), após autenticar o usuário Google, adicione:
 *   case 'vivarioSyncCalendar':  return jsonOut(vivarioHandleSyncCalendar_(body));
 *   case 'vivarioCouncil':       return jsonOut(vivarioHandleCouncil_(body));
 *   case 'vivarioApplyCalendar': return jsonOut(vivarioHandleApplyCalendar_(body));
 *
 * PASSO 3 — Implantar -> Gerenciar implantações -> Editar -> Nova versão -> Implantar.
 * PASSO 4 (automação 24h) — Execute `vivarioInstallTriggers()` uma vez no editor:
 *   - Monitor de 15 em 15 min (0 chamadas à Gemini se a agenda não mudar; resolve Nível 1 sozinho e envia push!)
 *   - Lembretes leves opcionais de Segunda 07h30 e Sexta 16h20.
 *
 * TRAVAS INVIOLÁVEIS NO SERVIDOR (G8 + Guardrails de Logística):
 *   - Fuso horário fixo: America/Sao_Paulo (nunca UTC).
 *   - Somente eventos com prefixo "[Vivário]" na agenda pessoal podem ser criados/movidos/apagados.
 *   - Eventos manuais, terceiros, agenda Inteli e feriados são estritamente SOMENTE LEITURA.
 *   - Academia proibida entre 17h00 e 20h00.
 *   - Blocos produtivos densos bloqueados após 19h00 e na faixa noturna 20h30–23h00.
 *   - Almoço invisível 12h00–13h30 e fins de semana protegidos (somente SEG a SEX).
 */

var VIVARIO_TZ = 'America/Sao_Paulo';
var VIVARIO_PREFIX = '[Vivário]';
var VIVARIO_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];
var VIVARIO_HOLIDAY_CAL = 'pt-br.brazilian#holiday@group.v.calendar.google.com';

/* ---------- Utilitários de data (America/Sao_Paulo) ---------- */

function vivarioGetWeekWindow_(weekOffset) {
  var offset = Number(weekOffset) || 0;
  var now = new Date();
  var dayOfWeek = Number(Utilities.formatDate(now, VIVARIO_TZ, 'u')); // 1=Mon .. 7=Sun
  var monday = new Date(now.getTime() - (dayOfWeek - 1) * 86400000 + offset * 7 * 86400000);
  var monStr = Utilities.formatDate(monday, VIVARIO_TZ, 'yyyy-MM-dd');
  var start = new Date(monStr + 'T00:00:00-03:00');
  var end = new Date(start.getTime() + 5 * 86400000 - 1000); // Sexta 23:59:59
  return { start: start, end: end, mondayIso: monStr, weekOffset: offset };
}

function vivarioDateForDayKey_(dayKey, hourDecimal, weekOffset) {
  var idx = VIVARIO_DAYS.indexOf(dayKey);
  if (idx < 0) throw new Error('Dia inválido (somente SEG a SEX permitido).');
  var win = vivarioGetWeekWindow_(weekOffset || 0);
  var dayDate = new Date(win.start.getTime() + idx * 86400000);
  var iso = Utilities.formatDate(dayDate, VIVARIO_TZ, 'yyyy-MM-dd');
  var hh = Math.floor(hourDecimal);
  var mm = Math.round((hourDecimal - hh) * 60);
  var hhStr = (hh < 10 ? '0' : '') + hh;
  var mmStr = (mm < 10 ? '0' : '') + mm;
  return new Date(iso + 'T' + hhStr + ':' + mmStr + ':00-03:00');
}

function vivarioToDecimalHour_(dateObj) {
  var h = Number(Utilities.formatDate(dateObj, VIVARIO_TZ, 'H'));
  var m = Number(Utilities.formatDate(dateObj, VIVARIO_TZ, 'm'));
  return Math.round((h + m / 60) * 100) / 100;
}

function vivarioDayKeyOf_(dateObj) {
  var u = Number(Utilities.formatDate(dateObj, VIVARIO_TZ, 'u'));
  return u >= 1 && u <= 5 ? VIVARIO_DAYS[u - 1] : null;
}

function vivarioOverlaps_(aS, aE, bS, bE) {
  return aS < bE && bS < aE;
}

function vivarioInferOwnerAndKind_(title, isInteliCal) {
  var t = String(title || '').toLowerCase();
  if (isInteliCal || t.indexOf('inteli') >= 0 || t.indexOf('escritório') >= 0 || t.indexOf('campus') >= 0) {
    return { owner: 'inteli', kind: 'campus' };
  }
  if (t.indexOf('academia') >= 0 || t.indexOf('treino') >= 0 || t.indexOf('gym') >= 0) {
    return { owner: 'personal', kind: 'gym' };
  }
  if (t.indexOf('mestrado') >= 0 || t.indexOf('usp') >= 0 || t.indexOf('realidades') >= 0 || t.indexOf('qualifica') >= 0) {
    return { owner: 'mestrado', kind: 'deep_work' };
  }
  if (t.indexOf('dungeon') >= 0 || t.indexOf('3d') >= 0 || t.indexOf('frieren') >= 0 || t.indexOf('impress') >= 0) {
    return { owner: 'dungeon', kind: 'production' };
  }
  return { owner: 'boss', kind: 'meeting' };
}

function vivarioReadDriveText_(fileId) {
  if (!fileId) return '';
  try {
    return DriveApp.getFileById(fileId).getBlob().getDataAsString('UTF-8');
  } catch (e) {
    return '';
  }
}

/* ---------- Push Notification no Celular (ntfy.sh + fallback e-mail) ---------- */

function vivarioCleanNtfyTopic_(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/ntfy\.sh\//i, '')
    .replace(/^\/+|\/+$/g, '');
}

function vivarioSendMobileAlert_(title, message, priority) {
  var props = PropertiesService.getScriptProperties();
  var ntfyTopic = vivarioCleanNtfyTopic_(props.getProperty('VIVARIO_NTFY_TOPIC'));
  var ntfyToken = String(props.getProperty('VIVARIO_NTFY_TOKEN') || '').trim();
  var appUrl = (props.getProperty('VIVARIO_APP_URL') || 'https://hirocchin.github.io/personal/vivario/').trim();
  var prioNum = priority === 'high' ? 4 : priority === 'low' ? 2 : 3;
  var results = { ntfy: 'desativado', email: 'desativado' };

  if (ntfyTopic) {
    try {
      var reqOpts = {
        method: 'post',
        contentType: 'application/json; charset=utf-8',
        payload: JSON.stringify({
          topic: ntfyTopic,
          title: String(title || 'Vivário Axie'),
          message: String(message || ''),
          priority: prioNum,
          tags: ['seedling', 'calendar'],
          click: appUrl
        }),
        muteHttpExceptions: true
      };
      if (ntfyToken) {
        reqOpts.headers = { Authorization: 'Bearer ' + ntfyToken };
      }
      var resp = UrlFetchApp.fetch('https://ntfy.sh', reqOpts);
      results.ntfy = 'HTTP ' + resp.getResponseCode() + ' (' + ntfyTopic + (ntfyToken ? ', autenticado' : ', anônimo') + ')';
    } catch (e) {
      results.ntfy = 'ERRO: ' + (e && e.message || e);
    }
  }

  if (props.getProperty('VIVARIO_EMAIL_NOTIFY') === 'true') {
    try {
      var me = Session.getEffectiveUser().getEmail();
      if (me) {
        MailApp.sendEmail(me, '[Vivário Axie] ' + title, message + (appUrl ? '\n\nAbrir Vivário: ' + appUrl : ''));
        results.email = 'enviado';
      }
    } catch (e) {
      results.email = 'ERRO: ' + (e && e.message || e);
    }
  }
  return results;
}

function vivarioTestarPush() {
  var props = PropertiesService.getScriptProperties();
  var topic = vivarioCleanNtfyTopic_(props.getProperty('VIVARIO_NTFY_TOPIC'));
  if (!topic) {
    console.log('ATENÇÃO: propriedade VIVARIO_NTFY_TOPIC está vazia nas Propriedades do Script!');
    return;
  }
  var res = vivarioSendMobileAlert_(
    'Teste do Vivário Axie',
    'Jesus falando: push funcionando no seu celular! Toque para abrir o Vivário.',
    'high'
  );
  console.log('Resultado do teste push:', JSON.stringify(res));
}

/* ---------- 1. Sincronização de Calendar + Drive (TODO.md + Harness) ---------- */

function vivarioHandleSyncCalendar_(body) {
  var props = PropertiesService.getScriptProperties();
  var weekOffset = (body && Number(body.weekOffset)) || 0;
  var hasGeminiKey = Boolean(props.getProperty('GEMINI_API_KEY'));
  var inteliCalId = props.getProperty('VIVARIO_INTELI_CALENDAR_ID') || '';
  var todoFileId = props.getProperty('VIVARIO_TODO_FILE_ID') || '';
  var harnessFileId = props.getProperty('VIVARIO_HARNESS_FILE_ID') || '';
  var pushConfigured = Boolean((props.getProperty('VIVARIO_NTFY_TOPIC') || '').trim() || props.getProperty('VIVARIO_EMAIL_NOTIFY') === 'true');
  var win = vivarioGetWeekWindow_(weekOffset);
  var blocks = [];

  // Agenda pessoal (principal)
  var personalCal = CalendarApp.getDefaultCalendar();
  personalCal.getEvents(win.start, win.end).forEach(function (ev) {
    if (ev.isAllDayEvent()) return;
    var dayKey = vivarioDayKeyOf_(ev.getStartTime());
    if (!dayKey) return;
    var title = ev.getTitle() || '(Sem título)';
    var isVivario = title.indexOf(VIVARIO_PREFIX) === 0;
    var meta = vivarioInferOwnerAndKind_(title, false);
    blocks.push({
      id: 'cal-' + ev.getId().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16),
      calendarEventId: ev.getId(),
      day: dayKey,
      dateIso: Utilities.formatDate(ev.getStartTime(), VIVARIO_TZ, 'yyyy-MM-dd'),
      startHour: vivarioToDecimalHour_(ev.getStartTime()),
      endHour: vivarioToDecimalHour_(ev.getEndTime()),
      title: title,
      owner: meta.owner,
      kind: meta.kind,
      source: isVivario ? 'vivario' : 'manual',
      fixed: !isVivario
    });
  });

  // Agenda institucional Inteli (SOMENTE LEITURA)
  if (inteliCalId) {
    try {
      var inteliCal = CalendarApp.getCalendarById(inteliCalId);
      if (inteliCal) {
        inteliCal.getEvents(win.start, win.end).forEach(function (ev) {
          if (ev.isAllDayEvent()) return;
          var dayKey = vivarioDayKeyOf_(ev.getStartTime());
          if (!dayKey) return;
          blocks.push({
            id: 'int-' + ev.getId().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16),
            day: dayKey,
            dateIso: Utilities.formatDate(ev.getStartTime(), VIVARIO_TZ, 'yyyy-MM-dd'),
            startHour: vivarioToDecimalHour_(ev.getStartTime()),
            endHour: vivarioToDecimalHour_(ev.getEndTime()),
            title: ev.getTitle() || 'Compromisso Inteli',
            owner: 'inteli',
            kind: 'campus',
            source: 'inteli',
            fixed: true
          });
        });
      }
    } catch (e) {}
  }

  // Feriados nacionais do Brasil (SOMENTE LEITURA, 3 semanas à frente)
  var holidays = [];
  try {
    var holCal = CalendarApp.getCalendarById(VIVARIO_HOLIDAY_CAL);
    if (holCal) {
      var threeWeeksEnd = new Date(win.start.getTime() + 21 * 86400000);
      holCal.getEvents(win.start, threeWeeksEnd).forEach(function (ev) {
        holidays.push({
          dateIso: Utilities.formatDate(ev.getStartTime(), VIVARIO_TZ, 'yyyy-MM-dd'),
          title: ev.getTitle()
        });
      });
    }
  } catch (e) {}

  // Leitura de TODO.md e harness_estado-atual.md no Google Drive (somente leitura)
  var todoMarkdown = vivarioReadDriveText_(todoFileId);
  var harnessFull = vivarioReadDriveText_(harnessFileId);
  var harnessExcerpt = harnessFull ? harnessFull.slice(0, 1400) : '';

  // Consumir log de ações autônomas Nível 1 feitas em segundo plano pelo monitor
  var autoLog = [];
  try {
    var rawLog = props.getProperty('VIVARIO_AUTO_LOG');
    if (rawLog) {
      autoLog = JSON.parse(rawLog);
      props.deleteProperty('VIVARIO_AUTO_LOG');
    }
  } catch (e) {}

  return {
    ok: true,
    weekOffset: weekOffset,
    weekStartIso: win.mondayIso,
    blocks: blocks,
    holidays: holidays,
    todoMarkdown: todoMarkdown,
    harnessExcerpt: harnessExcerpt,
    driveConnected: Boolean(todoMarkdown || harnessExcerpt),
    hasGeminiKey: hasGeminiKey,
    pushConfigured: pushConfigured,
    autoLog: autoLog
  };
}

/* ---------- 2. Conselho dos 5 Axies via Gemini API ---------- */

function vivarioHandleCouncil_(body) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = props.getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    return { ok: false, error: 'GEMINI_API_KEY não configurada nas Propriedades do Script.' };
  }
  var model = props.getProperty('VIVARIO_MODEL') || 'gemini-2.5-flash';
  var prompt = String((body && body.prompt) || '').trim();
  if (!prompt) {
    return { ok: false, error: 'Prompt vazio.' };
  }

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey);

  var payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.35,
      responseMimeType: 'application/json'
    }
  };

  var resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var code = resp.getResponseCode();
  var raw = resp.getContentText();
  if (code < 200 || code >= 300) {
    return { ok: false, error: 'Gemini HTTP ' + code + ': ' + raw.slice(0, 220) };
  }

  var parsed = JSON.parse(raw);
  var text = '';
  if (parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts) {
    text = parsed.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
  }
  return { ok: true, text: text, model: model };
}

/* ---------- 3. Escrita Segura na Agenda Pessoal (somente [Vivário]) ---------- */

function vivarioValidateServerGuardrails_(blk) {
  if (!blk || VIVARIO_DAYS.indexOf(blk.day) < 0) {
    throw new Error('Bloqueado: apenas dias úteis (SEG a SEX) são permitidos.');
  }
  var s = Number(blk.startHour);
  var e = Number(blk.endHour);
  if (!isFinite(s) || !isFinite(e) || e <= s) {
    throw new Error('Bloqueado: horário inválido.');
  }
  if (vivarioOverlaps_(s, e, 12, 13.5)) {
    throw new Error('Bloqueado (Nível 3): faixa 12h00–13h30 reservada para almoço invisível.');
  }
  if (blk.kind === 'gym' && vivarioOverlaps_(s, e, 17, 20)) {
    throw new Error('Bloqueado (Nível 3): academia proibida entre 17h00 e 20h00.');
  }
  if ((blk.kind === 'deep_work' || blk.kind === 'production') && e > 19) {
    throw new Error('Bloqueado (Nível 3): nenhum bloco produtivo denso após 19h00.');
  }
  if (vivarioOverlaps_(s, e, 20.5, 23)) {
    throw new Error('Bloqueado (Nível 3): faixa 20h30–23h00 protegida.');
  }
}

function vivarioHandleApplyCalendar_(body) {
  var actions = (body && body.actions) || [];
  var weekOffset = (body && Number(body.weekOffset)) || 0;
  if (!Array.isArray(actions) || actions.length === 0) {
    return { ok: true, applied: 0 };
  }
  var cal = CalendarApp.getDefaultCalendar();
  var applied = 0;

  actions.forEach(function (act) {
    if (act.type === 'add' && act.block) {
      vivarioValidateServerGuardrails_(act.block);
      var title = String(act.block.title || '').trim();
      if (title.indexOf(VIVARIO_PREFIX) !== 0) title = VIVARIO_PREFIX + ' ' + title;
      var desc = [];
      if (act.block.idealGoal) desc.push('Meta Ideal: ' + act.block.idealGoal);
      if (act.block.minFloor) desc.push('Piso Mínimo: ' + act.block.minFloor);
      cal.createEvent(
        title,
        vivarioDateForDayKey_(act.block.day, act.block.startHour, weekOffset),
        vivarioDateForDayKey_(act.block.day, act.block.endHour, weekOffset),
        { description: desc.join('\n') }
      );
      applied++;
    } else if (act.type === 'move' && act.block && act.block.calendarEventId) {
      vivarioValidateServerGuardrails_(act.block);
      var evMove = cal.getEventById(act.block.calendarEventId);
      if (!evMove || evMove.getTitle().indexOf(VIVARIO_PREFIX) !== 0) {
        throw new Error('Bloqueado (Nível 3): só é permitido mover eventos marcados com [Vivário].');
      }
      evMove.setTime(
        vivarioDateForDayKey_(act.block.day, act.block.startHour, weekOffset),
        vivarioDateForDayKey_(act.block.day, act.block.endHour, weekOffset)
      );
      applied++;
    } else if (act.type === 'remove' && act.block && act.block.calendarEventId) {
      var evDel = cal.getEventById(act.block.calendarEventId);
      if (!evDel || evDel.getTitle().indexOf(VIVARIO_PREFIX) !== 0) {
        throw new Error('Bloqueado (Nível 3): só é permitido apagar eventos marcados com [Vivário].');
      }
      evDel.deleteEvent();
      applied++;
    }
  });

  return { ok: true, applied: applied };
}

/* ---------- 4. Automação 24h: Resolução Nível 1 no Servidor + Push ---------- */

function vivarioFindSafeSlotServer_(dayBlocks, duration, kind, preferAfternoon) {
  var candidates = preferAfternoon
    ? [13.5, 14, 14.5, 15, 15.5, 16, 16.5, 17, 17.5, 8.5, 9, 9.5, 10]
    : [8.5, 9, 9.5, 10, 10.5, 13.5, 14, 14.5, 15, 15.5, 16];

  for (var i = 0; i < candidates.length; i++) {
    var s = candidates[i];
    var e = Math.round((s + duration) * 100) / 100;
    if (vivarioOverlaps_(s, e, 12, 13.5)) continue;
    if (vivarioOverlaps_(s, e, 20.5, 23)) continue;
    if ((kind === 'deep_work' || kind === 'production') && e > 19) continue;
    if (kind === 'gym' && vivarioOverlaps_(s, e, 17, 20)) continue;

    var clash = false;
    for (var j = 0; j < dayBlocks.length; j++) {
      var o = dayBlocks[j];
      if (vivarioOverlaps_(s, e, o.startHour, o.endHour)) { clash = true; break; }
      if (kind === 'gym' && o.kind === 'campus' && o.startHour >= e && (o.startHour - e) < 0.9) { clash = true; break; }
      if ((kind === 'deep_work' || kind === 'production') && o.kind === 'campus' && o.endHour <= s && (s - o.endHour) < 0.5) { clash = true; break; }
    }
    if (!clash) return { startHour: s, endHour: e };
  }
  return null;
}

/**
 * Roda a cada 15 min:
 * - Se nada mudou na agenda -> encerra em milissegundos (0 tokens!).
 * - Se um evento novo colidiu com um bloco [Vivário] e VIVARIO_AUTO_LEVEL1=true:
 *   Jesus remaneja o bloco [Vivário] para uma janela segura sozinho e manda push te avisando.
 * - Se não houver janela segura (Nível 2) -> manda push pedindo sua aprovação no Vivário.
 */
function vivarioWatcherTrigger() {
  var props = PropertiesService.getScriptProperties();
  var sync = vivarioHandleSyncCalendar_({ weekOffset: 0 });
  var blocks = sync.blocks || [];

  var fingerprint = Utilities.base64Encode(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify(blocks.map(function (b) { return b.day + b.startHour + b.endHour + b.title; }))
    )
  );
  var prev = props.getProperty('VIVARIO_LAST_CAL_HASH') || '';
  if (prev === fingerprint) return; // Sem mudança -> custo ZERO!

  props.setProperty('VIVARIO_LAST_CAL_HASH', fingerprint);
  if (!prev) return; // Primeira execução apenas registra a assinatura inicial

  var autoEnabled = props.getProperty('VIVARIO_AUTO_LEVEL1') === 'true';
  var cal = CalendarApp.getDefaultCalendar();
  var movedSummaries = [];
  var unresolvedConflicts = [];

  VIVARIO_DAYS.forEach(function (day) {
    var dayBlocks = blocks.filter(function (b) { return b.day === day; });
    dayBlocks.forEach(function (blk) {
      if (blk.source !== 'vivario' || !blk.calendarEventId) return;
      var hasClash = dayBlocks.some(function (o) {
        return o.id !== blk.id && vivarioOverlaps_(blk.startHour, blk.endHour, o.startHour, o.endHour);
      });
      if (!hasClash) return;

      if (autoEnabled) {
        var duration = Math.round((blk.endHour - blk.startHour) * 100) / 100;
        var others = dayBlocks.filter(function (o) { return o.id !== blk.id; });
        var safe = vivarioFindSafeSlotServer_(others, duration, blk.kind, blk.owner === 'dungeon');
        var targetDay = day;

        // Se o dia atual estiver lotado, tenta realocar o bloco [Vivário] para outro dia útil livre da semana atual
        if (!safe) {
          for (var dIdx = 0; dIdx < VIVARIO_DAYS.length; dIdx++) {
            var altDay = VIVARIO_DAYS[dIdx];
            if (altDay === day) continue;
            var altBlocks = blocks.filter(function (b) { return b.day === altDay; });
            if (blk.kind === 'gym' && altBlocks.some(function (b) { return b.kind === 'gym'; })) continue;
            var altSafe = vivarioFindSafeSlotServer_(altBlocks, duration, blk.kind, blk.owner === 'dungeon');
            if (altSafe) {
              safe = altSafe;
              targetDay = altDay;
              break;
            }
          }
        }

        if (safe) {
          var ev = cal.getEventById(blk.calendarEventId);
          if (ev && ev.getTitle().indexOf(VIVARIO_PREFIX) === 0) {
            ev.setTime(
              vivarioDateForDayKey_(targetDay, safe.startHour, 0),
              vivarioDateForDayKey_(targetDay, safe.endHour, 0)
            );
            blk.day = targetDay;
            blk.startHour = safe.startHour;
            blk.endHour = safe.endHour;
            movedSummaries.push(
              'Jesus moveu "' + blk.title + '" para ' + targetDay + ' ' + safe.startHour + 'h–' + safe.endHour + 'h (Nível 1).'
            );
            return;
          }
        }
      }
      unresolvedConflicts.push(day + ': conflito envolvendo "' + blk.title + '" (precisa da sua aprovação).');
    });
  });

  if (movedSummaries.length > 0) {
    var logArr = [];
    try { logArr = JSON.parse(props.getProperty('VIVARIO_AUTO_LOG') || '[]'); } catch (e) {}
    movedSummaries.forEach(function (s) {
      logArr.push({ iso: new Date().toISOString(), summary: s });
    });
    props.setProperty('VIVARIO_AUTO_LOG', JSON.stringify(logArr.slice(-15)));
  }

  if (movedSummaries.length > 0 || unresolvedConflicts.length > 0) {
    var msgParts = [];
    if (movedSummaries.length) msgParts.push('Ajustes automáticos (Nível 1):\n• ' + movedSummaries.join('\n• '));
    if (unresolvedConflicts.length) msgParts.push('Aguardando sua decisão (Nível 2):\n• ' + unresolvedConflicts.join('\n• '));
    vivarioSendMobileAlert_(
      unresolvedConflicts.length ? 'Jesus precisa da sua aprovação' : 'Jesus ajustou sua agenda',
      msgParts.join('\n\n'),
      unresolvedConflicts.length ? 'high' : 'default'
    );
  } else {
    vivarioSendMobileAlert_(
      'Agenda atualizada',
      'Detectei alteração na sua semana (' + blocks.length + ' eventos), sem conflitos com blocos [Vivário].',
      'low'
    );
  }
}

function vivarioMondayReminderTrigger() {
  vivarioSendMobileAlert_(
    'Planejamento de Segunda',
    'Bom dia! Abra o Vivário Axie para alinhar dias presenciais do Inteli e aprovar os blocos da semana com o Jesus.',
    'default'
  );
}

function vivarioFridayReminderTrigger() {
  vivarioSendMobileAlert_(
    'Fechamento de Sexta',
    'Hora de fechar a semana sem culpa: confirme seus treinos, TODO.md e horas do Inteli no Vivário Axie.',
    'default'
  );
}

function vivarioInstallTriggers() {
  vivarioRemoveTriggers();
  ScriptApp.newTrigger('vivarioWatcherTrigger').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('vivarioMondayReminderTrigger').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).nearMinute(30).create();
  ScriptApp.newTrigger('vivarioFridayReminderTrigger').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(16).nearMinute(20).create();
}

function vivarioRemoveTriggers() {
  var handlers = {
    vivarioWatcherTrigger: true,
    vivarioMondayReminderTrigger: true,
    vivarioFridayReminderTrigger: true
  };
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers[t.getHandlerFunction()]) {
      ScriptApp.deleteTrigger(t);
    }
  });
}
