/**
 * Vivário Axie — Módulo Google Apps Script (Mentor de Execução Atômica)
 * =====================================================================
 * Cole este arquivo como um novo arquivo .gs (ex.: Vivario.gs) no seu projeto
 * do Google Apps Script do hub `personal` (o mesmo da EXEC_URL em assets/core.js).
 *
 * PASSO 1 — Propriedades do Script (Configurações do Projeto -> Propriedades do script):
 *   - GEMINI_API_KEY              (obrigatória p/ IA real dos 5 Axies; use gemini-2.5-flash)
 *   - VIVARIO_INTELI_CALENDAR_ID  (opcional: ID da agenda institucional, somente leitura)
 *   - VIVARIO_MODEL               (opcional: padrão "gemini-2.5-flash")
 *   - VIVARIO_EMAIL_NOTIFY        (opcional: "true" para enviar resumo curto se o Calendar mudar)
 *
 * PASSO 2 — No switch(action) dentro do seu doPost(e), após autenticar o usuário, adicione:
 *   case 'vivarioSyncCalendar':  return jsonOut(vivarioHandleSyncCalendar_());
 *   case 'vivarioCouncil':       return jsonOut(vivarioHandleCouncil_(body));
 *   case 'vivarioApplyCalendar': return jsonOut(vivarioHandleApplyCalendar_(body));
 *
 * PASSO 3 — Implantar -> Gerenciar implantações -> Nova versão.
 * PASSO 4 (opcional) — Execute uma vez `vivarioInstallTriggers()` para ligar o
 *   monitoramento automático a cada 15 min (0 chamadas à Gemini se a agenda não mudar).
 *
 * REGRAS INVIOLÁVEIS APLICADAS NO SERVIDOR (G8 + Guardrails de Logística):
 *   - Fuso horário fixo: America/Sao_Paulo (nunca UTC).
 *   - Apenas eventos com prefixo "[Vivário]" na agenda pessoal podem ser criados/movidos/apagados.
 *   - Eventos manuais, convites de terceiros, agenda do Inteli e feriados são ESTRITAMENTE somente leitura.
 *   - Academia bloqueada entre 17h00 e 20h00.
 *   - Blocos produtivos densos bloqueados após 19h00 e na faixa noturna 20h30–23h00.
 *   - Fins de semana protegidos (somente SEG a SEX).
 */

var VIVARIO_TZ = 'America/Sao_Paulo';
var VIVARIO_PREFIX = '[Vivário]';
var VIVARIO_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX'];
var VIVARIO_HOLIDAY_CAL = 'pt-br.brazilian#holiday@group.v.calendar.google.com';

/* ---------- Utilitários de data (America/Sao_Paulo) ---------- */

function vivarioGetWeekWindow_() {
  var now = new Date();
  var dayOfWeek = Number(Utilities.formatDate(now, VIVARIO_TZ, 'u')); // 1=Mon .. 7=Sun
  var monday = new Date(now.getTime() - (dayOfWeek - 1) * 86400000);
  var monStr = Utilities.formatDate(monday, VIVARIO_TZ, 'yyyy-MM-dd');
  var start = new Date(monStr + 'T00:00:00-03:00');
  var end = new Date(start.getTime() + 5 * 86400000 - 1000); // Sexta 23:59:59
  return { start: start, end: end, mondayIso: monStr };
}

