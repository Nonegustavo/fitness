import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// O treino em andamento, numa tela só que muda com a fase: a série, a prancha contando, o registro
// da série que acabou, o descanso e o fim. Os botões seguem o costume da musculação do Garmin, e o
// ícone ao lado de cada um diz o que ele faz na tela. Cada uma dessas é uma cena, e a tela passa de
// uma para outra deslizando (Troca): de pé entre as páginas, de lado entre as fases.
//
// Botões:
//   série:    BACK (LAP) conclui (na prancha, começa a contar) · START abre o menu · UP/DOWN trocam de tela
//   prancha:  BACK para antes
//   registro: (logo depois do BACK, com o descanso já contando) UP/DOWN ajustam o valor em destaque ·
//             START vai para o próximo (carga, repetições, RIR) e fecha no último · BACK fecha.
//             Parado por uns segundos com série para fazer, fecha sozinho
//   descanso: BACK começa a próxima série · START abre o menu · UP/DOWN trocam de tela
//   resumo:   (UP/DOWN) uma tela por exercício, com todas as séries, as cargas e o 1RM estimado
//   fim:      UP/DOWN o esforço do treino · START salva · BACK volta ao treino, se sobrou série
//   menu:     parar treino (retomar, salvar, descartar), editar a última série, mais 15 s de
//             descanso, pular série, trocar exercício, toque na tela (ligar e desligar)
//
// Toque (TreinoDelegate, mais abaixo):
//   em toda tela: tocar na dica de um botão vale como apertar o botão, menos onde o BACK conclui a
//             série, para a prancha ou começa a próxima: isso é só do botão, para um esbarrão não contar
//   série, prancha, descanso e resumo: arrastar o dedo para cima ou para baixo leva a página junto, e
//             ela passa ao soltar (ou volta, se o dedo andou pouco); deslizar faz o mesmo de uma vez
//   registro: tocar num cartão o põe em destaque · arrastar o dedo para cima ou para baixo muda o valor ·
//             deslizar para a direita fecha
//   descanso: o botão "+15 s"
//   fim:      arrastar o dedo muda o esforço · deslizar para a direita volta ao treino
//   "Toque na tela", no menu, desliga tudo isso.
class TreinoView extends WatchUi.View {

    var troca;
    // A cena desenhada da última vez: [tipo, exercício, série, página, campos do registro, campo em
    // destaque]. null quando a tela acabou de aparecer: não há de onde trocar.
    var ultima = null;
    // A próxima troca de fase volta (a tela nova entra pela esquerda), em vez de avançar.
    var paraTras = false;
    // O dedo levando a página: +1 para a próxima, -1 para a anterior; 0 sem dedo.
    var dedo = 0;

    function initialize() {
        View.initialize();
        troca = new Troca();
    }

    function treino() {
        return app().treino;
    }

    // A tela voltou (de um menu, por exemplo): o que ela mostrar agora entra sem deslizar.
    function onShow() {
        ultima = null;
    }

    // Com um menu por cima, o que esta tela tinha para tocar deixa de valer.
    function onHide() {
        Tela.esquecer();
        troca.acabar();
        ultima = null;
        dedo = 0;
    }

    function onUpdate(dc) {
        var t = treino();
        Tela.preparar(dc);
        if (t == null) {
            return;
        }
        var agora = cenaDaPagina(t, t.pagina);
        var virou = t.virou;
        t.virou = 0;
        if (dedo != 0 && !paginavel(agora)) {
            // A tela deixou de ter páginas com o dedo nela (um botão no meio do arrasto): o dedo
            // larga, e a tela nova entra sem deslizar.
            dedo = 0;
            troca.acabar();
            ultima = null;
        }
        if (dedo != 0) {
            // O dedo leva a página: as duas cenas seguem o que o treino é agora.
            troca.sai = agora;
            troca.entra = cenaDaPagina(t, t.paginaVizinha(dedo));
        } else if (ultima != null && !mesma(ultima, agora)) {
            // De pé quando só a página virou; de lado quando a fase mudou.
            var dePe = virou != 0 && paginavel(ultima) && paginavel(agora);
            troca.comecar(ultima, agora, dePe, dePe ? virou : (paraTras ? -1 : 1));
        }
        paraTras = false;
        ultima = agora;
        if (!troca.desenhar(dc, self)) {
            desenharCena(dc, agora);
        }
        // O indicador de páginas fica no lugar enquanto as telas passam.
        if (paginavel(agora)) {
            paginas(dc, t);
        }
    }

    // ------------------------------------------------------------ as cenas

    // A cena que uma página mostra agora (a 0 é a do treino; as outras, o resumo de um exercício).
    function cenaDaPagina(t, pagina) {
        if (t.registrando()) {
            var u = t.estado["ultima"];
            return ["registro", u[0], u[1], 0, t.campos, t.campoAtual];
        }
        var fase = t.estado["fase"];
        if (fase.equals("fim") || t.exercicio() == null) {
            return ["fim", -1, -1, 0, null, 0];
        }
        if (pagina > 0) {
            return ["resumo", t.exercicioDe(pagina), -1, pagina, null, 0];
        }
        var tipo = fase.equals("descanso") ? "descanso" : (fase.equals("tempo") ? "tempo" : "serie");
        return [tipo, t.atual, t.serieAberta(t.atual), 0, null, 0];
    }

    function mesma(a, b) {
        return a[0].equals(b[0]) && a[1] == b[1] && a[2] == b[2] && a[3] == b[3];
    }

