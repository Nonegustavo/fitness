# Plano do app

App pessoal que junta treinos de academia, atividades do Garmin, corpo, sono, hábitos, alimentação e água. Uso diário no celular (Android) e no computador para montar treinos e analisar dados.

## Decisões

- **Um código só, web instalável (PWA).** React + TypeScript + Vite + Tailwind. Roda no navegador do computador e instala no Android pela tela inicial.
- **Local-first.** Cada aparelho guarda os dados no IndexedDB (Dexie) e funciona sem internet (na academia, por exemplo). Com conexão, sincroniza com o Supabase. Em conflito, vale a alteração mais recente de cada registro.
- **Supabase** (plano gratuito) como backend: banco Postgres, login, arquivos (.FIT, fotos), funções agendadas (Garmin) e a chamada da IA da foto, para a chave da IA nunca ficar dentro do app.
- **App Android com Capacitor na Fase 4**, empacotando o mesmo código, para ler a balança pelo Health Connect.
- **Gráficos com ECharts**, que aguenta as séries longas dos arquivos .FIT.
- **Hospedagem no GitHub Pages**, publicada pelo GitHub Actions a cada push na `main`.

## De onde vem cada dado

| Dado | Origem | Como entra |
|---|---|---|
| Peso, % de gordura e outros dados da balança | Mi Body Composition Scale 2 → Zepp/Zepp Life → Health Connect | Fase 1: manual. Fase 4: o app Android lê do Health Connect |
| Medidas, água, hábitos | Você | Manual (Fase 1) |
| Treinos de academia | Fichas do app | Fase 2 |
| Atividades (corrida, bike etc.) | Relógio Garmin | Fase 4: import de .FIT; depois automático pela API pessoal da Garmin |
| FC, calorias e duração da musculação | Relógio Garmin | Fase 4: junta a atividade do relógio com a sessão da ficha pelo horário |
| Sono, HRV, FC de repouso | Garmin | Fase 4: API pessoal oficial da Garmin (lançada em 21/10/2026). As fases do sono com horário vêm do Health Connect |
| Treinos agendados | SisRUN → Garmin Connect | Fase 4: calendário publicado do Garmin Connect (iCal) |
| Alimentação | Tabelas TACO/TBCA, Open Food Facts (código de barras), foto com IA | Fase 3 |
| Strava | — | Fora: exige assinatura, e as atividades já estão no Garmin |

## Fases

### Fase 1 — Base e registros rápidos
- [x] Estrutura do app (PWA, navegação, tema escuro)
- [x] Banco local e sincronização com o Supabase (opcional; liga ao configurar)
- [x] Tela Hoje: água, hábitos do dia e último peso
- [x] Água: meta diária, recipientes favoritos com registro em 1 toque, histórico
- [x] Corpo: peso, % de gordura e dados extras da balança, com tendência; medidas corporais
- [x] Hábitos: sim/não ou quantidade, check diário, sequência e histórico
- [x] Backup em arquivo (exportar e importar)
- [x] Criar o projeto no Supabase e publicar no GitHub Pages (passo a passo no README)

### Fase 2 — Treinos de academia
- [x] Biblioteca de exercícios (grupo muscular, equipamento), com ~60 exercícios prontos e os seus próprios
- [x] Montar fichas: séries (com aquecimento), faixa de repetições, carga, descanso, observações
- [x] Executar no celular: marcar séries, timer de descanso com som e vibração, carga da última vez, tela sempre ligada
- [x] Sugestão de carga pelo 1RM estimado: sobe um degrau quando o 1RM de todas as séries dá, na carga nova, pelo menos o piso da faixa de repetições da ficha (6 sem faixa), o degrau é o "Passo da carga" do cadastro do exercício (sem ele, o comum do equipamento), e diz quantas repetições na carga nova passam o 1RM da última vez
- [x] Guardar o horário de cada série, para cruzar com a FC do relógio na Fase 4
- [x] Histórico, séries por grupo muscular na semana, 1RM estimado com gráfico, recordes
- [x] Rotação de fichas (A → B → C) e o próximo treino na tela Hoje

No app instalado pelo Chrome, com o celular bloqueado o aviso do fim do descanso pode não tocar (limite de PWA); por isso ele mantém a tela ligada durante o treino. No app Android, o fim do descanso chega como notificação também com a tela desligada.

