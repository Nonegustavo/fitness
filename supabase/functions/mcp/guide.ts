// The guide Claude gets with the records it reads (ler_registros in mcp.ts): what each table of the app
// holds and what each field means, in the units the app keeps. The records are the app's own rows
// (src/db/types.ts), as they reach the server; guide.test.ts checks that every field of those types is
// explained here, so a field the app gains doesn't go unexplained.

export interface TableGuide {
  /** What the table holds, in a few words, for the tool's description and the answers. */
  label: string
  /**
   * Where a record's day is: its `date` field, its id (one record a day), none (a list read whole), or
   * the activity's id (the samples, one activity at a time).
   */
  day: 'date' | 'id' | 'none' | 'activity'
  /** The days read when none are asked: the most recent ones. Unset: the whole table. */
  recent?: number
  /** Fields that only arrange the app (screens, reminders): named in the text, their insides not explained. */
  ignore?: string[]
  text: string
}

/** How to read any record. */
export const GUIDE_INTRO = [
  'Como ler: um registro por linha, em JSON, como o app guarda (os nomes dos campos são do app, em inglês). id é o id do registro, e os apagados não vêm.',
  '- Dias: AAAA-MM-DD, no horário de Brasília. A semana começa no domingo.',
  '- Horários (time, start, end, startTime, startedAt, endedAt, completedAt, lastUsedAt, createdAt, builtAt): "AAAA-MM-DD HH:MM", no horário de Brasília.',
  '- Números com até 3 casas decimais. Um campo que não vem não foi informado: não é zero.',
  '- 0 e 1 em campos de sim ou não (favorite, archived, retired, skipped).',
  '- O que o app calcula no aparelho (recordes e previsões de corrida, correlações, o plano do SisRUN) não está nos registros: está no resumo_do_dia.',
].join('\n')

const NUTRIENTS =
  'kcal; protein, carbs, fat, fiber, sugar e saturatedFat em gramas; sodium em mg'

const PORTION = 'label ("1 fatia") e grams (o peso de uma porção)'

const DISCOMFORT =
  'onde doeu ou incomodou: neck (pescoço), shoulder (ombro), elbow (cotovelo), wrist (punho), upperBack (costas, alto), lowerBack (lombar), hip (quadril), knee (joelho), ankle (tornozelo)'

