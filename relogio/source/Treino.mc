import Toybox.ActivityRecording;
import Toybox.Application;
import Toybox.Attention;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// O treino em andamento: as séries, o descanso, a gravação da atividade e os avisos.
// O estado fica no Storage a cada mudança, para o app voltar de onde parou se fechar no meio.
//
// estado = {
//   "id", "fichaId", "nome", "inicio" (s),
//   "ex" => [ { "k", "id", "nome", "tipo" ("peso"|"reps"|"tempo"), "passo", "descanso", "descansoAq",
//               "biset", "sugestao"?, "sugestaoReps"?, "series" => [ { "aq", "alvo", "reps"?, "peso"?, "tempo"?,
//               "ant"? (o 1RM estimado da mesma série na última vez), "feito", "pulada"?, "em"? (s), "rir"? } ] } ],
//   "atual" => índice do exercício, "fase" => "serie" | "tempo" | "descanso" | "fim",
//   "fimDescanso" (s), "fimTempo" (s), "ultima" => [ex, serie] (a série que acabou), "esforco"?
// }
class Treino {

    var estado;
    // Índice do exercício atual (-1 quando acabou).
    var atual = 0;
    // O registro da série que acabou: os campos a conferir ("peso", "reps", "tempo", "rir") e em qual está.
    // null fora do registro.
    var campos = null;
    var campoAtual = 0;
    // A tela que UP/DOWN mostram: 0 é a do treino, as outras são o resumo de cada exercício.
    var pagina = 0;
    // Quando o indicador de páginas apareceu (System.getTimer()); null: escondido.
    var paginasDesde = null;
    // Para que lado a página acabou de virar (1: a próxima; -1: a anterior), para a tela trocar a cena
    // deslizando para o lado certo. A tela zera depois de ver.
    var virou = 0;
    // Quando mexeram no registro pela última vez (System.getTimer()): parado, ele fecha sozinho (tick).
    var mexeuEm = 0;
    // Um valor mudou com o dedo e ainda não foi para o Storage: vai quando o dedo parar (tick).
    var porSalvar = false;
    var pausado = false;
    var sessao = null;
    var timer = null;
    var avisou = false;

    function initialize(e) {
        estado = e;
        atual = e["atual"];
    }

    // ------------------------------------------------------------ começar, retomar, terminar

    // Um treino novo, a partir do que a função mandou.
    static function novo(treino) {
        var agora = Time.now().value();
        Math.srand(agora);
        var ficha = treino["ficha"];
        var ex = treino["exercicios"];
        for (var i = 0; i < ex.size(); i++) {
            var series = ex[i]["series"];
            for (var j = 0; j < series.size(); j++) {
                series[j]["feito"] = false;
            }
        }
        var e = {
            "id" => "relogio-" + agora + "-" + (Math.rand() % 65536).format("%04x"),
            "fichaId" => ficha != null ? ficha["id"] : null,
            "nome" => ficha != null ? ficha["nome"] : "Treino do relógio",
            "inicio" => agora,
            "ex" => ex,
            "atual" => 0,
            "fase" => "serie"
        };
        var t = new Treino(e);
        t.irPara(t.proximoDepoisDe(-1));
        return t;
    }

    // O treino guardado, se for de menos de 6 horas atrás.
    static function guardado() {
        var e = Application.Storage.getValue(Config.GUARDA_TREINO);
        if (e == null || !(e instanceof Dictionary) || !e.hasKey("inicio")) {
            return null;
        }
        if (Time.now().value() - e["inicio"] > 6 * 3600) {
            Application.Storage.deleteValue(Config.GUARDA_TREINO);
            return null;
        }
        return new Treino(e);
    }

