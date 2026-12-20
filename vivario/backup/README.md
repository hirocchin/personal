# Backup Permanente — 5 Axies (Sprites, Retratos e Animações Spine 2D)

Backup completo e autocontido dos sprites individuais de cada parte do corpo, retratos oficiais em alta resolução e esqueletos Spine 2D com todas as 46 animações oficiais de cada Axie.

## Axies preservados
- **Jesus** — `#8926940` (Plant BigYak)
- **Papa** — `#5580378` (Plant)
- **Sergio** — `#6180451` (Bird)
- **Silvia** — `#6148237` (Aquatic)
- **Juju** — `#4485277` (Beast)

## Estrutura
- `axies-manifest.json` — Metadados oficiais, genes 256-bit e 512-bit, variante, combo de partes e mapa completo de arquivos.
- `portraits/` — PNGs oficiais de corpo inteiro em fundo transparente (`axie-full-transparent.png`).
- `spine/` — Arquivos `.spine.json` completos com ossos, slots, skins e todas as 46 animações oficiais (`action/idle/normal`, `draft/run-origin`, `action/idle/random-02`, ataques, etc.), compatíveis com Spine 3.8 / `pixi-spine`.
- `mixer-stuffs/v6/` — Todas as texturas PNG individuais de cada parte (corpo, sombra, olhos, orelhas, chifres, boca, costas, cauda) na mesma árvore de diretórios do CDN oficial.

## Resiliência
O Vivário em `/personal/vivario/` usa automaticamente este backup local para carregar os seus 5 Axies (e só recorre ao CDN externo se você adicionar algum novo Axie ID no futuro), garantindo que eles continuem animados mesmo se os servidores do Axie Infinity saírem do ar.
