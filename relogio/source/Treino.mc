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
//               "biset", "sugestao"?, "series" => [ { "aq", "alvo", "reps"?, "peso"?, "tempo"?,
//               "feito", "pulada"?, "em"? (s), "rir"? } ] } ],
//   "atual" => índice do exercício, "fase" => "serie" | "tempo" | "descanso" | "fim",
//   "fimDescanso" (s), "fimTempo" (s), "ultima" => [ex, serie] (a série que acabou), "esforco"?
// }
class Treino {

    var estado;
    // Índice do exercício atual (-1 quando acabou).
    var atual = 0;
    // O campo que UP/DOWN muda na série: "reps", "peso" ou "tempo".
    var foco = "reps";
    var sessao = null;
    var timer = null;
    var avisou = false;

    function initialize(e) {
        estado = e;
        atual = e["atual"];
        focoPadrao();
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

    // "Série 2/3" ou "Aquecimento 1/2".
    function rotuloDaSerie() {
        var e = exercicio();
        var j = serieAberta(atual);
        if (e == null || j < 0) {
            return "";
        }
        var series = e["series"];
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
        return (aq ? "Aquecimento " : "Série ") + posicao + "/" + total;
    }

    function focoPadrao() {
        var e = exercicio();
        if (e == null) {
            foco = "reps";
        } else if (e["tipo"].equals("tempo")) {
            foco = "tempo";
        } else {
            foco = "reps";
        }
    }

    // ------------------------------------------------------------ botões da série

    // BACK na série: troca entre repetições e carga.
    function trocarFoco() {
        var e = exercicio();
        if (e != null && e["tipo"].equals("peso")) {
            foco = foco.equals("reps") ? "peso" : "reps";
        }
    }

    // UP/DOWN na série.
    function ajustar(sinal) {
        var s = serie();
        var e = exercicio();
        if (s == null) {
            return;
        }
        if (foco.equals("peso")) {
            var peso = s.hasKey("peso") && s["peso"] != null ? s["peso"] : 0;
            var novo = peso + sinal * e["passo"];
            s["peso"] = novo < 0 ? 0 : novo;
        } else if (foco.equals("tempo")) {
            var tempo = s.hasKey("tempo") && s["tempo"] != null ? s["tempo"] : 0;
            var t = tempo + sinal * Config.PASSO_TEMPO;
            s["tempo"] = t < 0 ? 0 : t;
        } else {
            var reps = s.hasKey("reps") && s["reps"] != null ? s["reps"] : 0;
            var r = reps + sinal;
            s["reps"] = r < 0 ? 0 : r;
        }
        salvarEstado();
    }

    // START na série: conclui (ou começa a contar o tempo, na prancha).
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

    // START durante a prancha: para antes, com o tempo feito.
    function pararTempo() {
        var s = serie();
        if (s != null) {
            s["tempo"] = Time.now().value() - estado["inicioTempo"];
        }
        concluir();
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
        focoPadrao();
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
        focoPadrao();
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

    // O RIR da série que acabou (só nas de trabalho): UP/DOWN durante o descanso.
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

    function ajustarRir(sinal) {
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
        salvarEstado();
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
        var esforco = estado.hasKey("esforco") && estado["esforco"] != null ? estado["esforco"] : 6;
        var novo = esforco + sinal;
        if (novo < 1) {
            novo = 1;
        } else if (novo > 10) {
            novo = 10;
        }
        estado["esforco"] = novo;
        salvarEstado();
    }

    // ------------------------------------------------------------ o relógio

    function tick() {
        var fase = estado["fase"];
        var agora = Time.now().value();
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

// Formatos curtos para a tela.
module Texto {

    function peso(valor) {
        if (valor == null) {
            return "-";
        }
        if (valor instanceof Float || valor instanceof Double) {
            if (valor == valor.toNumber()) {
                return valor.toNumber().format("%d");
            }
            return valor.format("%.1f");
        }
        return valor.format("%d");
    }

    function numero(valor) {
        return valor == null ? "-" : valor.format("%d");
    }

    // 95 → "1:35".
    function relogio(segundos) {
        if (segundos < 0) {
            segundos = 0;
        }
        return (segundos / 60).format("%d") + ":" + (segundos % 60).format("%02d");
    }

    // O que a série pede, como "10 × 30 kg" ou "60 s".
    function serie(exercicio, s) {
        if (s == null) {
            return "";
        }
        var tipo = exercicio["tipo"];
        if (tipo.equals("tempo")) {
            return numero(s.hasKey("tempo") ? s["tempo"] : null) + " s";
        }
        var reps = numero(s.hasKey("reps") ? s["reps"] : null);
        if (tipo.equals("reps")) {
            return reps + " reps";
        }
        return reps + " × " + peso(s.hasKey("peso") ? s["peso"] : null) + " kg";
    }
}