    // As cenas que têm páginas (UP/DOWN e o dedo): todas, menos o registro e o fim.
    function paginavel(cena) {
        return !cena[0].equals("registro") && !cena[0].equals("fim");
    }

    // Desenha uma cena, a de agora ou a que está saindo (com o treino já adiante).
    function desenharCena(dc, cena) {
        var t = treino();
        if (t == null) {
            return;
        }
        var tipo = cena[0];
        if (tipo.equals("registro")) {
            desenharRegistro(dc, t, cena);
        } else if (tipo.equals("fim")) {
            desenharFim(dc, t);
        } else if (tipo.equals("resumo")) {
            desenharResumo(dc, t, cena[1]);
        } else if (tipo.equals("descanso")) {
            desenharDescanso(dc, t, cena[1], cena[2]);
        } else if (tipo.equals("tempo")) {
            desenharTempo(dc, t, cena[1], cena[2]);
        } else {
            desenharSerie(dc, t, cena[1], cena[2]);
        }
    }

    // ------------------------------------------------------------ a página com o dedo

    // O dedo leva a página: para a próxima (sinal 1) ou a anterior (-1), na medida de quanto (0 a 1).
    function seguirDedo(sinal, quanto) {
        var t = treino();
        if (t == null) {
            return;
        }
        var agora = cenaDaPagina(t, t.pagina);
        if (!paginavel(agora)) {
            soltarDedo(false);
            return;
        }
        dedo = sinal;
        troca.seguir(agora, cenaDaPagina(t, t.paginaVizinha(sinal)), sinal, quanto);
        t.paginasDesde = System.getTimer();
        WatchUi.requestUpdate();
    }

    // O dedo saiu: a página passa (trocou) ou volta para o lugar.
    function soltarDedo(trocou) {
        var t = treino();
        if (dedo == 0) {
            return;
        }
        var sinal = dedo;
        dedo = 0;
        if (trocou && t != null) {
            t.mudarPagina(sinal);
            t.virou = 0;
            ultima = cenaDaPagina(t, t.pagina);
        }
        if (troca.emCurso()) {
            troca.soltar(trocou);
        }
        WatchUi.requestUpdate();
    }

    // UP/DOWN ou um deslize: a página vira de uma vez, deslizando.
    function virarPagina(sinal) {
        var t = treino();
        if (t != null) {
            t.mudarPagina(sinal);
            WatchUi.requestUpdate();
        }
    }

    // ------------------------------------------------------------ o que várias cenas têm

    // Em cima: o tempo de treino e a FC.
    function topo(dc, t) {
        var fonte = Graphics.FONT_XTINY;
        var tempo = Texto.relogio(Time.now().value() - t.estado["inicio"]);
        var info = Activity.getActivityInfo();
        var fc = info != null ? info.currentHeartRate : null;
        if (fc == null) {
            Tela.texto(dc, 58, fonte, tempo, Cores.TINTA2);
            return;
        }
        var bpm = fc.format("%d");
        var y = Tela.p(58);
        var doTempo = Tela.largura(dc, fonte, tempo) + Tela.p(16);
        var doIcone = Tela.larguraDoIcone(dc, Icones.CORACAO) + Tela.p(4);
        var x = (dc.getWidth() - doTempo - doIcone - Tela.largura(dc, fonte, bpm)) / 2;
        Tela.textoEm(dc, x, y, fonte, tempo, Cores.TINTA2, Tela.ESQUERDA);
        Tela.icone(dc, x + doTempo, y, Icones.CORACAO, Cores.CRITICO, Tela.ESQUERDA);
        Tela.textoEm(dc, x + doTempo + doIcone, y, fonte, bpm, Cores.TINTA2, Tela.ESQUERDA);
    }

    // O indicador de páginas, por uns segundos depois de trocar de tela e ao abrir o treino.
    function paginas(dc, t) {
        if (t.paginasDesde == null) {
            return;
        }
        var passou = System.getTimer() - t.paginasDesde;
        if (passou >= 0 && passou < Config.PAGINAS_A_VISTA * 1000) {
            Tela.paginas(dc, t.paginas(), t.pagina);
        }
    }

    // O que a ficha pede, com o meio em y, na forma mais completa que couber em `maxima` (medida de
    // 416): "Ficha 8-12 · 28 kg" ou "Ficha 8-12 reps". O hífen, e não o travessão: a letra do relógio
    // tem com certeza o que é do teclado e as letras acentuadas, e do resto não há como saber daqui.
    function alvo(dc, y, e, s, maxima) {
        var pedido = s["alvo"];
        if (pedido == null || pedido["reps"] == null) {
            return;
        }
        var faixa = "Ficha " + pedido["reps"];
        if (pedido["repsMax"] != null) {
            faixa = faixa + "-" + pedido["repsMax"];
        }
        var texto = faixa + " reps";
        if (pedido["weightKg"] != null && e["tipo"].equals("peso")) {
            var comCarga = faixa + " · " + Texto.peso(pedido["weightKg"]) + " kg";
            if (dc.getTextWidthInPixels(comCarga, Graphics.FONT_XTINY) <= Tela.p(maxima)) {
                texto = comCarga;
            }
        }
        Tela.texto(dc, y, Graphics.FONT_XTINY, texto, Cores.APAGADO);
    }

