# NoneFit: guia para quem mexe no código

App pessoal de um usuário só, em português do Brasil, usado todo dia no celular Android e no computador. O [README.md](README.md) explica a instalação e as integrações, e o [PLANO.md](PLANO.md) lista o que o app faz. Aqui ficam as regras que não aparecem lendo um arquivo só.

## Comandos

- `npm run dev`: servidor de desenvolvimento em http://localhost:5173 (banco local vazio, sem login; não entrar com a conta ali).
- `npm run typecheck` (3 s), `npm run lint` (regras dos hooks, 1 s) e `npm test` (vitest, ~30 s): rodar os três antes de qualquer commit.
- `npm run e2e` (~1,5 min): abre todas as telas com dados de exemplo, no tamanho do celular e do computador, e falha em erro de tela ou em página mais larga que a tela. `npm run e2e:dev` faz o mesmo no servidor de desenvolvimento. Na primeira vez: `npx playwright install chromium`.
- `npm run build:android`: gera a versão do app Android e copia para `android/` (o APK sai pelo Gradle, veja "Android").

## Publicar

- Cada push na `main` publica o site (GitHub Pages) **e** a versão que o app Android baixa sozinho, depois de o CI passar o lint, os testes e o teste das telas. Nada vai para a `main`, para o Supabase (SQL, funções) ou para o celular sem o dono pedir.
- Mensagens de commit em português: uma frase dizendo o que mudou para quem usa.
- Funcionalidade pronta ganha uma linha no PLANO.md; o README muda quando muda a instalação ou uma integração.
- Sessões na nuvem fazem push direto na `main`: `git fetch` antes de começar.

## Dados

- **Local-first.** Tudo é gravado no IndexedDB (Dexie, `src/db`) e sincronizado depois. Gravar sempre por `save`, `patch`, `mutate`, `remove` e `restore` de `src/db/repo.ts`: eles marcam o registro para sincronizar. Apagar é lógico (`deleted: 1`); as leituras passam por `alive()`.
- **Ajustes** são uma linha só. Mudar com `updateSettings((guardado) => ({ … }))` (`src/db/settings.ts`), que parte do que está gravado; um objeto montado no render sobrescreve a mudança anterior. A função roda depois de ler o banco: o valor de um campo (`event.target.value`) é lido antes de chamá-la, não dentro dela.
- **Tabela sincronizada nova:** entra em `SYNCED_TABLES`, ganha uma versão nova do Dexie em `src/db/schema.ts`, e o upgrade apaga o cursor de pull (`PULL_CURSOR`). Mudança só de índice não mexe no cursor.
- **Só acrescentar.** O esquema local e o formato dos registros só ganham coisas: o app do celular pode voltar para uma versão anterior (que abre o banco já atualizado pela mais nova), e os aparelhos ficam em versões diferentes por um tempo.
- **Em conflito vale a alteração mais recente do registro inteiro.** Dois aparelhos escrevem em `dailyHealth` (o Garmin de qualquer um, as fases do sono só do celular): quem importa espera a primeira sincronização terminar.
- **Leituras compartilhadas.** O que várias telas leem ao mesmo tempo (`useActivities`, `useSessions`, `useWeights`, `useTemplates`, `useExerciseMap`, `useSettings`) passa por `useShared` (`src/db/shared.ts`): uma consulta só, e o mesmo objeto para todas. Nunca alterar no lugar (`sort`, `push`…); copiar antes. Em desenvolvimento o resultado vem congelado, e alterar dispara erro na hora.
- Os melhores trechos das corridas (recordes, previsões) vêm de um resumo guardado no aparelho (`src/features/running/efforts.ts`), não das amostras de cada corrida.

## Telas

