# Integração Google Apps Script — Vivário Axie

Este módulo conecta o **Vivário Axie** ao seu Google Calendar (`America/Sao_Paulo`) e à **Gemini API** usando o mesmo Google Apps Script autenticado do seu hub `personal`, mantendo zero segredos ou dados pessoais no GitHub.

## Passo a passo (3 minutos)

1. Abra o projeto do Google Apps Script que responde pela `EXEC_URL` configurada em `assets/core.js`.
2. Crie um novo arquivo de script chamado `Vivario.gs` e cole o conteúdo de [`vivario_apps_script.gs`](./vivario_apps_script.gs).
3. No arquivo principal (`Code.gs`), dentro do `switch (action)` do `doPost(e)` (depois da validação do login Google), adicione estas 3 linhas:

```javascript
case 'vivarioSyncCalendar':  return jsonOut(vivarioHandleSyncCalendar_());
case 'vivarioCouncil':       return jsonOut(vivarioHandleCouncil_(body));
case 'vivarioApplyCalendar': return jsonOut(vivarioHandleApplyCalendar_(body));
```

*(Ajuste `jsonOut(...)` e `body` para o nome da função de resposta/payload já usada no seu `doPost(e)`.)*

4. Em **Configurações do Projeto → Propriedades do script**, confirme que existe:
   - `GEMINI_API_KEY`: sua chave da Gemini API (padrão `gemini-2.5-flash`).
   - *(Opcional)* `VIVARIO_INTELI_CALENDAR_ID`: ID da agenda institucional do Inteli (somente leitura).
   - *(Opcional)* `VIVARIO_EMAIL_NOTIFY`: `true` se quiser receber um aviso curto quando o monitor detectar mudança na agenda.
5. Clique em **Implantar → Gerenciar implantações → Editar → Nova versão → Implantar** (aceite a permissão do Google Calendar na primeira vez).
6. *(Opcional — tarefa agendada)* Selecione a função `vivarioInstallTriggers` no topo do editor e clique em **Executar** uma vez para ativar o monitor de 15 em 15 minutos (custo zero de API quando a agenda não muda).