    // "1RM 41,3" com o meio em y e, quando há com o que comparar (sobe diferente de 0), a seta: acima
    // ou abaixo da mesma série na última vez.
    function linhaDoRm(dc, y, rm, sobe) {
        var fonte = Graphics.FONT_XTINY;
        var valor = Texto.decimo(rm);
        var doRotulo = dc.getTextWidthInPixels("1RM", fonte) + Tela.p(8);
        var doValor = dc.getTextWidthInPixels(valor, fonte);
        var x = (dc.getWidth() - doRotulo - doValor - (sobe != 0 ? Tela.p(20) : 0)) / 2;
        Tela.textoEm(dc, x, Tela.p(y), fonte, "1RM", Cores.APAGADO, Tela.ESQUERDA);
        Tela.textoEm(dc, x + doRotulo, Tela.p(y), fonte, valor, Cores.TINTA, Tela.ESQUERDA);
        if (sobe != 0) {
            Tela.seta(dc, x + doRotulo + doValor + Tela.p(13), Tela.p(y), sobe > 0, sobe > 0 ? Cores.ACENTO : Cores.CRITICO);
        }
    }

    // O tempo que falta, nos algarismos grandes do relógio: no maior tamanho que couber em `maxima`
    // (medida de 416).
    function contagem(dc, y, segundos, cor, maxima) {
        var texto = Texto.relogio(segundos);
        var fonte = Tela.cabe(dc, texto, [Graphics.FONT_NUMBER_THAI_HOT, Graphics.FONT_NUMBER_HOT, Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_NUMBER_MILD], Tela.p(maxima));
        Tela.texto(dc, y, fonte, texto, cor);
    }

    // ------------------------------------------------------------ a série a fazer

    function desenharSerie(dc, t, i, j) {
        var e = t.exercicios()[i];
        var s = j >= 0 ? e["series"][j] : null;
        Tela.anelDoTreino(dc, t.progressos(), i);
        topo(dc, t);
        var linhas = Tela.nome(dc, e["nome"], 112, 264, true);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        if (s == null) {
            return;
        }
        var aq = s["aq"] == true;
        var cor = aq ? Cores.ALERTA : Cores.ACENTO;
        Tela.rotulo(dc, linhas > 1 ? 174 : 160, t.rotulo(i, j), cor, cor);

        var tipo = e["tipo"];
        if (tipo.equals("peso")) {
            numeros(dc, 238, Texto.peso(s["peso"]), "kg", Texto.numero(s["reps"]), "reps");
        } else if (tipo.equals("tempo")) {
            numeros(dc, 238, Texto.numero(s["tempo"]), "segundos", null, null);
        } else {
            numeros(dc, 238, Texto.numero(s["reps"]), "reps", null, null);
        }

        // Embaixo, a meta e o 1RM estimado da série. A meta é a carga sugerida, quando a última vez diz
        // que é hora de subir (com as repetições que, na carga nova, chegam ao 1RM da última vez);
        // senão, o que a ficha pede.
        var sugestao = aq ? null : e["sugestao"];
        var meta = e["sugestaoReps"];
        if (sugestao != null && (s["peso"] == null || s["peso"] < sugestao)) {
            Tabela.subir(dc, 331, e, Tela.larguraEm(319, 343));
        } else if (sugestao != null && meta != null && s["peso"] - sugestao < 0.01) {
            Tela.comIcone(dc, 331, Icones.SUBIR, Graphics.FONT_XTINY, "meta: " + meta + (meta == 1 ? " rep" : " reps"), Cores.ALERTA);
        } else {
            alvo(dc, 331, e, s, Tela.larguraEm(319, 343));
        }
        var rm = Rm.daSerie(e, s);
        if (rm != null) {
            linhaDoRm(dc, 363, rm, 0);
        }
        if (tipo.equals("tempo")) {
            botoesDoTempo(dc);
        }
        Tela.dica(dc, Tela.BACK, tipo.equals("tempo") ? Icones.TEMPO : Icones.CERTO, Cores.ACENTO);
    }

    // Com o toque ligado, "-5 s" e "+5 s" embaixo: o tempo da série por tempo, antes de começar e
    // enquanto conta. O hífen, e não o sinal de menos: a letra do relógio tem com certeza o do teclado.
    function botoesDoTempo(dc) {
        if (Toque.ligado()) {
            var passo = Config.PASSO_TEMPO.format("%d") + " s";
            Tela.parDeBotoes(dc, 352, "-" + passo, Tela.A_MENOS_TEMPO, "+" + passo, Tela.A_MAIS_TEMPO);
        }
    }

    // Carga e repetições, ou um número só (b null), nos algarismos grandes do relógio, com a unidade
    // embaixo: no maior tamanho em que couberem entre as dicas dos botões.
    function numeros(dc, y, a, unidadeA, b, unidadeB) {
        var fontes = [Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_NUMBER_MILD, Graphics.FONT_LARGE, Graphics.FONT_MEDIUM];
        var fonte = null;
        var vao = 0;
        var doA = 0;
        var doB = 0;
        for (var k = 0; k < fontes.size(); k++) {
            fonte = fontes[k];
            vao = b != null ? Tela.p(k == 0 ? 54 : 46) : 0;
            doA = dc.getTextWidthInPixels(a, fonte);
            doB = b != null ? dc.getTextWidthInPixels(b, fonte) : 0;
            if (doA + vao + doB <= Tela.p(292)) {
                break;
            }
        }
        var x = (dc.getWidth() - doA - vao - doB) / 2;
        if (doA + vao + doB > Tela.p(262)) {
            // Um pouco para a esquerda, para a unidade não encostar na dica do BACK.
            x -= Tela.p(10);
        }
        // A unidade vai logo abaixo dos algarismos, que assentam na linha de base da letra.
        var yDaUnidade = Tela.p(y) + Tela.base(fonte) + Tela.p(22);
        numero(dc, x + doA / 2, Tela.p(y), yDaUnidade, fonte, a, unidadeA);
        if (b != null) {
            Tela.textoEm(dc, x + doA + vao / 2, Tela.p(y), Graphics.FONT_TINY, "×", Cores.APAGADO, Tela.CENTRO);
            numero(dc, x + doA + vao + doB / 2, Tela.p(y), yDaUnidade, fonte, b, unidadeB);
        }
    }