### Fase 3 — Alimentação
- [x] Tabela TACO embutida (593 alimentos, funciona sem internet), busca sem acentos, alimentos próprios
- [x] Código de barras: câmera no Chrome do Android ou digitando; dados do Open Food Facts, revisados antes de salvar
- [x] Refeições do dia, metas de kcal e macros, com metas próprias para dias de treino (detectados pelos treinos)
- [x] Favoritos, recentes com a última quantidade, repetir refeição de ontem, refeições salvas
- [x] Histórico de 14 dias contra a meta e médias de macros
- [x] Foto do prato: a IA (Claude) identifica os alimentos e estima os gramas; você ajusta e confirma. Pronto no código; liga quando o Supabase estiver configurado e a chave da Anthropic estiver nos segredos das funções (passo a passo no README). Desde 05/11, em duas etapas (veja "Depois das fases")
- [x] Receitas: ingredientes com gramas, peso pronto (quando muda no preparo) e porções; entram na busca como qualquer alimento
- [x] Alimentos cadastrados pela porção da embalagem (“2 fatias”, 50 g) e registrados contando porções ou em gramas
- [x] Macros sempre na mesma ordem e cor: carboidratos (azul), proteína (roxo), gorduras (amarelo); anéis do dia contra a meta
- [x] Equilíbrio de alimentos e refeições: proporção das calorias de cada macro ao lado da proporção da meta, e quanto do dia cada um representa
- [x] Gasto real estimado pelas últimas 4 semanas (consumo médio + variação da tendência do peso, 7700 kcal/kg) e meta de calorias sugerida pelo ritmo da meta de peso
- [x] Meta de peso com ritmo planejado, ritmo atual, previsão de chegada e linha da meta no gráfico
- [x] Calorias do Garmin (total e ativas) na tela de alimentação
- [x] Fibras, açúcares, gorduras saturadas e sódio: no cadastro, no Open Food Facts e no total do dia contra as referências (OMS)
- [x] Recentes pela refeição: o que costuma ser comido naquela refeição aparece primeiro
- [x] Atalhos de 1 toque (suplementos, o café de todo dia) com a quantidade fixa, na tela de alimentação (retirados em 5/11/2026, a pedido)
- [x] Copiar um item, uma refeição ou o dia inteiro para hoje; duplicar um item
- [x] Editar as quantidades de todos os itens de uma refeição de uma vez
- [x] "+" em cada alimento da lista (recentes, favoritos, busca): adiciona a quantidade de sempre sem abrir o alimento
- [x] "Para fechar o dia": quando faltam até 900 kcal, combinações de 1 ou 2 alimentos seus que mais se aproximam do que falta
- [x] Refeições vazias numa linha só, com "Repetir ontem"
- [x] Hora da refeição: escolhida ao adicionar, editável no item e na refeição inteira; a hora da última refeição entra nas correlações e na análise
- [x] Ler a tabela nutricional por foto: o Claude lê o rótulo (função `read-label`) e preenche o cadastro por porção, avisando quando algo ficou ilegível ou as colunas não batem
- [x] Botão "+" em qualquer tela (no computador, "Registrar" na barra lateral): alimento, pesagem, próximo treino, diário e água em 1 toque
- [x] Lembretes do dia no app Android (Ajustes): pesagem, almoço e jantar nos horários escolhidos e água no ritmo às 11h, 15h e 19h, só quando falta registrar
- [x] Telas e cartões mostram o formato do conteúdo enquanto carregam, em vez de ficar em branco ou mostrar zeros
- [x] Na academia: calculadora de anilhas com a barra e as anilhas da academia, trocar um exercício por outro do mesmo grupo e bi-sets (na ficha e durante o treino, com o descanso depois do par). Os botões de ±1 degrau na carga das próximas séries saíram a pedido; o degrau (2,5 kg na barra, 2 kg no halter, 5 kg na máquina) continua na sugestão de carga e na notificação
- [x] Treino: mapa do corpo (frente e costas) com as séries da semana por músculo contra a faixa de 10–20
- [x] Treino: progresso de cada exercício (últimas 3 sessões contra as 3 antes, todas as séries, com o RIR quando anotado: evoluindo, parado ou caindo) e aviso de deload quando um terço dos exercícios cai, ou muitos param junto com sinais de cansaço (esforço 8,5+ ou desconforto em 2 treinos)
- [x] Treino: esforço (RPE 1–10) e dor ou desconforto por região em cada sessão; o esforço entra nas correlações
- [x] Resumo da semana passada na tela Hoje, contra a semana anterior: calorias, proteína, dias na meta, treinos, sono, passos, peso, água e hábitos
- [x] Fotos de progresso (frente, lado, costas) na tela Corpo, com comparação de duas datas lado a lado e o peso da tendência
- [x] App Android: atalhos ao segurar o ícone e widget na tela inicial (4x2) com as calorias que faltam, a água do dia e o próximo treino, acima dos botões de alimento, água, treino e peso
- [x] Widget com barras de progresso contra as metas (calorias, carboidratos, proteína, gorduras e água), os ícones de cada área e o próximo treino da agenda (ficha programada, corrida do Garmin ou a próxima da sequência), que continua certo depois da meia-noite

Itens que a TACO não analisou (como o leite fluido) ficam de fora da tabela; dá para cadastrá-los pelo código de barras.

### Fase 4 — Atividades e integrações
- [x] Importar .FIT (SDK oficial da Garmin): vários de uma vez, também de dentro do .zip do "Exportar original" do Garmin Connect
- [x] Analisar: tempo, distância, ritmo ou velocidade, FC, calorias, subida, cadência, potência e efeito de treino; gráficos por tempo ou distância; zonas de FC; voltas; mapa do percurso
- [x] Juntar a musculação gravada no relógio com o treino da ficha pelo horário: tempo, FC média e máxima, calorias, gráfico de FC com o fim de cada série e FC máxima de cada série
- [x] Sincronização pela API pessoal da Garmin, por uma função do Supabase que guarda a chave: atividades com o .FIT, o treino planejado que o relógio seguiu, sono, HRV, FC de repouso, estresse e Body Battery
- [x] Quando o Garmin recusa dar o acesso à nuvem (erro 500 desde dezembro de 2026), o app Android pede o acesso pela internet do celular e entrega à função
- [x] Tela Sono e recuperação, e a última noite na tela Hoje
- [x] Próximos treinos pelo calendário publicado do Garmin Connect, para onde o SisRUN envia os treinos
- [x] Conferido com dados reais: sono com nota e fases, HRV, recuperação, corridas com o treino do SisRUN e os próximos treinos do calendário
- [x] App Android (Capacitor) lendo do Health Connect a balança completa (peso, água, gordura, massa magra, massa óssea, metabolismo basal) e as fases do sono com horário, que aparecem na tela Sono
- [x] Sincronização com o app fechado: um serviço do Android mantém o app vivo (notificação discreta) e acorda a página a cada 5 minutos para mandar e buscar os registros, o Garmin a cada hora e o Health Connect a cada meia hora, para o Claude ler tudo em dia (o cartão do Health Connect em Ajustes mostra a última leitura com o app fechado)
- [x] Instalado no celular (Xiaomi, Android 16, pelo cabo com "Instalar via USB" ligado) e conferido com os dados reais: pesagens do app Zepp e noites do Garmin com as fases

Cada atividade guarda o resumo do relógio e as amostras reduzidas a até ~1800 pontos por gráfico. É o que sincroniza entre os aparelhos; o arquivo .FIT original não fica guardado no app.

O SisRUN não tem API pública. Os treinos dele chegam pelo Garmin Connect: os já feitos trazem o treino planejado, e os próximos vêm do calendário publicado.

### Fase 5 — Correlações
- [x] Tela Correlações: cada dia junta sono, recuperação, passos e estresse, peso, treinos, alimentação, água e hábitos
- [x] Destaques: as relações mais claras, numa frase com as duas médias ("Depois de dias com «Álcool»: HRV da noite de 52 ms, contra 61 ms nos outros dias"), no máximo duas por causa
- [x] Explorar qualquer par: um ponto por dia, com a média de cada grupo (fez / não fez) ou a linha de tendência, e as duas medidas ao longo do tempo
- [x] Filtro contra o acaso: teste de Welch para fez / não fez, Spearman para quantidades e correção de Benjamini–Hochberg para os muitos pares testados juntos
- [x] Período: 90 dias, 6 meses, 1 ano ou tudo

