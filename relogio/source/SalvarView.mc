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
        var series = t.totais()[0];
        var corpo = t.fechar();
        app().treino = null;
        var segundos = corpo["fim"] - corpo["inicio"];
        var resumo = Texto.duracao(segundos) + (segundos < 3600 ? " min · " : " · ") + series + (series == 1 ? " série" : " séries");
        var view = new SalvarView(corpo, resumo);
        WatchUi.switchToView(view, new SalvarDelegate(view), WatchUi.SLIDE_LEFT);
    }
}

class SalvarView extends WatchUi.View {

    var corpo;
    // "52 min · 18 séries".
    var resumo;
    // "enviando", "salvo" ou "guardado".
    var situacao = "enviando";
    var erro = null;
    var espera;

    function initialize(c, r) {
        View.initialize();
        corpo = c;
        resumo = r;
        espera = new Espera();
    }

    function onShow() {
        if (situacao.equals("enviando")) {
            espera.ligar();
            Api.salvar(corpo, method(:onSalvo));
        }
    }

    function onHide() {
        espera.desligar();
        Tela.esquecer();
    }

    function onSalvo(codigo, resposta) {
        espera.desligar();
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
        espera.ligar();
        WatchUi.requestUpdate();
        Api.salvar(corpo, method(:onSalvo));
    }

    function onUpdate(dc) {
        Tela.preparar(dc);
        if (situacao.equals("enviando")) {
            Tela.anelDaEspera(dc);
            Tela.texto(dc, 188, Graphics.FONT_TINY, "Salvando no NoneFit", Cores.TINTA);
            Tela.texto(dc, 234, Graphics.FONT_XTINY, resumo, Cores.TINTA2);
            return;
        }
        if (situacao.equals("salvo")) {
            Tela.anelInteiro(dc, Cores.ACENTO);
            Tela.selo(dc, 116, Icones.CERTO, Cores.NO_ACENTO, Cores.ACENTO);
            Tela.texto(dc, 204, Graphics.FONT_MEDIUM, "Treino salvo", Cores.TINTA);
            Tela.texto(dc, 254, Graphics.FONT_XTINY, "no NoneFit e no Garmin", Cores.TINTA2);
            Tela.texto(dc, 318, Graphics.FONT_XTINY, resumo, Cores.APAGADO);
        } else {
            // Já está no Garmin; no NoneFit, entra quando houver conexão.
            Tela.anelInteiro(dc, Cores.TRILHO);
            Tela.selo(dc, 96, Icones.SEM_REDE, Cores.ALERTA, Cores.ALERTA_FUNDO);
            Tela.texto(dc, 170, Graphics.FONT_TINY, "Guardado no relógio", Cores.TINTA);
            Tela.paragrafo(dc, 222, erro, 300, Cores.ALERTA);
            Tela.paragrafo(dc, 308, "Vai para o NoneFit quando o app abrir de novo.", 236, Cores.TINTA2);
            Tela.dica(dc, Tela.START, Icones.DE_NOVO, Cores.ACENTO);
        }
        Tela.dica(dc, Tela.BACK, Icones.SAIR, Cores.TINTA2);
    }
}

class SalvarDelegate extends WatchUi.BehaviorDelegate {

    var view;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
    }

    // START tenta de novo. Por onKey, e não por onSelect, que um toque em qualquer lugar da tela também
    // chama (ver TreinoDelegate).
    function onKey(evento) {
        if (evento.getKey() == WatchUi.KEY_ENTER) {
            tentar();
            return true;
        }
        return false;
    }

    // Tocar na dica do START vale como o botão. Sair é com o BACK ou deslizando para a direita, o
    // "voltar" do relógio.
    function onTap(evento) {
        var xy = evento.getCoordinates();
        if (Toque.ligado() && Tela.dicaEm(xy[0], xy[1]) == Tela.START) {
            tentar();
        }
        return true;
    }

    function tentar() {
        if (view.situacao.equals("guardado")) {
            view.tentarDeNovo();
        }
    }

    function onBack() {
        // Sair pelo caminho normal do relógio (BACK fecha a última tela), sem fechar à força.
        return !view.situacao.equals("enviando") ? false : true;
    }
}