function vivarioDateForDayKey_(dayKey, hourDecimal) {
  var idx = VIVARIO_DAYS.indexOf(dayKey);
  if (idx < 0) throw new Error('Dia inválido (somente SEG a SEX permitido).');
  var win = vivarioGetWeekWindow_();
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
  var u = Number(Utilities.formatDate(dateObj, VIVARIO_TZ, 'u')); // 1..7
  return u >= 1 && u <= 5 ? VIVARIO_DAYS[u - 1] : null;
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

/* ---------- 1. Sincronização de Leitura do Google Calendar ---------- */

function vivarioHandleSyncCalendar_() {
  var props = PropertiesService.getScriptProperties();
  var hasGeminiKey = Boolean(props.getProperty('GEMINI_API_KEY'));
  var inteliCalId = props.getProperty('VIVARIO_INTELI_CALENDAR_ID') || '';
  var win = vivarioGetWeekWindow_();
  var blocks = [];

  // Agenda pessoal (principal)
  var personalCal = CalendarApp.getDefaultCalendar();
  var personalEvents = personalCal.getEvents(win.start, win.end);
  personalEvents.forEach(function (ev) {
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

  // Agenda institucional Inteli (SOMENTE LEITURA, se configurada)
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
    } catch (e) {
      // ignora erro se agenda secundária não estiver acessível
    }
  }

  // Feriados nacionais do Brasil (SOMENTE LEITURA)
  var holidays = [];
  try {
    var holCal = CalendarApp.getCalendarById(VIVARIO_HOLIDAY_CAL);
    if (holCal) {
      var twoWeeksEnd = new Date(win.start.getTime() + 14 * 86400000);
      holCal.getEvents(win.start, twoWeeksEnd).forEach(function (ev) {
        holidays.push({
          dateIso: Utilities.formatDate(ev.getStartTime(), VIVARIO_TZ, 'yyyy-MM-dd'),
          title: ev.getTitle()
        });
      });
    }
  } catch (e) {
    // ignora se calendário público não estiver assinado
  }

  return {
    ok: true,
    weekStartIso: win.mondayIso,
    blocks: blocks,
    holidays: holidays,
    hasGeminiKey: hasGeminiKey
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
  if (blk.kind === 'gym' && s < 20 && e > 17) {
    throw new Error('Bloqueado (Nível 3): academia proibida entre 17h00 e 20h00.');
  }
  if ((blk.kind === 'deep_work' || blk.kind === 'production') && e > 19) {
    throw new Error('Bloqueado (Nível 3): nenhum bloco produtivo denso após 19h00.');
  }
  if (s < 23 && e > 20.5) {
    throw new Error('Bloqueado (Nível 3): faixa 20h30–23h00 protegida.');
  }
}

function vivarioHandleApplyCalendar_(body) {
  var actions = (body && body.actions) || [];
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
        vivarioDateForDayKey_(act.block.day, act.block.startHour),
        vivarioDateForDayKey_(act.block.day, act.block.endHour),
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
        vivarioDateForDayKey_(act.block.day, act.block.startHour),
        vivarioDateForDayKey_(act.block.day, act.block.endHour)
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

/* ---------- 4. Gatilho Agendado (Monitor de Alterações no Calendar) ---------- */

/**
 * Roda a cada 15 min: se a agenda não mudou, encerra em milissegundos (0 tokens).
 * Se houve mudança, grava alerta no PropertiesService e opcionalmente envia 1 resumo curto por e-mail.
 */
function vivarioWatcherTrigger() {
  var props = PropertiesService.getScriptProperties();
  var sync = vivarioHandleSyncCalendar_();
  var fingerprint = Utilities.base64Encode(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify(sync.blocks.map(function (b) { return b.day + b.startHour + b.endHour + b.title; }))
    )
  );
  var prev = props.getProperty('VIVARIO_LAST_CAL_HASH') || '';
  if (prev === fingerprint) return; // Sem mudança -> 0 chamadas à Gemini!

  props.setProperty('VIVARIO_LAST_CAL_HASH', fingerprint);
  props.setProperty('VIVARIO_LAST_CHANGE_ISO', new Date().toISOString());

  if (props.getProperty('VIVARIO_EMAIL_NOTIFY') === 'true' && prev) {
    var me = Session.getEffectiveUser().getEmail();
    if (me) {
      MailApp.sendEmail(
        me,
        '[Vivário Axie] Alteração detectada na sua Google Agenda',
        'O monitor do Vivário detectou mudança na sua semana (' + sync.blocks.length +
        ' eventos). Abra o Vivário para o Jesus e os Axies revisarem o encaixe.'
      );
    }
  }
}

function vivarioInstallTriggers() {
  vivarioRemoveTriggers();
  ScriptApp.newTrigger('vivarioWatcherTrigger').timeBased().everyMinutes(15).create();
}

function vivarioRemoveTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'vivarioWatcherTrigger') {
      ScriptApp.deleteTrigger(t);
    }
  });
}