    function comecar() {
        paginasDesde = System.getTimer();
        if (sessao == null && (Toybox has :ActivityRecording)) {
            sessao = ActivityRecording.createSession({
                :name => "Musculação",
                :sport => ActivityRecording.SPORT_TRAINING,
                :subSport => ActivityRecording.SUB_SPORT_STRENGTH_TRAINING
            });
            sessao.start();
        }
        if (timer == null) {
            timer = new Timer.Timer();
            timer.start(method(:tick), 1000, true);
        }
    }

    // Para a gravação (salva no Garmin, ou descarta) e o relógio do descanso.
    function parar(salvarAtividade) {
        if (timer != null) {
            timer.stop();
            timer = null;
        }
        if (sessao != null) {
            if (sessao.isRecording()) {
                sessao.stop();
            }
            if (salvarAtividade) {
                sessao.save();
            } else {
                sessao.discard();
            }
            sessao = null;
        }
    }

    // O treino como a função recebe; guardado como pendente até ela confirmar.
    function fechar() {
        estado["fim"] = Time.now().value();
        var corpo = {
            "id" => estado["id"],
            "fichaId" => estado["fichaId"],
            "nome" => estado["nome"],
            "inicio" => estado["inicio"],
            "fim" => estado["fim"],
            "exercicios" => estado["ex"]
        };
        if (estado.hasKey("esforco") && estado["esforco"] != null) {
            corpo["esforco"] = estado["esforco"];
        }
        Application.Storage.setValue(Config.GUARDA_PENDENTE, corpo);
        Application.Storage.deleteValue(Config.GUARDA_TREINO);
        return corpo;
    }

    function descartar() {
        parar(false);
        Application.Storage.deleteValue(Config.GUARDA_TREINO);
    }

    function salvarEstado() {
        porSalvar = false;
        Application.Storage.setValue(Config.GUARDA_TREINO, estado);
    }

    // ------------------------------------------------------------ onde estamos

    function exercicios() {
        return estado["ex"];
    }

    function exercicio() {
        var i = atual;
        return i >= 0 && i < estado["ex"].size() ? estado["ex"][i] : null;
    }

    // A primeira série ainda por fazer de um exercício, ou -1.
    function serieAberta(i) {
        var series = estado["ex"][i]["series"];
        for (var j = 0; j < series.size(); j++) {
            if (!series[j]["feito"] && !(series[j].hasKey("pulada") && series[j]["pulada"])) {
                return j;
            }
        }
        return -1;
    }

    function temAberta(i) {
        return i >= 0 && i < estado["ex"].size() && serieAberta(i) >= 0;
    }

    // O próximo exercício com série por fazer depois de i, dando a volta; -1 quando não há.
    function proximoDepoisDe(i) {
        var n = estado["ex"].size();
        for (var d = 1; d <= n; d++) {
            var k = (i + d) % n;
            if (k < 0) {
                k += n;
            }
            if (temAberta(k)) {
                return k;
            }
        }
        return -1;
    }

    function serie() {
        var e = exercicio();
        if (e == null) {
            return null;
        }
        var j = serieAberta(atual);
        return j >= 0 ? e["series"][j] : null;
    }

    // "SÉRIE 2/3", "AQUECIMENTO 1/2" ou, quando é um só, "AQUECIMENTO", da série a fazer.
    function rotuloDaSerie() {
        return atual >= 0 ? rotulo(atual, serieAberta(atual)) : "";
    }

    // O mesmo, de qualquer série.
    function rotulo(i, j) {
        if (i < 0 || j < 0) {
            return "";
        }
        var series = estado["ex"][i]["series"];
        var aq = series[j]["aq"];
        var total = 0;
        var posicao = 0;
        for (var k = 0; k < series.size(); k++) {
            if (series[k]["aq"] == aq) {
                total++;
                if (k <= j) {
                    posicao++;
                }
            }
        }
        if (aq && total == 1) {
            return "AQUECIMENTO";
        }
        return (aq ? "AQUECIMENTO " : "SÉRIE ") + posicao + "/" + total;
    }

