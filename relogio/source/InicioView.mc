import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// A primeira tela: baixa a ficha do dia (ou usa a última baixada) e começa o treino.
// Antes, manda ao NoneFit um treino que ficou sem salvar.
//
// Com a ficha na tela, UP/DOWN (ou o dedo) passam por ela inteira antes de começar: depois do resumo,
// uma página por exercício, com todas as séries, as cargas e o 1RM estimado, como no resumo do treino.
// START começa de qualquer página; segurar UP (ou o botão "Fichas") troca de ficha.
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
    // A página à vista: 0 é o resumo da ficha; as outras, um exercício cada. O indicador de páginas
    // fica sempre à vista: é o que diz que a ficha continua para baixo.
    var pagina = 0;
    // A troca de uma página por outra: a que foi desenhada da última vez (null: a tela acabou de
    // aparecer), para que lado ela virou, e o dedo que a leva (+1 para a próxima, -1 para a anterior).
    var troca;
    var ultima = null;
    var virou = 0;
    var dedo = 0;

    function initialize() {
        View.initialize();
        espera = new Espera();
        troca = new Troca();
    }

    function onShow() {
        escolhendo = false;
        ultima = null;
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
        troca.acabar();
        ultima = null;
        dedo = 0;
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
        pagina = 0;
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

    // ------------------------------------------------------------ páginas

    // O resumo e uma página por exercício; uma só enquanto não há ficha que dê para começar.
    function paginas() {
        return !carregando && podeComecar() ? dados["exercicios"].size() + 1 : 1;
    }

    // A página seguinte (sinal 1) ou a anterior (-1), dando a volta.
    function paginaVizinha(sinal) {
        var n = paginas();
        return (pagina + sinal + n) % n;
    }

    // UP/DOWN ou um deslize: a página vira de uma vez, deslizando.
    function virarPagina(sinal) {
        if (paginas() < 2) {
            return;
        }
        pagina = paginaVizinha(sinal);
        virou = sinal;
        WatchUi.requestUpdate();
    }

    // O dedo leva a página: para a próxima (sinal 1) ou a anterior (-1), na medida de quanto (0 a 1).
    function seguirDedo(sinal, quanto) {
        if (paginas() < 2) {
            soltarDedo(false);
            return;
        }
        dedo = sinal;
        troca.seguir(pagina, paginaVizinha(sinal), sinal, quanto);
        WatchUi.requestUpdate();
    }

    // O dedo saiu: a página passa (trocou) ou volta para o lugar.
    function soltarDedo(trocou) {
        if (dedo == 0) {
            return;
        }
        var sinal = dedo;
        dedo = 0;
        if (trocou && paginas() > 1) {
            pagina = paginaVizinha(sinal);
            ultima = pagina;
        }
        if (troca.emCurso()) {
            troca.soltar(trocou);
        }
        WatchUi.requestUpdate();
    }

    // ------------------------------------------------------------ tela

    function onUpdate(dc) {
        Tela.preparar(dc);
        var n = paginas();
        if (n < 2) {
            // Sem ficha (ou buscando): uma tela só, parada.
            pagina = 0;
            ultima = null;
            dedo = 0;
            troca.acabar();
            desenharCena(dc, 0);
            return;
        }
        if (pagina >= n) {
            pagina = 0;
        }
        var lado = virou;
        virou = 0;
        if (dedo != 0) {
            troca.sai = pagina;
            troca.entra = paginaVizinha(dedo);
        } else if (ultima != null && ultima != pagina) {
            troca.comecar(ultima, pagina, true, lado != 0 ? lado : 1);
        }
        ultima = pagina;
        if (!troca.desenhar(dc, self)) {
            desenharCena(dc, pagina);
        }
        // O indicador de páginas fica no lugar enquanto elas passam.
        Tela.paginas(dc, n, pagina);
    }

    // Uma página: a 0 é o resumo da ficha; as outras, um exercício.
    function desenharCena(dc, qual) {
        if (qual > 0 && dados != null && dados["exercicios"] != null && qual <= dados["exercicios"].size()) {
            desenharExercicio(dc, qual - 1);
        } else {
            desenharResumo(dc);
        }
    }

    // O anel do treino, ainda vazio: um pedaço por exercício, com o de `destaque` mais claro.
    function anel(dc, destaque) {
        var ex = dados["exercicios"];
        var vazio = [];
        for (var i = 0; i < ex.size(); i++) {
            vazio.add([0, 1]);
        }
        Tela.anelDoTreino(dc, vazio, destaque);
    }

    function desenharResumo(dc) {
        if (carregando) {
            Tela.anelDaEspera(dc);
            Tela.rotulo(dc, 68, "NONEFIT", Cores.TINTA2, Cores.ACENTO);
            Tela.texto(dc, 196, Graphics.FONT_TINY, "Buscando a ficha", Cores.TINTA);
            Tela.texto(dc, 240, Graphics.FONT_XTINY, "pelo celular", Cores.APAGADO);
            return;
        }

        if (dados == null) {
            Tela.anelInteiro(dc, Cores.TRILHO);
            Tela.rotulo(dc, 62, "NONEFIT", Cores.TINTA2, Cores.ACENTO);
            Tela.selo(dc, 132, Icones.SEM_REDE, Cores.ALERTA, Cores.ALERTA_FUNDO);
            Tela.texto(dc, 212, Graphics.FONT_TINY, "Sem a ficha", Cores.TINTA);
            Tela.paragrafo(dc, 272, aviso != null ? aviso : "Não consegui baixar", 280, Cores.TINTA2);
            Tela.dica(dc, Tela.START, Icones.DE_NOVO, Cores.ACENTO);
            return;
        }

        var ex = dados["exercicios"] != null ? dados["exercicios"] : [];
        var n = ex.size();
        var series = 0;
        for (var i = 0; i < n; i++) {
            series += ex[i]["series"].size();
        }
        if (n > 0) {
            anel(dc, -1);
        } else {
            Tela.anelInteiro(dc, Cores.TRILHO);
        }
        Tela.rotulo(dc, 68, "NONEFIT", Cores.TINTA2, Cores.ACENTO);

        titulo(dc, 146, dados["ficha"] != null ? dados["ficha"]["nome"] : "Sem ficha");
        if (n == 0) {
            Tela.texto(dc, 214, Graphics.FONT_XTINY, "Ficha sem exercícios", Cores.TINTA2);
        } else {
            Tela.texto(dc, 214, Graphics.FONT_XTINY, n + (n == 1 ? " exercício · " : " exercícios · ") + series + (series == 1 ? " série" : " séries"), Cores.TINTA2);
            Tela.texto(dc, 250, Graphics.FONT_XTINY, origem(), deGuardada ? Cores.ALERTA : Cores.ACENTO);
            Tela.dica(dc, Tela.START, Icones.COMECAR, Cores.ACENTO);
        }
        var temFichas = dados["fichas"] != null && dados["fichas"].size() > 0;
        if (aviso != null) {
            Tela.paragrafo(dc, temFichas ? 300 : 312, aviso, temFichas ? 270 : 250, Cores.APAGADO);
        }
        if (temFichas) {
            if (Toque.ligado()) {
                Tela.botaoDeToque(dc, 364, Icones.LISTA, "Fichas", Tela.A_FICHAS);
            } else {
                Tela.texto(dc, 348, Graphics.FONT_XTINY, "Segure UP: fichas", Cores.APAGADO);
            }
        }
    }

    // Um exercício da ficha, com as séries previstas (a última vez, ou o que a ficha pede).
    function desenharExercicio(dc, i) {
        var ex = dados["exercicios"];
        anel(dc, i);
        Tela.rotulo(dc, 54, (i + 1) + "/" + ex.size(), Cores.TINTA2, null);
        Tabela.exercicio(dc, ex[i], -1, false);
        Tela.dica(dc, Tela.START, Icones.COMECAR, Cores.ACENTO);
    }

    // O nome da ficha, na maior letra em que couber: numa linha ou, um nome comprido, em duas.
    function titulo(dc, y, nome) {
        var maximo = Tela.p(280);
        var fonte = Tela.cabe(dc, nome, [Graphics.FONT_LARGE, Graphics.FONT_MEDIUM, Graphics.FONT_SMALL], maximo);
        if (dc.getTextWidthInPixels(nome, fonte) > maximo) {
            Tela.nome(dc, nome, y, 270, true);
            return;
        }
        Tela.texto(dc, y, fonte, nome, Cores.TINTA);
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
    // O dedo que leva a página: de onde saiu ([x, y]; null sem arrasto).
    var origem = null;
    var folheio;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
        folheio = new Folheio();
    }

    // Os botões chegam por onKey, e não por onSelect, que um toque em qualquer lugar da tela também
    // chama (ver TreinoDelegate): START começa o treino; DOWN e UP passam as páginas da ficha (sem
    // ficha para passar, abrem a lista delas). O BACK sai do app, como em todo o relógio.
    function onKey(evento) {
        var tecla = evento.getKey();
        if (tecla == WatchUi.KEY_ENTER) {
            comecar();
            return true;
        }
        if (tecla == WatchUi.KEY_UP || tecla == WatchUi.KEY_DOWN) {
            if (view.paginas() > 1) {
                folheio.virar(view, tecla == WatchUi.KEY_DOWN ? 1 : -1);
            } else {
                view.escolherFicha();
            }
            return true;
        }
        return false;
    }

    // Segurar UP abre as fichas, de qualquer página.
    function onMenu() {
        view.escolherFicha();
        return true;
    }

    // Tocar no botão "Fichas" abre a lista; na dica do START, começa.
    function onTap(evento) {
        if (!Toque.ligado()) {
            return true;
        }
        var xy = evento.getCoordinates();
        if (Tela.alvoEm(xy[0], xy[1]) == Tela.A_FICHAS) {
            view.escolherFicha();
        } else if (Tela.dicaEm(xy[0], xy[1]) == Tela.START) {
            comecar();
        }
        return true;
    }

    // Deslizar para cima ou para baixo vira a página, como DOWN e UP.
    function onSwipe(evento) {
        var direcao = evento.getDirection();
        if (direcao != WatchUi.SWIPE_UP && direcao != WatchUi.SWIPE_DOWN) {
            return false;
        }
        if (Toque.ligado()) {
            if (view.paginas() > 1) {
                folheio.virar(view, direcao == WatchUi.SWIPE_UP ? 1 : -1);
            } else {
                view.escolherFicha();
            }
        }
        return true;
    }

    // O dedo arrastando leva a página junto (Folheio).
    function onDrag(evento) {
        var xy = evento.getCoordinates();
        var tipo = evento.getType();
        var comecou = tipo == WatchUi.DRAG_TYPE_START || origem == null;
        if (comecou) {
            origem = xy;
        }
        var andou = [xy[0] - origem[0], origem[1] - xy[1]];
        var acabou = tipo == WatchUi.DRAG_TYPE_STOP;
        var levando = folheio.arrasto(view, comecou, acabou, andou, Toque.ligado() && view.paginas() > 1);
        if (acabou) {
            origem = null;
        }
        return levando;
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