    function numero(dc, x, y, yDaUnidade, fonte, valor, unidade) {
        Tela.textoEm(dc, x, y, fonte, valor, Cores.TINTA, Tela.CENTRO);
        Tela.textoEm(dc, x, yDaUnidade, Graphics.FONT_XTINY, unidade, Cores.APAGADO, Tela.CENTRO);
    }

    // A prancha contando.
    function desenharTempo(dc, t, i, j) {
        var e = t.exercicios()[i];
        var total = t.estado["fimTempo"] - t.estado["inicioTempo"];
        var falta = t.estado["fimTempo"] - Time.now().value();
        if (falta < 0) {
            falta = 0;
        }
        Tela.anelDaContagem(dc, total > 0 ? 1.0 - falta.toFloat() / total : 1.0, 12, Cores.ACENTO);
        Tela.rotulo(dc, 62, t.rotulo(i, j), Cores.ACENTO, Cores.ACENTO);
        Tela.nomeNumaLinha(dc, e["nome"], 106, 250);
        contagem(dc, 206, falta, Cores.TINTA, 270);
        Tela.texto(dc, 300, Graphics.FONT_XTINY, "de " + Texto.relogio(total), Cores.APAGADO);
        botoesDoTempo(dc);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        Tela.dica(dc, Tela.BACK, Icones.CERTO, Cores.ACENTO);
    }

    // ------------------------------------------------------------ o registro da série que acabou

    function desenharRegistro(dc, t, cena) {
        var i = cena[1];
        var j = cena[2];
        var campos = cena[4];
        var campoAtual = cena[5];
        var e = t.exercicios()[i];
        var s = e["series"][j];

        // O descanso já está contando: o anel e o tempo dele ficam à vista.
        if (t.estado["fase"].equals("descanso")) {
            var falta = t.faltaDescanso();
            var cor = falta <= Config.AVISO_ANTES ? Cores.ALERTA : Cores.ACENTO;
            Tela.anelDaContagem(dc, t.fracaoDescanso(), 8, cor);
            Tela.comIcone(dc, 50, Icones.TEMPO, Graphics.FONT_TINY, Texto.relogio(falta), cor);
        } else {
            Tela.anelDoTreino(dc, t.progressos(), i);
            topo(dc, t);
        }
        var linhas = Tela.nome(dc, e["nome"], 97, 262, false);
        // "SÉRIE 2/4 FEITA"; um rótulo comprido ("AQUECIMENTO FEITO") bateria na dica do START, e fica
        // sem o fim.
        var rotulo = t.rotulo(i, j);
        var feita = rotulo + (s["aq"] == true ? " FEITO" : " FEITA");
        if (Tela.largura(dc, Graphics.FONT_XTINY, feita) <= Tela.p(236)) {
            rotulo = feita;
        }
        Tela.rotulo(dc, linhas > 1 ? 146 : 138, rotulo, Cores.TINTA2, Cores.ACENTO);

        // Um cartão por valor; o que UP, DOWN e o dedo mudam fica em destaque.
        var n = campos.size();
        var valores = [];
        for (var k = 0; k < n; k++) {
            var campo = campos[k];
            valores.add(campo.equals("peso") ? Texto.peso(s["peso"]) : Texto.numero(s[campo]));
        }
        // Na maior letra em que os cartões cabem entre as dicas dos botões.
        var fontes = [Graphics.FONT_LARGE, Graphics.FONT_MEDIUM, Graphics.FONT_SMALL, Graphics.FONT_TINY];
        var fonte = null;
        var larguras = null;
        var vao = Tela.p(8);
        for (var k = 0; k < fontes.size(); k++) {
            fonte = fontes[k];
            larguras = cartoes(dc, valores, fonte, 24, k == 0 ? 84 : 70);
            if (soma(larguras) + vao * (n - 1) <= Tela.p(300)) {
                break;
            }
        }
        var topoDoCartao = Tela.p(168);
        var alto = Tela.p(100);
        var x = (dc.getWidth() - soma(larguras) - vao * (n - 1)) / 2;
        for (var k = 0; k < n; k++) {
            var foco = k == campoAtual;
            var l = larguras[k];
            var meio = x + l / 2;
            if (foco) {
                Tela.cartaoEmFoco(dc, x, topoDoCartao, l, alto, Tela.p(22));
            } else {
                Tela.caixa(dc, x, topoDoCartao, l, alto, Tela.p(22), Cores.CARTAO);
            }
            Tela.textoEm(dc, meio, Tela.p(205), fonte, valores[k], foco ? Cores.ACENTO : Cores.TINTA, Tela.CENTRO);
            Tela.textoEm(dc, meio, Tela.p(246), Graphics.FONT_XTINY, unidade(campos[k]), foco ? Cores.ACENTO : Cores.APAGADO, Tela.CENTRO);
            // O toque pega o cartão com folga: até o meio do vão e um pouco acima. Abaixo não, que é
            // onde ficam as dicas do DOWN e do BACK.
            Tela.alvo(k, x - vao / 2, topoDoCartao - Tela.p(14), l + vao, alto + Tela.p(14));
            x += l + vao;
        }

        // Embaixo, o 1RM estimado do que foi feito, com a seta (acima ou abaixo da mesma série na
        // última vez) e o de antes; numa série sem 1RM (aquecimento, sem carga), o que a ficha pede.
        var rm = Rm.daSerie(e, s);
        if (rm != null) {
            linhaDoRm(dc, 308, rm, Rm.tendencia(s, rm));
            if (s["ant"] != null) {
                Tela.texto(dc, 342, Graphics.FONT_XTINY, "antes " + Texto.decimo(s["ant"]), Cores.APAGADO);
            }
        } else {
            alvo(dc, 316, e, s, Tela.larguraEm(304, 328));
        }
        Tela.dica(dc, Tela.START, campoAtual == n - 1 ? Icones.CERTO : Icones.SEGUINTE, Cores.ACENTO);
        Tela.dica(dc, Tela.UP, Icones.MAIS, Cores.TINTA);
        Tela.dica(dc, Tela.DOWN, Icones.MENOS, Cores.TINTA);
        Tela.dica(dc, Tela.BACK, Icones.SAIR, Cores.TINTA2);
    }