    // Quanto de cada exercício já passou, para o anel do treino: [séries feitas ou puladas, séries].
    function progressos() {
        var ex = estado["ex"];
        var todos = [];
        for (var i = 0; i < ex.size(); i++) {
            var series = ex[i]["series"];
            var passadas = 0;
            for (var j = 0; j < series.size(); j++) {
                if (series[j]["feito"] || series[j]["pulada"] == true) {
                    passadas++;
                }
            }
            todos.add([passadas, series.size()]);
        }
        return todos;
    }

    // As séries de trabalho feitas e o volume em kg (carga × repetições), como o NoneFit conta: sem aquecimento.
    function totais() {
        var ex = estado["ex"];
        var feitas = 0;
        var volume = 0;
        for (var i = 0; i < ex.size(); i++) {
            var series = ex[i]["series"];
            for (var j = 0; j < series.size(); j++) {
                var s = series[j];
                if (s["feito"] && !s["aq"]) {
                    feitas++;
                    if (s["peso"] != null && s["reps"] != null) {
                        volume += s["peso"] * s["reps"];
                    }
                }
            }
        }
        return [feitas, volume];
    }

    // ------------------------------------------------------------ o registro da série que acabou

    // A série que acabou e o exercício dela.
    function ultimaSerie() {
        if (!estado.hasKey("ultima") || estado["ultima"] == null) {
            return null;
        }
        var u = estado["ultima"];
        return estado["ex"][u[0]]["series"][u[1]];
    }

    function ultimoExercicio() {
        if (!estado.hasKey("ultima") || estado["ultima"] == null) {
            return null;
        }
        return estado["ex"][estado["ultima"][0]];
    }

    function rotuloDaUltima() {
        if (ultimaSerie() == null) {
            return "";
        }
        return rotulo(estado["ultima"][0], estado["ultima"][1]);
    }

    // Abre o registro: carga, repetições e RIR da série que acabou, com o descanso já contando.
    function abrirRegistro() {
        var s = ultimaSerie();
        var e = ultimoExercicio();
        if (s == null) {
            return;
        }
        var tipo = e["tipo"];
        if (tipo.equals("tempo")) {
            campos = ["tempo"];
        } else if (tipo.equals("reps")) {
            campos = ["reps"];
        } else {
            campos = ["peso", "reps"];
        }
        if (!s["aq"]) {
            campos.add("rir");
        }
        campoAtual = 0;
        pagina = 0;
        mexeuEm = System.getTimer();
    }

    function registrando() {
        return campos != null;
    }

    function campoDoRegistro() {
        return campos != null ? campos[campoAtual] : "";
    }

    // UP/DOWN no registro.
    function ajustarRegistro(sinal) {
        mudarRegistro(sinal);
        salvarEstado();
    }

    // Um passo no valor em destaque, sem guardar ainda.
    function mudarRegistro(sinal) {
        var s = ultimaSerie();
        if (s == null || campos == null) {
            return;
        }
        mexeuEm = System.getTimer();
        var campo = campos[campoAtual];
        if (campo.equals("rir")) {
            mudarRir(sinal);
            return;
        }
        var valor = s.hasKey(campo) && s[campo] != null ? s[campo] : 0;
        var novo;
        if (campo.equals("peso")) {
            novo = cargaVizinha(valor, sinal);
        } else {
            novo = valor + sinal * (campo.equals("tempo") ? Config.PASSO_TEMPO : 1);
        }
        s[campo] = novo < 0 ? 0 : novo;
    }

    // A carga muda de 1 em 1 kg em todo exercício (o passo do cadastro vale só para a sugestão de subir).
    // Uma carga quebrada vai para o inteiro vizinho: de 22,5, para 23 ou 22.
    function cargaVizinha(valor, sinal) {
        var inteiro = valor.toNumber();
        if (sinal > 0) {
            return inteiro + 1;
        }
        return valor - inteiro > 0.001 ? inteiro : inteiro - 1;
    }

