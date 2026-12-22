import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// A primeira tela: baixa a ficha do dia (ou usa a última baixada) e começa o treino.
// Antes, manda ao NoneFit um treino que ficou sem salvar.
class InicioView extends WatchUi.View {

    var dados = null;
    var carregando = true;
    var aviso = null;
    var deGuardada = false;

    function initialize() {
        View.initialize();
    }

    function onShow() {
        if (dados == null && carregando) {
            enviarPendente();
        }
    }

    // ------------------------------------------------------------ chamadas

    function enviarPendente() {
        var pendente = Application.Storage.getValue(Config.GUARDA_PENDENTE);
        if (pendente == null) {
            baixar(null);
            return;
        }
        Api.salvar(pendente, method(:onPendente));
    }

    function onPendente(codigo, resposta) {
        if (codigo == 200) {
            Application.Storage.deleteValue(Config.GUARDA_PENDENTE);
            aviso = "Treino anterior salvo";
        } else {
            aviso = "Treino anterior ainda não salvo";
        }
        baixar(null);
    }

    function baixar(fichaId) {
        carregando = true;
        WatchUi.requestUpdate();
        Api.treino(fichaId, method(:onTreino));
    }

    function onTreino(codigo, resposta) {
        carregando = false;
        if (codigo == 200 && resposta instanceof Dictionary) {
            dados = resposta;
            deGuardada = false;
            Application.Storage.setValue(Config.GUARDA_FICHA, resposta);
        } else {
            var guardada = Application.Storage.getValue(Config.GUARDA_FICHA);
            if (guardada != null) {
                dados = guardada;
                deGuardada = true;
            }
            aviso = Api.textoDoErro(codigo);
        }
        WatchUi.requestUpdate();
    }

    // ------------------------------------------------------------ ações

    function podeComecar() {
        return dados != null && dados["exercicios"] != null && dados["exercicios"].size() > 0;
    }

    function comecar() {
        if (!podeComecar()) {
            return;
        }
        var t = Treino.novo(dados);
        app().treino = t;
        t.comecar();
        var view = new TreinoView();
        WatchUi.switchToView(view, new TreinoDelegate(view), WatchUi.SLIDE_LEFT);
    }

    function escolherFicha() {
        if (dados == null || dados["fichas"] == null || dados["fichas"].size() == 0) {
            return;
        }
        var menu = new WatchUi.Menu2({ :title => "Fichas" });
        var fichas = dados["fichas"];
        for (var i = 0; i < fichas.size(); i++) {
            menu.addItem(new WatchUi.MenuItem(fichas[i]["nome"], null, fichas[i]["id"], {}));
        }
        WatchUi.pushView(menu, new FichasDelegate(self), WatchUi.SLIDE_UP);
    }

    // ------------------------------------------------------------ tela

    function onUpdate(dc) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();

        dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.14, Graphics.FONT_XTINY, "NONEFIT TREINO", Graphics.TEXT_JUSTIFY_CENTER);

        if (carregando && dados == null) {
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h / 2, Graphics.FONT_SMALL, "Buscando a ficha...", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }

        if (dados == null) {
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            var erro = Graphics.fitTextToArea("Não consegui baixar a ficha. " + (aviso != null ? aviso : ""), Graphics.FONT_SMALL, (w * 0.78).toNumber(), (h * 0.4).toNumber(), true);
            dc.drawText(cx, h / 2, Graphics.FONT_SMALL, erro, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.8, Graphics.FONT_XTINY, "START tenta de novo", Graphics.TEXT_JUSTIFY_CENTER);
            return;
        }

        var ficha = dados["ficha"];
        var nome = ficha != null ? ficha["nome"] : "Sem ficha";
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        var titulo = Graphics.fitTextToArea(nome, Graphics.FONT_MEDIUM, (w * 0.8).toNumber(), (h * 0.2).toNumber(), true);
        dc.drawText(cx, h * 0.36, Graphics.FONT_MEDIUM, titulo, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        var n = dados["exercicios"] != null ? dados["exercicios"].size() : 0;
        var linha = n == 0 ? "Ficha sem exercícios" : n.toString() + " exercícios · " + origem();
        var linhaCabe = Graphics.fitTextToArea(linha, Graphics.FONT_TINY, (w * 0.8).toNumber(), (h * 0.24).toNumber(), true);
        dc.drawText(cx, h * 0.53, Graphics.FONT_TINY, linhaCabe, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        if (aviso != null) {
            dc.setColor(Cores.ALERTA, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.64, Graphics.FONT_XTINY, aviso, Graphics.TEXT_JUSTIFY_CENTER);
        }

        // A linha mais comprida fica em cima: a tela redonda estreita embaixo.
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.72, Graphics.FONT_XTINY, "Segure UP: outra ficha", Graphics.TEXT_JUSTIFY_CENTER);
        if (podeComecar()) {
            dc.drawText(cx, h * 0.81, Graphics.FONT_XTINY, "START começa", Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    function origem() {
        if (deGuardada) {
            return "ficha guardada de " + dados["dia"];
        }
        var o = dados["origem"];
        if (o.equals("agenda")) {
            return "da agenda";
        }
        if (o.equals("escolhida")) {
            return "escolhida";
        }
        return "próxima da sequência";
    }
}

class InicioDelegate extends WatchUi.BehaviorDelegate {

    var view;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
    }

    function onSelect() {
        if (view.dados == null && !view.carregando) {
            view.baixar(null);
        } else {
            view.comecar();
        }
        return true;
    }

    function onMenu() {
        view.escolherFicha();
        return true;
    }
}

class FichasDelegate extends WatchUi.Menu2InputDelegate {

    var inicio;

    function initialize(v) {
        Menu2InputDelegate.initialize();
        inicio = v;
    }

    function onSelect(item) {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        inicio.dados = null;
        inicio.aviso = null;
        inicio.baixar(item.getId());
    }
}

// As cores do NoneFit (Folhas 2).
module Cores {
    const ACENTO = 0x4DB6AE;
    const ALERTA = 0xE9A23B;
    const APAGADO = 0x8A8F94;
}
