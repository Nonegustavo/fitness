# NoneFit

App pessoal que junta treinos, corpo, sono, hábitos, alimentação e água num lugar só, no celular e no computador, e cruza esses dados para mostrar o que anda junto. O plano completo, com as fases e de onde vem cada dado, está em [PLANO.md](PLANO.md).

## Rodar no computador

Precisa do Node 24 ou mais novo.

```bash
npm install
npm run dev
```

O app abre em http://localhost:5173. Para testar no celular na mesma rede Wi-Fi, rode `npm run dev -- --host` e abra no celular o endereço "Network" que aparece no terminal.

Outros comandos:

- `npm test`: testes da sincronização, dos cálculos e do SQL do Supabase
- `npm run lint`: confere as regras dos hooks do React
- `npm run e2e`: abre todas as telas com dados de exemplo, no tamanho do celular e do computador, e falha se alguma der erro ou ficar mais larga que a tela (na primeira vez, `npx playwright install chromium`)
- `npm run build`: confere os tipos e gera a versão de produção em `dist/`
- `npm run build:android`: gera a versão do app Android e copia para `android/` (veja [App Android](#app-android-health-connect))

## Ligar a sincronização (Supabase)

Sem isso o app funciona, mas os dados ficam só no aparelho em que foram registrados, e a foto do prato e a análise do dia ficam desligadas.

1. Crie um projeto gratuito em [supabase.com](https://supabase.com).
2. No projeto, abra **SQL Editor**, cole o conteúdo de [`supabase/migrations/20261102000000_records.sql`](supabase/migrations/20261102000000_records.sql) e rode. Depois faça o mesmo com [`20261112000000_records_rev_order.sql`](supabase/migrations/20261112000000_records_rev_order.sql), que põe em fila os envios de dois aparelhos ao mesmo tempo, para nenhum registro ficar para trás. Os arquivos podem ser rodados de novo sem estragar nada.
3. Em **Authentication → Users → Add user → Create new user**, crie seu usuário com e-mail e senha e marque **Auto Confirm User**.
4. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**, para ninguém mais criar conta no seu projeto.
5. Pelo botão **Connect** no topo do painel, copie a URL do projeto e a **publishable key**.
6. Crie o arquivo `.env.local` na raiz do projeto (modelo em [`.env.example`](.env.example)):

   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

7. Rode `npm run dev` de novo, abra **Ajustes** e entre com o usuário criado.

A publishable key pode ficar dentro do app: quem protege os dados é o login e as regras do banco, em que cada usuário só enxerga os próprios registros.

No plano gratuito, o projeto pausa depois de uma semana sem uso. É só restaurá-lo no painel; enquanto isso, o app segue funcionando no aparelho.

### Foto do prato e "descrever o que comi"

A foto (ou a descrição em texto, como "2 ovos mexidos e 1 pão francês") é analisada pelo Claude numa função do Supabase ([`supabase/functions/analyze-meal`](supabase/functions/analyze-meal/index.ts)). A chave da Anthropic fica só no servidor, e a função só atende quem está logado no seu projeto.

1. Em [platform.claude.com](https://platform.claude.com/settings/keys), crie uma chave em **API keys → Create key** e escolha um workspace para ela (por exemplo, **Default**): a API recusa chaves sem workspace. Coloque créditos em **Billing**; cada foto custa uns 5 centavos de dólar, e cada descrição, uns 2.
2. No Supabase, em **Edge Functions → Secrets**, crie o segredo `ANTHROPIC_API_KEY` com essa chave. Não coloque a chave no código nem no `.env.local`.
3. Publique a função. O id do projeto é o `xxxx` de `https://xxxx.supabase.co`:

   ```bash
   npx supabase login
   npx supabase functions deploy analyze-meal --remote=xxxx --no-verify-jwt --use-api
   ```

   O `--use-api` empacota a função nos servidores do Supabase, sem precisar do Docker. O `--no-verify-jwt` deixa a checagem de login com a própria função, que confere o usuário no Supabase Auth. Com o MCP do Supabase conectado ao Claude, dá para publicar pela ferramenta `deploy_edge_function`, com `verify_jwt` desligado.
4. Para guardar as fotos junto das refeições, rode no **SQL Editor** o conteúdo de [`supabase/migrations/20261103230000_food_photos.sql`](supabase/migrations/20261103230000_food_photos.sql). Ele cria um espaço privado no Storage, com uma pasta por usuário que só o dono lê.

A mesma função revisa os seus alimentos: em **Adicionar alimento → alimentos com valores para conferir → Revisar com IA**, ela recebe a lista (o nome e os valores de até 150 alimentos, sem fotos) e aponta os que parecem errados, como uma porção gravada como 100 g ou macros trocados. Custa alguns centavos de dólar por revisão. Depois de atualizar o código, publique a função de novo com o mesmo comando.

### Ler a tabela nutricional por foto

Ao criar um alimento (ou em **Adicionar alimento → câmera → Tabela nutricional**), uma foto da tabela da embalagem é lida pelo Claude na função [`supabase/functions/read-label`](supabase/functions/read-label/index.ts), que preenche o formulário por porção para você conferir. Usa a mesma `ANTHROPIC_API_KEY`; cada leitura custa uns 5 centavos de dólar, e só é preciso uma vez por produto.

```bash
npx supabase functions deploy read-label --remote=xxxx --no-verify-jwt --use-api
```

### Análise do dia

Uma vez por dia, ao abrir o app, o Claude lê um resumo dos seus dados e do diário e escreve o que vê e o que fazer. O resumo é montado no aparelho ([`src/features/analysis/context.ts`](src/features/analysis/context.ts)) e enviado à função [`supabase/functions/daily-insights`](supabase/functions/daily-insights/index.ts), que usa a mesma `ANTHROPIC_API_KEY`. Cada análise custa uns 15 centavos de dólar; dá para desligar a automática na tela **Análise do dia**.

```bash
npx supabase functions deploy daily-insights --remote=xxxx --no-verify-jwt --use-api
```

### Conector do Claude (seus dados, refeições, água, a análise do dia, as fichas, os treinos e os comentários pela conversa)

Em vez de copiar e colar, o Claude busca sozinho o resumo do dia, o mesmo texto do **Copiar resumo** da Análise do dia, no claude.ai e nos apps do Claude no computador e no celular. Quem monta o resumo é o app, porque parte dele só existe no aparelho (o plano do SisRUN, o calendário do Garmin, os recordes de corrida). Enquanto está aberto, ele salva o resumo junto com os outros registros: 5 minutos depois de abrir, de virar o dia ou do último registro, e na hora em que você troca de app ou de aba ([`daySummary.ts`](src/features/analysis/daySummary.ts)). A função [`supabase/functions/mcp`](supabase/functions/mcp/index.ts) é o servidor MCP que entrega esse texto ao Claude pela ferramenta `resumo_do_dia`. Ela recebe um dia (AAAA-MM-DD; sem ele, hoje no horário de Brasília) e, se pedido, as instruções da análise. O Claude entra com a sua conta pelo servidor OAuth do próprio Supabase, e você permite o acesso numa tela do app. Não há chave nova.

Pela ferramenta `ler_registros`, o Claude lê os registros como o app os guarda, para números exatos, outros períodos e o que o resumo não traz: uma tabela por vez (pesagens, refeições, treinos, corridas, sono…), dos dias pedidos ou, sem eles, dos mais recentes. Cada resposta traz até 50 mil caracteres, em registros inteiros, e diz como pedir o resto. A primeira de cada tabela traz o guia dela, com o que é cada campo e em que unidade ([`guide.ts`](supabase/functions/mcp/guide.ts)). Um teste confere o guia com os tipos do app e falha quando um campo novo fica sem explicação. As horas vêm no horário de Brasília, e os pontos de uma corrida (FC, velocidade, altitude) vêm de uma atividade por vez, com o trajeto do GPS só quando pedido.

Pelas ferramentas `registrar_refeicao` e `registrar_agua`, o Claude também registra o que você contar que comeu ou bebeu, como o **Registro rápido** do app: cada alimento com os gramas, as calorias e os macros que ele estimar, na refeição e na hora ditas (sem elas, as da hora, no horário de Brasília). Elas só acrescentam registros, de até 30 dias atrás, e um mesmo pedido que chegue duas vezes não duplica nada; corrigir ou apagar é no app ([`logging.ts`](supabase/functions/mcp/logging.ts)).

Quando é algo que você já tem no app, o Claude acha pela ferramenta `ler_alimentos` (as refeições salvas, os favoritos, os alimentos usados há pouco, e uma busca nos seus alimentos e na TACO) e registra pelo id, com os valores do app: uma refeição salva inteira, como o app a adiciona, ou cada alimento em gramas ou porções, ou, sem quantidade, a da última vez. O registro fica ligado ao alimento, como um feito no app, e o alimento guarda a quantidade como a última usada ([`foods.ts`](supabase/functions/mcp/foods.ts)).

Pela ferramenta `registrar_analise`, o Claude guarda no app a análise do dia que escreveu numa conversa (numa rotina de todo dia, por exemplo), com o texto e o dia (sem ele, hoje no horário de Brasília; até 30 dias atrás). É uma por dia: salvar de novo no mesmo dia troca a anterior. Ela aparece em **Análise do dia**, no cartão **Análise do Claude**, nos **Outros dias** e, enquanto o app não tem a própria análise do dia, no cartão do **Hoje**. Apagar é no app ([`analysis.ts`](supabase/functions/mcp/analysis.ts)).

Pela ferramenta `ler_agenda`, o Claude lê a agenda de treinos dia a dia (as corridas do treinador, a musculação e as caminhadas planejadas, as provas e o que já foi feito), e pela `agendar_horario` marca, muda ou tira a hora de um treino planejado de hoje em diante. O calendário do Garmin só existe no aparelho, então a agenda lida é a que o app publica quando é aberto (a mesma que o NoneTask mostra), da semana passada até 4 semanas à frente. A hora vai para onde o app a guarda: a de uma corrida do treinador igual à que você marca na agenda do app, a de uma musculação ou caminhada na linha do próprio treino. O dia não muda, e as provas, as caminhadas da rotina semanal e o que já foi feito ficam como estão ([`schedule.ts`](supabase/functions/mcp/schedule.ts)).

O Claude também cria e edita as fichas de musculação, pela `salvar_ficha` (nome, observações, exercícios, séries, cargas, descansos e bi-sets), e pela `planejar_treino` marca um treino de musculação num dia, muda o dia, a ficha ou a hora, ou o tira do dia. Pela `salvar_exercicio` cria um exercício ou muda o cadastro de um: nome, grupo muscular, equipamento, observações e o passo da carga (de quanto em quanto a carga sobe nele). Para isso lê as fichas com os nomes dos exercícios (`ler_fichas`) e os exercícios que existem no app (`ler_exercicios`). As três que gravam funcionam em duas chamadas: a primeira só devolve a prévia do que muda, com um código, e nada é salvo sem ele; o código deixa de valer se a ficha, o exercício ou o dia mudarem no app nesse meio tempo. O servidor não tem como saber se você viu a prévia: quem mostra e espera o seu sim é o Claude, como as ferramentas mandam. Uma edição sua feita num aparelho antes de sincronizar sempre vence: a mudança do Claude leva a hora da versão que ele leu, mais um milésimo de segundo, e qualquer edição sua depois daquela versão é mais nova. Os treinos feitos, as corridas do treinador e as caminhadas não mudam, e apagar ou arquivar uma ficha, apagar um exercício e trocar as fotos dele são no app ([`workouts.ts`](supabase/functions/mcp/workouts.ts)).

Pela `comentar_treino`, o Claude grava o que você conta de um treino já feito (corrida, musculação ou outra atividade): o comentário, com as suas palavras, o esforço de 1 a 10 e onde doeu, nos mesmos campos do **Como foi?** do app. Um campo vazio é gravado na hora; se já tiver outra coisa, vem antes a prévia da troca, com um código, como nas fichas. O banco só deixa mudar esses três campos: os números da corrida e as séries ficam como estão. Vale a mesma regra das fichas para uma edição sua que ainda não sincronizou: ela vence, e como a versão que fica é a do registro inteiro, o comentário do Claude pode se perder. Pedir de novo, com os mesmos dados, confere se ele está lá e grava outra vez o que tiver ficado vazio. Nada vai para o treinador, e apagar um comentário é no app ([`comments.ts`](supabase/functions/mcp/comments.ts)).

1. No **SQL Editor**, antes de conectar, rode o conteúdo de [`supabase/migrations/20261208000000_oauth_clients.sql`](supabase/migrations/20261208000000_oauth_clients.sql) e depois o de [`supabase/migrations/20261209000000_oauth_read_and_log.sql`](supabase/migrations/20261209000000_oauth_read_and_log.sql). Depois rode o de [`supabase/migrations/20261213000000_oauth_save_analysis.sql`](supabase/migrations/20261213000000_oauth_save_analysis.sql) , o de [`supabase/migrations/20261214000000_oauth_schedule_workouts.sql`](supabase/migrations/20261214000000_oauth_schedule_workouts.sql), o de [`supabase/migrations/20261215000000_oauth_remember_food_amounts.sql`](supabase/migrations/20261215000000_oauth_remember_food_amounts.sql) , o de [`supabase/migrations/20261224000000_oauth_edit_workouts.sql`](supabase/migrations/20261224000000_oauth_edit_workouts.sql), o de [`supabase/migrations/20261225000000_oauth_edit_exercises.sql`](supabase/migrations/20261225000000_oauth_edit_exercises.sql) e o de [`supabase/migrations/20261229000000_oauth_comment_workouts.sql`](supabase/migrations/20261229000000_oauth_comment_workouts.sql). Com eles, o acesso dado ao Claude lê os seus registros, só acrescenta refeições e água, só salva (ou troca) a análise do dia, só muda os horários dos treinos e a agenda publicada, só guarda a última quantidade de cada alimento, cria e edita fichas e exercícios, marca, muda e tira do dia treinos de musculação e, num treino feito, só muda o comentário, o esforço e o desconforto. Não vê o acesso do Garmin nem as fotos, e não muda nem apaga mais nada.
2. Em **Authentication → URL Configuration**, ponha `https://nonegustavo.github.io/fitness/` em **Site URL**. É nesse endereço que o Supabase abre a tela de permitir, e ele só aceita a resposta vinda de lá.
3. Em **Authentication → OAuth Server**:
   - ligue o servidor OAuth (beta, gratuito);
   - ponha `/index.html` em **Authorization Path**;
   - ligue o registro dinâmico de clientes (**dynamic client registration**), que o Claude usa para se cadastrar sozinho.
4. Publique a função. Ela leva junto o [`chatPrompt.ts`](src/features/analysis/chatPrompt.ts) do app, com as instruções da análise:

   ```bash
   npx supabase functions deploy mcp --remote=xxxx --no-verify-jwt --use-api
   ```

   Aqui o `--no-verify-jwt` é obrigatório: o Claude chama a primeira vez sem login, e é a resposta da função que leva ao login.

   As outras funções (foto do prato, tabela nutricional, análise do dia, Garmin e SisRUN) recusam o acesso dado ao Claude ([`_shared/appToken.ts`](supabase/functions/_shared/appToken.ts)). Se alguma já estava publicada antes do conector, publique de novo com o comando da seção dela.
5. Publique o site (push na `main`). Depois abra o app, no celular ou no computador, com a sincronização ligada, para ele salvar o primeiro resumo.
6. Abra o claude.ai no computador, no navegador em que o site já está conectado, e vá em **Customize → Connectors** ([claude.ai/customize/connectors](https://claude.ai/customize/connectors)).
   - Toque em **+ Add → Add custom connector**, cole o endereço `https://xxxx.supabase.co/functions/v1/mcp` e toque em **Continue**. O endereço também aparece, com **Copiar**, em **Análise do dia → Conector do Claude**.
   - Confira o nome (Fitness). No login, deixe **OAuth** com **Automatic registration (DCR)** e toque em **Add**.
   - O Claude escolhe o tipo de login quando lê o endereço, por isso os passos 2 e 3 vêm antes. Para mudar depois, só removendo e adicionando de novo.
   - Num plano Team ou Enterprise, quem adiciona é o dono da organização, em **Organization settings → Connectors**.
7. Toque em **Connect** no conector. O Claude abre o site do app, que pede para **Permitir** (e para entrar, se o navegador ainda não estiver conectado). Depois disso, o conector vale também nos apps do Claude.
8. Numa conversa, peça a análise do dia: o Claude chama `resumo_do_dia` sozinho. Se o conector estiver desligado na conversa, ligue em **+ → Connectors**. Também dá para pedir um dia anterior, ou o resumo "com as instruções do app". Para outros períodos e números exatos ("quanto eu pesava em março?", "minhas corridas de novembro"), ele lê os registros com `ler_registros`.

   Para registrar, conte o que comeu ou bebeu ("almocei arroz, feijão e um bife", "bebi 500 ml de água") e peça para registrar: o Claude chama `registrar_refeicao` ou `registrar_agua` e diz o que gravou. Como elas gravam, o Claude pode pedir a sua permissão antes de usá-las, conforme as permissões do conector no Claude.

O Claude recebe o último resumo salvo, com uma linha dizendo de quando ele é, e lê os registros como estavam na última sincronização. O que foi registrado depois aparece quando o app abrir de novo. O que o Claude registra aparece no app na sincronização seguinte (em até 1 minuto, com o app aberto), em **Alimentação** e **Água**, e entra no resumo quando o app salvar o próximo.

Para tirar o acesso, toque em **Desconectar** em **Análise do dia → Conector do Claude**: o Supabase derruba o acesso na hora. Também dá para remover o conector no Claude, em **Customize → Connectors**, no menu de três pontos.

Se o Claude abrir uma página do GitHub que não existe, confira o **Site URL** (com o `/fitness/` no fim) e o **Authorization Path**. Se ele disser que o servidor do app não deixou registrar, ou que ainda não deixa ler os registros, falta rodar o segundo SQL do passo 1; se disser que não deixou salvar a análise, falta o terceiro; se disser que não deixou marcar o horário, falta o quarto; se disser que a quantidade não ficou guardada como última vez, falta o quinto; se disser que não deixou editar fichas e planejar treinos, falta o sexto; se disser que não deixou criar e editar exercícios, falta o sétimo; se disser que não deixou comentar os treinos, falta o oitavo. Se o Claude não conhecer uma ferramenta nova, desconecte e conecte o conector de novo.

### Garmin

O app busca no Garmin Connect as atividades (com o .FIT original), o sono, a HRV, a frequência cardíaca de repouso, o estresse e o Body Battery, pela API pessoal da Garmin. A busca passa por uma função do Supabase ([`supabase/functions/garmin`](supabase/functions/garmin/index.ts)): o Garmin não atende navegadores, e a chave precisa ficar privada.

1. No site do Garmin Connect, em [Personal API Token](https://connect.garmin.com/app/settings/personalApiToken), crie uma chave com validade de até 1 ano. Pelos termos, ela é pessoal e só serve para ferramentas de uso próprio.
2. No Supabase, em **Edge Functions → Secrets**, crie o segredo `GARMIN_API_KEY` com a chave.
3. Opcional: para ver os treinos agendados (do SisRUN, por exemplo), publique o calendário no Garmin Connect e salve o link do mesmo jeito, como `GARMIN_CALENDAR_URL`.
4. No **SQL Editor**, rode o conteúdo de [`supabase/migrations/20261103200000_garmin_token.sql`](supabase/migrations/20261103200000_garmin_token.sql): a função guarda ali, numa linha que só você lê, o acesso de 24 horas que o Garmin dá, em vez de pedir um novo a cada busca.
5. Publique a função:

   ```bash
   npx supabase functions deploy garmin --remote=xxxx --no-verify-jwt --use-api
   ```

Depois, em **Ajustes → Fontes de dados**, no cartão Garmin, toque em **Buscar agora**. A primeira busca traz os últimos 30 dias, e **Buscar 3 meses anteriores** completa o histórico aos poucos. Com o app aberto, ou em segundo plano (veja [Sincronizar com o app fechado](#sincronizar-com-o-app-fechado)), a busca também roda sozinha a cada hora.

Desde dezembro de 2026, o Garmin responde com erro 500 quando o acesso de 24 horas é pedido de um servidor na nuvem, como o Supabase, mas atende o mesmo pedido feito de uma internet de casa ou do celular, e o acesso obtido assim funciona depois na nuvem. Então, quando a função não consegue o acesso, ela avisa o app, e o app Android pede o acesso ao Garmin pela internet do próprio celular e o entrega à função, que o guarda como guardaria o seu ([`phoneToken.ts`](src/features/garmin/phoneToken.ts)). Para isso a função entrega a chave ao app só enquanto não há acesso válido; o celular a usa nesse pedido e não a guarda. O pedido vai pelo HTTP nativo do Capacitor, que já está no app: não precisa de APK novo. No computador o navegador não consegue falar com o Garmin, então ele usa o acesso que o celular pegou; com o celular parado por mais de um dia, a busca no computador espera o celular. Com VPN ligada no celular, o Garmin pode recusar também.

### SisRUN (as etapas do treinador antes da corrida)

O SisRUN manda os treinos para o calendário do Garmin só com o nome. Para ver a prescrição completa (aquecimento, tiros, recuperações, ritmos, intensidade, FC e a observação do treinador), a função [`supabase/functions/sisrun`](supabase/functions/sisrun/index.ts) lê a planilha no site do aluno. Para consultar o SisRUN o mínimo possível, o app só chama a função quando o calendário do Garmin traz um treino do SisRUN que ele ainda não leu (a semana nova que o treinador publicou, ou um treino renomeado porque ele mudou), e só até a semana desse treino, no máximo duas à frente. Depois de um erro, espera 6 horas. **Ler agora** consulta na hora.

O SisRUN não tem API: a função entra no site com o seu e-mail e a sua senha, só para ler, e nunca muda nada lá. Não é um recurso do SisRUN e pode parar se o site mudar. A leitura foi adaptada do [sisrun-mcp](https://github.com/cdutr/sisrun-mcp) (licença MIT, veja [`LICENSE-sisrun-mcp`](supabase/functions/sisrun/LICENSE-sisrun-mcp)).

1. No Supabase, em **Edge Functions → Secrets**, crie `SISRUN_EMAIL` com o e-mail do app do aluno e `SISRUN_PASSWORD` com a senha. A senha fica só aí.
2. Publique a função:

   ```bash
   npx supabase functions deploy sisrun --remote=xxxx --no-verify-jwt --use-api
   ```

3. Em **Ajustes → Fontes de dados**, no cartão SisRUN, toque em **Ler agora**. Cada treino do SisRUN no calendário ganha as etapas na ficha.

No app Android, **Avisar quando chegar treino novo** (ligado por padrão) manda uma notificação quando o treinador manda treinos novos. O celular confere o calendário do Garmin a cada 3 horas, mesmo com o app fechado ([`SisrunWatch.kt`](android/app/src/main/java/io/github/nonegustavo/fitness/SisrunWatch.kt), com o WorkManager), lendo direto o link publicado, que a função `garmin` entrega ao app. Em segundo plano ele não consulta o SisRUN: as etapas são lidas quando o app abre. No Xiaomi, ligue o **Início automático** do app e deixe a bateria **Sem restrições**, ou o aviso pode atrasar.

### Painel na mesa (um celular antigo com o PhoneBox)

O [PhoneBox](https://github.com/ersinkoc/phonebox) faz de um celular antigo um painel ao lado do computador. A página **None** mostra nele o dia: o próximo treino e os que já foram feitos (da agenda que o app publica, a mesma que o NoneTask mostra), a água, os hábitos e o que está aberto na página do dia do NoneTask. É só para ver: registrar e marcar continua nos apps.

A função [`supabase/functions/phonebox`](supabase/functions/phonebox/phonebox.ts) monta o resumo do dia. Um script no computador, a ponte ([`phonebox/ponte.mjs`](phonebox/ponte.mjs)), busca esse resumo a cada 2 minutos e o entrega ao PhoneBox, que o desenha no celular ([`phonebox/widget.html`](phonebox/widget.html)). A ponte não entra com a conta, então tem uma chave própria, que só serve para ler o resumo. A chave fica no computador, não vai para o celular, e a função guarda só o SHA-256 dela.

1. No Windows, com o PhoneBox aberto e o celular já ligado a ele, rode na pasta do projeto:

   ```bash
   node phonebox/instalar.mjs
   ```

   Ele cria a chave, guarda a ponte em `%USERPROFILE%\.none-phonebox`, acrescenta a página **None** às do PhoneBox (as outras ficam como estão), põe a ponte no Agendador de Tarefas (**None no PhoneBox**) e mostra o SHA-256 da chave. O endereço do projeto vem do `.env.local`.
2. No Supabase, em **Edge Functions → Secrets**, crie `PHONEBOX_CHAVE_SHA256`, com o que o passo 1 mostrou, e `PHONEBOX_USUARIO`, com o seu id de usuário (em **Authentication → Users**).
3. Publique a função:

   ```bash
   npx supabase functions deploy phonebox --remote=xxxx --no-verify-jwt --use-api
   ```

Em até 2 minutos o dia aparece no celular. Se não aparecer, rode a ponte à mão, que ela diz o motivo:

```bash
node "$HOME/.none-phonebox/ponte.mjs"
```

O painel mostra o que já foi sincronizado, com a hora da última atualização. Depois de 10 minutos sem notícia ele avisa, e o dia de ontem nunca aparece como se fosse o de hoje.

Sem toque por 90 segundos, o PhoneBox volta à página inicial dele. Para a None ficar à vista, abra os ajustes do PhoneBox em **Páginas** e, na None, escolha "nunca" em **Voltar à página inicial após**.

Depois de mudar o widget ou a ponte, rode o passo 1 de novo: a chave continua a mesma, e o nome, o lugar e o tamanho que você deu à página também. Com `--trocar-chave` ele cria outra chave (e o segredo muda junto); com `--remover`, tira a página, a tarefa agendada e a pasta.

### Painel no Kindle

O projeto `painel-kindle`, que é outro repositório, faz de um Kindle um painel com as páginas que você monta. A função [`supabase/functions/painel`](supabase/functions/painel/painel.ts) dá a ele o mesmo resumo do dia da função `phonebox`, com a semana de treinos, e grava o que se faz lá: marcar tarefas do NoneTask, hábitos e água do NoneFit, e anotar uma linha nova na página do dia do NoneTask. Quando o painel pede, vem também o **Agora** do NoneFit (`?agora=1`: tudo o que há para fazer, na ordem de prioridade do app), as últimas noites com a hora de dormir de hoje (`?sono=1`), o peso com a tendência e a meta (`?peso=1`), a análise do dia que o Claude salvou (`?analise=1`) e um mês do calendário do NoneTask (`?mes=2026-12`: os pontos e as linhas de cada dia). Ela escreve cada registro como o app escreveria, o que foi mudado no app depois da marca fica como está no app, e receber a mesma marca duas vezes não muda nada.

O painel não entra com a conta, então tem uma chave própria, diferente da que a ponte do PhoneBox usa. A função guarda só o SHA-256 dela.

1. No projeto `painel-kindle`, rode `npm run chaves-nuvem`: ele cria a chave e o segredo `PAINEL_CHAVE_SHA256`. O usuário é o mesmo da ponte (`PHONEBOX_USUARIO`, no passo 2 da seção acima).
2. Publique a função:

   ```bash
   npx supabase functions deploy painel --remote=xxxx --no-verify-jwt --use-api
   ```

## App Android (Health Connect)

O app Android é o mesmo app web dentro de uma casca nativa ([Capacitor](https://capacitorjs.com)), com um acesso a mais: o Health Connect do celular. De lá vêm, sozinhos, a balança completa (peso, gordura, massa magra, massa óssea, água e metabolismo basal, gravados pelo app Zepp) e as fases do sono com horário (gravadas pelo Garmin Connect). A ponte com o Health Connect está em [`HealthConnectPlugin.kt`](android/app/src/main/java/io/github/nonegustavo/fitness/HealthConnectPlugin.kt).

Para gerar e instalar, com o [Android Studio](https://developer.android.com/studio) instalado:

1. No celular, ligue as **Opções do desenvolvedor** e a **Depuração USB**, e conecte o cabo.
2. No computador, rode `npm run build:android` (gera a versão web e copia para o projeto Android) e depois `npx cap open android`. No Android Studio, escolha o celular e toque em **Run**. Instalar pelo cabo dispensa a verificação de desenvolvedor exigida no Brasil.
3. No app, entre na sua conta em **Ajustes → Conta e sincronização** e toque em **Permitir acesso** em **Fontes de dados**, no cartão Health Connect. Para trazer mais de 30 dias, permita também o acesso ao histórico.

Os dados do app Android ficam separados dos do app instalado pelo Chrome; a sincronização com o Supabase junta os dois.

### Sincronizar com o app fechado

Com **Ajustes → Conta e sincronização → Segundo plano** ligado (vem ligado), o app continua vivo depois de sair da tela, com uma notificação discreta ([`BackgroundService.kt`](android/app/src/main/java/io/github/nonegustavo/fitness/BackgroundService.kt)), e a sincronização segue a cada 5 minutos ([`src/sync/background.ts`](src/sync/background.ts)), o Garmin é buscado a cada hora e o Health Connect lido a cada meia hora (este pede a permissão de leitura em segundo plano, no cartão Health Connect); o resumo do dia e a agenda do NoneTask se refazem sozinhos. O WebView suspende uma página escondida depois de 1 minuto, mesmo com o app vivo, então o serviço a acorda a cada 5 minutos, também com a tela apagada, só pelo tempo desse trabalho. Assim o Claude lê os dados em dia sem o app ser aberto. Ao sair da tela, o que acabou de ser anotado vai na hora. No Xiaomi, ligue o **Início automático**, deixe a bateria **Sem restrições** e trave o app nos recentes (o cadeado): fechar o app arrastando nos recentes para tudo até ele abrir de novo. Só chega com um APK novo.

### Painel lateral

Em **Ajustes → Painel lateral**, o app Android põe uma alça fina na borda da tela, por cima de qualquer app, o NoneFit também ([`EdgeHandle.kt`](android/app/src/main/java/io/github/nonegustavo/fitness/EdgeHandle.kt)). Puxar a alça para o meio abre o painel ([`EdgePanel.kt`](android/app/src/main/java/io/github/nonegustavo/fitness/EdgePanel.kt), página [`painel.html`](painel.html), código em [`src/panel`](src/panel)) com a tela esmaecida; um toque não faz nada, e segurar e arrastar para cima ou para baixo muda o lugar dela. O painel mostra os widgets escolhidos, ali mesmo (**Editar painel**) ou em Ajustes: Treino, Agora, Tarefas de hoje (a página do dia do NoneTask, no papel pontilhado da tela Hoje, lida direto na tabela `task_records`; um toque no sinal marca a tarefa, e o link abre o NoneTask para anotar), Hábitos, Água, Alimentação e Atalhos para o NoneFit, o NoneCash e o NoneTask. Um toque no título recolhe o widget. Pede a permissão **Exibir sobre outros apps**; no Xiaomi, para os atalhos abrirem os apps, também **Abrir novas janelas enquanto executa em segundo plano**, nas permissões do app. A alça depende do app vivo em segundo plano (veja acima), e some nos apps que o Android protege, como as Configurações. No Xiaomi, ela não sai nas capturas de tela: o nome da janela dela está entre os que o HyperOS deixa de fora da foto. Só chega com um APK novo.

### O app se atualiza sozinho

Depois dessa instalação, o cabo só é preciso quando muda a parte nativa (Kotlin/Java, permissões, o widget ou uma versão do Capacitor). O resto chega pela publicação do site:

- Cada publicação leva junto um pacote com a parte web do app (`android/manifest.json` e um `.zip` no site, montados por [`scripts/pack-android.mjs`](scripts/pack-android.mjs)).
- O app procura uma versão nova ao abrir e ao voltar para a frente, no máximo a cada 6 horas e nunca durante um treino. Baixa em segundo plano, confere o tamanho e o SHA-256, e só troca na próxima vez que for aberto (ou ao voltar depois de meia hora fora).
- Uma versão que não abre é descartada: o app volta para a anterior e não tenta aquela de novo.
- [`native-level.json`](native-level.json) diz qual nível nativo o código web exige. Uma versão que exige mais do que o APK instalado tem não é baixada, e **Ajustes → Versão do app** avisa que aquela precisa do cabo.
- Em **Ajustes → Versão do app** ficam a versão em uso, quando o app procurou pela última vez e os botões **Procurar atualização**, **Reiniciar para atualizar** e **Voltar à versão instalada** (a que veio no APK).

O app Android também avisa por notificação: os lembretes dos hábitos (marcados em cada hábito, valem para todos os aparelhos) e o fim do descanso entre séries quando a tela está desligada. Os lembretes são agendados para as próximas duas semanas e somem do dia que já foi marcado; a notificação do hábito tem o botão **Feito**.

No Android 16, o descanso entre séries aparece como atualização ao vivo: no Xiaomi (HyperOS 3) vai para a Super Ilha, com o tempo que falta e a próxima série. Se não aparecer, confira em Configurações → Notificações → NoneFit se as atualizações ao vivo (ou a Super Ilha) estão permitidas.

## Publicar no GitHub Pages (para usar no celular)

1. No GitHub, em **Settings → Pages**, escolha **Source: GitHub Actions**.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os mesmos valores do `.env.local`.
3. A cada push na `main`, o workflow [`pages.yml`](.github/workflows/pages.yml) roda o lint, os testes e o teste das telas, e publica em https://nonegustavo.github.io/fitness/ o site e o pacote que o app Android baixa sozinho.
4. No celular, abra esse endereço no Chrome e toque em **Adicionar à tela inicial**. Segurando o ícone, aparecem atalhos para **Água** e **Registrar peso**.

## Fontes de dados

- Composição dos alimentos: TACO — Tabela Brasileira de Composição de Alimentos, 4ª edição, NEPA/UNICAMP, 2011 (reprodução permitida com citação da fonte). A conversão para o formato do app está em [`scripts/convert-taco.mjs`](scripts/convert-taco.mjs), a partir de [marcelosanto/tabela_taco](https://github.com/marcelosanto/tabela_taco).
- Produtos por código de barras: [Open Food Facts](https://world.openfoodfacts.org), base aberta sob a licença ODbL.
- Atividades: arquivos .FIT lidos com o [FIT SDK](https://developer.garmin.com/fit) da Garmin. No site do Garmin Connect, abra a atividade, clique na engrenagem e escolha **Exportar original**; o app aceita o .zip baixado.
- Mapas: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright), desenhados com [Leaflet](https://leafletjs.com).
- Clima das corridas e caminhadas e previsão do tempo (página Clima e treinos programados): [Open-Meteo](https://open-meteo.com) (gratuito para uso não comercial), com a busca de cidades da geocodificação dele. O app manda só uma posição arredondada para uns 1 km: o início da atividade, ou o local escolhido em Clima (uma cidade, ou "Usar minha localização", que no Android pede a localização aproximada). Sem local escolhido, a previsão é para o início da última atividade ao ar livre.
- Desenho do corpo com os músculos da semana (Treinos): as formas do [react-native-body-highlighter](https://github.com/HichamELBSI/react-native-body-highlighter) (MIT), copiadas com a licença em [`LICENSE-body-highlighter`](src/features/training/LICENSE-body-highlighter).
- Planilha do treinador: lida do site do aluno do [SisRUN](https://appsisrun.com.br) com o login do próprio aluno, com o leitor adaptado do [sisrun-mcp](https://github.com/cdutr/sisrun-mcp) (MIT).
- Fotos e passos dos exercícios: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense), carregados na hora pelo jsDelivr, sem copiar as imagens para o app. As fotos vêm de fontes de licença incerta: servem para uso pessoal, não para redistribuir. Os passos em português foram escritos para o app.

## Como funciona

- **Local-first.** Tudo é gravado primeiro no IndexedDB do aparelho (com Dexie), então o app abre e registra sem internet.
- **Sincronização.** O app envia as alterações pendentes e baixa o que mudou nos outros aparelhos: ao abrir, ao voltar a internet, depois de cada registro e a cada minuto. Cada registro guarda a hora da última alteração; em conflito, vale a mais recente.
- **Servidor.** Uma única tabela genérica (`records`) com RLS guarda todos os registros; o formato dos dados é definido pelo app, então novas telas não precisam de mudanças no banco.
- **Correlações.** Cada dia vira uma linha com tudo o que o app sabe, e o que acontece num dia é comparado com a noite seguinte. Os destaques usam o teste de Welch (fez / não fez) ou a correlação de Spearman (quantidades) e passam pela correção de Benjamini–Hochberg, que limita os falsos destaques a 10%. A conta é feita no aparelho (`src/features/insights`).
- **Análise do dia.** Depois da primeira sincronização do dia (assim a análise feita no outro aparelho já chegou), o app monta um resumo em texto: duas semanas dia a dia com o diário, o último mês contra o anterior, as metas, as correlações e os treinos planejados. A resposta vira um registro sincronizado, e cada aparelho tenta no máximo uma vez por dia sozinho.
- **Conector do Claude.** O app salva o resumo do dia como mais um registro (`daySummaries`), que fica fora do backup por ser refeito sozinho. A função `mcp` lê o último resumo e os registros com o acesso que o Claude recebeu, com um guia de cada tabela, e grava as refeições e a água como registros novos, que os aparelhos baixam na sincronização. As regras do banco deixam esse acesso ler os registros do usuário e só acrescentar registros de comida e de água, e as outras funções o recusam.
- **Fotos.** A foto do prato é reduzida no aparelho, guardada no IndexedDB e enviada ao Storage do Supabase na sincronização seguinte. Os outros aparelhos baixam cada foto quando ela aparece na tela.
- **Estado das fontes.** O app acompanha a sincronização, o Garmin, o Health Connect, o SisRUN e as fotos por enviar: quando uma delas falha ou fica tempo demais sem trazer nada, aparece um ponto no ícone de Ajustes do Hoje e no "Mais", e **Ajustes → Fontes de dados** diz o que houve e oferece o botão que resolve.
- **Recordes de corrida.** Os melhores trechos de cada corrida são calculados uma vez, em segundo plano, e guardados no aparelho; as telas leem esse resumo em vez das amostras de todas as corridas.

```
src/
  db/          banco local (Dexie), tipos, backup e as leituras compartilhadas entre as telas
  sync/        motor de sincronização, cliente do Supabase e chamadas às funções
  ota/         o app Android baixando e trocando a própria parte web
  panel/       painel lateral do Android: uma página à parte (painel.html), com os widgets
  features/    telas: hoje, treinos, atividades e sono do Garmin, alimentação (com receitas e fotos), corpo, água,
               hábitos (com lembretes), diário, clima, análise do dia (e o conector do Claude), correlações,
               resumo da semana e do mês, estado das fontes, ajustes
  components/  componentes de interface, gráficos (ECharts), arrastar e soltar, deslizar para apagar
e2e/           teste que abre todas as telas com dados de exemplo (Playwright)
scripts/       conversão da TACO, pacote do app Android e a impressão digital da parte nativa
supabase/      SQL do banco e do Storage (e os testes deles) e as funções da refeição, da análise do dia, do Garmin, do SisRUN
               e do conector do Claude (MCP)
android/       app Android (Capacitor), com a ponte para o Health Connect
```