export const GUIDE: Record<string, TableGuide> = {
  weights: {
    label: 'pesagens',
    day: 'date',
    recent: 30,
    text: [
      'Uma pesagem por linha: da balança, pelo Health Connect, ou digitada.',
      '- date, time: o dia e a hora.',
      '- weightKg: peso, kg.',
      '- bodyFatPct: gordura corporal, %. muscleMassKg: massa muscular, kg. leanMassKg: massa magra (tudo menos a gordura), kg. bodyWaterPct: água corporal, %. visceralFat: gordura visceral, no índice da balança. boneMassKg: massa óssea, kg. bmrKcal: metabolismo basal, kcal por dia.',
      '- source: manual (digitada) ou health-connect (da balança).',
      '- note: observação.',
    ].join('\n'),
  },
  measurements: {
    label: 'medidas do corpo',
    day: 'date',
    text: [
      '- date: o dia.',
      '- values: centímetros por local: neck (pescoço), chest (peito), arm_r e arm_l (braço direito e esquerdo), waist (cintura), abdomen (abdômen), hip (quadril), thigh_r e thigh_l (coxas), calf_r e calf_l (panturrilhas). Outras chaves são locais criados pelo usuário, com o nome em settings.measurementSites.',
      '- note: observação.',
    ].join('\n'),
  },
  waterContainers: {
    label: 'copos e garrafas da água',
    day: 'none',
    text: [
      'Os recipientes dos botões de água.',
      '- name: nome. ml: quanto cabe. icon: glass, bottle, mug ou cup. favorite: 1 quando aparece como atalho. order: a ordem na tela.',
    ].join('\n'),
  },
  waterLogs: {
    label: 'água bebida',
    day: 'date',
    recent: 7,
    text: [
      '- date, time: o dia e a hora.',
      '- ml: quanto bebeu.',
      '- containerId: o recipiente usado (id em waterContainers), quando foi por um.',
      'A meta do dia está em settings.waterGoalMl.',
    ].join('\n'),
  },
  habits: {
    label: 'hábitos',
    day: 'none',
    text: [
      '- name: nome. kind: check (feito ou não) ou count (uma quantidade por dia, na unidade unit).',
      '- polarity: good (meta a cumprir) ou bad (algo a evitar). target: em count, a meta (good) ou o limite (bad) do dia.',
      '- frequency: sem ela, todo dia. Com ela ({times, per: "week"}), pelo menos (good) ou no máximo (bad) times vezes por semana.',
      '- startDate: desde quando vale. archived: 1 quando deixou de ser acompanhado. order: a ordem na tela. time: a hora de costume ("07:30").',
      '- reminder: lembrete no Android, com time e days (0 = domingo … 6 = sábado).',
      '- color, icon: a aparência no app.',
      'O registro de cada dia está em habitLogs.',
    ].join('\n'),
  },
  habitLogs: {
    label: 'hábitos de cada dia',
    day: 'date',
    recent: 14,
    text: [
      '- id: sempre "<habitId>:<dia>". habitId: o hábito (id em habits). date: o dia.',
      '- value: em hábitos check, 1 é feito; em count, a quantidade.',
      '- skipped: 1 quando o usuário disse que não ia fazer naquele dia (não conta como feito nem como falha), com o motivo em note.',
    ].join('\n'),
  },
  settings: {
    label: 'metas, perfil e ajustes',
    day: 'none',
    ignore: ['home', 'homeAreas', 'navBar', 'quickLog', 'smartReminders', 'gym', 'panelWidgets', 'panelShortcuts', 'panelApps', 'theme'],
    text: [
      'Uma linha só (id "settings").',
      '- profile: como o usuário se descreve (rotina, histórico, objetivos), para as análises.',
      '- heightCm: altura, cm. sex: male ou female.',
      '- nutrition: metas do dia: normal vale todo dia, e training nos dias com treino, quando existe; cada uma com kcal, protein, carbs e fat (gramas).',
      '- waterGoalMl: meta de água do dia, ml. sleepGoalMin: meta de sono da noite, minutos (480 quando não vem).',
      '- weightGoal: targetKg (o peso alvo), kgPerWeek (kg por semana; negativo para perder) e startKg (a tendência do peso quando a meta foi posta).',
      '- goalCheckIn: a última revisão semanal das metas: week (o domingo da semana), status accepted (aceita) ou dismissed (deixada de lado), before e proposed (as metas de antes e as propostas, com kcal, protein, carbs e fat) e expenditure (o gasto do dia estimado, kcal).',
      '- walkRoutine: caminhadas planejadas toda semana: days (0 = domingo … 6 = sábado), time, targetMin, targetKm e since (desde quando).',
      '- measurementSites: os locais das medidas do corpo, com key (a chave em measurements.values) e label (o nome).',
      '- weatherPlace: o lugar da previsão do tempo, com name, lat e lon (arredondados, cerca de 1 km).',
      '- insightsAuto: false quando a análise diária automática está desligada. sisrunAlerts: false quando o aviso de treino novo do SisRUN está desligado.',
      '- home, homeAreas, navBar, quickLog, smartReminders, gym, panelWidgets, panelShortcuts, panelApps, theme: a arrumação das telas, os lembretes, a calculadora de anilhas, o painel lateral e o tema (claro, escuro ou o do aparelho) do app. Não dizem nada da saúde.',
    ].join('\n'),
  },
  exercises: {
    label: 'exercícios de musculação',
    day: 'none',
    text: [
      '- name: nome. notes: observações. mediaId: a figura do exercício no app.',
      '- muscle: o grupo muscular: chest (peito), back (costas), shoulders (ombros), biceps, triceps, forearms (antebraços), abs (abdômen), quads (quadríceps), hamstrings (posteriores da coxa), glutes (glúteos), adductors (adutores), calves (panturrilhas), full_body (corpo todo) ou cardio.',
      '- equipment: barbell (barra), dumbbell (halteres), machine (máquina), cable (polia), smith, bodyweight (peso do corpo), kettlebell, band (elástico) ou other.',
      '- loadStepKg: de quanto em quanto a carga sobe neste exercício, em kg; sem ele, vale o comum do equipamento.',
      '- type: como as séries são anotadas: weight_reps (carga × repetições), reps (só repetições) ou time (duração).',
    ].join('\n'),
  },
  workoutTemplates: {
    label: 'fichas de musculação',
    day: 'none',
    text: [
      '- name, notes: nome e observações da ficha. order: a ordem. archived: 1 quando saiu do rodízio.',
      '- exercises: os exercícios, em ordem. Cada um tem key (o id dentro da ficha), exerciseId (id em exercises), restSec (o descanso depois de cada série, s), warmupRestSec (depois do aquecimento, s), notes, supersetWithNext (feito alternado com o próximo, em bi-set) e sets.',
      '- sets: as séries planejadas: kind (warmup, o aquecimento, que não conta no volume, ou normal), reps (repetições; com repsMax vira uma faixa, como 8–12), weightKg (carga, kg) e durationSec (em exercícios de tempo, s).',
    ].join('\n'),
  },
  workoutSessions: {
    label: 'treinos de musculação feitos',
    day: 'date',
    recent: 30,
    text: [
      '- name: o nome do treino. templateId: a ficha (id em workoutTemplates), quando veio de uma.',
      '- date: o dia. startedAt, endedAt: o começo e o fim (sem endedAt, ainda em andamento).',
      '- loggedLater: true quando foi registrado depois: as séries vieram da última vez ou da ficha, e não têm horário.',
      `- effort: o esforço do treino todo, de 1 a 10 (RPE). discomfort: ${DISCOMFORT}. notes: o comentário do treino.`,
      '- exercises: os exercícios feitos, em ordem, com key, exerciseId (id em exercises, onde está o nome), restSec, warmupRestSec, notes, supersetWithNext e sets, como nas fichas.',
      '- sets: as séries: key, kind (warmup ou normal: o aquecimento não conta no volume nem nos recordes), weightKg (kg), reps, durationSec (s), done (true quando feita: as não feitas não contam), completedAt (quando foi marcada), rir (repetições que ainda daria para fazer; 0 é até a falha) e target (o que a ficha pedia: reps, repsMax, weightKg, durationSec).',
      'O volume de uma série é weightKg × reps.',
    ].join('\n'),
  },
  foods: {
    label: 'alimentos do usuário',
    day: 'none',
    text: [
      'Os alimentos criados, lidos pelo código de barras, vindos do Health Connect, analisados por IA ou montados como receita. Os da tabela TACO vêm com o app e não estão aqui (em foodLogs, foodId "taco:<número>").',
      '- name, brand, barcode: nome, marca e código de barras. imageUrl: a foto do produto (Open Food Facts).',
      `- per100: os valores de 100 g (ou 100 ml), ou de uma porção quando unit é "portion": ${NUTRIENTS}.`,
      `- portions: as porções do alimento, com ${PORTION}. labelPerPortion: os valores foram digitados por porção, como no rótulo.`,
      '- source: custom (criado), openfoodfacts (código de barras), recipe (receita), health-connect ou ai (análise de foto ou de texto).',
      '- basedOn: o alimento da TACO que este substitui nas buscas.',
      '- ingredients: numa receita, o que entrou: foodId, name, grams e per100. yieldGrams: o peso da receita pronta, quando difere da soma.',
      '- checked: marca de que o usuário conferiu os valores.',
    ].join('\n'),
  },
  foodLogs: {
    label: 'refeições registradas',
    day: 'date',
    recent: 7,
    text: [
      'Um alimento comido por linha.',
      '- date, time: o dia e a hora.',
      '- meal: breakfast (café da manhã), morningSnack (lanche da manhã), lunch (almoço), snack (lanche da tarde), dinner (jantar) ou supper (ceia).',
      '- name: o nome do alimento. foodId: "taco:<número>" (tabela TACO), o id de um alimento em foods, ou "quick" (registro rápido, sem alimento por trás, como os que o Claude estima).',
      `- grams: a quantidade, em gramas (ml nas bebidas), ou em porções quando unit é "portion". portion: a porção pela qual foi registrado, com ${PORTION}.`,
      `- nutrients: os valores dessa quantidade (não de 100 g): ${NUTRIENTS}.`,
      '- photoId: a foto do prato de onde veio (as fotos não ficam acessíveis).',
      'Os totais do dia são a soma de nutrients. As metas estão em settings.nutrition.',
    ].join('\n'),
  },
  foodPrefs: {
    label: 'favoritos e último uso dos alimentos',
    day: 'none',
    text: [
      'O uso de cada alimento, os da TACO também.',
      '- id: o id do alimento (como foodId em foodLogs). favorite: 1 quando é favorito. lastGrams: a última quantidade. lastUsedAt: a última vez que foi registrado.',
      `- quick: um atalho antigo, com grams e portion (${PORTION}).`,
      '- emoji: o emoji do alimento. photoId: a foto do alimento (não acessível).',
    ].join('\n'),
  },
  savedMeals: {
    label: 'refeições salvas',
    day: 'none',
    text: [
      'Combinações registradas sempre juntas ("café da manhã de sempre").',
      `- name: nome. items: os itens, com foodId, name, grams, unit, portion (${PORTION}) e nutrients (${NUTRIENTS}), como em foodLogs.`,
    ].join('\n'),
  },
  activities: {
    label: 'corridas e outras atividades do relógio',
    day: 'date',
    recent: 30,
    text: [
      'Corridas, caminhadas, pedaladas e outros treinos do Garmin, lidos do arquivo .FIT.',
      '- sport, subSport: o esporte e a variação, como no Garmin (running, walking, cycling, training, trail…). title: o nome no Garmin Connect. garminId: o id no Garmin. device: o relógio. fileName: o arquivo. hasTrack: true quando tem trajeto (GPS).',
      '- date: o dia. startTime: o começo.',
      '- elapsedSec: a duração com as pausas, s. timerSec: sem as pausas, s.',
      '- distanceM: distância, m. calories: kcal.',
      '- avgHr, maxHr: frequência cardíaca média e máxima, bpm. hrZones: seconds (os segundos em cada zona, da 1 à 5) e limits (o limite de cima de cada zona, bpm).',
      '- avgSpeed, maxSpeed: velocidade, m/s (o ritmo em segundos por km é 1000 ÷ velocidade). avgCadence: passos por minuto a pé, rpm de bicicleta. avgPower, maxPower, normalizedPower: potência, W. ascentM, descentM: subida e descida, m.',
      '- aerobicEffect, anaerobicEffect: o efeito do treino do Garmin, de 0 a 5.',
      '- laps: as voltas (os km ou os tiros), com startTime, elapsedSec, timerSec, distanceM, avgHr, maxHr, avgSpeed, avgCadence, avgPower, ascentM e intensity (active, rest, warmup, cooldown…).',
      '- workout: o treino que o relógio seguia (o do treinador, por exemplo), com name e steps. Cada passo tem index, name, notes, intensity (WARMUP, ACTIVE, INTERVAL, RECOVERY, REST, COOLDOWN…), durationType e durationValue (TIME em s, DISTANCE em m; um passo REPEAT… volta ao passo durationValue, targetValue vezes), targetType (HEART_RATE, SPEED, PACE, CADENCE, POWER, OPEN…), targetValue, targetLow e targetHigh (uma zona, ou 0 para a faixa de targetLow a targetHigh; velocidades em m/s; frequência cardíaca em % da máxima ou bpm + 100; potência em % do FTP ou W + 1000).',
      '- sets: na musculação, as séries que o relógio detectou: startTime, durationSec, reps e weightKg.',
      `- effort: o esforço, de 1 a 10 (RPE). discomfort: ${DISCOMFORT}. notes: o comentário do treino (o que ele conta ao treinador). gearId: o tênis (id em gear).`,
      '- weather: o tempo no meio da atividade: tempC (°C), feelsC (sensação térmica), humidity (%), windKmh, precipitationMm (mm naquela hora) e code (código WMO: 0 é céu limpo … 95 é trovoada).',
      'Os pontos ao longo do tempo (frequência cardíaca, velocidade, altitude) estão em activityStreams, pelo id da atividade.',
    ].join('\n'),
  },
  activityStreams: {
    label: 'pontos de uma atividade (FC, velocidade, altitude)',
    day: 'activity',
    text: [
      'Só com o id de uma atividade (o mesmo id em activities), uma por vez.',
      '- step: os segundos entre um ponto e o seguinte, desde o começo da atividade.',
      '- hr (bpm), speed (m/s), altitude (m), distance (m desde o começo), cadence e power (W): uma lista de valores, um por ponto, com null nas pausas.',
      '- track: o trajeto simplificado, em [lat, lon]. Só vem quando pedido (trajeto: true).',
    ].join('\n'),
  },
  dailyHealth: {
    label: 'sono, HRV, FC de repouso, passos e Body Battery do dia',
    day: 'id',
    recent: 14,
    text: [
      'Um dia por linha, e o id é o dia. A noite conta para o dia em que termina.',
      '- sleep: score (a nota do sono do Garmin, de 0 a 100), start e end (quando dormiu e acordou), totalSec (o sono total, s), deepSec, lightSec, remSec e awakeSec (s em cada fase e acordado), napSec (cochilos, s), avgHr (a frequência cardíaca média dormindo) e avgRespiration (respirações por minuto).',
      '- sleepStages: as fases da noite em ordem, do Health Connect: start, end e stage (awake, light, deep ou rem).',
      '- hrv: lastNight (a média da noite, ms), weeklyAvg (a média de 7 dias), status (BALANCED, UNBALANCED, LOW, POOR…) e balancedLow a balancedHigh (a faixa equilibrada).',
      '- restingHr: frequência cardíaca de repouso, bpm.',
      '- stress: avg e max (de 0 a 100). bodyBattery: low e high (o mínimo e o máximo do dia), charged e drained (quanto subiu e desceu).',
      '- steps: passos. calories: total e active (kcal).',
    ].join('\n'),
  },
  journal: {
    label: 'diário',
    day: 'id',
    recent: 30,
    text: [
      'Um dia por linha, e o id é o dia.',
      '- text: o que o usuário escreveu sobre o dia. mood: humor, de 1 (muito ruim) a 5 (ótimo). energy: energia, de 1 (exausto) a 5 (cheio de energia).',
      'As dores contadas no diário ficam em pains.',
    ].join('\n'),
  },
  insights: {
    label: 'análises do dia feitas no app',
    day: 'id',
    recent: 7,
    text: [
      'As análises diárias que o Claude fez no app, e o id é o dia.',
      '- createdAt: quando foi feita. model: o modelo. headline: a frase principal.',
      '- sections: as partes, com area (sono, recuperacao, treino, alimentacao, corpo, habitos ou geral), title, text e tips (as sugestões).',
    ].join('\n'),
  },
  progressPhotos: {
    label: 'fotos de progresso (só os dados)',
    day: 'date',
    text: [
      'Só os dados das fotos do corpo: as imagens não ficam acessíveis.',
      '- date, time: quando. pose: front (de frente), side (de lado) ou back (de costas). photoId: a imagem.',
    ].join('\n'),
  },
  workoutPlans: {
    label: 'treinos planejados',
    day: 'date',
    text: [
      'Os treinos marcados para um dia, de musculação e caminhada. As corridas do treinador vêm do calendário do Garmin, que não está aqui.',
      '- date: o dia. time: a hora ("18:30"), quando escolhida.',
      '- kind: gym (musculação, o padrão) ou walk (caminhada). templateId: a ficha (id em workoutTemplates).',
      '- targetMin, targetKm: nas caminhadas, quanto tempo e quanto longe.',
      'As caminhadas da rotina (settings.walkRoutine) o app planeja sozinho, sem uma linha aqui. Uma linha com id "walk-<dia>" é a mudança do usuário naquele dia.',
    ].join('\n'),
  },
  eventTimes: {
    label: 'horários dos treinos do calendário',
    day: 'date',
    text: [
      'A hora em que o usuário planeja fazer um treino do calendário do Garmin (os do treinador vêm só com o dia).',
      '- id: o evento e o dia. date: o dia. time: a hora ("07:00"). hidden: true quando o treino foi tirado da agenda.',
    ].join('\n'),
  },
  pains: {
    label: 'dores',
    day: 'none',
    text: [
      'As dores e os incômodos contados no diário, nas palavras do usuário.',
      '- name: onde ("canela direita"). start: o primeiro dia. end: o último dia (sem ele, ainda dói).',
      '- scores: a nota de cada dia em que foi dada, de 1 a 10 ({"2026-11-03": 4, …}). Os dias no meio repetem a nota anterior.',
    ].join('\n'),
  },
  gear: {
    label: 'tênis',
    day: 'none',
    text: [
      '- name: nome. kind: shoe. startKm: os km que já tinha ao entrar no app. limitKm: com quantos km trocar (700 quando não vem). defaultFor: os tipos de atividade em que é o padrão (run, walk). retired: 1 quando aposentado. since: desde quando é usado.',
      'A distância de um tênis é startKm mais a soma de distanceM das atividades com aquele gearId.',
    ].join('\n'),
  },
  races: {
    label: 'provas',
    day: 'date',
    text: [
      '- name, date, time: o nome, o dia e a hora da largada.',
      '- distanceM: distância, m. rangeM: numa prova dada como faixa ("6 a 8 km"), [mínimo, máximo] em m.',
      '- goalSec: o tempo almejado, s. officialSec: o tempo oficial (do chip), s, quando difere do relógio.',
      '- activityId: a corrida que foi a prova (id em activities). Sem ele, vale a corrida mais longa do dia.',
      '- eventKey: o evento do calendário do Garmin de onde veio. notes: colocação, categoria, número de peito, como foi.',
    ].join('\n'),
  },
  daySummaries: {
    label: 'resumos do dia salvos',
    day: 'id',
    recent: 1,
    text: [
      'O texto do "Copiar resumo" que o app salva, e o id é o dia. Prefira resumo_do_dia, que diz de quando ele é.',
      '- text: o resumo. builtAt: quando o app o montou.',
    ].join('\n'),
  },
  claudeAnalyses: {
    label: 'análises do dia salvas pelo Claude',
    day: 'id',
    recent: 7,
    text: [
      'As análises do dia que o Claude escreveu numa conversa e salvou com registrar_analise, e o id é o dia. Uma por dia: salvar de novo troca a do dia.',
      '- text: a análise. createdAt: quando foi salva.',
    ].join('\n'),
  },
}

/** The tables in the app's order. */
export const TABLES = Object.keys(GUIDE)