    function unidade(campo) {
        if (campo.equals("peso")) {
            return "kg";
        }
        if (campo.equals("reps")) {
            return "reps";
        }
        return campo.equals("tempo") ? "seg" : "RIR";
    }

    // A largura do cartão de cada valor, em pontos.
    function cartoes(dc, valores, fonte, folga, minima) {
        var larguras = [];
        for (var k = 0; k < valores.size(); k++) {
            var l = dc.getTextWidthInPixels(valores[k], fonte) + Tela.p(folga);
            larguras.add(l < Tela.p(minima) ? Tela.p(minima) : l);
        }
        return larguras;
    }

    function soma(numeros) {
        var total = 0;
        for (var k = 0; k < numeros.size(); k++) {
            total += numeros[k];
        }
        return total;
    }

    // ------------------------------------------------------------ o descanso

    function desenharDescanso(dc, t, i, j) {
        var falta = t.faltaDescanso();
        var acabando = falta <= Config.AVISO_ANTES;
        Tela.anelDaContagem(dc, t.fracaoDescanso(), 12, acabando ? Cores.ALERTA : Cores.ACENTO);
        // Com o toque ligado, embaixo vai o botão de mais descanso, e o resto sobe um pouco.
        var toque = Toque.ligado();
        var sobe = toque ? 12 : 0;
        Tela.rotulo(dc, 58 - sobe / 3, "DESCANSO", Cores.TINTA2, null);
        contagem(dc, 130 - sobe / 2, falta, acabando ? Cores.ALERTA : Cores.TINTA, 240);

        var e = t.exercicios()[i];
        var s = j >= 0 ? e["series"][j] : null;
        if (s != null) {
            var rotulo = "A SEGUIR · " + t.rotulo(i, j);
            if (Tela.largura(dc, Graphics.FONT_XTINY, rotulo) > Tela.p(286)) {
                rotulo = t.rotulo(i, j);
            }
            Tela.rotulo(dc, 216 - sobe, rotulo, Cores.TINTA2, s["aq"] == true ? Cores.ALERTA : Cores.ACENTO);
            Tela.nome(dc, e["nome"], 262 - sobe, 268, false);
            valores(dc, 330 - sobe, e, s);
        }
        if (toque) {
            Tela.botaoDeToque(dc, 366, null, "+" + Config.MAIS_DESCANSO + " s", Tela.A_MAIS);
        }
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        Tela.dica(dc, Tela.BACK, Icones.PULAR, Cores.ACENTO);
    }

    // "30 kg × 10", "12 reps" ou "60 seg", numa linha: os números maiores, e as unidades na linha de
    // base deles.
    function valores(dc, y, e, s) {
        var tipo = e["tipo"];
        var partes;
        if (tipo.equals("peso")) {
            partes = [Texto.peso(s["peso"]), "kg", "×", Texto.numero(s["reps"])];
        } else if (tipo.equals("tempo")) {
            partes = [Texto.numero(s["tempo"]), "seg"];
        } else {
            partes = [Texto.numero(s["reps"]), "reps"];
        }
        var grande = Graphics.FONT_SMALL;
        var pequena = Graphics.FONT_XTINY;
        var vao = Tela.p(8);
        var total = vao * (partes.size() - 1);
        for (var k = 0; k < partes.size(); k++) {
            total += dc.getTextWidthInPixels(partes[k], k == 0 || k == 3 ? grande : pequena);
        }
        var desce = Tela.base(grande) - Tela.base(pequena);
        var x = (dc.getWidth() - total) / 2;
        for (var k = 0; k < partes.size(); k++) {
            var numero = k == 0 || k == 3;
            var fonte = numero ? grande : pequena;
            Tela.textoEm(dc, x, Tela.p(y) + (numero ? 0 : desce), fonte, partes[k], numero ? Cores.TINTA : Cores.APAGADO, Tela.ESQUERDA);
            x += dc.getTextWidthInPixels(partes[k], fonte) + vao;
        }
    }