    // Tocar num cartão do registro: é ele que UP/DOWN e o dedo passam a mudar.
    function focarCampo(i) {
        if (campos != null && i >= 0 && i < campos.size()) {
            campoAtual = i;
            mexeuEm = System.getTimer();
        }
    }

    // O dedo arrastando: vários passos de uma vez no valor que está na tela (no registro, o do cartão em
    // destaque; no fim, o esforço). O Storage fica para quando o dedo parar.
    function arrastar(passos) {
        var sinal = passos > 0 ? 1 : -1;
        var n = passos.abs();
        for (var i = 0; i < n; i++) {
            if (campos != null) {
                mudarRegistro(sinal);
            } else {
                mudarEsforco(sinal);
            }
        }
        mexeuEm = System.getTimer();
        porSalvar = true;
    }

    // START no registro: o próximo campo; no último, fecha.
    function avancarRegistro() {
        if (campos == null) {
            return;
        }
        mexeuEm = System.getTimer();
        campoAtual++;
        if (campoAtual >= campos.size()) {
            fecharRegistro();
        }
    }

    function fecharRegistro() {
        campos = null;
        if (porSalvar) {
            salvarEstado();
        }
    }

    // ------------------------------------------------------------ as telas de resumo (UP/DOWN)

    // Uma tela para o treino e uma para cada exercício, começando pelo atual.
    function paginas() {
        return estado["ex"].size() + 1;
    }

    function mudarPagina(sinal) {
        pagina = paginaVizinha(sinal);
        virou = sinal;
        paginasDesde = System.getTimer();
    }

    // A página seguinte (sinal 1) ou a anterior (-1), dando a volta.
    function paginaVizinha(sinal) {
        var n = paginas();
        return (pagina + sinal + n) % n;
    }

    // O exercício que uma página de resumo mostra (a 1 é a do exercício atual).
    function exercicioDe(qual) {
        var n = estado["ex"].size();
        var base = atual >= 0 ? atual : 0;
        return (base + qual - 1) % n;
    }

    // ------------------------------------------------------------ parar e retomar

    // Parar treino: a gravação da atividade espera a escolha (retomar, salvar ou descartar).
    function pausar() {
        if (sessao != null && sessao.isRecording()) {
            sessao.stop();
        }
        pausado = true;
    }

    function retomar() {
        if (pausado && sessao != null && !sessao.isRecording()) {
            sessao.start();
        }
        pausado = false;
    }

    // ------------------------------------------------------------ botões da série

    // BACK na série: conclui (ou começa a contar o tempo, na prancha).
    function concluirOuIniciar() {
        var e = exercicio();
        var s = serie();
        if (s == null) {
            return;
        }
        if (e["tipo"].equals("tempo")) {
            var tempo = s.hasKey("tempo") && s["tempo"] != null ? s["tempo"] : 60;
            estado["fase"] = "tempo";
            estado["inicioTempo"] = Time.now().value();
            estado["fimTempo"] = Time.now().value() + tempo;
            avisou = false;
            volta();
            salvarEstado();
            return;
        }
        concluir();
    }

    // BACK durante a prancha: para antes, com o tempo feito.
    function pararTempo() {
        var s = serie();
        if (s != null) {
            s["tempo"] = Time.now().value() - estado["inicioTempo"];
        }
        concluir();
    }

    // Há uma série por tempo na vez: a fazer, a seguir no descanso ou contando.
    function serieDeTempo() {
        var e = exercicio();
        return e != null && e["tipo"].equals("tempo") && serie() != null;
    }

