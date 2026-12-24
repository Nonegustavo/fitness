# NoneFit Treino (relógio)

App Connect IQ para o Forerunner 265 que segue no relógio a ficha de musculação do dia do NoneFit:

- baixa pelo celular a ficha programada para hoje (ou a próxima da sequência, ou outra escolhida), com as cargas e repetições da última vez e o aviso de subir carga;
- grava a musculação no relógio (FC e calorias no Garmin Connect, uma volta por série e por descanso);
- os botões seguem o costume da musculação do Garmin: **BACK** (LAP) conclui a série e começa o descanso na hora; no descanso, **BACK** começa a próxima série;
- logo depois do BACK, com o descanso já contando, vem o registro da série que acabou: **UP/DOWN** ajustam o valor em destaque e **START** passa ao próximo (carga, repetições, RIR) e fecha no último;
- o descanso vibra 10 s antes e vibra e apita no fim, já com a próxima série na tela; séries por tempo (prancha) contam sozinhas;
- fora do registro, **UP/DOWN** trocam de tela: a do treino e uma por exercício, com todas as séries e cargas (as feitas e as previstas), para planejar a progressão;
- **START** abre o menu: parar treino (retomar, salvar ou descartar), editar a última série, mais 15 s de descanso, pular série, trocar exercício;
- no fim, **UP/DOWN** marcam o esforço (1 a 10) e **START** salva o treino no NoneFit (função `relogio` do Supabase). Sem conexão, ele fica guardado e vai na próxima vez que o app abrir.

Toques e deslizes na tela não fazem nada durante o treino, para não mexer sem querer na academia.

## Aparência

A identidade é a do NoneFit, sobre o preto da tela AMOLED. Um traço com um ícone ao lado de cada botão diz o que ele faz naquela tela, e o contorno mostra o andamento: um pedaço por exercício no treino, a contagem no descanso e na prancha, a nota no esforço. As cores, o contorno, as dicas dos botões e os menus ficam em `source/Tela.mc`, com as medidas da tela de 416 pontos (265), que encolhem na mesma proporção na de 360 (265S).

As letras e os ícones são imagens feitas por `node relogio/scripts/visual.mjs` (na raiz do repositório), uma para cada tamanho de tela, em `resources-round-416x416` e `resources-round-360x360`. Só precisa rodar de novo para mudar um tamanho, uma letra ou um ícone. Vêm da Barlow Condensed e da Inter (licença SIL OFL 1.1) e do Lucide (licença ISC).

## Montar (no PC)

1. Instale o Connect IQ SDK pelo SDK Manager da Garmin (pede login na conta Garmin) e baixe o dispositivo Forerunner 265.
2. Gere a chave de desenvolvedor uma vez: `openssl genrsa -out developer_key.pem 4096` e `openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt` (fica fora do git).
3. Gere a chave do relógio: `node scripts/nova-chave.mjs`. Ela grava `source/Chave.mc` (fora do git) e mostra o SHA-256 que vai para o segredo `RELOGIO_CHAVE_SHA256` da função.
4. Compile: `monkeyc -f monkey.jungle -d fr265 -o bin/NoneFitTreino.prg -y developer_key.der -l 0`.
5. Teste no simulador (`connectiq`, depois `monkeydo bin/NoneFitTreino.prg fr265`).

## Instalar

Com o relógio no cabo USB, copie `bin/NoneFitTreino.prg` para a pasta `GARMIN/APPS` do relógio e desconecte. O app aparece na lista de apps do relógio (segure UP ou use o botão START na tela do relógio).

App instalado pelo cabo não tem configurações no Garmin Connect, por isso a chave vai dentro do arquivo do app.
