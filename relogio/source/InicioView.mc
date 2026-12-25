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
    // O primeiro pedido já saiu: onShow roda de novo quando um menu fecha.
    var pediu = false;
    // A lista de fichas está aberta por cima desta tela.
    var escolhendo = false;
    var espera;

    function initialize() {
        View.initialize();
        espera = new Espera();
    }

    function onShow() {
        escolhendo = false;
        if (carregando) {
            espera.ligar();
        }
        if (!pediu) {
            pediu = true;
            enviarPendente();
        }
    }

    function onHide() {
        espera.desligar();
        Tela.esquecer();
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
        espera.ligar();
        WatchUi.requestUpdate();
        Api.treino(fichaId, method(:onTreino));
    }

    function onTreino(codigo, resposta) {
        carregando = false;
        espera.desligar();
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
        if (escolhendo || carregando || dados == null || dados["fichas"] == null || dados["fichas"].size() == 0) {
            return;
        }
        escolhendo = true;
        var menu = Menus.novo("FICHAS");
        var fichas = dados["fichas"];
        var ficha = dados["ficha"];
        for (var i = 0; i < fichas.size(); i++) {
            var escolhida = ficha != null && fichas[i]["id"].equals(ficha["id"]);
            Menus.item(menu, fichas[i]["nome"], fichas[i]["id"], escolhida ? Icones.CERTO : Icones.HALTER, escolhida ? Cores.ACENTO : null);
        }
        WatchUi.pushView(menu, new FichasDelegate(self), WatchUi.SLIDE_UP);
    }

    // ------------------------------------------------------------ tela

    function onUpdate(dc) {
        Tela.preparar(dc);
        Tela.rotulo(dc, 68, "NONEFIT", Cores.TINTA2, Cores.ACENTO);

        if (carregando) {
            Tela.anelDaEspera(dc);
            Tela.texto(dc, 200, Rez.Fonts.Nome, "Buscando a ficha", Cores.TINTA);
            Tela.texto(dc, 242, Rez.Fonts.Texto, "pelo celular", Cores.APAGADO);
            return;
        }

        if (dados == null) {
            Tela.arco(dc, 202, 8, 0, 360, Cores.TRILHO);
            Tela.selo(dc, 134, Icones.SEM_REDE, Cores.ALERTA, Cores.ALERTA_FUNDO);
            Tela.texto(dc, 216, Rez.Fonts.Nome, "Sem a ficha", Cores.TINTA);
            Tela.paragrafo(dc, 264, aviso != null ? aviso : "Não consegui baixar", 356, Cores.TINTA2);
            Tela.dica(dc, Tela.START, Icones.DE_NOVO, Cores.ACENTO);
            return;
        }

        var ex = dados["exercicios"] != null ? dados["exercicios"] : [];
        var n = ex.size();
        // O anel do treino, ainda vazio: um pedaço por exercício.
        var vazio = [];
        var series = 0;
        for (var i = 0; i < n; i++) {
            vazio.add([0, 1]);
            series += ex[i]["series"].size();
        }
        if (n > 0) {
            Tela.anelDoTreino(dc, vazio, -1);
        } else {
            Tela.arco(dc, 202, 8, 0, 360, Cores.TRILHO);
        }

        titulo(dc, 150, dados["ficha"] != null ? dados["ficha"]["nome"] : "Sem ficha");
        if (n == 0) {
            Tela.texto(dc, 216, Rez.Fonts.Texto, "Ficha sem exercícios", Cores.TINTA2);
        } else {
            Tela.texto(dc, 216, Rez.Fonts.Texto, n + (n == 1 ? " exercício · " : " exercícios · ") + series + (series == 1 ? " série" : " séries"), Cores.TINTA2);
            Tela.texto(dc, 252, Rez.Fonts.Texto, origem(), deGuardada ? Cores.ALERTA : Cores.ACENTO);
            Tela.dica(dc, Tela.START, Icones.COMECAR, Cores.ACENTO);
        }
        if (aviso != null) {
            Tela.paragrafo(dc, 298, aviso, 310, Cores.APAGADO);
        }
        if (dados["fichas"] != null && dados["fichas"].size() > 0) {
            Tela.dica(dc, Tela.UP, Icones.LISTA, Cores.TINTA2);
            if (Toque.ligado()) {
                Tela.botaoDeToque(dc, 364, Icones.LISTA, "Fichas", Tela.A_FICHAS);
            } else {
                Tela.texto(dc, 352, Rez.Fonts.Texto, "UP: fichas", Cores.APAGADO);
            }
        }
    }

    // O nome da ficha, na maior letra em que couber.
    function titulo(dc, y, nome) {
        var fonte = Fontes.para(Rez.Fonts.Titulo, nome, Graphics.FONT_MEDIUM);
        if (dc.getTextWidthInPixels(nome, fonte) > Tela.p(270)) {
            Tela.nome(dc, nome, y - 4, 262, true);
            return;
        }
        dc.setColor(Cores.TINTA, Graphics.COLOR_TRANSPARENT);
        dc.drawText(dc.getWidth() / 2, Tela.p(y), fonte, nome, Tela.CENTRO);
    }

    function origem() {
        if (deGuardada) {
            // "2026-12-24" → "24/12".
            var dia = dados["dia"];
            return "guardada de " + dia.substring(8, 10) + "/" + dia.substring(5, 7);
        }
        var o = dados["origem"];
        if (o.equals("agenda")) {
            return "hoje na agenda";
        }
        if (o.equals("escolhida")) {
            return "escolhida por você";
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

    // Os botões chegam por onKey, e não por onSelect, que um toque em qualquer lugar da tela também
    // chama (ver TreinoDelegate): START começa o treino; UP e DOWN abrem as fichas. O BACK sai do app,
    // como em todo o relógio.
    function onKey(evento) {
        var tecla = evento.getKey();
        if (tecla == WatchUi.KEY_ENTER) {
            comecar();
            return true;
        }
        if (tecla == WatchUi.KEY_UP || tecla == WatchUi.KEY_DOWN) {
            view.escolherFicha();
            return true;
        }
        return false;
    }

    // Segurar UP também abre as fichas.
    function onMenu() {
        view.escolherFicha();
        return true;
    }

    // Tocar no botão "Fichas" ou na dica do UP abre a lista; na dica do START, começa.
    function onTap(evento) {
        if (!Toque.ligado()) {
            return true;
        }
        var xy = evento.getCoordinates();
        var botao = Tela.dicaEm(xy[0], xy[1]);
        if (Tela.alvoEm(xy[0], xy[1]) == Tela.A_FICHAS || botao == Tela.UP) {
            view.escolherFicha();
        } else if (botao == Tela.START) {
            comecar();
        }
        return true;
    }

    // Deslizar para cima ou para baixo abre as fichas, como UP e DOWN.
    function onSwipe(evento) {
        var direcao = evento.getDirection();
        if (direcao != WatchUi.SWIPE_UP && direcao != WatchUi.SWIPE_DOWN) {
            return false;
        }
        if (Toque.ligado()) {
            view.escolherFicha();
        }
        return true;
    }

    // Sem a ficha, tenta baixar de novo.
    function comecar() {
        if (view.carregando) {
            return;
        }
        if (view.dados == null) {
            view.baixar(null);
        } else {
            view.comecar();
        }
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