    // Um passo a mais ou a menos no tempo da série por tempo. Antes de começar (e no descanso que vem
    // antes dela), muda o que ela pede; com ela contando, estica ou encurta a contagem, e sem tempo
    // sobrando conclui com o que foi feito. Vale só para esta série: a ficha não muda.
    function ajustarTempo(sinal) {
        if (!serieDeTempo()) {
            return;
        }
        var passo = sinal * Config.PASSO_TEMPO;
        if (estado["fase"].equals("tempo")) {
            estado["fimTempo"] = estado["fimTempo"] + passo;
            if (estado["fimTempo"] <= Time.now().value()) {
                pararTempo();
                return;
            }
        } else {
            var s = serie();
            var tempo = (s.hasKey("tempo") && s["tempo"] != null ? s["tempo"] : 60) + passo;
            if (tempo < Config.PASSO_TEMPO) {
                tempo = Config.PASSO_TEMPO;
            } else if (tempo > Config.TEMPO_MAXIMO) {
                tempo = Config.TEMPO_MAXIMO;
            }
            s["tempo"] = tempo;
        }
        salvarEstado();
    }

    // A série atual feita agora; segue para o descanso ou para o par do bi-set.
    function concluir() {
        var e = exercicio();
        var j = serieAberta(atual);
        if (e == null || j < 0) {
            return;
        }
        var s = e["series"][j];
        s["feito"] = true;
        s["em"] = Time.now().value();
        estado["ultima"] = [atual, j];
        volta();
        abrirRegistro();
        seguir(atual, s["aq"]);
    }

    // Pula a série atual (fica como não feita) e segue sem descanso.
    function pularSerie() {
        var e = exercicio();
        var j = serieAberta(atual);
        if (e == null || j < 0) {
            return;
        }
        e["series"][j]["pulada"] = true;
        var proximo = temAberta(atual) ? atual : proximoDepoisDe(atual);
        irPara(proximo);
    }

    // Vai para outro exercício (escolhido no menu).
    function irPara(i) {
        atual = i;
        estado["atual"] = i;
        estado["fase"] = i < 0 ? "fim" : "serie";
        pagina = 0;
        salvarEstado();
        WatchUi.requestUpdate();
    }

    // Depois de concluir uma série do exercício i: o par do bi-set sem descanso, ou descanso e a próxima.
    function seguir(i, aquecimento) {
        var ex = estado["ex"];
        var proximo;
        var descansa = true;
        if (ex[i]["biset"] && temAberta(i + 1)) {
            proximo = i + 1;
            descansa = false;
        } else if (i > 0 && ex[i - 1]["biset"] && temAberta(i - 1)) {
            proximo = i - 1;
        } else if (temAberta(i)) {
            proximo = i;
        } else {
            proximo = proximoDepoisDe(i);
        }
        if (proximo < 0) {
            atual = -1;
            estado["atual"] = -1;
            estado["fase"] = "fim";
            salvarEstado();
            WatchUi.requestUpdate();
            return;
        }
        atual = proximo;
        estado["atual"] = proximo;
        if (!descansa) {
            estado["fase"] = "serie";
        } else {
            var segundos = aquecimento ? ex[i]["descansoAq"] : ex[i]["descanso"];
            estado["fase"] = "descanso";
            estado["fimDescanso"] = Time.now().value() + segundos;
            estado["totalDescanso"] = segundos;
            avisou = false;
        }
        salvarEstado();
        WatchUi.requestUpdate();
    }

    // ------------------------------------------------------------ botões do descanso

    function faltaDescanso() {
        var falta = estado["fimDescanso"] - Time.now().value();
        return falta < 0 ? 0 : falta;
    }

    function maisDescanso() {
        estado["fimDescanso"] = estado["fimDescanso"] + Config.MAIS_DESCANSO;
        estado["totalDescanso"] = estado["totalDescanso"] + Config.MAIS_DESCANSO;
        avisou = false;
        salvarEstado();
    }

    // Quanto do descanso já passou, de 0 a 1.
    function fracaoDescanso() {
        var total = estado.hasKey("totalDescanso") ? estado["totalDescanso"] : 0;
        if (total <= 0) {
            return 1.0;
        }
        return 1.0 - faltaDescanso().toFloat() / total;
    }

