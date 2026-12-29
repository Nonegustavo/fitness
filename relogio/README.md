# NoneFit Treino (relógio)

App Connect IQ para o Forerunner 265 que segue no relógio a ficha de musculação do dia do NoneFit:

- baixa pelo celular a ficha programada para hoje (ou a próxima da sequência, ou outra escolhida), com as cargas e repetições da última vez e o aviso de subir carga;
- antes de começar, mostra a ficha inteira: na tela inicial, **UP/DOWN** passam as páginas (o resumo e uma por exercício, com todas as séries, as cargas e o 1RM estimado de cada uma), **START** começa o treino de qualquer página e segurar **UP** abre a lista de fichas;
- grava a musculação no relógio (FC e calorias no Garmin Connect, uma volta por série e por descanso);
- os botões seguem o costume da musculação do Garmin: **BACK** (LAP) conclui a série e começa o descanso na hora; no descanso, **BACK** começa a próxima série;
- logo depois do BACK, com o descanso já contando, vem o registro da série que acabou: **UP/DOWN** ajustam o valor em destaque (a carga, de 1 em 1 kg em todo exercício; uma carga quebrada vai para o inteiro vizinho), **START** passa ao próximo (carga, repetições, RIR) e fecha no último, e **BACK** fecha. Se ele ficar aberto e parado por 15 s quando já há série para fazer (o descanso acabou, ou é um bi-set), fecha sozinho, para o BACK seguinte concluir a série;
- o descanso vibra 10 s antes e vibra e apita no fim, já com a próxima série na tela; séries por tempo (prancha) contam sozinhas, e o tempo delas muda de 5 em 5 s, para mais e para menos, antes de começar e enquanto contam (botões **-5 s** e **+5 s** na tela, ou **Série +5 s** e **Série -5 s** no menu). Vale só para aquela série: a ficha não muda. Tirando até não sobrar tempo, a série é concluída com o que foi feito;
- fora do registro, **UP/DOWN** trocam de tela: a do treino e uma por exercício, com todas as séries e cargas (as feitas e as previstas), para planejar a progressão;
- o 1RM estimado (Epley, como no NoneFit; só das séries de carga que não são aquecimento) aparece na série, no registro e em cada linha das telas dos exercícios. No registro, uma seta diz se ele ficou acima ou abaixo do da mesma série na última vez, que vem escrito embaixo ("antes 39,0");
- **START** abre o menu: parar treino (retomar, salvar ou descartar), editar a última série, mais 15 s de descanso, 5 s a mais ou a menos na série por tempo que está na vez (também no descanso antes dela), pular série, trocar exercício;
- no fim, **UP/DOWN** marcam o esforço (1 a 10) e **START** salva o treino no NoneFit (função `relogio` do Supabase). Sem conexão, ele fica guardado e vai na próxima vez que o app abrir.

## Toque na tela

Os botões fazem tudo; o toque é um atalho para quem prefere a tela:

- tocar na dica de um botão (o ícone ao lado dele) vale como apertar o botão;
- no treino, no descanso, nas telas dos exercícios e nas páginas da ficha da tela inicial, deslizar para cima e para baixo troca de tela, como DOWN e UP. A tela acompanha o dedo: soltando depois de 56 pontos ela passa, antes disso volta para o lugar;
- no registro, tocar num cartão o põe em destaque, e arrastar o dedo para cima ou para baixo muda o valor (um passo a cada 36 pontos da tela); deslizar para a direita fecha;
- no descanso, o botão **+15 s**;
- na série por tempo, antes de começar e enquanto conta, os botões **-5 s** e **+5 s**;
- no fim, arrastar o dedo muda o esforço;
- na tela inicial, o botão **Fichas** (na página do resumo).

Concluir a série, parar a prancha e começar a próxima série é só no botão **BACK**: nem tocar na dica dele nem deslizar para a direita fazem isso, para um esbarrão na academia não contar uma série. No menu do treino, **Toque na tela** desliga tudo (fica guardado no relógio); os menus em si continuam aceitando toque, que é do relógio.