O que acontece num dia é comparado com a noite seguinte (o Garmin data o sono pela manhã em que termina), e a hora de dormir com a própria noite. Hábitos sem registro contam como "não fiz" desde o dia em que foram criados; alimentação e água só contam nos dias com registro. Os primeiros destaques precisam de umas 3 semanas de hábitos marcados.

### Depois das fases — uso do dia a dia
- [x] Diário: como foi o dia em texto livre, com humor e energia de 1 a 5, na tela Hoje e numa tela própria com busca; humor e energia entram nas correlações
- [x] Análise do dia: o Claude lê duas semanas de dados e o diário, compara com o mês anterior, usa as correlações e os treinos planejados, e diz o que melhorar em cada área (1 vez por dia, ao abrir; dá para desligar)
- [x] "Sobre mim" nos Ajustes (rotina, histórico, limitações, objetivos), lido pela análise junto com a meta de peso e o esforço dos treinos
- [x] Copiar o resumo dos dados (com ou sem as instruções) para colar numa conversa ou Projeto do Claude, sem usar a chave da API
- [x] Tela Hoje personalizável: escolher os cartões e arrastar para mudar a ordem; vale para todos os aparelhos
- [x] Arrastar e soltar (mouse, dedo ou teclado) para ordenar exercícios da ficha, fichas (a ordem é a rotação), hábitos e recipientes de água
- [x] Deslizar para a esquerda apaga refeições salvas, com "Desfazer". Nas telas em que arrastar troca o dia ou a aba (Água, Alimentação, Corpo), apagar fica na janela de cada registro
- [x] Lembretes dos hábitos (horário e dias da semana) e o fim do descanso como notificações no app Android
- [x] Alimentação: foto do prato guardada com a refeição, nome e valores de cada registro editáveis, sua versão de um alimento da TACO, e "descrever o que comi" em texto para a IA separar os alimentos
- [x] Cores por seção, ícones em pastilhas coloridas, animações leves e comemoração ao bater a meta de água, completar os hábitos e terminar o treino
- [x] Ícone próprio no app Android (também na tela de abertura e nas notificações)
- [x] Correção: na montagem de fichas no computador, a página ficava sem rolar depois de criar um exercício no seletor
- [x] Fichas arquivadas: saem da rotação e da lista principal, mas continuam guardadas para voltar quando quiser
- [x] Alimentos medidos em porções: os que vieram sem peso (Health Connect) são registrados em porções; ficam fora das receitas, que trabalham com gramas. Desde 05/11 também dá para registrá-los em gramas: o app pergunta uma vez quanto pesa a porção e o alimento passa a ser medido em gramas
- [x] Programar as fichas nos dias (com horário opcional), sugerindo a próxima da sequência; a ficha programada para hoje é a que o Hoje, o "+" e a tela Treinos oferecem para iniciar
- [x] Calendário (Mais → Calendário; no computador, na barra lateral): o mês com os treinos feitos e programados, a musculação junto com as corridas do Garmin; cada dia mostra os detalhes e permite programar, mudar ou tirar uma ficha
- [x] "Minha semana" no topo do Hoje, acima do "Em foco": a semana atual de domingo a sábado, um ponto por treino (cheio quando feito, contorno quando programado, cinza quando não feito) e um traço nos dias livres; tocar num dia abre os detalhes (dá para esconder em "Personalizar o Hoje")
- [x] A semana começa no domingo em todo o app (calendário, "Minha semana", semana passada, séries da semana e histórico dos hábitos)
- [x] Hoje no estilo do Garmin Connect, em duas áreas: "Em foco", um carrossel de cartões grandes todos da mesma altura (o que passa rola dentro do cartão), e "Visualização rápida", cartões menores também todos do mesmo tamanho. Cada elemento tem as duas versões, a grande e a resumida, e pode ir para uma área, para a outra ou para as duas: Treino, Treino do Garmin, Sono (com as fases da noite), Alimentação, Água (com "+"), Hábitos, Diário, Análise do dia, Semana passada, Volume de corrida, Ritmo médio, Recordes pessoais, Constância, Próxima prova, Peso (com "+"), FC de repouso, HRV, Body Battery, Passos e Calorias gastas
- [x] Corrida: volume por semana nas últimas 12 semanas contra o planejado, ritmo médio das últimas 4 semanas contra as 4 anteriores, recordes pessoais (melhores trechos de 1, 5, 10, 21 e 42 km calculados dos dados do relógio, já que a API pessoal do Garmin não traz os recordes, e a corrida mais longa) e constância (semanas seguidas treinando, recorde de dias seguidos, dias treinados e o mapa das últimas 16 semanas)
- [x] Correção: trocar de tela sempre abre a nova no topo (todas as telas dividiam a mesma rolagem)
- [x] Correção: com muitos cartões no "Em foco", um texto de leitor de tela do Diário escapava do carrossel e alargava a tela (no celular, a barra de menus sumia)
- [x] Telas de Passos (dia a dia e médias) e de Recordes (os 5 melhores tempos de cada distância e as corridas mais longas)
- [x] Área de Corrida (Mais → Corrida; no computador, na barra lateral): esta semana contra o previsto, volume por semana em 12, 26 ou 52 semanas, ritmo médio por semana, constância com o mapa de 26 semanas, recordes, próxima prova e corridas recentes; os cartões de corrida levam para ela
- [x] Área de Calorias gastas: hoje, médias de 7 e 30 dias, o gráfico de 30 dias (em repouso e ativas, com o que foi comido por cima) e o saldo dia a dia
- [x] Horário planejado para os treinos do Garmin (as corridas do SisRUN vêm só com o dia): o relógio no item, no calendário e nos cartões; sincroniza entre os aparelhos e aparece no widget
- [x] "Treinos de hoje" no lugar do cartão de musculação: todos os treinos do dia (musculação e corrida) com as ações, a próxima ficha da sequência e o próximo treino
- [x] "Em foco" mostra um cartão por vez, na mesma largura do "Minha semana"; Hábitos, Água e Diário mais simples; "Semana passada" em blocos, com a diferença para a anterior
- [x] Botão voltar do Android: fecha a janela aberta, segue o botão de voltar da tela (ou vai para Hoje) e, de Hoje, sai do app; a tela a que se volta abre onde estava
- [x] A análise do dia também lê a musculação programada para a semana
- [x] "Agora" no topo do Hoje: o próximo passo do dia com um botão que faz (o treino que vai começar ou está em andamento, a pesagem da manhã, a refeição da hora, a água quando bem atrás do ritmo, os hábitos que faltam e o diário à noite; sem nada pendente, o próximo treino). Só cobra pesagem e refeições que fazem parte da rotina
- [x] "Em foco": uma fileira com o ícone de cada cartão para ir direto a ele, e a ordem pelo horário do dia (sono e peso de manhã, alimentação no almoço, treino à tarde, hábitos e diário à noite), que dá para desligar
- [x] Avisos no Android antes dos treinos com horário (15 min a 1 h 30 antes, musculação e corridas) e o resumo da semana no domingo às 20h, que abre a tela "Resumo da semana"
- [x] Comemoração de recordes de corrida (tempo melhor numa distância, primeira vez numa distância, corrida mais longa) e de sequências (3, 7, 14… dias seguidos na meta de água, na de proteína e com todos os hábitos); cartão "Sequências" para o Hoje
- [x] Vibração leve no celular ao marcar hábito, registrar água, concluir série, começar treino e programar; deslizar para o lado troca o dia em Alimentação, Hábitos e Diário; puxar o Hoje para baixo sincroniza com o servidor e o Garmin
- [x] Barra de baixo personalizável (Ajustes → Barra de baixo): as 4 seções que aparecem; as outras ficam em "Mais"
- [x] "Como foi?" nas corridas (e em qualquer treino gravado pelo relógio): o comentário para o treinador, o esforço (PSE de 1 a 10) e dor ou desconforto, com "Copiar para mandar ao treinador". Aparece no calendário e em "Treinos de hoje", o "Agora" lembra de comentar a corrida do dia, e a análise do dia lê tudo isso
- [x] Comentário também na musculação ("Como foi o treino?"), que vai para a análise do dia
- [x] Resumo da análise do dia bem mais completo: de quando são os dados de cada fonte; sono com fases, horários, FC e respiração; HRV com a faixa normal e o status do Garmin; cada corrida com ritmo, FC, zonas, voltas, o treino planejado pelo treinador e o comentário; a musculação exercício por exercício, junto com o tempo e a FC do relógio; as refeições dos últimos 7 dias com o que foi comido; uma linha por semana nas últimas 8 semanas; 1RM estimado dos exercícios, séries por grupo muscular, exercícios parados e deload; km por semana contra o previsto, ritmo, recordes e próxima prova; tendência do peso contra a meta, composição e medidas; gasto estimado contra o consumo e proteína por kg; treinos planejados × feitos, hábitos, sequências e as dicas dos últimos dias. As instruções da IA separam corrida e musculação e terminam com "Para os próximos dias". Em Análise, "Ver o que a IA recebe" mostra o texto exato, o tamanho e o custo
- [x] "Próximos treinos" no "Em foco": os treinos de hoje e os próximos, com o dia de cada um ("Amanhã", "Domingo, 8/11")
- [x] Correção: o horário marcado para os treinos do Garmin se perdia na sincronização, porque o calendário publicado gera códigos novos a cada busca; agora vale o nome do treino e o dia
- [x] Foto do prato em duas etapas: a IA lista o que viu, um item por linha com a quantidade, num texto que você corrige; depois calcula os gramas, carboidratos, proteína e gorduras de cada item (as calorias saem dos macros). "Descrever o que comi" vai direto para a segunda etapa. Nada é casado com a TACO: cada item vira um alimento seu ("Análise por IA"), atualizado se o nome se repetir