    // A próxima série a fazer (para mostrar no descanso).
    function proximaSerie() {
        return serie();
    }

    function pularDescanso() {
        fimDoDescanso(false);
    }

    // O RIR da série que acabou (só nas de trabalho), no registro.
    function podeRir() {
        if (!estado.hasKey("ultima") || estado["ultima"] == null) {
            return false;
        }
        var u = estado["ultima"];
        return !estado["ex"][u[0]]["series"][u[1]]["aq"];
    }

    function rir() {
        if (!podeRir()) {
            return null;
        }
        var u = estado["ultima"];
        var s = estado["ex"][u[0]]["series"][u[1]];
        return s.hasKey("rir") ? s["rir"] : null;
    }

    function mudarRir(sinal) {
        if (!podeRir()) {
            return;
        }
        var u = estado["ultima"];
        var s = estado["ex"][u[0]]["series"][u[1]];
        var atualRir = s.hasKey("rir") ? s["rir"] : null;
        var novo;
        if (atualRir == null) {
            novo = sinal > 0 ? 0 : null;
        } else {
            novo = atualRir + sinal;
            if (novo < 0) {
                novo = null;
            } else if (novo > 5) {
                novo = 5;
            }
        }
        if (novo == null) {
            s.remove("rir");
        } else {
            s["rir"] = novo;
        }
    }

    function fimDoDescanso(avisar) {
        estado["fase"] = "serie";
        volta();
        salvarEstado();
        if (avisar) {
            alertar(true);
        }
        WatchUi.requestUpdate();
    }

    // ------------------------------------------------------------ fim

    function ajustarEsforco(sinal) {
        mudarEsforco(sinal);
        salvarEstado();
    }

    // Um ponto a mais ou a menos no esforço, sem guardar ainda.
    function mudarEsforco(sinal) {
        var esforco = estado.hasKey("esforco") && estado["esforco"] != null ? estado["esforco"] : 6;
        var novo = esforco + sinal;
        if (novo < 1) {
            novo = 1;
        } else if (novo > 10) {
            novo = 10;
        }
        estado["esforco"] = novo;
    }

    // ------------------------------------------------------------ o relógio

    function tick() {
        var fase = estado["fase"];
        var agora = Time.now().value();
        var parado = System.getTimer() - mexeuEm;
        if (porSalvar && (parado < 0 || parado >= 1000)) {
            salvarEstado();
        }
        // O registro que ficou aberto sem ninguém mexer sai da frente quando já há série para fazer:
        // assim o BACK conclui a série, em vez de só fechar o registro.
        if (campos != null && (fase.equals("serie") || fase.equals("tempo")) && (parado < 0 || parado >= Config.FECHA_REGISTRO * 1000)) {
            fecharRegistro();
        }
        if (fase.equals("descanso")) {
            var falta = estado["fimDescanso"] - agora;
            if (falta <= 0) {
                fimDoDescanso(true);
                return;
            }
            if (!avisou && falta <= Config.AVISO_ANTES) {
                avisou = true;
                alertar(false);
            }
        } else if (fase.equals("tempo")) {
            if (agora >= estado["fimTempo"]) {
                var s = serie();
                if (s != null) {
                    s["tempo"] = estado["fimTempo"] - estado["inicioTempo"];
                }
                alertar(true);
                concluir();
                return;
            }
        }
        WatchUi.requestUpdate();
    }

    // Uma volta na atividade: separa séries e descansos no Garmin Connect.
    function volta() {
        if (sessao != null && sessao.isRecording()) {
            sessao.addLap();
        }
    }

