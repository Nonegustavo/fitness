import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// O treino em andamento, numa tela só que muda com a fase: a série, a prancha contando, o descanso e o fim.
//
// Botões:
//   série:    START conclui (na prancha, começa a contar) · UP/DOWN ajustam · BACK troca reps/carga
//   prancha:  START para antes
//   descanso: START pula · BACK soma 15 s · UP/DOWN marcam o RIR da série que acabou
//   fim:      UP/DOWN o esforço do treino · START salva
//   segurar UP (menu): pular série, trocar exercício, encerrar e salvar, descartar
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
        if (fase.equals("descanso")) {
            desenharDescanso(dc, t);
        } else if (fase.equals("tempo")) {
            desenharTempo(dc, t);
        } else if (fase.equals("fim") || t.exercicio() == null) {
            desenharFim(dc, t);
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
        var h = dc.getHeight();
        // Nome comprido ("Supino inclinado com halteres"): em duas linhas de letra menor, em vez de cortado.
        var cabe = texto;
        if (dc.getTextWidthInPixels(texto, fonte) > w * 0.78) {
            fonte = Graphics.FONT_XTINY;
            cabe = Graphics.fitTextToArea(texto, fonte, (w * 0.74).toNumber(), dc.getFontHeight(fonte) * 2 + 4, true);
        }
        dc.drawText(w / 2, y, fonte, cabe, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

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
                campo(dc, w * 0.3, yNum, yRot, Texto.numero(s.hasKey("reps") ? s["reps"] : null), "reps", t.foco.equals("reps"));
                dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
                dc.drawText(cx, yNum, Graphics.FONT_MEDIUM, "×", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
                campo(dc, w * 0.7, yNum, yRot, Texto.peso(s.hasKey("peso") ? s["peso"] : null), "kg", t.foco.equals("peso"));
            } else if (tipo.equals("tempo")) {
                campo(dc, cx, yNum, yRot, Texto.numero(s.hasKey("tempo") ? s["tempo"] : null), "segundos", true);
            } else {
                campo(dc, cx, yNum, yRot, Texto.numero(s.hasKey("reps") ? s["reps"] : null), "reps", true);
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
        var ajuda = e["tipo"].equals("tempo") ? "START começa a contar" : "START conclui";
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
    function campo(dc, x, y, yRotulo, valor, rotulo, emFoco) {
        dc.setColor(emFoco ? Cores.ACENTO : Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, Graphics.FONT_NUMBER_MEDIUM, valor, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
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
        dc.drawText(cx, h * 0.82, Graphics.FONT_XTINY, "START para antes", Graphics.TEXT_JUSTIFY_CENTER);
    }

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

        // A tela redonda estreita embaixo: a linha comprida só cabe na altura de cima.
        if (t.podeRir()) {
            var rir = t.rir();
            dc.setColor(rir == null ? Cores.APAGADO : Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.76, Graphics.FONT_XTINY, "RIR: " + (rir == null ? "-" : rir.format("%d")) + "  (UP/DOWN)", Graphics.TEXT_JUSTIFY_CENTER);
        }
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        if (t.podeRir()) {
            dc.drawText(cx, h * 0.84, Graphics.FONT_XTINY, "BACK +15 s", Graphics.TEXT_JUSTIFY_CENTER);
        } else {
            dc.drawText(cx, h * 0.77, Graphics.FONT_XTINY, "START pula · BACK +15 s", Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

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
        dc.setColor(esforco == null ? Cores.APAGADO : Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        if (esforco == null) {
            dc.drawText(cx, h * 0.54, Graphics.FONT_LARGE, "-", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        } else {
            dc.drawText(cx, h * 0.54, Graphics.FONT_NUMBER_HOT, esforco.format("%d"), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.84, Graphics.FONT_XTINY, "UP/DOWN ajusta", Graphics.TEXT_JUSTIFY_CENTER);
        dc.drawText(cx, h * 0.76, Graphics.FONT_XTINY, "START salva no NoneFit", Graphics.TEXT_JUSTIFY_CENTER);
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

    function onSelect() {
        var t = treino();
        var f = fase();
        if (f.equals("serie")) {
            t.concluirOuIniciar();
        } else if (f.equals("tempo")) {
            t.pararTempo();
        } else if (f.equals("descanso")) {
            t.pularDescanso();
        } else if (f.equals("fim")) {
            Salvar.terminar();
        }
        WatchUi.requestUpdate();
        return true;
    }

    // BACK nunca sai do treino (para sair, segure UP e use o menu).
    function onBack() {
        var t = treino();
        var f = fase();
        if (f.equals("serie")) {
            t.trocarFoco();
        } else if (f.equals("descanso")) {
            t.maisDescanso();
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

    function mudar(sinal) {
        var t = treino();
        var f = fase();
        if (f.equals("serie")) {
            t.ajustar(sinal);
        } else if (f.equals("descanso")) {
            t.ajustarRir(sinal);
        } else if (f.equals("fim")) {
            t.ajustarEsforco(sinal);
        }
        WatchUi.requestUpdate();
        return true;
    }

    function onMenu() {
        var t = treino();
        if (t == null) {
            return true;
        }
        var menu = new WatchUi.Menu2({ :title => "Treino" });
        if (fase().equals("serie")) {
            menu.addItem(new WatchUi.MenuItem("Pular série", null, :pular, {}));
        }
        if (t.proximoDepoisDe(t.atual) >= 0 || t.atual < 0) {
            menu.addItem(new WatchUi.MenuItem("Trocar exercício", null, :trocar, {}));
        }
        menu.addItem(new WatchUi.MenuItem("Encerrar e salvar", null, :encerrar, {}));
        menu.addItem(new WatchUi.MenuItem("Descartar treino", null, :descartar, {}));
        WatchUi.pushView(menu, new MenuTreinoDelegate(), WatchUi.SLIDE_UP);
        return true;
    }
}

class MenuTreinoDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        var t = app().treino;
        var id = item.getId();
        if (id == :pular) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.pularSerie();
        } else if (id == :trocar) {
            var menu = new WatchUi.Menu2({ :title => "Exercício" });
            var ex = t.exercicios();
            for (var i = 0; i < ex.size(); i++) {
                if (t.temAberta(i)) {
                    menu.addItem(new WatchUi.MenuItem(ex[i]["nome"], i == t.atual ? "Atual" : null, i, {}));
                }
            }
            WatchUi.switchToView(menu, new ExercicioDelegate(), WatchUi.SLIDE_LEFT);
        } else if (id == :encerrar) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.irPara(-1);
        } else if (id == :descartar) {
            WatchUi.switchToView(
                new WatchUi.Confirmation("Descartar o treino?"),
                new DescartarDelegate(),
                WatchUi.SLIDE_LEFT
            );
        }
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

class DescartarDelegate extends WatchUi.ConfirmationDelegate {

    function initialize() {
        ConfirmationDelegate.initialize();
    }

    function onResponse(resposta) {
        if (resposta == WatchUi.CONFIRM_YES) {
            app().treino.descartar();
            app().treino = null;
            System.exit();
        }
        return true;
    }
}