    // ------------------------------------------------------------ o resumo de um exercício (UP/DOWN)

    // Todas as séries e cargas de um exercício numa tela, com o 1RM estimado de cada uma: as feitas com
    // o que foi feito, as outras com o que está previsto (a última vez), para planejar a progressão.
    function desenharResumo(dc, t, i) {
        var ex = t.exercicios();
        var ehAtual = i == t.atual;
        Tela.anelDoTreino(dc, t.progressos(), i);
        var rotulo = (i + 1) + "/" + ex.size();
        if (ehAtual && Tela.largura(dc, Graphics.FONT_XTINY, rotulo + " · ATUAL") <= Tela.p(176)) {
            rotulo = rotulo + " · ATUAL";
        }
        Tela.rotulo(dc, 54, rotulo, ehAtual ? Cores.ACENTO : Cores.TINTA2, ehAtual ? Cores.ACENTO : null);
        Tabela.exercicio(dc, ex[i], ehAtual ? t.serieAberta(i) : -1, true);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        dicaDoBack(dc, t);
    }

    // No resumo, BACK faz o mesmo que na tela do treino: o ícone é o da fase.
    function dicaDoBack(dc, t) {
        var fase = t.estado["fase"];
        var icone = Icones.CERTO;
        if (fase.equals("descanso")) {
            icone = Icones.PULAR;
        } else if (fase.equals("serie") && t.exercicio() != null && t.exercicio()["tipo"].equals("tempo")) {
            icone = Icones.TEMPO;
        }
        Tela.dica(dc, Tela.BACK, icone, Cores.ACENTO);
    }

    // ------------------------------------------------------------ o fim

    function desenharFim(dc, t) {
        var esforco = t.estado["esforco"];
        var cor = esforco == null || esforco < 7 ? Cores.ACENTO : (esforco < 9 ? Cores.ALERTA : Cores.CRITICO);
        // O esforço também no contorno: dez pedaços.
        for (var k = 0; k < 10; k++) {
            Tela.arco(dc, Tela.FORA - 6, 12, k * 36 + 3, k * 36 + 33, esforco != null && k < esforco ? cor : Cores.TRILHO);
        }
        var sobrou = t.proximoDepoisDe(-1) >= 0;
        Tela.rotulo(dc, 60, sobrou ? "SALVAR?" : "CONCLUÍDO", Cores.TINTA2, null);

        // O treino em números: duração, séries de trabalho e volume, como o NoneFit conta.
        var totais = t.totais();
        var segundos = Time.now().value() - t.estado["inicio"];
        var colunas = [[Texto.duracao(segundos), segundos < 3600 ? "min" : "tempo"], [totais[0].format("%d"), totais[0] == 1 ? "série" : "séries"]];
        if (totais[1] > 0) {
            var toneladas = totais[1] >= 10000;
            colunas.add([toneladas ? Texto.peso(Math.round(totais[1] / 100.0) / 10.0) : Texto.milhar(totais[1]), toneladas ? "t" : "kg"]);
        }
        // Um pouco para a esquerda do meio: à direita fica a dica do START.
        var xs = colunas.size() == 2 ? [148, 256] : [104, 196, 286];
        for (var k = 0; k < colunas.size(); k++) {
            Tela.textoEm(dc, Tela.p(xs[k]), Tela.p(107), Graphics.FONT_TINY, colunas[k][0], Cores.TINTA, Tela.CENTRO);
            Tela.textoEm(dc, Tela.p(xs[k]), Tela.p(140), Graphics.FONT_XTINY, colunas[k][1], Cores.APAGADO, Tela.CENTRO);
        }

        Tela.rotulo(dc, 192, "ESFORÇO", Cores.TINTA2, cor);
        if (esforco == null) {
            Tela.texto(dc, 256, Graphics.FONT_LARGE, "-", Cores.APAGADO);
        } else {
            Tela.texto(dc, 256, Graphics.FONT_NUMBER_MEDIUM, esforco.format("%d"), cor);
        }
        Tela.texto(dc, 330, Graphics.FONT_XTINY, esforco == null ? "de 1 a 10" : Texto.esforco(esforco), Cores.TINTA2);
        Tela.dica(dc, Tela.START, Icones.CERTO, Cores.ACENTO);
        Tela.dica(dc, Tela.UP, Icones.MAIS, Cores.TINTA);
        Tela.dica(dc, Tela.DOWN, Icones.MENOS, Cores.TINTA);
        if (sobrou) {
            Tela.dica(dc, Tela.BACK, Icones.VOLTAR, Cores.TINTA2);
        }
    }
}

class TreinoDelegate extends WatchUi.BehaviorDelegate {

    var view;
    // O dedo arrastando: de onde saiu ([x, y]; null sem arrasto), quanto andou desde lá ([para a
    // direita, para cima]), quando chegou o último aviso (System.getTimer(); null, nenhum), se este
    // arrasto muda um valor (começou no registro ou no fim) e quantos passos já deu.
    var origem = null;
    var andou = [0, 0];
    var arrastouEm = null;
    var mudando = false;
    var passos = 0;
    // Fora do registro e do fim, o dedo leva a página.
    var folheio;