    // Vibra (e apita, se os tons do relógio estiverem ligados). forte: o fim; fraco: o aviso antes.
    function alertar(forte) {
        if (Attention has :vibrate) {
            if (forte) {
                Attention.vibrate([
                    new Attention.VibeProfile(100, 500),
                    new Attention.VibeProfile(0, 200),
                    new Attention.VibeProfile(100, 500),
                    new Attention.VibeProfile(0, 200),
                    new Attention.VibeProfile(100, 700)
                ]);
            } else {
                Attention.vibrate([new Attention.VibeProfile(60, 300)]);
            }
        }
        if (forte && (Attention has :playTone)) {
            Attention.playTone(Attention.TONE_ALARM);
        }
        if (forte && (Attention has :backlight)) {
            try {
                Attention.backlight(true);
            } catch (ex) {
                // Sem luz não impede o aviso.
            }
        }
    }
}

// O 1RM estimado de uma série, como o NoneFit calcula (src/features/training/stats.ts, epley e setE1rm).
module Rm {

    // De uma carga e das repetições; null sem uma das duas.
    function de(peso, reps) {
        if (peso == null || reps == null || peso <= 0 || reps <= 0) {
            return null;
        }
        return reps <= 1 ? peso.toFloat() : peso * (1 + reps / 30.0);
    }

    // De uma série de carga que não é aquecimento (as de aquecimento não contam, como no NoneFit).
    function daSerie(e, s) {
        if (!e["tipo"].equals("peso") || s["aq"] == true) {
            return null;
        }
        return de(s["peso"], s["reps"]);
    }

    // Contra a mesma série da última vez ("ant", que a função manda): 1 acima, -1 abaixo, 0 igual ou
    // sem com o que comparar. Em décimos de quilo, que é como aparece.
    function tendencia(s, valor) {
        var antes = s["ant"];
        if (antes == null || valor == null) {
            return 0;
        }
        var d = Math.round(valor * 10).toNumber() - Math.round(antes * 10).toNumber();
        return d > 0 ? 1 : (d < 0 ? -1 : 0);
    }
}

// Formatos curtos para a tela.
module Texto {

    // 41.33 → "41,3" (o 1RM estimado, em décimos de quilo, como no NoneFit).
    function decimo(valor) {
        var decimos = Math.round(valor * 10).toNumber();
        return (decimos / 10).format("%d") + "," + (decimos % 10).format("%d");
    }

    // 30 → "30", 32.5 → "32,5", 31.25 → "31,25".
    function peso(valor) {
        if (valor == null) {
            return "-";
        }
        var centesimos = Math.round(valor * 100).toNumber();
        var inteiro = (centesimos / 100).format("%d");
        var resto = centesimos % 100;
        if (resto == 0) {
            return inteiro;
        }
        return inteiro + "," + (resto % 10 == 0 ? (resto / 10).format("%d") : resto.format("%02d"));
    }

    function numero(valor) {
        return valor == null ? "-" : valor.format("%d");
    }

    // 5240 → "5.240".
    function milhar(valor) {
        var n = Math.round(valor).toNumber();
        return n < 1000 ? n.format("%d") : (n / 1000).format("%d") + "." + (n % 1000).format("%03d");
    }

    // 95 → "1:35".
    function relogio(segundos) {
        if (segundos < 0) {
            segundos = 0;
        }
        return (segundos / 60).format("%d") + ":" + (segundos % 60).format("%02d");
    }

    // A duração do treino: "52" (minutos) ou "1h05".
    function duracao(segundos) {
        var minutos = segundos / 60;
        return minutos < 60 ? minutos.format("%d") : (minutos / 60).format("%d") + "h" + (minutos % 60).format("%02d");
    }

    // As palavras do NoneFit para o esforço (src/features/training/SessionFeedback.tsx).
    function esforco(nota) {
        if (nota < 3) {
            return "muito leve";
        }
        if (nota < 5) {
            return "leve";
        }
        if (nota < 7) {
            return "moderado";
        }
        if (nota < 8) {
            return "pesado";
        }
        if (nota < 9) {
            return "bem pesado";
        }
        return nota < 10 ? "quase no limite" : "no limite";
    }
}
