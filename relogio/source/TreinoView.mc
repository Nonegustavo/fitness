import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// O treino em andamento, numa tela só que muda com a fase: a série, a prancha contando, o registro
// da série que acabou, o descanso e o fim. Os botões seguem o costume da musculação do Garmin, e a
// dica ao lado de cada um (um arco na borda, como as do relógio, e um ícone) diz o que ele faz na tela.
//
// Botões:
//   série:    BACK (LAP) conclui (na prancha, começa a contar) · START abre o menu · UP/DOWN trocam de tela
//   prancha:  BACK para antes
//   registro: (logo depois do BACK, com o descanso já contando) UP/DOWN ajustam o valor em destaque ·
//             START vai para o próximo (carga, repetições, RIR) e fecha no último · BACK fecha.
//             Parado por uns segundos com série para fazer, fecha sozinho
//   descanso: BACK começa a próxima série · START abre o menu · UP/DOWN trocam de tela
//   resumo:   (UP/DOWN) uma tela por exercício, com todas as séries e cargas
//   fim:      UP/DOWN o esforço do treino · START salva · BACK volta ao treino, se sobrou série
//   menu:     parar treino (retomar, salvar, descartar), editar a última série, mais 15 s de
//             descanso, pular série, trocar exercício, toque na tela (ligar e desligar)
//
// Toque (TreinoDelegate, mais abaixo):
//   em toda tela: tocar na dica de um botão vale como apertar o botão, menos onde o BACK conclui a
//             série, para a prancha ou começa a próxima: isso é só do botão, para um esbarrão não contar
//   série, prancha, descanso e resumo: deslizar para cima e para baixo troca de tela, como DOWN e UP
//   registro: tocar num cartão o põe em destaque · arrastar o dedo para cima ou para baixo muda o valor ·
//             deslizar para a direita fecha
//   descanso: o botão "+15 s"
//   fim:      arrastar o dedo muda o esforço · deslizar para a direita volta ao treino
//   "Toque na tela", no menu, desliga tudo isso.
class TreinoView extends WatchUi.View {

    function initialize() {
        View.initialize();
    }

    function treino() {
        return app().treino;
    }

    // Com um menu por cima, o que esta tela tinha para tocar deixa de valer.
    function onHide() {
        Tela.esquecer();
    }

