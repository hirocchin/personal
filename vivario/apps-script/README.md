# Backend da Axie Agenda (Google Apps Script)

O backend inteiro é um arquivo só, o `Dashboards_Backend`, que vive no Apps Script e no Drive.

## Atualizar
1. No Apps Script, substitua todo o conteúdo do arquivo principal pelo `Dashboards_Backend.gs` novo e salve.
2. Execute `vivarioRelerRegras` uma vez no editor. Ela limpa o cache das regras do Drive.
3. **Implantar → Gerenciar implantações → Editar → Nova versão → Implantar.** A URL continua a mesma.
4. Só depois publique o app. O app novo precisa do backend `2026-12-23` ou mais recente.

Os gatilhos já instalados continuam valendo. `vivarioInstallTriggers` só é necessário se eles não existirem.

## Propriedades do script
Segredos ficam somente aqui, nunca no GitHub.

| Propriedade | Para que serve |
|---|---|
| `GEMINI_API_KEY` | IA dos agentes, no plano gratuito |
| `VIVARIO_MODELO_AGENTES`, `VIVARIO_MODELO_ARBITRO` | modelo específico, opcional |

## Como o conselho funciona
Cada agente é uma chamada separada, com as próprias regras do Drive e os próprios dados.
Triagem → posições independentes → réplicas, só se houver conflito → decisão do Jarvis → verificador de regras em código → uma correção, se precisar.
Nada vai ao Calendar sem passar pelo verificador e, fora do Nível 1, pela aprovação do dono.
Ajustes de Nível 1 são aplicados sozinhos, com registro no chat e Desfazer, mesmo quando a rodada começou por uma mudança na agenda.
