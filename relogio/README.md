# NoneFit Treino (relógio)

App Connect IQ para o Forerunner 265 que segue no relógio a ficha de musculação do dia do NoneFit:

- baixa pelo celular a ficha programada para hoje (ou a próxima da sequência, ou outra escolhida), com as cargas e repetições da última vez e o aviso de subir carga;
- grava a musculação no relógio (FC e calorias no Garmin Connect, uma volta por série e por descanso);
- **START** conclui a série e começa o descanso na hora, que vibra 10 s antes e vibra e apita no fim, já com a próxima série na tela;
- no descanso, **UP/DOWN** marcam o RIR da série que acabou e **BACK** soma 15 s; **START** pula;
- na série, **UP/DOWN** ajustam e **BACK** troca entre repetições e carga; séries por tempo (prancha) contam sozinhas;
- segurar **UP** abre o menu: pular série, trocar exercício, encerrar e salvar, descartar;
- no fim, o esforço (1 a 10) e **START** salva o treino no NoneFit (função `relogio` do Supabase). Sem conexão, ele fica guardado e vai na próxima vez que o app abrir.

Toques e deslizes na tela não fazem nada durante o treino, para não mexer sem querer na academia.

## Montar (no PC)

1. Instale o Connect IQ SDK pelo SDK Manager da Garmin (pede login na conta Garmin) e baixe o dispositivo Forerunner 265.
2. Gere a chave de desenvolvedor uma vez: `openssl genrsa -out developer_key.pem 4096` e `openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt` (fica fora do git).
3. Gere a chave do relógio: `node scripts/nova-chave.mjs`. Ela grava `source/Chave.mc` (fora do git) e mostra o SHA-256 que vai para o segredo `RELOGIO_CHAVE_SHA256` da função.
4. Compile: `monkeyc -f monkey.jungle -d fr265 -o bin/NoneFitTreino.prg -y developer_key.der -l 0`.
5. Teste no simulador (`connectiq`, depois `monkeydo bin/NoneFitTreino.prg fr265`).

## Instalar

Com o relógio no cabo USB, copie `bin/NoneFitTreino.prg` para a pasta `GARMIN/APPS` do relógio e desconecte. O app aparece na lista de apps do relógio (segure UP ou use o botão START na tela do relógio).

App instalado pelo cabo não tem configurações no Garmin Connect, por isso a chave vai dentro do arquivo do app.
