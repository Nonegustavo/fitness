import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// O treino em andamento, numa tela só que muda com a fase: a série, a prancha contando, o registro
// da série que acabou, o descanso e o fim. Os botões seguem o costume da musculação do Garmin.
//
// Botões:
//   série:    BACK (LAP) conclui (na prancha, começa a contar) · START abre o menu · UP/DOWN trocam de tela
//   prancha:  BACK para antes
//   registro: (logo depois do BACK, com o descanso já contando) UP/DOWN ajustam o valor em destaque ·
//             START vai para o próximo (carga, repetições, RIR) e fecha no último · BACK fecha
//   descanso: BACK começa a próxima série · START abre o menu · UP/DOWN trocam de tela
//   resumo:   (UP/DOWN) uma tela por exercício, com todas as séries e cargas
//   fim:      UP/DOWN o esforço do treino · START salva · BACK volta ao treino, se sobrou série
//   menu:     parar treino (retomar, salvar, descartar), editar a última série, +15 s de descanso,
//             pular série, trocar exercício
class TreinoView extends WatchUi.View {

    function initialize() {
        View.initialize();
    }

    function treino() {
        return app().treino;
    }

    function onUpdate(dc) {
        var t = treino();
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        if (t == null) {
            return;
        }
        var fase = t.estado["fase"];
        if (t.registrando()) {
            desenharRegistro(dc, t);
        } else if (fase.equals("fim") || t.exercicio() == null) {
            desenharFim(dc, t);
        } else if (t.pagina > 0) {
            desenharResumo(dc, t);
        } else if (fase.equals("descanso")) {
            desenharDescanso(dc, t);
        } else if (fase.equals("tempo")) {
            desenharTempo(dc, t);
        } else {
            desenharSerie(dc, t);
        }
    }

    // A barra de cima: tempo de treino e FC.
    function topo(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var decorrido = Time.now().value() - t.estado["inicio"];
        var texto = Texto.relogio(decorrido);
        var info = Activity.getActivityInfo();
        if (info != null && info.currentHeartRate != null) {
            texto = texto + "   FC " + info.currentHeartRate;
        }
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(w / 2, h * 0.08, Graphics.FONT_XTINY, texto, Graphics.TEXT_JUSTIFY_CENTER);
    }