    function onUpdate(dc) {
        var t = treino();
        Tela.preparar(dc);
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

    // Em cima: o tempo de treino e a FC.
    function topo(dc, t) {
        var tempo = Texto.relogio(Time.now().value() - t.estado["inicio"]);
        var info = Activity.getActivityInfo();
        var fc = info != null ? info.currentHeartRate : null;
        if (fc == null) {
            Tela.texto(dc, 44, Rez.Fonts.NomeMenor, tempo, Cores.TINTA2);
            return;
        }
        var bpm = fc.format("%d");
        var y = Tela.p(44);
        var doTempo = Tela.largura(dc, Rez.Fonts.NomeMenor, tempo) + Tela.p(18);
        var doIcone = Tela.largura(dc, Rez.Fonts.Icones, Icones.CORACAO) + Tela.p(4);
        var x = (dc.getWidth() - doTempo - doIcone - Tela.largura(dc, Rez.Fonts.NomeMenor, bpm)) / 2;
        Tela.textoEm(dc, x, y, Rez.Fonts.NomeMenor, tempo, Cores.TINTA2, Tela.ESQUERDA);
        Tela.textoEm(dc, x + doTempo, y, Rez.Fonts.Icones, Icones.CORACAO, Cores.CRITICO, Tela.ESQUERDA);
        Tela.textoEm(dc, x + doTempo + doIcone, y, Rez.Fonts.NomeMenor, bpm, Cores.TINTA2, Tela.ESQUERDA);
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

    // ------------------------------------------------------------ a série a fazer

    function desenharSerie(dc, t) {
        var e = t.exercicio();
        var s = t.serie();
        Tela.anelDoTreino(dc, t.progressos(), t.atual);
        topo(dc, t);
        paginas(dc, t);
        var linhas = Tela.nome(dc, e["nome"], 104, 276, true);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        if (s == null) {
            return;
        }
        var cor = s["aq"] ? Cores.ALERTA : Cores.ACENTO;
        Tela.rotulo(dc, linhas > 1 ? 168 : 156, t.rotuloDaSerie(), cor, cor);

        var tipo = e["tipo"];
        if (tipo.equals("peso")) {
            numeros(dc, 234, Texto.peso(s["peso"]), "kg", Texto.numero(s["reps"]), "reps");
        } else if (tipo.equals("tempo")) {
            numeros(dc, 234, Texto.numero(s["tempo"]), "segundos", null, null);
        } else {
            numeros(dc, 234, Texto.numero(s["reps"]), "reps", null, null);
        }

        // A carga sugerida, quando a última vez diz que é hora de subir; senão, o que a ficha pede.
        // Com ela vem a meta: as repetições que, na carga nova, passam o 1RM estimado da última vez.
        var sugestao = s["aq"] ? null : e["sugestao"];
        var meta = e["sugestaoReps"];
        if (sugestao != null && (s["peso"] == null || s["peso"] < sugestao)) {
            subir(dc, 334, Texto.peso(sugestao) + " kg" + (meta != null ? " × " + meta : ""));
        } else if (sugestao != null && meta != null && s["peso"] - sugestao < 0.01) {
            Tela.comIcone(dc, 334, Icones.SUBIR, Rez.Fonts.Texto, "meta: " + meta + (meta == 1 ? " rep" : " reps"), Cores.ALERTA);
        } else {
            var alvo = textoAlvo(e, s);
            if (alvo != null) {
                Tela.texto(dc, 334, Rez.Fonts.Texto, alvo, Cores.APAGADO);
            }
        }
        bolinhas(dc, 371, e["series"], t.serieAberta(t.atual));
        Tela.dica(dc, Tela.BACK, tipo.equals("tempo") ? Icones.TEMPO : Icones.CERTO, Cores.ACENTO);
    }

    // Carga e repetições, ou um número só (b null), em letra grande, com a unidade embaixo.
    function numeros(dc, y, a, unidadeA, b, unidadeB) {
        var id = Rez.Fonts.Grande;
        var vao = 62;
        if (b != null) {
            // Carga com vírgula ("52,5"): os dois mais juntos; de três algarismos ("102,5"), em letra menor.
            var doisJuntos = Tela.largura(dc, id, a) + Tela.largura(dc, id, b);
            if (doisJuntos + Tela.p(46) > Tela.p(316)) {
                id = Rez.Fonts.Media;
                vao = 54;
            } else if (doisJuntos + Tela.p(vao) > Tela.p(290)) {
                vao = 46;
            }
        }
        var doA = Tela.largura(dc, id, a);
        var doB = b != null ? Tela.largura(dc, id, b) + Tela.p(vao) : 0;
        var x = (dc.getWidth() - doA - doB) / 2;
        if (doA + doB > Tela.p(270)) {
            // Um pouco para a esquerda, para a unidade não encostar no ícone do BACK.
            x -= Tela.p(14);
        }
        numero(dc, x + doA / 2, y, id, a, unidadeA);
        if (b != null) {
            Tela.textoEm(dc, x + doA + Tela.p(vao) / 2, Tela.p(y + 4), Rez.Fonts.Titulo, "×", Cores.APAGADO, Tela.CENTRO);
            numero(dc, x + doA + (doB + Tela.p(vao)) / 2, y, id, b, unidadeB);
        }
    }

    function numero(dc, x, y, id, valor, unidade) {
        Tela.textoEm(dc, x, Tela.p(y), id, valor, Cores.TINTA, Tela.CENTRO);
        Tela.textoEm(dc, x, Tela.p(y + 58), Rez.Fonts.Texto, unidade, Cores.APAGADO, Tela.CENTRO);
    }

    function subir(dc, y, carga) {
        Tela.comIcone(dc, y, Icones.SUBIR, Rez.Fonts.Texto, "subir: " + carga, Cores.ALERTA);
    }

    // Uma bolinha por série do exercício: as feitas, a da vez (maior) e as que faltam.
    function bolinhas(dc, y, series, aberta) {
        var n = series.size();
        if (n < 2) {
            return;
        }
        var passo = n > 10 ? 210.0 / (n - 1) : 22.0;
        for (var j = 0; j < n; j++) {
            var cor = j == aberta ? Cores.TINTA : (series[j]["feito"] ? Cores.ACENTO : Cores.TRILHO_ATUAL);
            dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(Tela.p(208 + (j - (n - 1) / 2.0) * passo), Tela.p(y), Tela.p(j == aberta ? 7 : 5));
        }
    }

    // "Ficha 10-12 reps · 28 kg", quando a ficha pede um número.
    function textoAlvo(e, s) {
        var alvo = s["alvo"];
        if (alvo == null || alvo["reps"] == null) {
            return null;
        }
        var texto = "Ficha " + alvo["reps"];
        if (alvo["repsMax"] != null) {
            texto = texto + "–" + alvo["repsMax"];
        }
        if (alvo["weightKg"] != null && e["tipo"].equals("peso")) {
            return texto + " · " + Texto.peso(alvo["weightKg"]) + " kg";
        }
        return texto + " reps";
    }

    // A prancha contando.
    function desenharTempo(dc, t) {
        var e = t.exercicio();
        var total = t.estado["fimTempo"] - t.estado["inicioTempo"];
        var falta = t.estado["fimTempo"] - Time.now().value();
        Tela.anelDaContagem(dc, total > 0 ? 1.0 - falta.toFloat() / total : 1.0, 12, Cores.ACENTO);
        Tela.rotulo(dc, 62, t.rotuloDaSerie(), Cores.ACENTO, Cores.ACENTO);
        Tela.nome(dc, e["nome"], 114, 262, true);
        contagem(dc, 216, falta, Cores.TINTA);
        Tela.texto(dc, 306, Rez.Fonts.Texto, "de " + Texto.relogio(total), Cores.APAGADO);
        paginas(dc, t);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        Tela.dica(dc, Tela.BACK, Icones.CERTO, Cores.ACENTO);
    }

    // ------------------------------------------------------------ o registro da série que acabou

    function desenharRegistro(dc, t) {
        var e = t.ultimoExercicio();
        var s = t.ultimaSerie();

        // O descanso já está contando: o anel e o tempo dele ficam à vista.
        if (t.estado["fase"].equals("descanso")) {
            var falta = t.faltaDescanso();
            var cor = falta <= Config.AVISO_ANTES ? Cores.ALERTA : Cores.ACENTO;
            Tela.anelDaContagem(dc, t.fracaoDescanso(), 8, cor);
            Tela.comIcone(dc, 49, Icones.TEMPO, Rez.Fonts.Titulo, Texto.relogio(falta), cor);
        } else {
            Tela.anelDoTreino(dc, t.progressos(), t.estado["ultima"][0]);
            topo(dc, t);
        }
        Tela.nome(dc, e["nome"], 108, 262, false);
        Tela.rotulo(dc, 157, t.rotuloDaUltima() + (s["aq"] ? " FEITO" : " FEITA"), Cores.TINTA2, Cores.ACENTO);

        // Um cartão por valor; o que UP, DOWN e o dedo mudam fica em destaque.
        var n = t.campos.size();
        var valores = [];
        var id = Rez.Fonts.Media;
        for (var i = 0; i < n; i++) {
            var campo = t.campos[i];
            valores.add(campo.equals("peso") ? Texto.peso(s["peso"]) : Texto.numero(s[campo]));
        }
        var larguras = cartoes(dc, valores, id, 28, 84);
        if (soma(larguras) + Tela.p(8) * (n - 1) > Tela.p(316)) {
            id = Rez.Fonts.Titulo;
            larguras = cartoes(dc, valores, id, 18, 66);
        }
        var vao = Tela.p(8);
        var topoDoCartao = Tela.p(176);
        var alto = Tela.p(100);
        var x = (dc.getWidth() - soma(larguras) - vao * (n - 1)) / 2;
        for (var i = 0; i < n; i++) {
            var foco = i == t.campoAtual;
            var l = larguras[i];
            var meio = x + l / 2;
            dc.setColor(foco ? Cores.ACENTO : Cores.CARTAO, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x, topoDoCartao, l, alto, Tela.p(22));
            if (foco) {
                dc.setColor(Cores.ACENTO_FUNDO, Graphics.COLOR_TRANSPARENT);
                dc.fillRoundedRectangle(x + 3, topoDoCartao + 3, l - 6, alto - 6, Tela.p(22) - 3);
            }
            Tela.textoEm(dc, meio, Tela.p(216), id, valores[i], foco ? Cores.ACENTO : Cores.TINTA, Tela.CENTRO);
            Tela.textoEm(dc, meio, Tela.p(258), Rez.Fonts.Texto, unidade(t.campos[i]), foco ? Cores.ACENTO : Cores.APAGADO, Tela.CENTRO);
            // O toque pega o cartão com folga: até o meio do vão e um pouco acima. Abaixo não, que é
            // onde ficam as dicas do DOWN e do BACK.
            Tela.alvo(i, x - vao / 2, topoDoCartao - Tela.p(14), l + vao, alto + Tela.p(14));
            x += l + vao;
        }

        var alvo = textoAlvo(e, s);
        if (alvo != null) {
            Tela.texto(dc, 326, Rez.Fonts.Texto, alvo, Cores.APAGADO);
        }
        Tela.dica(dc, Tela.START, t.campoAtual == n - 1 ? Icones.CERTO : Icones.SEGUINTE, Cores.ACENTO);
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
    function cartoes(dc, valores, id, folga, minima) {
        var larguras = [];
        for (var i = 0; i < valores.size(); i++) {
            var l = Tela.largura(dc, id, valores[i]) + Tela.p(folga);
            larguras.add(l < Tela.p(minima) ? Tela.p(minima) : l);
        }
        return larguras;
    }

    function soma(numeros) {
        var total = 0;
        for (var i = 0; i < numeros.size(); i++) {
            total += numeros[i];
        }
        return total;
    }

    // ------------------------------------------------------------ o descanso

    function desenharDescanso(dc, t) {
        var falta = t.faltaDescanso();
        var acabando = falta <= Config.AVISO_ANTES;
        Tela.anelDaContagem(dc, t.fracaoDescanso(), 12, acabando ? Cores.ALERTA : Cores.ACENTO);
        // Com o toque ligado, embaixo vai o botão de mais descanso, e o resto sobe um pouco.
        var toque = Toque.ligado();
        var sobe = toque ? 8 : 0;
        Tela.rotulo(dc, 54 - sobe / 2, "DESCANSO", Cores.TINTA2, null);
        contagem(dc, 126 - sobe / 2, falta, acabando ? Cores.ALERTA : Cores.TINTA);

        var e = t.exercicio();
        var s = t.proximaSerie();
        if (e != null && s != null) {
            var rotulo = "A SEGUIR · " + t.rotuloDaSerie();
            if (Tela.largura(dc, Rez.Fonts.Rotulo, rotulo) > Tela.p(310)) {
                rotulo = t.rotuloDaSerie();
            }
            Tela.rotulo(dc, 209 - sobe, rotulo, Cores.TINTA2, s["aq"] ? Cores.ALERTA : Cores.ACENTO);
            Tela.nome(dc, e["nome"], 254 - sobe, 268, false);
            valores(dc, 322 - sobe, e, s);
        }
        if (toque) {
            Tela.botaoDeToque(dc, 364, null, "+" + Config.MAIS_DESCANSO + " s", Tela.A_MAIS);
        }
        paginas(dc, t);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        Tela.dica(dc, Tela.BACK, Icones.PULAR, Cores.ACENTO);
    }

    // O tempo que falta, na maior letra; de 10 minutos para cima, numa menor, para caber entre os botões.
    function contagem(dc, y, segundos, cor) {
        Tela.texto(dc, y, segundos < 600 ? Rez.Fonts.Gigante : Rez.Fonts.Grande, Texto.relogio(segundos), cor);
    }

    // "30 kg × 10", "12 reps" ou "60 seg", numa linha.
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
        var fontes = [Rez.Fonts.Titulo, Rez.Fonts.Texto, Rez.Fonts.Nome, Rez.Fonts.Titulo];
        var vao = Tela.p(8);
        var total = vao * (partes.size() - 1);
        for (var i = 0; i < partes.size(); i++) {
            total += Tela.largura(dc, fontes[i], partes[i]);
        }
        var x = (dc.getWidth() - total) / 2;
        for (var i = 0; i < partes.size(); i++) {
            // A unidade desce até a linha de baixo dos números.
            var yDela = i == 1 ? y + 11 : y + (i == 2 ? 3 : 0);
            Tela.textoEm(dc, x, Tela.p(yDela), fontes[i], partes[i], i == 1 || i == 2 ? Cores.APAGADO : Cores.TINTA, Tela.ESQUERDA);
            x += Tela.largura(dc, fontes[i], partes[i]) + vao;
        }
    }

    // ------------------------------------------------------------ o resumo de um exercício (UP/DOWN)

    // Todas as séries e cargas de um exercício numa tela: as feitas com o que foi feito, as outras com
    // o que está previsto (a última vez), para planejar a progressão.
    function desenharResumo(dc, t) {
        var i = t.exercicioDaPagina();
        var e = t.exercicios()[i];
        var series = e["series"];
        var ehAtual = i == t.atual;
        var aberta = ehAtual ? t.serieAberta(i) : -1;
        Tela.anelDoTreino(dc, t.progressos(), i);
        Tela.rotulo(dc, 42, (i + 1) + " DE " + t.exercicios().size() + (ehAtual ? " · ATUAL" : ""),
            ehAtual ? Cores.ACENTO : Cores.TINTA2, ehAtual ? Cores.ACENTO : null);

        // Até 8 linhas por tela; num exercício com mais séries, as que cercam a da vez.
        var n = series.size() > 8 ? 8 : series.size();
        var primeira = 0;
        if (series.size() > 8 && aberta > 5) {
            primeira = aberta - 5;
            if (primeira > series.size() - 8) {
                primeira = series.size() - 8;
            }
        }
        // Com muitas séries, o nome fica numa linha só, para elas terem espaço.
        var nome = e["nome"];
        if (n > 6) {
            nome = Tela.cortar(dc, nome, Fontes.para(Rez.Fonts.NomeMenor, nome, Graphics.FONT_XTINY), Tela.p(268));
        }
        var deCima = Tela.nome(dc, nome, n > 6 ? 78 : 88, 288, false) > 1 ? 127 : (n > 6 ? 101 : 112);
        var deBaixo = e["sugestao"] != null ? 340 : 356;
        var passo = (deBaixo - deCima).toFloat() / n;
        if (passo > 42) {
            passo = 42.0;
        }
        // Sem a unidade quando falta espaço: nas linhas apertadas e nas cargas largas ("102,5").
        var semUnidade = passo < 34;
        for (var j = primeira; j < primeira + n; j++) {
            if (Tela.largura(dc, Rez.Fonts.Nome, valorDaSerie(e, series[j])) > Tela.p(66)) {
                semUnidade = true;
            }
        }
        var y = (deCima + deBaixo - passo * n) / 2 + passo / 2;
        for (var j = primeira; j < primeira + n; j++) {
            linhaDaSerie(dc, y, passo, e, j, j == aberta, semUnidade);
            y += passo;
        }
        if (e["sugestao"] != null) {
            subir(dc, 361, Texto.peso(e["sugestao"]) + (e["sugestaoReps"] != null ? " × " + e["sugestaoReps"] : ""));
        }
        paginas(dc, t);
        Tela.dica(dc, Tela.START, Icones.MENU, Cores.TINTA2);
        dicaDoBack(dc, t);
    }

    // Uma linha do resumo, em colunas: a série, a carga, as repetições e o RIR.
    function linhaDaSerie(dc, y, passo, e, j, daVez, semUnidade) {
        var s = e["series"][j];
        var id = passo < 34 ? Rez.Fonts.NomeMenor : Rez.Fonts.Nome;
        var yLinha = Tela.p(y);
        if (daVez) {
            dc.setColor(Cores.CARTAO2, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(Tela.p(54), Tela.p(y - passo / 2 + 1), Tela.p(282), Tela.p(passo - 2), Tela.p(12));
        }
        var feita = s["feito"];
        var pulada = s["pulada"] == true;
        var cor = feita ? Cores.ACENTO : (daVez ? Cores.TINTA : (pulada ? Cores.APAGADO : Cores.TINTA2));
        Tela.textoEm(dc, Tela.p(76), yLinha, Rez.Fonts.NomeMenor, marca(e["series"], j), feita ? Cores.ACENTO : (s["aq"] ? Cores.ALERTA : Cores.APAGADO), Tela.CENTRO);
        if (pulada) {
            Tela.textoEm(dc, Tela.p(108), yLinha, Rez.Fonts.Texto, "pulada", cor, Tela.ESQUERDA);
            return;
        }
        var tipo = e["tipo"];
        var corDaUnidade = feita ? Cores.ACENTO : Cores.APAGADO;
        var direita = semUnidade && tipo.equals("peso") ? 186 : 172;
        Tela.textoEm(dc, Tela.p(direita), yLinha, id, valorDaSerie(e, s), cor, Tela.DIREITA);
        if (!tipo.equals("peso") || !semUnidade) {
            Tela.textoEm(dc, Tela.p(178), Tela.p(y + 4), Rez.Fonts.Texto, unidade(tipo), corDaUnidade, Tela.ESQUERDA);
        }
        if (tipo.equals("peso")) {
            Tela.textoEm(dc, Tela.p(semUnidade ? 204 : 223), Tela.p(y + 2), Rez.Fonts.NomeMenor, "×", corDaUnidade, Tela.CENTRO);
            Tela.textoEm(dc, Tela.p(semUnidade ? 222 : 236), yLinha, id, Texto.numero(s["reps"]), cor, Tela.ESQUERDA);
        }
        if (feita && s["rir"] != null) {
            Tela.textoEm(dc, Tela.p(340), Tela.p(y + 2), Rez.Fonts.Rotulo, "RIR " + s["rir"].format("%d"), Cores.TINTA2, Tela.DIREITA);
        }
    }

    // A carga, o tempo ou, num exercício sem carga, as repetições.
    function valorDaSerie(e, s) {
        var tipo = e["tipo"];
        return tipo.equals("peso") ? Texto.peso(s["peso"]) : Texto.numero(tipo.equals("tempo") ? s["tempo"] : s["reps"]);
    }

    // "Aq" ou o número da série de trabalho.
    function marca(series, j) {
        if (series[j]["aq"]) {
            return "Aq";
        }
        var numero = 0;
        for (var k = 0; k <= j; k++) {
            if (!series[k]["aq"]) {
                numero++;
            }
        }
        return numero.format("%d");
    }

    // No resumo, BACK faz o mesmo que na tela do treino: o ícone é o da fase.
    function dicaDoBack(dc, t) {
        var fase = t.estado["fase"];
        var icone = Icones.CERTO;
        if (fase.equals("descanso")) {
            icone = Icones.PULAR;
        } else if (fase.equals("serie") && t.exercicio()["tipo"].equals("tempo")) {
            icone = Icones.TEMPO;
        }
        Tela.dica(dc, Tela.BACK, icone, Cores.ACENTO);
    }

    // ------------------------------------------------------------ o fim

    function desenharFim(dc, t) {
        var esforco = t.estado["esforco"];
        var cor = esforco == null || esforco < 7 ? Cores.ACENTO : (esforco < 9 ? Cores.ALERTA : Cores.CRITICO);
        // O esforço também no contorno: dez pedaços.
        for (var i = 0; i < 10; i++) {
            Tela.arco(dc, 200, 12, i * 36 + 3, i * 36 + 33, esforco != null && i < esforco ? cor : Cores.TRILHO);
        }
        var sobrou = t.proximoDepoisDe(-1) >= 0;
        Tela.rotulo(dc, 62, sobrou ? "SALVAR TREINO" : "TREINO CONCLUÍDO", Cores.TINTA2, null);

        // O treino em números: duração, séries de trabalho e volume, como o NoneFit conta.
        var totais = t.totais();
        var segundos = Time.now().value() - t.estado["inicio"];
        var colunas = [[Texto.duracao(segundos), segundos < 3600 ? "min" : "tempo"], [totais[0].format("%d"), totais[0] == 1 ? "série" : "séries"]];
        if (totais[1] > 0) {
            var toneladas = totais[1] >= 10000;
            colunas.add([toneladas ? Texto.peso(Math.round(totais[1] / 100.0) / 10.0) : Texto.milhar(totais[1]), toneladas ? "t" : "kg"]);
        }
        var xs = colunas.size() == 2 ? [150, 262] : [110, 204, 294];
        for (var i = 0; i < colunas.size(); i++) {
            Tela.textoEm(dc, Tela.p(xs[i]), Tela.p(104), Rez.Fonts.Nome, colunas[i][0], Cores.TINTA, Tela.CENTRO);
            Tela.textoEm(dc, Tela.p(xs[i]), Tela.p(136), Rez.Fonts.Texto, colunas[i][1], Cores.APAGADO, Tela.CENTRO);
        }

        Tela.rotulo(dc, 187, "ESFORÇO", Cores.TINTA2, cor);
        if (esforco == null) {
            Tela.texto(dc, 254, Rez.Fonts.Titulo, "–", Cores.APAGADO);
        } else {
            Tela.texto(dc, 255, Rez.Fonts.Gigante, esforco.format("%d"), cor);
        }
        Tela.texto(dc, 334, Rez.Fonts.Texto, esforco == null ? "de 1 a 10" : Texto.esforco(esforco), Cores.TINTA2);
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
            // Se o relógio entregar o deslize como botão, o arrasto do dedo já mudou o valor.
            if (!(ajustando() && dedo())) {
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
    // descanso, começa a próxima; no fim, volta ao treino, se sobrou série.
    function voltar() {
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
        var menu = Menus.novo("TREINO");
        Menus.item(menu, "Parar", :parar, Icones.PARAR, null);
        if (t.ultimaSerie() != null) {
            Menus.item(menu, "Editar última série", :editar, Icones.EDITAR, null);
        }
        if (f.equals("descanso")) {
            Menus.item(menu, "Mais " + Config.MAIS_DESCANSO + " s", :mais, Icones.TEMPO, null);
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

    // Onde o dedo muda um valor: no registro e no fim. No resto, deslizar troca de tela.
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

    // Um deslize. Para cima e para baixo: troca de tela, como DOWN e UP; no registro e no fim, um passo
    // no valor, se o relógio não avisou do arrasto (que já mudou o valor). Para a direita, só chega
    // aqui se o relógio não passou por onBack; vale o mesmo de lá.
    function onSwipe(evento) {
        var t = treino();
        if (t == null || !Toque.ligado()) {
            return true;
        }
        var direcao = evento.getDirection();
        if (direcao == WatchUi.SWIPE_UP || direcao == WatchUi.SWIPE_DOWN) {
            var sinal = direcao == WatchUi.SWIPE_UP ? 1 : -1;
            if (!ajustando()) {
                t.mudarPagina(sinal);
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
    // conta é pela distância desde o começo, então vale mesmo que o relógio avise poucas vezes. Em
    // toda tela, fica anotado para onde o dedo foi: é o que separa o deslize do botão BACK.
    function onDrag(evento) {
        var t = treino();
        if (t == null) {
            return false;
        }
        var xy = evento.getCoordinates();
        var tipo = evento.getType();
        arrastouEm = System.getTimer();
        if (tipo == WatchUi.DRAG_TYPE_START || origem == null) {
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
        if (tipo == WatchUi.DRAG_TYPE_STOP) {
            origem = null;
            if (t.porSalvar) {
                t.salvarEstado();
            }
        }
        return mudando;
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
