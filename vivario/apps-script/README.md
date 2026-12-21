# Integração Google Apps Script — Vivário Axie (v2)

Este módulo conecta o **Vivário Axie** ao seu **Google Calendar** (`America/Sao_Paulo`), ao **Google Drive** (`TODO.md` + `harness_estado-atual.md`), à **Gemini API**, à **autonomia Nível 1 do Jesus em segundo plano** e às **notificações push no celular (via ntfy.sh)** — mantendo zero segredos ou dados pessoais no GitHub.

## Passo a passo (4 minutos)

1. Abra o projeto do Google Apps Script ligado à sua `EXEC_URL` (em `assets/core.js`).
2. Crie (ou substitua) o arquivo `Vivario.gs` colando o código de [`vivario_apps_script.gs`](./vivario_apps_script.gs).
3. No arquivo principal (`Code.gs`), dentro do `switch (action)` do `doPost(e)` (depois da validação do login Google), adicione estas 3 linhas:

```javascript
case 'vivarioSyncCalendar':  return jsonOut(vivarioHandleSyncCalendar_(body));
case 'vivarioCouncil':       return jsonOut(vivarioHandleCouncil_(body));
case 'vivarioApplyCalendar': return jsonOut(vivarioHandleApplyCalendar_(body));
```

4. Em **Configurações do Projeto → Propriedades do script**, configure:
   - `GEMINI_API_KEY`: sua chave da Gemini API (`gemini-2.5-flash`).
   - `VIVARIO_TODO_FILE_ID`: ID do seu `TODO.md` na raiz do Drive (permite que os Axies leiam prioridades e prazos efetivos automaticamente).
   - `VIVARIO_HARNESS_FILE_ID`: ID do seu `harness_estado-atual.md` em `_AI_Systems/Antigravity/03_Harness/`.
   - `VIVARIO_AUTO_LEVEL1`: `true` (permite que o Jesus remaneje blocos `[Vivário]` sozinho em conflitos sem precisar esperar você abrir o app).
   - `VIVARIO_NTFY_TOPIC`: escolha um nome secreto qualquer (ex.: `vivario-seu-codigo-secreto`), instale o app gratuito **ntfy** no celular (Android/iOS) e assine esse mesmo tópico para receber **notificações push instantâneas** sem Telegram!
   - `VIVARIO_APP_URL`: `https://hirocchin.github.io/personal/vivario/` (ao tocar na notificação, abre direto o Vivário).
   - *(Opcional)* `VIVARIO_INTELI_CALENDAR_ID`: ID da agenda institucional do Inteli (somente leitura).
   - *(Opcional)* `VIVARIO_EMAIL_NOTIFY`: `true` se também quiser receber resumo por e-mail.

5. Clique em **Implantar → Gerenciar implantações → Editar → Nova versão → Implantar** (aceite as permissões do Google Calendar e Google Drive na primeira vez).
6. Para ligar a **automação 24h**, selecione `vivarioInstallTriggers` no topo do editor e clique em **Executar** uma vez (ativa o monitor de 15 em 15 min com custo zero de tokens quando a agenda não muda, além dos lembretes de segunda 07h30 e sexta 16h20).

## Instalar o Vivário como aplicativo no celular (PWA)
Abra `https://hirocchin.github.io/personal/vivario/` no Chrome (Android) ou Safari (iOS) e toque em **Adicionar à tela inicial** (ele abre em tela cheia com ícone próprio do Jesus).