    function nome(dc, texto, y, fonte) {
        var w = dc.getWidth();
        // Nome comprido ("Supino inclinado com halteres"): em duas linhas de letra menor, em vez de cortado.
        var cabe = texto;
        if (dc.getTextWidthInPixels(texto, fonte) > w * 0.78) {
            fonte = Graphics.FONT_XTINY;
            cabe = Graphics.fitTextToArea(texto, fonte, (w * 0.74).toNumber(), dc.getFontHeight(fonte) * 2 + 4, true);
        }
        dc.drawText(w / 2, y, fonte, cabe, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // ------------------------------------------------------------ a série a fazer

    function desenharSerie(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var e = t.exercicio();
        var s = t.serie();
        topo(dc, t);

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        nome(dc, e["nome"], h * 0.25, Graphics.FONT_SMALL);

        dc.setColor(s != null && s["aq"] ? Cores.ALERTA : Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.38, Graphics.FONT_TINY, t.rotuloDaSerie(), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        if (s != null) {
            var tipo = e["tipo"];
            var yNum = h * 0.56;
            var yRot = h * 0.68;
            if (tipo.equals("peso")) {
                campo(dc, w * 0.3, yNum, yRot, Graphics.FONT_NUMBER_MEDIUM, Texto.peso(s.hasKey("peso") ? s["peso"] : null), "kg", false);
                dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
                dc.drawText(cx, yNum, Graphics.FONT_MEDIUM, "×", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
                campo(dc, w * 0.7, yNum, yRot, Graphics.FONT_NUMBER_MEDIUM, Texto.numero(s.hasKey("reps") ? s["reps"] : null), "reps", false);
            } else if (tipo.equals("tempo")) {
                campo(dc, cx, yNum, yRot, Graphics.FONT_NUMBER_MEDIUM, Texto.numero(s.hasKey("tempo") ? s["tempo"] : null), "segundos", false);
            } else {
                campo(dc, cx, yNum, yRot, Graphics.FONT_NUMBER_MEDIUM, Texto.numero(s.hasKey("reps") ? s["reps"] : null), "reps", false);
            }

            // A carga sugerida, quando a última vez diz que é hora de subir.
            var dica = null;
            if (!s["aq"] && e.hasKey("sugestao") && e["sugestao"] != null) {
                var peso = s.hasKey("peso") ? s["peso"] : null;
                if (peso == null || peso < e["sugestao"]) {
                    dica = "Hora de subir: " + Texto.peso(e["sugestao"]) + " kg";
                }
            }
            if (dica != null) {
                dc.setColor(Cores.ALERTA, Graphics.COLOR_TRANSPARENT);
                dc.drawText(cx, h * 0.77, Graphics.FONT_XTINY, dica, Graphics.TEXT_JUSTIFY_CENTER);
            } else {
                var alvo = textoAlvo(e, s);
                if (alvo != null) {
                    dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
                    dc.drawText(cx, h * 0.77, Graphics.FONT_XTINY, alvo, Graphics.TEXT_JUSTIFY_CENTER);
                }
            }
        }

        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        var ajuda = e["tipo"].equals("tempo") ? "BACK começa a contar" : "BACK conclui";
        dc.drawText(cx, h * 0.86, Graphics.FONT_XTINY, ajuda, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // "Ficha: 10-12 reps", quando a ficha pede uma faixa ou um número diferente do preenchido.
    function textoAlvo(e, s) {
        var alvo = s["alvo"];
        if (alvo == null || !alvo.hasKey("reps")) {
            return null;
        }
        var texto = "Ficha: " + alvo["reps"];
        if (alvo.hasKey("repsMax") && alvo["repsMax"] != null) {
            texto = texto + "-" + alvo["repsMax"];
        }
        texto = texto + " reps";
        if (alvo.hasKey("weightKg") && alvo["weightKg"] != null && e["tipo"].equals("peso")) {
            texto = texto + " · " + Texto.peso(alvo["weightKg"]) + " kg";
        }
        return texto;
    }

    // Um número grande com o rótulo embaixo; o campo que UP/DOWN muda fica na cor do NoneFit.
    function campo(dc, x, y, yRotulo, fonte, valor, rotulo, emFoco) {
        dc.setColor(emFoco ? Cores.ACENTO : Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, fonte, valor, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(emFoco ? Cores.ACENTO : Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, yRotulo, Graphics.FONT_XTINY, rotulo, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    function desenharTempo(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var e = t.exercicio();
        topo(dc, t);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        nome(dc, e["nome"], h * 0.25, Graphics.FONT_SMALL);
        var falta = t.estado["fimTempo"] - Time.now().value();
        dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.52, Graphics.FONT_NUMBER_HOT, Texto.relogio(falta), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.82, Graphics.FONT_XTINY, "BACK para antes", Graphics.TEXT_JUSTIFY_CENTER);
    }

    // ------------------------------------------------------------ o registro da série que acabou

    function desenharRegistro(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var e = t.ultimoExercicio();
        var s = t.ultimaSerie();

        // O descanso já está contando: fica em cima, no lugar do tempo de treino.
        if (t.estado["fase"].equals("descanso")) {
            var falta = t.faltaDescanso();
            dc.setColor(falta <= Config.AVISO_ANTES ? Cores.ALERTA : Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.07, Graphics.FONT_TINY, "Descanso " + Texto.relogio(falta), Graphics.TEXT_JUSTIFY_CENTER);
        } else {
            topo(dc, t);
        }

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        nome(dc, e["nome"], h * 0.25, Graphics.FONT_XTINY);
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.4, Graphics.FONT_XTINY, t.rotuloDaUltima() + " feita", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        var foco = t.campoDoRegistro();
        var campos = t.campos;
        var n = campos.size();
        var yNum = h * 0.56;
        var yRot = h * 0.68;
        // Um, dois ou três campos lado a lado; a carga, que é o mais largo, ganha mais espaço.
        var xs = n == 1 ? [0.5] : (n == 2 ? [0.32, 0.7] : [0.24, 0.57, 0.83]);
        for (var i = 0; i < n; i++) {
            var c = campos[i];
            var valor;
            var rotulo;
            if (c.equals("peso")) {
                valor = Texto.peso(s.hasKey("peso") ? s["peso"] : null);
                rotulo = "kg";
            } else if (c.equals("reps")) {
                valor = Texto.numero(s.hasKey("reps") ? s["reps"] : null);
                rotulo = "reps";
            } else if (c.equals("tempo")) {
                valor = Texto.numero(s.hasKey("tempo") ? s["tempo"] : null);
                rotulo = "segundos";
            } else {
                valor = Texto.numero(s.hasKey("rir") ? s["rir"] : null);
                rotulo = "RIR";
            }
            campo(dc, w * xs[i], yNum, yRot, Graphics.FONT_NUMBER_MILD, valor, rotulo, c.equals(foco));
        }

        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        var ultimo = t.campoAtual == n - 1;
        dc.drawText(cx, h * 0.77, Graphics.FONT_XTINY, ultimo ? "START confirma" : "START: próximo valor", Graphics.TEXT_JUSTIFY_CENTER);
        dc.drawText(cx, h * 0.85, Graphics.FONT_XTINY, "UP/DOWN ajusta", Graphics.TEXT_JUSTIFY_CENTER);
    }

    // ------------------------------------------------------------ o descanso

    function desenharDescanso(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var falta = t.faltaDescanso();

        // O anel do descanso, que fecha até o fim.
        var fracao = t.fracaoDescanso();
        dc.setPenWidth(8);
        dc.setColor(0x2A2F33, Graphics.COLOR_TRANSPARENT);
        dc.drawCircle(cx, h / 2, w / 2 - 6);
        if (fracao > 0.01) {
            dc.setColor(falta <= Config.AVISO_ANTES ? Cores.ALERTA : Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
            dc.drawArc(cx, h / 2, w / 2 - 6, Graphics.ARC_CLOCKWISE, 90, 90 - 360 * fracao);
        }
        dc.setPenWidth(1);

        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.15, Graphics.FONT_XTINY, "DESCANSO", Graphics.TEXT_JUSTIFY_CENTER);

        dc.setColor(falta <= Config.AVISO_ANTES ? Cores.ALERTA : Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.36, Graphics.FONT_NUMBER_HOT, Texto.relogio(falta), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        var e = t.exercicio();
        var s = t.proximaSerie();
        if (e != null && s != null) {
            dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.53, Graphics.FONT_XTINY, "A SEGUIR · " + t.rotuloDaSerie(), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            var nomeCabe = Graphics.fitTextToArea(e["nome"], Graphics.FONT_TINY, (w * 0.75).toNumber(), (h * 0.11).toNumber(), true);
            dc.drawText(cx, h * 0.61, Graphics.FONT_TINY, nomeCabe, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.69, Graphics.FONT_TINY, Texto.serie(e, s), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }

        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.78, Graphics.FONT_XTINY, "BACK: próxima série", Graphics.TEXT_JUSTIFY_CENTER);
    }

    // ------------------------------------------------------------ o resumo de um exercício (UP/DOWN)

    // Todas as séries e cargas de um exercício numa tela: as feitas com o que foi feito, as outras com
    // o que está previsto (a última vez), para planejar a progressão.
    function desenharResumo(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var i = t.exercicioDaPagina();
        var e = t.exercicios()[i];
        var series = e["series"];
        var n = series.size();

        dc.setColor(i == t.atual ? Cores.ACENTO : Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        var cabeca = (i + 1) + "/" + t.exercicios().size() + (i == t.atual ? " · ATUAL" : "");
        dc.drawText(cx, h * 0.07, Graphics.FONT_XTINY, cabeca, Graphics.TEXT_JUSTIFY_CENTER);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        nome(dc, e["nome"], h * 0.22, Graphics.FONT_XTINY);

        // Até 4 séries em letra maior; mais que isso, na menor.
        var fonte = n <= 4 ? Graphics.FONT_TINY : Graphics.FONT_XTINY;
        var passo = dc.getFontHeight(fonte) * 0.92;
        var topoDasLinhas = h * 0.33;
        var aberta = t.serieAberta(i);
        var normais = 0;
        for (var j = 0; j < n; j++) {
            var s = series[j];
            var marca;
            if (s["aq"]) {
                marca = "Aq";
            } else {
                normais++;
                marca = normais.format("%d");
            }
            var texto = marca + "   " + Texto.serie(e, s);
            if (s["feito"]) {
                if (s.hasKey("rir") && s["rir"] != null) {
                    texto = texto + "  R" + s["rir"].format("%d");
                }
                dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
            } else if (s.hasKey("pulada") && s["pulada"]) {
                texto = marca + "   pulada";
                dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
            } else {
                dc.setColor(j == aberta && i == t.atual ? Graphics.COLOR_WHITE : Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
            }
            var y = topoDasLinhas + j * passo;
            if (y > h * 0.8) {
                break;
            }
            dc.drawText(cx, y, fonte, texto, Graphics.TEXT_JUSTIFY_CENTER);
        }

        if (e.hasKey("sugestao") && e["sugestao"] != null) {
            dc.setColor(Cores.ALERTA, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.85, Graphics.FONT_XTINY, "Subir: " + Texto.peso(e["sugestao"]) + " kg", Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    // ------------------------------------------------------------ o fim

    function desenharFim(dc, t) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        topo(dc, t);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.27, Graphics.FONT_SMALL, "Treino concluído", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.38, Graphics.FONT_XTINY, "ESFORÇO (1 a 10)", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        var esforco = t.estado.hasKey("esforco") ? t.estado["esforco"] : null;
        dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        if (esforco == null) {
            dc.drawText(cx, h * 0.54, Graphics.FONT_LARGE, "-", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        } else {
            dc.drawText(cx, h * 0.54, Graphics.FONT_NUMBER_HOT, esforco.format("%d"), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.74, Graphics.FONT_XTINY, "START salva no NoneFit", Graphics.TEXT_JUSTIFY_CENTER);
        var volta = t.proximoDepoisDe(-1) >= 0;
        dc.drawText(cx, h * 0.82, Graphics.FONT_XTINY, volta ? "BACK: ao treino" : "UP/DOWN ajusta", Graphics.TEXT_JUSTIFY_CENTER);
    }
}

class TreinoDelegate extends WatchUi.BehaviorDelegate {

    var view;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
    }

    function treino() {
        return app().treino;
    }

    function fase() {
        var t = treino();
        if (t == null) {
            return "";
        }
        if (t.estado["fase"].equals("serie") && t.exercicio() == null) {
            return "fim";
        }
        return t.estado["fase"];
    }

    // Na academia, toques e deslizes na tela não fazem nada: só os botões.
    function onTap(evento) {
        return true;
    }

    function onSwipe(evento) {
        return true;
    }

    // START: no registro, o próximo valor; no fim, salva; no resto, o menu do treino.
    function onSelect() {
        var t = treino();
        if (t == null) {
            return true;
        }
        if (t.registrando()) {
            t.avancarRegistro();
        } else if (fase().equals("fim")) {
            Salvar.terminar();
        } else {
            abrirMenu();
        }
        WatchUi.requestUpdate();
        return true;
    }

    // BACK é o LAP: conclui a série, ou começa a próxima no descanso. Nunca sai do treino.
    function onBack() {
        var t = treino();
        if (t == null) {
            return false;
        }
        var f = fase();
        if (t.registrando()) {
            t.fecharRegistro();
        } else if (f.equals("serie")) {
            t.pagina = 0;
            t.concluirOuIniciar();
        } else if (f.equals("tempo")) {
            t.pagina = 0;
            t.pararTempo();
        } else if (f.equals("descanso")) {
            t.pagina = 0;
            t.pularDescanso();
        } else if (f.equals("fim")) {
            var proximo = t.proximoDepoisDe(-1);
            if (proximo >= 0) {
                t.retomar();
                t.irPara(proximo);
            }
        }
        WatchUi.requestUpdate();
        return true;
    }

    function onPreviousPage() {
        return mudar(1);
    }

    function onNextPage() {
        return mudar(-1);
    }

    // UP/DOWN: ajustam no registro e no fim; no resto, trocam de tela (DOWN avança, UP volta).
    function mudar(sinal) {
        var t = treino();
        if (t == null) {
            return true;
        }
        if (t.registrando()) {
            t.ajustarRegistro(sinal);
        } else if (fase().equals("fim")) {
            t.ajustarEsforco(sinal);
        } else {
            t.mudarPagina(-sinal);
        }
        WatchUi.requestUpdate();
        return true;
    }

    // Segurar UP abre o mesmo menu do START.
    function onMenu() {
        var t = treino();
        if (t != null && !t.registrando() && !fase().equals("fim")) {
            abrirMenu();
        }
        return true;
    }

    function abrirMenu() {
        var t = treino();
        var f = fase();
        var menu = new WatchUi.Menu2({ :title => "Treino" });
        menu.addItem(new WatchUi.MenuItem("Parar treino", null, :parar, {}));
        if (t.ultimaSerie() != null) {
            menu.addItem(new WatchUi.MenuItem("Editar última série", null, :editar, {}));
        }
        if (f.equals("descanso")) {
            menu.addItem(new WatchUi.MenuItem("+" + Config.MAIS_DESCANSO + " s de descanso", null, :mais, {}));
        }
        if (f.equals("serie")) {
            menu.addItem(new WatchUi.MenuItem("Pular série", null, :pular, {}));
        }
        if (t.proximoDepoisDe(t.atual) >= 0) {
            menu.addItem(new WatchUi.MenuItem("Trocar exercício", null, :trocar, {}));
        }
        WatchUi.pushView(menu, new MenuTreinoDelegate(), WatchUi.SLIDE_UP);
    }
}

class MenuTreinoDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        var t = app().treino;
        var id = item.getId();
        if (id == :parar) {
            t.pausar();
            var menu = new WatchUi.Menu2({ :title => "Treino parado" });
            menu.addItem(new WatchUi.MenuItem("Retomar", null, :retomar, {}));
            menu.addItem(new WatchUi.MenuItem("Salvar", null, :salvar, {}));
            menu.addItem(new WatchUi.MenuItem("Descartar", null, :descartar, {}));
            WatchUi.switchToView(menu, new ParadoDelegate(), WatchUi.SLIDE_LEFT);
        } else if (id == :editar) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.abrirRegistro();
        } else if (id == :mais) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            if (t.estado["fase"].equals("descanso")) {
                t.maisDescanso();
            }
        } else if (id == :pular) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.pularSerie();
        } else if (id == :trocar) {
            var lista = new WatchUi.Menu2({ :title => "Exercício" });
            var ex = t.exercicios();
            for (var i = 0; i < ex.size(); i++) {
                if (t.temAberta(i)) {
                    lista.addItem(new WatchUi.MenuItem(ex[i]["nome"], i == t.atual ? "Atual" : null, i, {}));
                }
            }
            WatchUi.switchToView(lista, new ExercicioDelegate(), WatchUi.SLIDE_LEFT);
        }
        WatchUi.requestUpdate();
    }
}

// Treino parado: retomar, salvar ou descartar. BACK retoma.
class ParadoDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        var t = app().treino;
        var id = item.getId();
        if (id == :retomar) {
            t.retomar();
            WatchUi.popView(WatchUi.SLIDE_DOWN);
        } else if (id == :salvar) {
            // A tela do esforço; dela, START salva e BACK volta ao treino.
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.fecharRegistro();
            t.irPara(-1);
        } else if (id == :descartar) {
            var menu = new WatchUi.Menu2({ :title => "Descartar?" });
            menu.addItem(new WatchUi.MenuItem("Não, voltar", null, :nao, {}));
            menu.addItem(new WatchUi.MenuItem("Sim, descartar", null, :sim, {}));
            WatchUi.switchToView(menu, new DescartarDelegate(), WatchUi.SLIDE_LEFT);
        }
    }

    function onBack() {
        app().treino.retomar();
        WatchUi.popView(WatchUi.SLIDE_DOWN);
    }
}

class ExercicioDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        app().treino.irPara(item.getId());
    }
}

// Descartar o treino: volta à tela inicial, sem fechar o app à força (no relógio, fechar daqui
// deixava o app sem abrir de novo). BACK e "Não" retomam o treino.
class DescartarDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        var t = app().treino;
        if (item.getId() == :sim) {
            if (t != null) {
                t.descartar();
            }
            app().treino = null;
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            var inicio = new InicioView();
            WatchUi.switchToView(inicio, new InicioDelegate(inicio), WatchUi.SLIDE_RIGHT);
        } else {
            if (t != null) {
                t.retomar();
            }
            WatchUi.popView(WatchUi.SLIDE_DOWN);
        }
    }

    function onBack() {
        var t = app().treino;
        if (t != null) {
            t.retomar();
        }
        WatchUi.popView(WatchUi.SLIDE_DOWN);
    }
}