- [x] Treino ao vivo: 1RM estimado em cada série, verde ou vermelho contra a mesma série do treino anterior (que também mostra o seu); sem carga aparece "PC×10" e compara as repetições; coluna "Anterior" centralizada; um menu ⋯ por exercício com trocar, bi-set, adicionar série ou aquecimento, remover série, reordenar e remover exercício; reordenar com o bi-set junto e "Salvar esta ordem na ficha"; descanso próprio do aquecimento (1:00 por padrão)
- [x] Notificação do treino no Android: a série atual (aquecimento ou "Série 2 de 4", carga e repetições) com −/+ e Concluir, o descanso em contagem regressiva com +15 s e Pular, e um só aviso no fim do descanso; funciona na tela de bloqueio e com o app fechado, e o que for feito ali entra no treino
- [x] Descanso na ilha do celular (Android 16, Super Ilha do HyperOS 3): o tempo que falta, segundo a segundo, e a próxima série (exercício, série, carga e repetições), com +15 s e Pular ao abrir; some quando o descanso acaba ou é pulado. Nos outros celulares, ou com as atualizações ao vivo desligadas para o app, fica a notificação de sempre
- [x] Hábitos com cor, ícone e horário (que ordena a lista do dia: os pendentes primeiro) e "Hoje não vou fazer" (segurar o hábito), que não quebra nem soma na sequência
- [x] Dores e desconfortos no diário, escritos à mão com nota de 1 a 10, que seguem para os dias seguintes com a última nota até serem removidos
- [x] Alimentação: o resumo no formato do cartão do Em foco, refeições da mais recente para a primeira, "Salvar como refeição" na janela da refeição, sem o aviso de proporção, sem "Repetir ontem" e sem os atalhos de 1 toque; Adicionar alimento abre em Favoritos sem abrir o teclado
- [x] Foto ou emoji em cada alimento (inclusive da TACO), antes do nome nas listas; a IA sugere emojis e o código de barras traz a foto do produto
- [x] Câmera dentro do app: prato, código de barras ou tabela nutricional, com a opção da galeria
- [x] Caminhadas separadas da corrida e programadas no app (com repetição semanal), treino do Garmin oculto (a prova repetida), botão + configurável e a ordem das medidas
- [x] Cores por seção: botões, chaves, abas e links na cor de cada área
- [x] Carga de treino e forma (TRIMP pelas zonas de FC, condicionamento de 42 dias, cansaço de 7, forma e ACWR com aviso de subida brusca), no card "Carga e forma" da Corrida e no Hoje
- [x] Prontidão do dia (0 a 100) com sono, VFC, FC de repouso, carga e dores ativas, no "Em foco"
- [x] Previsões de prova (Riegel) e VO2max estimado (VDOT) nos Recordes, e a previsão no cartão da próxima prova
- [x] Planejado × feito em cada etapa do treino do treinador, também na mensagem para ele
- [x] Tênis: quilometragem de cada par, o padrão para corridas e caminhadas e o aviso perto do limite
- [x] Clima de cada corrida e caminhada (Open-Meteo), na atividade, nas listas e na análise do dia
- [x] Relatório da semana para o treinador e imagem para compartilhar a corrida ou o treino
- [x] Musculação: aquecimento sugerido, cronômetro nas séries de tempo, RIR por série e fotos e passos dos exercícios (free-exercise-db)
- [x] Check-in semanal das metas de alimentação a partir do gasto estimado e da meta de peso
- [x] Hábitos semanais ("3 vezes por semana") e força do hábito (0 a 100%)
- [x] Retrospectiva do ano (Mais → Retrospectiva e aviso no Hoje em dezembro)
- [x] Gráficos por dia, semana, mês ou ano (Corpo, Sono, Passos, Calorias, Alimentação, Água, Corrida e exercícios), com setas para andar no tempo e "Intervalo"; média ou total conforme a medida, dito na dica
- [x] Detalhes dos treinos programados: tocar num treino do calendário, de "Próximos treinos" ou de "Próximos 7 dias" abre a ficha. A de musculação tem cada exercício com séries, carga, descanso, aquecimento, bi-set, observações, a última vez e "Que tal 57,5 kg?", com Iniciar e Editar ficha. A de corrida tem a distância do nome e as etapas que o calendário do Garmin manda na descrição (ele pode mandar só o nome; aí as etapas aparecem depois da corrida), e "Da última vez", a última corrida do mesmo tipo (outro "Intervalado ativo") com o resultado dos tiros e o comentário
- [x] SisRUN: a planilha do treinador lida do site do aluno (função `sisrun`, com o e-mail e a senha nos segredos do Supabase), só quando o calendário do Garmin traz um treino do SisRUN ainda não lido (semana nova ou treino mudado), até a semana dele. No Android, uma notificação quando chegam treinos novos, mesmo com o app fechado: o celular confere o calendário do Garmin a cada 3 horas (WorkManager), sem consultar o SisRUN. Cada treino do SisRUN no calendário ganha na ficha as etapas, a intensidade, a FC, o tempo e a observação do treinador; os km previstos da semana e do relatório para o treinador passam a ser os prescritos, e a análise do dia lê a prescrição. Em Ajustes → SisRUN, o estado da leitura e "Ler agora"
- [x] Sono: a linha do tempo da noite em degraus (cada fase um bloco subindo da base, do profundo ao acordado, com as horas embaixo; tocar num bloco mostra a fase e os horários), as noites anteriores com as setas ou arrastando, como na Alimentação, e o cartão do Em foco com nota, horários, HRV, FC de repouso, o gráfico e o tempo em cada fase
- [x] Calorias: previsão do gasto de hoje, com as ativas até agora e o repouso do dia inteiro (mediana dos últimos 14 dias completos, ou o metabolismo basal da balança)
- [x] Corpo: altura e sexo (no Corpo e em Ajustes), IMC com a classe da OMS, a faixa de peso saudável para a altura (IMC 18,5–24,9) e a gordura pela fórmula da Marinha dos EUA (pescoço e abdômen; nas mulheres, cintura e quadril), ao lado da gordura da balança
- [x] Clima: a previsão do Open-Meteo (16 dias) em cada treino programado, com o céu, a temperatura e a chance de chuva na hora do treino (ou a mínima e a máxima do dia), mais detalhes na ficha; e a página Clima com agora, as próximas horas, os próximos dias com os treinos e o local
- [x] Treino: séries da mesma altura (o espaço do 1RM fica vazio no aquecimento), corpo anatômico na semana e barras das séries por músculo com a faixa de 10–20 marcada
- [x] Corrida com ícone de tênis; caminhada com as pegadas e em azul, também como bolinha no "Minha semana" e no widget
- [x] Calendário com linhas entre as semanas
- [x] Correlações com os dados novos: carga e forma, prontidão, corridas (ritmo, FC, esforço, etapas no alvo, temperatura e umidade), musculação (volume, RIR, desconforto), despertares, hora de acordar, saldo calórico e dias com dor, sempre com a causa antes do efeito; os destaques agrupados pelo que explicam, com "Mostrar mais"
- [x] Arrastar para o lado troca o dia (Água, Alimentação, Hábitos, Diário e Sono) e as abas (Corpo, Adicionar alimento) acompanhando o dedo, com animação; as abas ficam no centro. Na troca de dia, a tela inteira vai junto (o histórico e os outros cartões também), e o dia anterior e o seguinte ficam prontos de antemão, para o arraste não engasgar
- [x] O "+" faz o que a tela pede (no Hoje, a janela geral) e some, com animação, onde não há o que adicionar
- [x] Em foco: os cartões trocam com animação em vez de rolar até eles, sem rolagem dentro deles; o cartão da análise aparece mesmo antes da análise
- [x] As telas entram prontas, sem cartões surgindo um a um, hábitos trocando de lugar ou checks animando sozinhos; bordas esmaecidas onde ainda há o que rolar e nenhuma barra de rolagem
- [x] Diário: trocar de dia não mistura mais os textos de dois dias
- [x] Clima no Hoje: cartão no Em foco (agora, máxima e mínima, as próximas 6 horas e os próximos dias) e na Visualização rápida, que entram uma vez nas duas áreas; a intensidade da chuva (mm/h) junto de cada chance de chuva, a da hora, ou a da hora mais forte do dia ("até 3,8 mm/h")
- [x] Provas (Corrida → Provas): cadastrar no app (nome, dia, largada, distância ou faixa "6 a 8", meta de tempo, anotações) ou trazer com um toque as do calendário do Garmin. As próximas com contagem, meta com o ritmo e previsão; as feitas com o tempo (o oficial, se for outro), o ritmo e quanto ficou da meta. A corrida da prova é a mais longa do dia, ou a escolhida ("É uma prova" na tela da corrida, ou na prova). No calendário, a prova e o treino do treinador no dia viram um item só; a "Próxima prova" do Hoje, a análise do dia e a Retrospectiva usam as provas do app
- [x] Atividades editadas no Garmin Connect (cortadas no início ou no fim, como ao "reduzir" uma corrida que passou da chegada, ou com a distância corrigida) chegam ao app: o arquivo que o Garmin entrega continua o original do relógio, então o app corta os dados no início e no tempo que o Garmin mantém e usa os números do Garmin. A sincronização faz isso nos últimos dias, e "Atualizar com o Garmin", na tela da atividade, em qualquer uma. Comentário, esforço, tênis e clima ficam
- [x] Água por dia, como na Alimentação: as setas ou o arraste levam aos dias anteriores, onde os copos e o "+" registram naquele dia (com a hora de agora, ou a escolhida em "Outro valor"); a lista do dia mostra a hora de cada registro, e tocar num registro muda a hora e a quantidade, ou o remove
- [x] Estado das fontes (Ajustes, e um ponto no ícone de Ajustes do Hoje e no "Mais" quando algo pede atenção): sincronização, Garmin, Health Connect, SisRUN, fotos por enviar e a atualização do app, cada uma com o último sucesso, o que houve e o botão que resolve. Uma busca do Garmin que falha não parece mais sucesso, e puxar o Hoje diz o que aconteceu de verdade
- [x] Conta: "Sair" pergunta antes e sai só deste aparelho; sessão que caiu aparece como "Sua sessão expirou. Entre de novo."; erros de sincronização em português, com o dia da última sincronização que deu certo
- [x] Sincronização com a ordem garantida no servidor: os envios de dois aparelhos ao mesmo tempo entram em fila, e nenhum registro fica para trás num deles
- [x] O app Android se atualiza sozinho: cada versão publicada do site leva o pacote da parte web, que o app baixa em segundo plano e troca ao reabrir, voltando à anterior se a nova não abrir; só mudança nativa precisa do cabo. Em Ajustes, a versão em uso, "Procurar atualização", "Reiniciar para atualizar" e "Voltar à versão instalada"
- [x] Widget: depois da meia-noite mostra o dia novo zerado em vez de traços, e a agenda inclui as provas e os treinos do treinador
- [x] Registro rápido na Alimentação: nome (opcional), calorias e macros, sem criar alimento
- [x] Alimentos com valores suspeitos (calorias que não batem com os macros, mais do que cabe em 100 g) ganham um aviso no formulário, e a tela "Revisar alimentos" junta todos, com "Está certo", "Corrigir" e "Revisar com IA"
- [x] Apagar com "Desfazer" em pesagens, medições, fotos de progresso, recipientes, alimentos, receitas, hábitos e exercícios (hábito e exercício em uso perguntam antes); todo botão de apagar diz "Apagar"; os avisos empilham (até 3) e uma gravação que falha avisa
- [x] Formulários dizem por que não salvam (pesagem, água); campos de tempo (descanso, séries de tempo, provas) aceitam vírgula, ponto ou espaço no lugar dos dois-pontos e mostram como leram ("= 1:30")
- [x] Registrar treino passado (Treinos → Histórico): ficha ou treino livre, dia, início e duração; o treino nasce encerrado, com as séries preenchidas pela última vez (ou pela ficha) para corrigir, e o relógio casa pelo horário
- [x] Lembretes de medidas e de fotos de progresso a cada 2, 4, 6 ou 8 semanas, no dia e hora escolhidos, só enquanto falta registrar; o aviso de água some quando o dia volta ao ritmo
- [x] Backup: no app Android, "Exportar" abre o compartilhar (Drive, Arquivos); erro ao importar em português
- [x] Hábitos lembram o dia no endereço, e os botões − e + ficaram mais fáceis de acertar
- [x] Mais rápido: os recordes e as previsões saem de um resumo calculado uma vez por corrida e guardado no aparelho; as telas compartilham as leituras de atividades, treinos, pesagens, fichas e ajustes; Atividades mostra 30 por vez
- [x] Resumo (antes "Resumo da semana"): setas para as semanas anteriores e a aba Mês, cada período ao lado do anterior (o mês em andamento, com os mesmos dias do mês passado)
- [x] Estresse do Garmin como elemento do Hoje (cartão grande e pequeno, com as faixas repouso, baixo, médio e alto) e no histórico do Sono
- [x] Sono: regularidade (hora de dormir e de acordar com a variação de 14 noites) e saldo das últimas 7 noites contra a meta de sono, ajustável ali; FC média e respiração da noite; aviso de que as fases chegam pelo app do celular, com "Importar agora" no Android. O saldo e o desvio da hora de dormir entram nas correlações e na análise do dia
- [x] No computador, duas colunas em Treinos, Corrida, Sono, Calorias, Passos, Correlações, Corpo e Análise do dia; a barra lateral ganha Provas, Passos, Resumo e Retrospectiva
- [x] Ajustes em grupos (Conta, Perfil, Lembretes, Aparência, Fontes de dados, Dados e app), com links diretos para cada parte; os avisos de "ligue o Garmin" levam para lá
- [x] Acessibilidade: o foco entra nas janelas e volta ao fechar, as setas do teclado andam nos seletores, as buscas têm nome para leitores de tela e as chaves têm área de toque maior
- [x] Antes de cada publicação, um teste abre todas as telas com dados de exemplo no tamanho do celular e do computador, e um lint confere os hooks
- [x] Hoje à noite (no Sono e no Em foco do Hoje, que o traz para cima à noite): quanto dormir (a meta, mais um quarto do que faltou nas 3 últimas noites, até 1h30, e o treino do dia, até 40 min pela carga) e a hora de pegar no sono para acordar no horário de costume (o do mesmo dia da semana nas últimas 4 semanas, ou o dos dias úteis ou do fim de semana), contando o tempo que se costuma passar acordado durante a noite. Quando o horário de costume é mais tarde, quanto daria dormir nele; passada a hora, quanto dá dormindo agora. Entra na análise do dia (ideia do Pulsr)
- [x] Monitor de saúde (no Sono, noite a noite, e na Visualização rápida do Hoje): HRV, FC de repouso, FC do sono e respiração contra o normal das 30 noites anteriores (média ± 2 desvios; a HRV na faixa equilibrada do Garmin), com alerta só do lado ruim, em vermelho quando dois ou mais saem juntos; aprende o seu normal nas primeiras 7 noites. Entra na análise do dia (ideia do Pulsr)
- [x] Análise do dia: no app Android, "Enviar ao Claude" manda o resumo pela lista de compartilhar do celular, para o app do Claude
- [x] Conector do Claude: no claude.ai e nos apps do Claude, o Claude busca sozinho o resumo do dia (o mesmo do "Copiar resumo"), sem copiar e colar. O app salva o resumo na sincronização, a função `mcp` o entrega por MCP, e o acesso é permitido com a sua conta em Análise do dia → Conector do Claude, onde também se desconecta. Pronto no código; liga com os passos do README (SQL, servidor OAuth do Supabase, publicar a função)
- [x] Conector do Claude registra refeições e água pela conversa: cada alimento com os gramas, as calorias e os macros que o Claude estimar, na refeição e na hora ditas, como o Registro rápido. Só acrescenta (até 30 dias atrás, e um pedido repetido não duplica), e o acesso dado ao Claude não usa as outras funções. Pronto no código; liga com o SQL novo e publicando as funções
- [x] Conector do Claude lê os registros: pela ferramenta `ler_registros`, o Claude lê qualquer tabela do app (refeições, treinos, corridas, sono, peso, medidas, hábitos, diário, metas) de qualquer período, em partes de até 50 mil caracteres, com um guia de cada tabela que um teste confere com os tipos do app. As fotos e o acesso do Garmin continuam fechados. Pronto no código; liga com o SQL novo e publicando a função
- [x] Conector do Claude salva a análise do dia: pela ferramenta `registrar_analise`, o Claude guarda a análise que escreveu numa conversa (uma por dia, salvar de novo troca). Ela aparece em Análise do dia (cartão "Análise do Claude", com Apagar, e nos Outros dias) e no Hoje enquanto o app não tem a própria. Pronto no código; liga com o SQL novo e publicando a função
- [x] Conector do Claude marca o horário dos treinos: pela `ler_agenda` o Claude lê a agenda que o app publica (corridas do treinador, musculação, caminhadas, provas e o que foi feito), e pela `agendar_horario` marca, muda ou tira a hora de um treino planejado de hoje em diante, onde o app a guarda. O dia não muda; provas, caminhadas da rotina e o que já foi feito ficam como estão. Pronto no código; liga com o SQL novo e publicando a função
- [x] Conector do Claude registra pelo que já está no app: pela `ler_alimentos` acha as refeições salvas, os favoritos, os usados há pouco e busca nos alimentos e na TACO; a `registrar_refeicao` aceita `refeicao_salva` e itens com `alimento` (gramas, porções ou a quantidade da última vez), com os valores do app, o registro ligado ao alimento e a quantidade guardada como a última. Pronto no código; liga com o SQL novo e publicando a função
- [x] Conector do Claude cria e edita fichas e planeja a musculação: pela `salvar_ficha`, exercícios, séries, cargas, descansos e bi-sets; pela `planejar_treino`, marca um treino num dia, muda o dia, a ficha ou a hora, ou o tira. Cada mudança aparece antes como prévia e só é salva com o código dela; uma edição feita no celular antes de sincronizar sempre vence. Treinos feitos, corridas e caminhadas ficam como estão. Pronto no código; liga com o SQL novo e publicando a função
- [x] Conector do Claude cria e edita exercícios, pela `salvar_exercicio`: nome, grupo muscular, equipamento, observações e o passo da carga, com prévia antes de salvar
- [x] Conector do Claude comenta os treinos feitos, pela `comentar_treino`: o comentário, o esforço e onde doeu, numa corrida, numa musculação ou noutra atividade. Um campo vazio é gravado na hora, e trocar o que já está lá passa por uma prévia. O banco só deixa mudar esses três campos. Pronto no código; liga com o SQL novo e publicando a função
- [x] Horário pelo clima: ao programar uma ficha ou uma caminhada, ou marcar o horário de um treino do Garmin, a previsão do dia hora a hora (das 5h às 22h; hoje, das horas que faltam) com o céu, a temperatura e a chance de chuva; tocar numa hora preenche o horário, e a hora do horário escolhido fica destacada
- [x] Treinos no NoneTask: o app publica os treinos da agenda (os do app, do Garmin, do SisRUN e as caminhadas, com horário e se foram feitos ou perdidos) da semana passada às próximas quatro, um registro `taskAgenda` por dia, só os dias que mudaram. O NoneTask mostra cada um na página do dia. Atualiza quando o app abre ou a agenda muda
- [x] Alça lateral (app Android): uma alça na borda da tela, por cima de qualquer app, abre um painel com a tela esmaecida, como o das Notas do Xiaomi: as tarefas do dia do NoneTask (ver e marcar, no papel pontilhado e com os sinais da tela Hoje do NoneTask; para anotar, o link abre o NoneTask), o cartão Agora e atalhos escolhidos e ordenados em Ajustes para o NoneFit, o NoneCash e o NoneTask. No Xiaomi, não sai nas capturas de tela. Pede "Exibir sobre outros apps"; só chega com um APK novo
- [x] Painel lateral com widgets: Treino (começar a ficha do dia, mudar carga e repetições, concluir e desmarcar séries, trocar de exercício, descanso e finalizar), Agora, Tarefas de hoje, Hábitos, Água, Alimentação e Atalhos, escolhidos e ordenados no próprio painel ou em Ajustes; um toque no título recolhe. O que se faz nele aparece no app e na notificação do treino na hora, também com o app fechado há tempo
- [x] Tarefas de hoje no painel como no NoneTask: evento com ponto vazado do tamanho do da tarefa (concluído, com o × por cima), marcar evento como concluído, mesmas cores de aberta e concluída, linhas longas sem tirar as de baixo dos pontos, e "Ocultar concluídas" (vale para este celular)
- [x] Mais widgets no painel lateral: Sono (a última noite com nota, horários e fases, contra a meta e a média da semana, e a hora de pegar no sono hoje), Clima (o tempo agora, máxima, mínima e chuva das próximas horas e dias, da cidade escolhida em Clima, guardado no aparelho e com a hora da previsão quando ela é antiga), Próximos treinos (os de hoje e os próximos do calendário, com o tempo na hora de cada um), Prontidão e Peso (com botão para registrar a pesagem do dia); entram pelo Editar painel
- [x] Treino no painel mais direto: os botões das séries vêm antes da carga e das repetições, e tocar numa série feita só mostra ela (não desmarca); concluir é uma caixa à direita da carga e das repetições, que também desmarca a série mostrada; as reps na reserva ficam logo abaixo, sempre à vista e da série mostrada; e o descanso fica sempre no lugar, dizendo quanto vai ser o próximo quando não está correndo
- [x] Painel: nas tarefas de hoje, os sinais (*, ! e os outros) ficam no quadrado antes do ponto, como no NoneTask; Atalhos ganham Medição e as telas do NoneNote (Nova nota, Notas, Livros); widget NoneNote (nova nota, nota do dia, notas, livros e um botão para cada livro); widget Aplicativos (outros apps do celular, escolhidos no Editar painel do próprio painel). Abrir o NoneNote e outros apps só chega com um APK novo; até lá o painel avisa
- [x] Alça lateral: só abre puxando (um toque não faz nada), vem para fora junto com o dedo e fica disponível também com o NoneFit aberto; só chega com um APK novo
- [x] Ajustes em uma lista curta, com um resumo de cada parte e a cor de aviso na que precisa de atenção; cada linha abre a sua tela, e os avisos das outras telas levam direto ao cartão certo
- [x] O app não trava mais depois de usar o painel: a página do painel, guardada e suspensa pelo Android, segurava o banco e nenhum registro novo entrava até reiniciar
- [x] Identidade Folhas 2, a mesma do NoneNote, do NoneTask e do NoneCash: tema grafite escuro com o verde do NoneFit, texto em Inter e números grandes em Barlow Condensed (as fontes vêm com o app, funcionam sem internet), blocos com o ponto verde e o nome em maiúsculas, o botão "Personalizar painel" à vista no Hoje, no computador a barra lateral estreita com os ícones das telas e os outros apps da família, o painel lateral no mesmo jeito (o fundo claro continua como opção) e o ícone da prancheta com as barras no site, no PWA e no Android (o do Android só com um APK novo)
- [x] Tema claro, escuro ou o do aparelho (Ajustes > Aparência): o claro é a mesma Folhas 2 em papel, com o verde do NoneFit, gráficos, mapas e hábitos nas cores claras e a barra de status com ícones escuros no app Android; a escolha vale em todos os aparelhos, e cada um abre já no tema certo, sem piscar. O painel lateral continua com o seu próprio fundo
- [x] No computador, o mouse na prancheta do topo do menu escurece a tela e abre ao lado o NoneTask e o NoneCash (Task, Cash), para trocar de app na mesma aba; os ícones dos outros apps no pé do menu saíram. O NoneNote foi descontinuado: saiu do menu, dos Atalhos e do widget do painel lateral (um painel que ainda o tinha só deixa de mostrar)
- [x] Painel lateral mais fácil com uma mão: a data em duas linhas no topo; com 6 widgets ou mais, uma fileira com o ícone de cada um no pé, que leva direto a ele e o abre; fecha também arrastando o painel para a borda; os links de cada widget viraram botões da largura do cartão; a agenda sem editar nem apagar; os hábitos lado a lado; e, no treino, "Concluir série" é um botão largo abaixo da carga e das repetições, com Abrir o treino e Finalizar no pé
- [x] No computador, em janela larga (1280 px ou mais), o menu mostra o nome de cada tela ao lado do ícone, com "NoneFit" no topo, o botão Registrar e a frase da sincronização no pé (o nome some enquanto a prancheta mostra os outros apps); em janela menor continua só com os ícones. O Hoje abre em duas colunas, com a Visualização rápida ao lado
- [x] Ícone nas cores novas, igual no NoneTask e no NoneCash: a prancheta na cor do app sobre grafite (antes, a prancheta escura sobre a cor), no site, no PWA e no Android, com a tela de abertura no grafite do app (no Android, só com um APK novo). Os botões têm a mesma altura e letra nos três apps
- [x] As janelas saem com animação em vez de sumir de uma vez (descem um pouco e esmaecem) e, no celular, fecham também puxadas para baixo pelo topo, onde ganharam uma alça; os avisos saem subindo e esmaecendo, e os de baixo deslizam para o lugar. Na barra de baixo, a marca da tela aberta desliza de um ícone ao outro, e um toque na aba já aberta volta ao topo da tela. Os links e botões pequenos (o de voltar acima do título, "Ver tabela", os links dos cartões, o dia no seletor de dias) respondem ao toque numa área de 44 px, sem mudar de aparência. Igual no NoneTask e no NoneCash
- [x] Painel na mesa: num celular antigo com o PhoneBox, ao lado do computador, a página None mostra o próximo treino e os que já foram feitos hoje, a água, os hábitos e o que está aberto no NoneTask, no visual dos apps e só para ver. Um script no computador leva o resumo a cada 2 minutos, com uma chave que só lê isso. Pronto no código; liga com os passos do README (instalar a ponte, os dois segredos e publicar a função)
- [x] Painel no Kindle (projeto `painel-kindle`): a função `painel` dá o dia, com a semana de treinos, e grava nos apps as tarefas, os hábitos e a água marcados lá, também com o computador desligado. Liga com os passos do README
- [x] Painel no Kindle: a função dá também o Agora do NoneFit, com o que vem depois dele, e o calendário do NoneTask, com os pontos e a página de cada dia
- [x] Painel no Kindle: a função dá também o sono das últimas noites, com a hora de dormir de hoje, o peso com a tendência e a meta, e a análise do dia; e o que se anota no computador vira uma linha nova na página do dia do NoneTask
- [x] Esforço das corridas pelo relógio: a intensidade marcada no fim da corrida vem no arquivo do Garmin e preenche o esforço quando ele está vazio; o que foi dito no app ou ao Claude fica. Em Ajustes > Garmin, "Buscar o esforço das corridas" lê de novo o arquivo das antigas. O "Agora" pergunta como foi a corrida até ela ter um comentário
- [x] No computador o app ocupa a janela toda, sem largura máxima nem faixas nas laterais: as telas de cartões (o Hoje, Treinos, Corrida, Sono, Corpo, Passos, Calorias, Correlações, Análise do dia e agora também Alimentação, Água, Clima, Hábitos, Calendário, Retrospectiva, Recordes, a atividade e o exercício) abrem em duas colunas a partir de 1280 px, três em 1920 px e até quatro em 2560 px, com cada cartão do tamanho de sempre; as telas de ler, de preencher e os Ajustes continuam numa coluna no meio. No celular nada muda

## Observações

- A API pessoal da Garmin é nova e só serve para uso próprio. Ela não tem o calendário nem as fases do sono minuto a minuto, e não publica limites de uso: o app busca só o que é novo, no máximo a cada 3 horas. As bibliotecas não oficiais (garminconnect/garth) quebraram em 2026 e não devem ser usadas.
- Desde 30/09/2026, no Brasil, apps Android instalados fora da Play Store precisam de desenvolvedor verificado. Para uso pessoal existe conta gratuita. Pelo cabo (adb), a instalação funcionou sem isso.