Para quem mexer no código: no relógio, um toque em qualquer lugar da tela chama `onSelect`, e um deslize chama `onNextPage`, `onPreviousPage` ou `onBack`, antes do toque em si; só quando essas devolvem `false` o relógio entrega o botão (`onKey`) ou o gesto (`onTap`, `onSwipe`). Por isso START, UP e DOWN são tratados em `onKey`, e não nessas funções. O BACK fica em `onBack`, que é o que impede o deslize para a direita de fechar o app no meio do treino; ali, o arrasto do dedo visto logo antes (`onDrag`) é o que separa o deslize do botão. Se o relógio não avisar do arrasto, o deslize para a direita vale como o BACK.

## Aparência

As cores são as do NoneFit, sobre o preto da tela AMOLED, com os costumes do relógio. As letras são as do próprio relógio (`Graphics.FONT_...`; no 265, a Roboto), e o que depende da largura de um texto é medido na hora. Os textos usam só letras e sinais comuns (nada de travessão ou reticências de um caractere só), e as fontes de número do relógio, só algarismos, dois-pontos e vírgula.

O contorno mostra o andamento, inteiro na borda da tela: um pedaço por exercício no treino, a contagem no descanso e na prancha, a nota no esforço. Ao lado de cada botão, um ícone diz o que ele faz naquela tela, por dentro do contorno, sem cobri-lo. Uma tela entra deslizando no lugar da outra, em 260 ms: de pé entre as páginas, de lado quando a fase muda (série, registro, descanso). No treino, o indicador de páginas aparece por 3 s na borda esquerda ao trocar de tela, como o do relógio; na tela inicial ele fica sempre à vista, para mostrar que a ficha continua. As cores, o contorno, as dicas dos botões, os alvos do toque, as trocas de tela e os menus ficam em `source/Tela.mc`, e a tabela das séries em `source/Tabela.mc`, com as medidas da tela de 416 pontos (265), que encolhem na mesma proporção na de 360 (265S).

Os ícones são imagens feitas por `node relogio/scripts/visual.mjs` (na raiz do repositório), uma para cada tamanho de tela, em `resources-round-416x416` e `resources-round-360x360`, e o mesmo script faz o ícone do app (a prancheta do NoneFit, sem fundo). Só precisa rodar de novo para mudar um ícone ou um tamanho. Os ícones vêm do Lucide (licença ISC).

## Montar (no PC)

1. Instale o Connect IQ SDK pelo SDK Manager da Garmin (pede login na conta Garmin) e baixe o dispositivo Forerunner 265.
2. Gere a chave de desenvolvedor uma vez: `openssl genrsa -out developer_key.pem 4096` e `openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt` (fica fora do git).
3. Gere a chave do relógio: `node scripts/nova-chave.mjs`. Ela grava `source/Chave.mc` (fora do git) e mostra o SHA-256 que vai para o segredo `RELOGIO_CHAVE_SHA256` da função.
4. Compile: `monkeyc -f monkey.jungle -d fr265 -o bin/NoneFitTreino.prg -y developer_key.der -l 0`.
5. Teste no simulador (`connectiq`, depois `monkeydo bin/NoneFitTreino.prg fr265`).

## Instalar

Com o relógio no cabo USB, copie `bin/NoneFitTreino.prg` para a pasta `GARMIN/APPS` do relógio e desconecte. O app aparece na lista de apps do relógio (segure UP ou use o botão START na tela do relógio).

Sem cabo: gere o pacote da loja (`monkeyc -e -f monkey.jungle -o bin/NoneFitTreino.iq -y developer_key.der -r -l 0`), envie como versão nova do app beta na loja Connect IQ, pela conta de desenvolvedor da Garmin, e atualize o app no relógio pela loja Connect IQ do celular.

App instalado pelo cabo não tem configurações no Garmin Connect, por isso a chave vai dentro do arquivo do app; o pacote da loja leva a mesma chave.