    function initialize(v) {
        BehaviorDelegate.initialize();
        view = v;
        folheio = new Folheio();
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

    // ------------------------------------------------------------ botões

    // START, UP e DOWN chegam por aqui, e não por onSelect, onNextPage e onPreviousPage: no relógio, um
    // toque em qualquer lugar da tela também chama onSelect, e um deslize, a troca de página. Sem tratar
    // essas, o relógio entrega o botão (aqui) ou o toque em si (onTap, onSwipe), e cada um faz o seu.
    function onKey(evento) {
        var tecla = evento.getKey();
        if (tecla == WatchUi.KEY_ENTER) {
            return selecionar();
        }
        if (tecla == WatchUi.KEY_UP || tecla == WatchUi.KEY_DOWN) {
            if (treino() == null) {
                return true;
            }
            if (!ajustando()) {
                // DOWN avança e UP volta, como nas telas do relógio.
                folheio.virar(view, tecla == WatchUi.KEY_DOWN ? 1 : -1);
            } else if (!dedo()) {
                // Se o relógio entregar o deslize como botão, o arrasto do dedo já mudou o valor.
                mudar(tecla == WatchUi.KEY_UP ? 1 : -1);
            }
            return true;
        }
        return false;
    }

    // START: no registro, o próximo valor; no fim, salva; no resto, o menu do treino.
    function selecionar() {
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

    // BACK é o LAP, e nunca sai do treino. Deslizar para a direita, o "voltar" do relógio, também chega
    // aqui: com o arrasto do dedo visto logo antes, não foi o botão, e só vale onde o BACK não é o LAP.
    function onBack() {
        if (treino() == null) {
            return false;
        }
        if (deslizouParaTras()) {
            if (Toque.ligado() && ajustando()) {
                voltar();
            }
            return true;
        }
        return voltar();
    }

    // O que o BACK faz: fecha o registro; conclui a série (na prancha, começa a contar ou para); no
    // descanso, começa a próxima; no fim, volta ao treino, se sobrou série. Onde ele volta (fecha o
    // registro, sai do fim), a tela nova entra pela esquerda.
    function voltar() {
        var t = treino();
        if (t == null) {
            return false;
        }
        var f = fase();
        if (t.registrando()) {
            view.paraTras = true;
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
                view.paraTras = true;
                t.retomar();
                t.irPara(proximo);
            }
        }
        WatchUi.requestUpdate();
        return true;
    }

    // UP/DOWN no registro e no fim: ajustam o valor.
    function mudar(sinal) {
        var t = treino();
        if (t == null) {
            return true;
        }
        if (t.registrando()) {
            t.ajustarRegistro(sinal);
        } else if (fase().equals("fim")) {
            t.ajustarEsforco(sinal);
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
        var menu = Menus.novo("TREINO");
        Menus.item(menu, "Parar", :parar, Icones.PARAR, null);
        if (t.ultimaSerie() != null) {
            Menus.item(menu, "Editar última série", :editar, Icones.EDITAR, null);
        }
        if (f.equals("descanso")) {
            Menus.item(menu, "Mais " + Config.MAIS_DESCANSO + " s", :mais, Icones.TEMPO, null);
        }
        // O tempo da série por tempo que está na vez (a fazer, a seguir no descanso ou contando).
        if (t.serieDeTempo()) {
            Menus.item(menu, "Série +" + Config.PASSO_TEMPO + " s", :maisTempo, Icones.MAIS, null);
            Menus.item(menu, "Série -" + Config.PASSO_TEMPO + " s", :menosTempo, Icones.MENOS, null);
        }
        if (f.equals("serie")) {
            Menus.item(menu, "Pular série", :pular, Icones.PULAR, null);
        }
        if (t.proximoDepoisDe(t.atual) >= 0) {
            Menus.item(menu, "Trocar exercício", :trocar, Icones.TROCAR, null);
        }
        if (System.getDeviceSettings().isTouchScreen) {
            Menus.interruptor(menu, "Toque na tela", :toque, Icones.TOQUE, Toque.permitido());
        }
        WatchUi.pushView(menu, new MenuTreinoDelegate(), WatchUi.SLIDE_UP);
    }

    // ------------------------------------------------------------ toque

    // Onde o dedo muda um valor: no registro e no fim. No resto, ele leva a página.
    function ajustando() {
        var t = treino();
        return t != null && (t.registrando() || fase().equals("fim"));
    }

    // O dedo arrastou agora há pouco.
    function dedo() {
        if (arrastouEm == null) {
            return false;
        }
        var passou = System.getTimer() - arrastouEm;
        return passou >= 0 && passou <= 700;
    }

    function deslizouParaTras() {
        return dedo() && andou[0] >= Tela.p(50) && andou[0] >= andou[1].abs();
    }

    // Um toque: num alvo da tela (um cartão do registro, o botão de mais descanso) ou na dica de um
    // botão, que vale como apertar o botão. A do BACK, só onde ele não é o LAP: fechar o registro e,
    // no fim, voltar ao treino.
    function onTap(evento) {
        var t = treino();
        if (t == null || !Toque.ligado()) {
            return true;
        }
        var xy = evento.getCoordinates();
        var alvo = Tela.alvoEm(xy[0], xy[1]);
        if (alvo == Tela.A_MAIS) {
            if (fase().equals("descanso")) {
                t.maisDescanso();
            }
        } else if (alvo == Tela.A_MENOS_TEMPO || alvo == Tela.A_MAIS_TEMPO) {
            var f = fase();
            if (!t.registrando() && (f.equals("serie") || f.equals("tempo"))) {
                t.ajustarTempo(alvo == Tela.A_MAIS_TEMPO ? 1 : -1);
            }
        } else if (alvo >= 0) {
            t.focarCampo(alvo);
        } else {
            var botao = Tela.dicaEm(xy[0], xy[1]);
            if (botao == Tela.START) {
                selecionar();
            } else if (botao == Tela.UP) {
                mudar(1);
            } else if (botao == Tela.DOWN) {
                mudar(-1);
            } else if (botao == Tela.BACK && ajustando()) {
                voltar();
            }
        }
        WatchUi.requestUpdate();
        return true;
    }

    // Um deslize. Para cima e para baixo: vira a página, como DOWN e UP (se o dedo já a levava, ela só
    // termina de passar); no registro e no fim, um passo no valor, se o relógio não avisou do arrasto
    // (que já mudou o valor). Para a direita, só chega aqui se o relógio não passou por onBack; vale o
    // mesmo de lá.
    function onSwipe(evento) {
        var t = treino();
        if (t == null || !Toque.ligado()) {
            return true;
        }
        var direcao = evento.getDirection();
        if (direcao == WatchUi.SWIPE_UP || direcao == WatchUi.SWIPE_DOWN) {
            var sinal = direcao == WatchUi.SWIPE_UP ? 1 : -1;
            if (!ajustando()) {
                folheio.virar(view, sinal);
            } else if (!dedo()) {
                mudar(sinal);
            }
        } else if (direcao == WatchUi.SWIPE_RIGHT && ajustando()) {
            voltar();
        }
        WatchUi.requestUpdate();
        return true;
    }

    // O dedo arrastando. No registro (o valor do cartão em que ele começou, ou o que está em destaque)
    // e no fim (o esforço), para cima aumenta e para baixo diminui, um passo a cada tanto de tela; a
    // conta é pela distância desde o começo, então vale mesmo que o relógio avise poucas vezes. Nas
    // outras telas, o dedo leva a página (Folheio). Em toda tela, fica anotado para onde o dedo foi: é
    // o que separa o deslize do botão BACK.
    function onDrag(evento) {
        var t = treino();
        if (t == null) {
            return false;
        }
        var xy = evento.getCoordinates();
        var tipo = evento.getType();
        var comecou = tipo == WatchUi.DRAG_TYPE_START || origem == null;
        arrastouEm = System.getTimer();
        if (comecou) {
            origem = xy;
            passos = 0;
            mudando = Toque.ligado() && ajustando();
            if (mudando && t.registrando()) {
                var alvo = Tela.alvoEm(xy[0], xy[1]);
                if (alvo >= 0 && alvo < t.campos.size()) {
                    t.focarCampo(alvo);
                    WatchUi.requestUpdate();
                }
            }
        }
        andou = [xy[0] - origem[0], origem[1] - xy[1]];
        // Só o arrasto de pé muda o valor: de lado é o "voltar" do relógio.
        if (mudando && ajustando() && andou[1].abs() >= andou[0].abs()) {
            var agora = (andou[1] / Tela.p(Config.PASSO_DO_DEDO)).toNumber();
            if (agora != passos) {
                t.arrastar(agora - passos);
                passos = agora;
                WatchUi.requestUpdate();
            }
        }
        var acabou = tipo == WatchUi.DRAG_TYPE_STOP;
        var levando = folheio.arrasto(view, comecou, acabou, andou, Toque.ligado() && !mudando && !ajustando());
        if (acabou) {
            origem = null;
            if (t.porSalvar) {
                t.salvarEstado();
            }
        }
        return mudando || levando;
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
            var menu = Menus.novo("TREINO PARADO");
            Menus.item(menu, "Retomar", :retomar, Icones.COMECAR, Cores.ACENTO);
            Menus.item(menu, "Salvar", :salvar, Icones.CERTO, null);
            Menus.item(menu, "Descartar", :descartar, Icones.APAGAR, Cores.CRITICO);
            WatchUi.switchToView(menu, new ParadoDelegate(), WatchUi.SLIDE_LEFT);
        } else if (id == :editar) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.abrirRegistro();
        } else if (id == :mais) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            if (t.estado["fase"].equals("descanso")) {
                t.maisDescanso();
            }
        } else if (id == :maisTempo || id == :menosTempo) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.ajustarTempo(id == :maisTempo ? 1 : -1);
        } else if (id == :pular) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            t.pularSerie();
        } else if (id == :toque) {
            // Fica no menu, como os interruptores do relógio.
            Toque.trocar();
            item.ligado = Toque.permitido();
        } else if (id == :trocar) {
            var lista = Menus.novo("EXERCÍCIO");
            var ex = t.exercicios();
            for (var i = 0; i < ex.size(); i++) {
                if (t.temAberta(i)) {
                    var ehAtual = i == t.atual;
                    Menus.item(lista, ex[i]["nome"], i, ehAtual ? Icones.COMECAR : Icones.HALTER, ehAtual ? Cores.ACENTO : null);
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
            var menu = Menus.novo("DESCARTAR?");
            Menus.item(menu, "Voltar", :nao, Icones.VOLTAR, null);
            Menus.item(menu, "Descartar", :sim, Icones.APAGAR, Cores.CRITICO);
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
// deixava o app sem abrir de novo). BACK e "Voltar" retomam o treino.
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