- Textos em português, curtos e diretos, como os que já existem. Números por `src/lib/format.ts` (vírgula decimal), datas por `src/lib/dates.ts`. A semana começa no domingo.
- **Identidade Folhas 2** (a da família None, `src/index.css`): grafite escuro por padrão e a versão clara em papel (`:root[data-theme='light']`), escolhidas em Ajustes > Aparência (`settings.theme`: claro, escuro ou o do aparelho; `src/lib/theme.ts` põe `data-theme` no `<html>`, e um script no `index.html` o põe antes de o app desenhar). Cor nova vai nas variáveis, com o valor claro também; nada de cor fixa que só leia no escuro (para o que muda só no claro, a variante `light:`, como `light:shadow-black/10`). Gráficos e mapas leem as cores pelo `useChartTokens`, que redesenha quando o tema muda. O verde do NoneFit (`--accent`) fica em todos os controles; texto sobre ele em `text-on-accent`. As cores `--tone-*` ficam nos ícones e nos dados (gráficos, barras), nunca nos controles. Números grandes com a classe `num` (Barlow Condensed); o resto em Inter. O título de um bloco é o `BlockLabel` (ponto verde e o nome em maiúsculas), que o `Card` já põe. O painel lateral não segue `settings.theme`: tem o seu fundo, escolhido em Ajustes > Painel lateral, e o claro dele vem de `html.painel` com `prefers-color-scheme: light`.
- Reaproveitar `src/components` (`ui.tsx`, `Modal.tsx`, `Toast.tsx`, `SwipeToDelete.tsx`, `PeriodControl.tsx`, os pagers) antes de criar outro.
- **Apagar:** `useRemoveWithUndo()` (aviso com "Desfazer"); o que tem histórico pede confirmação com `Confirm`. O botão diz "Apagar".
- **Celular primeiro (375 px).** Um elemento `sr-only` ou absoluto dentro de uma rolagem lateral precisa de um ancestral `relative` dentro dela, ou alarga a página e a barra de baixo sai da tela. O teste das telas pega isso.
- **Largura no computador.** O app ocupa a janela toda, sem largura máxima. Tela de cartões pede `wide="full"` à `Page` e ganha mais colunas, não cartões esticados; tela de ler, de preencher ou de ajustar (Resumo, Sessão, Diário, Ajustes, as listas) e a tela ainda sem dados ficam na coluna do meio. Abaixo de 1280 px é uma coluna só, como no celular.
- **Colunas:** `<Columns>` recebe as duas colunas da janela de 1280 px, cada uma um `<Stack>` de cartões ou um `<Split>` com dois `Stack`; de 1792 px em diante cada `Stack` vira uma coluna de até 768 px (os de um `Split`, a partir de 1792 ou de 2304 px, pelo `from`). A pilha da esquerda tem os cartões que vêm primeiro no celular; o que fica fora das colunas numa tela larga leva `MIDDLE`. Dentro de um cartão, layout que depende da largura usa container query (`@container`, `@sm:`), não `sm:`.
- Tela nova entra em `src/App.tsx` (carregada sob demanda), nos menus de `src/components/sections.ts` e em `e2e/routes.ts`.
- **O que rola.** No celular só o conteúdo rola, entre as barras (`data-scroller`, `src/lib/scroll.ts`), e a página em si nunca faz bounce: nada de barra `fixed` por cima do conteúdo, nem de `window.scrollTo`/`scrollY` (usar `scrollScreen`, `scrollTop` e `screenScroller`). No computador quem rola é a página.
- **Voltar do Android** (`src/lib/back.ts`): fecha o que está aberto (`role="dialog"` ou `data-closes-on-back`, pelo Esc), senão segue o `back` da `Page`, senão vai para a primeira tela, e dela sai do app. No app Android a navegação sempre troca o endereço (não empilha histórico).
- Animações respeitam `prefers-reduced-motion`.

## Servidor (Supabase)

- Chaves (Anthropic, Garmin, SisRUN) ficam só nos segredos das funções. O repositório e o site são públicos: nunca no cliente, nunca em arquivo.
- As funções (`supabase/functions`) rodam com `verify_jwt = false` e conferem o usuário elas mesmas; o cliente chama por `invokeFunction` (`src/sync/functions.ts`), que tem tempo limite e traz a mensagem da função.
- SQL novo é um arquivo em `supabase/migrations`, que pode rodar de novo sem estragar, com teste em `supabase/records.test.ts` (pglite) e o passo no README. Aplicar no projeto e publicar função são feitos à mão, com o OK do dono.

## Android

- O app é o mesmo código web dentro do Capacitor (`android/`), com plugins próprios em `android/app/src/main/java/io/github/nonegustavo/fitness/`.
- **Na tela ou só acordado.** Com o app fora da tela, o serviço acorda a página a cada 5 minutos (`BackgroundService.kt`), e o único jeito é ela se ler como visível, sem ninguém olhando. O que depende do usuário estar ali usa `onScreen` e `onScreenChange` (`src/lib/screen.ts`), não `visibilityState` e `visibilitychange`. Trabalho de segundo plano entra por `onWake` (`src/sync/background.ts`) e decide pela hora do relógio se é a vez dele: os timers param com a página suspensa.
- **Duas páginas, um banco.** O painel lateral (`painel.html`, `src/panel`) é outra página, num WebView próprio, sobre o mesmo banco e o mesmo `localStorage`. Ele não tem plugins do Capacitor nem sincronização: o que grava por `src/db/repo.ts` é avisado à página do app (`src/db/events.ts`), que sincroniza e cuida da notificação. Estado que as duas mostram, como o descanso, fica em `storedValue` (`src/lib/stored.ts`), não numa variável do módulo. O WebView suspende uma página escondida depois de 1 minuto, e uma transação aberta nela travaria as gravações da outra: `src/db/suspend.ts` solta o banco nessa hora.
- **O que chega sozinho e o que precisa de cabo.** A parte web chega ao celular pela publicação do site. Mudança em Kotlin/Java, no manifesto, no widget ou numa dependência `@capacitor/*` só chega com um APK novo, instalado pelo cabo.
- **`native-level.json`.** Um teste falha quando os fontes nativos mudam sem esse arquivo ser atualizado. Se o código web passou a depender do nativo novo, subir `level` (o celular para de se atualizar sozinho até o APK ser instalado). Se não depende, ou confere antes se o recurso existe, só atualizar o hash: `node scripts/native-hash.mjs --write`.
- Build: `npm run build:android`, depois `./gradlew assembleDebug` em `android/` com o Java do Android Studio (`JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"`).
- Antes de `adb install`, ver se o app está em uso no celular: a instalação fecha o app.

## Testes

- Lógica pura fica em arquivos `.ts` com teste ao lado (`*.test.ts`, ambiente node, sem DOM; `fake-indexeddb/auto` quando precisa do Dexie).
- O que só aparece na tela é conferido pelo teste das telas (`e2e/`, arquivos `*.e2e.ts`) e à mão no navegador, nos dois tamanhos.
