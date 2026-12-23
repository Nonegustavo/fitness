import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// O fim: salva a atividade no Garmin e manda o treino ao NoneFit. Sem conexão, o treino fica
// guardado e vai na próxima vez que o app abrir.
module Salvar {

    function terminar() {
        var t = app().treino;
        if (t == null) {
            return;
        }
        t.parar(true);
        var corpo = t.fechar();
        app().treino = null;
        var view = new SalvarView(corpo);
        WatchUi.switchToView(view, new SalvarDelegate(view), WatchUi.SLIDE_LEFT);
    }
}

class SalvarView extends WatchUi.View {

    var corpo;
    // "enviando", "salvo" ou "guardado".
    var situacao = "enviando";
    var erro = null;

    function initialize(c) {
        View.initialize();
        corpo = c;
    }

    function onShow() {
        if (situacao.equals("enviando")) {
            Api.salvar(corpo, method(:onSalvo));
        }
    }

    function onSalvo(codigo, resposta) {
        if (codigo == 200) {
            Application.Storage.deleteValue(Config.GUARDA_PENDENTE);
            situacao = "salvo";
        } else {
            situacao = "guardado";
            erro = Api.textoDoErro(codigo);
        }
        WatchUi.requestUpdate();
    }

    function tentarDeNovo() {
        situacao = "enviando";
        erro = null;
        WatchUi.requestUpdate();
        Api.salvar(corpo, method(:onSalvo));
    }

    function onUpdate(dc) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.2, Graphics.FONT_XTINY, "SALVA NO GARMIN", Graphics.TEXT_JUSTIFY_CENTER);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        var texto;
        if (situacao.equals("enviando")) {
            texto = "Salvando no NoneFit...";
        } else if (situacao.equals("salvo")) {
            texto = "Treino salvo no NoneFit";
        } else {
            texto = "Não deu para salvar agora (" + erro + "). Vai na próxima vez que você abrir o app.";
        }
        var cabe = Graphics.fitTextToArea(texto, Graphics.FONT_SMALL, (w * 0.78).toNumber(), (h * 0.45).toNumber(), true);
        dc.drawText(cx, h / 2, Graphics.FONT_SMALL, cabe, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
        if (situacao.equals("guardado")) {
            dc.drawText(cx, h * 0.78, Graphics.FONT_XTINY, "START tenta de novo", Graphics.TEXT_JUSTIFY_CENTER);
        }
        if (!situacao.equals("enviando")) {
            dc.drawText(cx, h * 0.85, Graphics.FONT_XTINY, "BACK sai", Graphics.TEXT_JUSTIFY_CENTER);
        }
    }
}

class SalvarDelegate extends WatchUi.BehaviorDelegate {

    var view;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
    }

    function onSelect() {
        if (view.situacao.equals("guardado")) {
            view.tentarDeNovo();
        }
        return true;
    }

    function onBack() {
        // Sair pelo caminho normal do relógio (BACK fecha a última tela), sem fechar à força.
        return !view.situacao.equals("enviando") ? false : true;
    }
}
