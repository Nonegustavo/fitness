import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// O que todas as telas usam: as cores, os ícones, o anel do contorno, as dicas ao lado dos botões, o
// que aceita toque, a troca animada de uma tela por outra e o gesto de virar a página com o dedo. As letras são as do próprio relógio (no
// Forerunner 265, a Roboto): cada texto diz o tamanho que quer, de Graphics.FONT_XTINY a
// Graphics.FONT_NUMBER_THAI_HOT, e o que depende da largura é medido na hora, porque cada relógio tem
// os seus tamanhos. As medidas são as da tela de 416 pontos (265); na de 360 (265S), Tela.p() encolhe
// tudo na mesma proporção.

// As cores do NoneFit (Folhas 2), sobre o preto, que na tela AMOLED é ponto apagado.
module Cores {
    const FUNDO = 0x000000;
    const TINTA = 0xECEAE4;
    const TINTA2 = 0xA3A29C;
    const APAGADO = 0x8A8983;
    const CARTAO = 0x1C1E23;
    const CARTAO2 = 0x2B2E35;
    const TRILHO = 0x2B2E35;
    const TRILHO_ATUAL = 0x565B66;
    const ACENTO = 0x4DB6AE;
    const ACENTO_FUNDO = 0x14302E;
    const ALERTA = 0xE9A23B;
    const ALERTA_FUNDO = 0x3A2A12;
    const CRITICO = 0xF2766B;
    const NO_ACENTO = 0x15161A;
}

// Os ícones são letras das fontes Icones e IconesGrandes (scripts/visual.mjs), para o app desenhar cada
// um na cor que quiser.
module Icones {
    const MENU = "a";
    const CERTO = "b";
    const COMECAR = "c";
    const MAIS = "d";
    const MENOS = "e";
    const SEGUINTE = "f";
    const DE_NOVO = "g";
    const VOLTAR = "h";
    const CORACAO = "i";
    const SUBIR = "j";
    const SEM_REDE = "k";
    const TEMPO = "l";
    const PARAR = "m";
    const EDITAR = "n";
    const PULAR = "o";
    const TROCAR = "p";
    const APAGAR = "q";
    const SAIR = "r";
    const LISTA = "s";
    const HALTER = "t";
    const TOQUE = "u";

    var pequenos = null;
    var grandes = null;

    function fonte() {
        if (pequenos == null) {
            pequenos = WatchUi.loadResource(Rez.Fonts.Icones);
        }
        return pequenos;
    }

    function fonteGrande() {
        if (grandes == null) {
            grandes = WatchUi.loadResource(Rez.Fonts.IconesGrandes);
        }
        return grandes;
    }
}

module Tela {

    const CENTRO = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
    const ESQUERDA = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
    const DIREITA = Graphics.TEXT_JUSTIFY_RIGHT | Graphics.TEXT_JUSTIFY_VCENTER;

    // Onde fica cada botão, em graus do mostrador (0 em cima, no sentido do relógio).
    const START = 63;
    const BACK = 119;
    const DOWN = 241;
    const UP = 270;

    // Os alvos do toque que não são os cartões do registro (esses são 0, 1, 2, na ordem).
    const A_MAIS = 100;
    const A_FICHAS = 101;
    const A_MENOS_TEMPO = 102;
    const A_MAIS_TEMPO = 103;

    // O contorno: o anel do andamento ocupa a borda (até FORA, do centro) e é inteiro: nada passa por
    // cima dele. A dica de um botão é só o ícone, ao lado do botão, por dentro do anel.
    const FORA = 206;
    const ANEL = 202;
    const ICONE_DA_DICA = 174;
    // Até onde o miolo da tela pode ir, do centro: daí para fora é do anel.
    const DENTRO = 193;

    var escala = 1.0;
    // O que a tela desenhada tem para tocar: o botão de cada dica e os alvos, [qual, x, y, largura, altura].
    var dicas = [];
    var alvos = [];
    // Quanto o que se desenha agora está fora do lugar, em pontos: a tela que desliza na troca (Troca).
    // E se está de passagem: uma tela deslizando não tem o que tocar, nem no instante em que está no
    // lugar.
    var ox = 0;
    var oy = 0;
    var passando = false;

    // O começo de todo desenho: a medida da tela e o fundo preto.
    function preparar(dc) {
        escala = dc.getWidth() / 416.0;
        dicas = [];
        alvos = [];
        ox = 0;
        oy = 0;
        passando = false;
        dc.setAntiAlias(true);
        dc.setColor(Cores.FUNDO, Cores.FUNDO);
        dc.clear();
    }

    // Daqui em diante, tudo sai deslocado (x para a direita, y para baixo) e sem aceitar toque, até
    // assentar().
    function deslocar(x, y) {
        ox = x;
        oy = y;
        passando = true;
    }

    // O desenho volta ao lugar.
    function assentar() {
        ox = 0;
        oy = 0;
        passando = false;
    }

    // Uma medida da tela de 416 pontos, nesta tela.
    function p(valor) {
        return Math.round(valor * escala).toNumber();
    }

    // A largura (medida de 416) que cabe na tela redonda, centrada, para o que vai de y1 a y2.
    function larguraEm(y1, y2) {
        var a = (y1 - 208).abs();
        var b = (y2 - 208).abs();
        var h = a > b ? a : b;
        return h >= DENTRO ? 0 : 2 * Math.sqrt(DENTRO * DENTRO - h * h);
    }

    // Do meio de uma linha de texto até a linha de base dela, em pontos: para pôr letras de tamanhos
    // diferentes na mesma linha de base.
    function base(fonte) {
        return (Graphics.getFontAscent(fonte) - Graphics.getFontDescent(fonte)) / 2;
    }

    // ------------------------------------------------------------ o que desenha de fato

    function largura(dc, fonte, texto) {
        return dc.getTextWidthInPixels(texto, fonte);
    }

    // Um texto em qualquer x e alinhamento, com o meio da linha em y; x e y já são pontos desta tela.
    function textoEm(dc, x, y, fonte, texto, cor, alinhamento) {
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + ox, y + oy, fonte, texto, alinhamento);
    }

    // Um texto de uma linha com o meio em y (medida de 416), centrado na tela.
    function texto(dc, y, fonte, texto, cor) {
        textoEm(dc, dc.getWidth() / 2, p(y), fonte, texto, cor, CENTRO);
    }

    function icone(dc, x, y, qual, cor, alinhamento) {
        textoEm(dc, x, y, Icones.fonte(), qual, cor, alinhamento);
    }

    function larguraDoIcone(dc, qual) {
        return dc.getTextWidthInPixels(qual, Icones.fonte());
    }

    function bola(dc, x, y, raio, cor) {
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x + ox, y + oy, raio);
    }

    function caixa(dc, x, y, l, a, raio, cor) {
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x + ox, y + oy, l, a, raio);
    }

    // Um cartão em destaque: a borda na cor do NoneFit e o fundo dela, escuro.
    function cartaoEmFoco(dc, x, y, l, a, raio) {
        caixa(dc, x, y, l, a, raio, Cores.ACENTO);
        caixa(dc, x + 3, y + 3, l - 6, a - 6, raio - 3, Cores.ACENTO_FUNDO);
    }

    // Um triângulo pequeno com o meio em (x, y): para cima (melhor que da última vez) ou para baixo.
    function seta(dc, x, y, paraCima, cor) {
        var m = p(6);
        var s = paraCima ? -1 : 1;
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon([[x + ox - m, y + oy - s * m * 0.8], [x + ox + m, y + oy - s * m * 0.8], [x + ox, y + oy + s * m * 0.9]]);
    }

    // ------------------------------------------------------------ textos

    // A maior das fontes (da maior para a menor) em que o texto cabe na largura; se em nenhuma, a menor.
    function cabe(dc, texto, fontes, maximo) {
        for (var i = 0; i < fontes.size() - 1; i++) {
            if (dc.getTextWidthInPixels(texto, fontes[i]) <= maximo) {
                return fontes[i];
            }
        }
        return fontes[fontes.size() - 1];
    }

    // O título de um bloco, como no NoneFit: maiúsculas, com um ponto antes (cor do ponto null: sem ponto).
    function rotulo(dc, y, texto, cor, corDoPonto) {
        var x = dc.getWidth() / 2;
        if (corDoPonto != null) {
            var metade = largura(dc, Graphics.FONT_XTINY, texto) / 2;
            bola(dc, x - metade - p(5), p(y), p(5), corDoPonto);
            x += p(9);
        }
        textoEm(dc, x, p(y), Graphics.FONT_XTINY, texto, cor, CENTRO);
    }

    // Um ícone e um texto na mesma linha, centrados juntos.
    function comIcone(dc, y, qual, fonte, texto, cor) {
        var doIcone = larguraDoIcone(dc, qual);
        var vao = p(8);
        var x = (dc.getWidth() - doIcone - vao - largura(dc, fonte, texto)) / 2;
        icone(dc, x, p(y), qual, cor, ESQUERDA);
        textoEm(dc, x + doIcone + vao, p(y), fonte, texto, cor, ESQUERDA);
    }

    // Um texto corrido, em quantas linhas precisar (no máximo 4), com o meio do bloco em y.
    function paragrafo(dc, y, texto, larguraMaxima, cor) {
        var fonte = Graphics.FONT_XTINY;
        var maximo = p(larguraMaxima);
        var linhas = emDuas(dc, texto, fonte, maximo);
        if (maior(dc, linhas, fonte) > maximo) {
            linhas = quebrar(dc, texto, fonte, maximo);
        }
        var n = linhas.size() > 4 ? 4 : linhas.size();
        for (var i = 0; i < n; i++) {
            textoEm(dc, dc.getWidth() / 2, p(y + (i - (n - 1) / 2.0) * 33), fonte, linhas[i], cor, CENTRO);
        }
    }

    // As linhas de um texto, cada uma com quantas palavras couberem.
    function quebrar(dc, texto, fonte, maximo) {
        var linhas = [];
        var linha = "";
        var resto = texto;
        while (resto.length() > 0) {
            var espaco = resto.find(" ");
            var palavra = espaco == null ? resto : resto.substring(0, espaco);
            resto = espaco == null ? "" : resto.substring(espaco + 1, resto.length());
            var junto = linha.length() == 0 ? palavra : linha + " " + palavra;
            if (linha.length() > 0 && dc.getTextWidthInPixels(junto, fonte) > maximo) {
                linhas.add(linha);
                linha = palavra;
            } else {
                linha = junto;
            }
        }
        linhas.add(linha);
        return linhas;
    }

    // ------------------------------------------------------------ nomes (de exercício e de ficha)

    // O nome com o meio do bloco em y: numa linha, se couber, senão em duas. Se nem em duas couber, a letra
    // diminui, e o que ainda sobrar é cortado. grande: tenta primeiro a letra maior. Devolve quantas
    // linhas usou.
    function nome(dc, texto, y, larguraMaxima, grande) {
        var maximo = p(larguraMaxima);
        var passo = 33;
        var fonte = null;
        var linhas = null;
        if (grande) {
            fonte = Graphics.FONT_TINY;
            linhas = emDuas(dc, texto, fonte, maximo);
            passo = 40;
        }
        if (linhas == null || maior(dc, linhas, fonte) > maximo) {
            fonte = Graphics.FONT_XTINY;
            linhas = emDuas(dc, texto, fonte, maximo);
            passo = 33;
        }
        var n = linhas.size();
        for (var i = 0; i < n; i++) {
            textoEm(dc, dc.getWidth() / 2, p(y + (i - (n - 1) / 2.0) * passo), fonte, cortar(dc, linhas[i], fonte, maximo), Cores.TINTA, CENTRO);
        }
        return n;
    }

    // O nome numa linha só, na maior letra em que couber (cortado, se nem na menor).
    function nomeNumaLinha(dc, texto, y, larguraMaxima) {
        var maximo = p(larguraMaxima);
        var fonte = cabe(dc, texto, [Graphics.FONT_TINY, Graphics.FONT_XTINY], maximo);
        textoEm(dc, dc.getWidth() / 2, p(y), fonte, cortar(dc, texto, fonte, maximo), Cores.TINTA, CENTRO);
    }

    // Uma linha, ou duas, quebradas no espaço que deixa as duas mais parecidas.
    function emDuas(dc, texto, fonte, maximo) {
        if (dc.getTextWidthInPixels(texto, fonte) <= maximo) {
            return [texto];
        }
        var melhor = [texto];
        var menor = null;
        var letras = texto.toCharArray();
        for (var i = 1; i < letras.size() - 1; i++) {
            if (letras[i] != ' ') {
                continue;
            }
            var linhas = [texto.substring(0, i), texto.substring(i + 1, texto.length())];
            var l = maior(dc, linhas, fonte);
            if (menor == null || l < menor) {
                menor = l;
                melhor = linhas;
            }
        }
        return melhor;
    }

    function maior(dc, linhas, fonte) {
        var l = 0;
        for (var i = 0; i < linhas.size(); i++) {
            var esta = dc.getTextWidthInPixels(linhas[i], fonte);
            if (esta > l) {
                l = esta;
            }
        }
        return l;
    }

    // O texto cortado para caber, com três pontos no fim (os do teclado: a letra do relógio pode não
    // ter o sinal de reticências).
    function cortar(dc, texto, fonte, maximo) {
        if (dc.getTextWidthInPixels(texto, fonte) <= maximo) {
            return texto;
        }
        var n = texto.length() - 1;
        while (n > 1 && dc.getTextWidthInPixels(texto.substring(0, n) + "...", fonte) > maximo) {
            n--;
        }
        // Sem uma ou duas letras soltas antes dos pontos ("Desenvolvimento c...").
        for (var i = 1; i <= 3 && i < n; i++) {
            if (texto.substring(n - i, n - i + 1).equals(" ")) {
                n -= i;
                break;
            }
        }
        return texto.substring(0, n) + "...";
    }

    // ------------------------------------------------------------ o contorno da tela

    // Um arco de pontas redondas, de um grau a outro do mostrador (inteiros, 0 em cima).
    function arco(dc, raio, grossura, de, ate, cor) {
        var cx = dc.getWidth() / 2 + ox;
        var cy = dc.getHeight() / 2 + oy;
        var r = p(raio);
        var meia = Math.round(grossura * escala / 2).toNumber();
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        if (ate - de >= 360) {
            dc.setPenWidth(meia * 2);
            dc.drawCircle(cx, cy, r);
            dc.setPenWidth(1);
            return;
        }
        if (ate > de) {
            dc.setPenWidth(meia * 2);
            dc.drawArc(cx, cy, r, Graphics.ARC_CLOCKWISE, (450 - de) % 360, (450 - ate) % 360);
            dc.setPenWidth(1);
        }
        ponta(dc, cx, cy, r, de, meia);
        ponta(dc, cx, cy, r, ate, meia);
    }

    // Meio ponto a menos que o arco: do mesmo tamanho, a ponta aparece como uma bolinha.
    function ponta(dc, cx, cy, r, grau, meia) {
        var a = Math.toRadians(grau);
        dc.fillCircle(cx + r * Math.sin(a), cy - r * Math.cos(a), meia - 0.5);
    }

    // O anel do treino: um pedaço por exercício, que enche com as séries dele. O pedaço de `destaque` é o do
    // exercício que está na tela.
    function anelDoTreino(dc, progressos, destaque) {
        var n = progressos.size();
        for (var i = 0; i < n; i++) {
            var de = n == 1 ? 0 : Math.round(i * 360.0 / n).toNumber() + 2;
            var ate = n == 1 ? 360 : Math.round((i + 1) * 360.0 / n).toNumber() - 2;
            var feitas = progressos[i][0];
            var total = progressos[i][1];
            arco(dc, ANEL, 8, de, ate, i == destaque ? Cores.TRILHO_ATUAL : Cores.TRILHO);
            if (feitas > 0 && total > 0) {
                arco(dc, ANEL, 8, de, de + Math.round((ate - de) * feitas.toFloat() / total).toNumber(), Cores.ACENTO);
            }
        }
    }

    // O anel de uma contagem, que fecha quando ela acaba (fracao de 0 a 1).
    function anelDaContagem(dc, fracao, grossura, cor) {
        var raio = FORA - grossura / 2.0;
        arco(dc, raio, grossura, 0, 360, Cores.TRILHO);
        var ate = Math.round(360 * fracao).toNumber();
        if (ate > 0) {
            arco(dc, raio, grossura, 0, ate, cor);
        }
    }

    // O anel parado, de uma cor só.
    function anelInteiro(dc, cor) {
        arco(dc, ANEL, 8, 0, 360, cor);
    }

    // O anel que gira enquanto espera a rede (Espera, abaixo, redesenha a tela).
    function anelDaEspera(dc) {
        arco(dc, ANEL, 8, 0, 360, Cores.TRILHO);
        var de = (System.getTimer() % 1400) * 360 / 1400;
        arco(dc, ANEL, 8, de, de + 80, Cores.ACENTO);
    }

    // O indicador de páginas do relógio: uma bolinha por tela na borda esquerda, a da vez em destaque.
    // Não desliza com as telas: fica no lugar enquanto elas trocam.
    function paginas(dc, total, atual) {
        if (total < 2) {
            return;
        }
        var passo = total > 9 ? 56.0 / (total - 1) : 7.0;
        var c = dc.getWidth() / 2;
        var r = 186 * escala;
        for (var i = 0; i < total; i++) {
            var a = Math.toRadians(270 + (total - 1) * passo / 2 - i * passo);
            dc.setColor(i == atual ? Cores.TINTA : Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(c + r * Math.sin(a), c - r * Math.cos(a), i == atual ? 5 * escala : 3 * escala);
        }
    }

    // ------------------------------------------------------------ as dicas dos botões

    // Ao lado de um botão do relógio, o ícone do que ele faz nesta tela.
    function dica(dc, botao, qual, cor) {
        var a = Math.toRadians(botao);
        var c = dc.getWidth() / 2;
        var r = ICONE_DA_DICA * escala;
        icone(dc, Math.round(c + r * Math.sin(a)).toNumber(), Math.round(c - r * Math.cos(a)).toNumber(), qual, cor, CENTRO);
        if (!passando) {
            dicas.add(botao);
        }
    }

    // ------------------------------------------------------------ o toque

    // Um lugar da tela que aceita toque (em pontos desta tela). Só vale o da tela parada no lugar.
    function alvo(qual, x, y, l, a) {
        if (!passando) {
            alvos.add([qual, x, y, l, a]);
        }
    }

    // A tela saiu da frente: nada mais dela aceita toque.
    function esquecer() {
        dicas = [];
        alvos = [];
    }

    // O alvo que está em (x, y), ou -1. O último desenhado vale mais.
    function alvoEm(x, y) {
        for (var i = alvos.size() - 1; i >= 0; i--) {
            var a = alvos[i];
            if (x >= a[1] && x < a[1] + a[3] && y >= a[2] && y < a[2] + a[4]) {
                return a[0];
            }
        }
        return -1;
    }

    // O botão cuja dica está em (x, y), ou -1: tocar na dica vale como apertar o botão. Entre duas
    // dicas vizinhas (UP e DOWN), a mais próxima.
    function dicaEm(x, y) {
        var c = p(208);
        var r = (ICONE_DA_DICA + 4) * escala;
        var melhor = -1;
        var menor = p(46) * p(46);
        for (var i = 0; i < dicas.size(); i++) {
            var a = Math.toRadians(dicas[i]);
            var dx = x - (c + r * Math.sin(a));
            var dy = y - (c - r * Math.cos(a));
            var d = dx * dx + dy * dy;
            if (d < menor) {
                menor = d;
                melhor = dicas[i];
            }
        }
        return melhor;
    }

    // Um botão de toque: um comprimido com um ícone (ou null) e um texto, centrado em y. O alvo é maior
    // que o desenho, porque o dedo também é.
    function botaoDeToque(dc, y, qual, texto, numero) {
        var doIcone = qual != null ? larguraDoIcone(dc, qual) + p(8) : 0;
        var l = doIcone + largura(dc, Graphics.FONT_XTINY, texto) + p(36);
        var a = p(40);
        var x = (dc.getWidth() - l) / 2;
        caixa(dc, x, p(y) - a / 2, l, a, a / 2, Cores.CARTAO2);
        if (qual != null) {
            icone(dc, x + p(18), p(y), qual, Cores.TINTA2, ESQUERDA);
        }
        textoEm(dc, x + p(18) + doIcone, p(y), Graphics.FONT_XTINY, texto, Cores.TINTA, ESQUERDA);
        alvo(numero, x - p(24), p(y) - a / 2 - p(20), l + p(48), a + p(40));
    }

    // Dois botões de toque lado a lado (o de menos e o de mais), do mesmo tamanho, centrados em y. Os
    // alvos são maiores que os desenhos e se encontram no meio da tela.
    function parDeBotoes(dc, y, textoA, numeroA, textoB, numeroB) {
        var lA = largura(dc, Graphics.FONT_XTINY, textoA);
        var lB = largura(dc, Graphics.FONT_XTINY, textoB);
        var l = (lA > lB ? lA : lB) + p(32);
        var a = p(40);
        var vao = p(12);
        var meio = dc.getWidth() / 2;
        var x = meio - vao / 2 - l;
        var x2 = meio + vao / 2;
        caixa(dc, x, p(y) - a / 2, l, a, a / 2, Cores.CARTAO2);
        textoEm(dc, x + l / 2, p(y), Graphics.FONT_XTINY, textoA, Cores.TINTA, CENTRO);
        caixa(dc, x2, p(y) - a / 2, l, a, a / 2, Cores.CARTAO2);
        textoEm(dc, x2 + l / 2, p(y), Graphics.FONT_XTINY, textoB, Cores.TINTA, CENTRO);
        var topo = p(y) - a / 2 - p(16);
        var alto = a + p(36);
        alvo(numeroA, x - p(24), topo, meio - x + p(24), alto);
        alvo(numeroB, meio, topo, x2 + l + p(24) - meio, alto);
    }

    // Um ícone grande num círculo, para o resultado de uma tela inteira (salvo, sem conexão).
    function selo(dc, y, qual, cor, fundo) {
        bola(dc, dc.getWidth() / 2, p(y), p(44), fundo);
        textoEm(dc, dc.getWidth() / 2, p(y), Icones.fonteGrande(), qual, cor, CENTRO);
    }
}

// A troca animada de uma cena da tela por outra, e a página que acompanha o dedo. A tela dona diz o que
// é uma cena e a desenha (desenharCena(dc, cena)); a troca desenha a que sai e a que entra, cada uma
// deslocada. A posição vem da hora do sistema, então vale com quantos quadros o relógio conseguir
// desenhar: WatchUi.animate e um temporizador só pedem os quadros.
class Troca {

    // A cena que sai e a que entra; null, nada em andamento.
    var sai = null;
    var entra = null;
    // true: de pé (as páginas); false: de lado (as fases do treino).
    var dePe = true;
    // +1: a que entra vem de baixo (ou da direita); -1: de cima (ou da esquerda).
    var sinal = 1;
    // Com o dedo na tela: quanto do caminho ele já levou (0 a 1); null sem dedo.
    var comDedo = null;
    // A animação: de quanto a quanto do caminho (0: só a que sai; 1: só a que entra), desde quando
    // (System.getTimer()) e por quantos ms.
    var de = 0.0;
    var ate = 1.0;
    var desde = 0;
    var dura = 1;
    var timer = null;
    var bomba = null;

    function emCurso() {
        return sai != null;
    }

    // Troca a cena `a` pela `b`, do começo.
    function comecar(a, b, vertical, s) {
        sai = a;
        entra = b;
        dePe = vertical;
        sinal = s;
        comDedo = null;
        animar(0.0, 1.0);
    }

    // O dedo leva a página: a cena `a` (a que está) dá lugar à vizinha `b` na medida de `quanto` (0 a 1).
    function seguir(a, b, s, quanto) {
        sai = a;
        entra = b;
        dePe = true;
        sinal = s;
        comDedo = quanto > 1.0 ? 1.0 : quanto;
        parar();
    }

    // O dedo saiu: termina a troca (a tela já passou para a cena que entra) ou volta para a que estava.
    function soltar(trocou) {
        var daqui = comDedo != null ? comDedo : 0.0;
        comDedo = null;
        animar(daqui, trocou ? 1.0 : 0.0);
    }

    function animar(a, b) {
        de = a;
        ate = b;
        desde = System.getTimer();
        dura = (Config.TROCA_MS * (b - a).abs()).toNumber();
        if (dura < 90) {
            dura = 90;
        }
        if (timer == null) {
            timer = new Timer.Timer();
            timer.start(method(:quadro), 50, true);
        }
        // O relógio desenha mais vezes por segundo enquanto anima alguma coisa: é só isso que se quer dele.
        if (WatchUi has :animate) {
            try {
                if (bomba == null) {
                    bomba = new WatchUi.Drawable({});
                } else if (WatchUi has :cancelAllAnimations) {
                    WatchUi.cancelAllAnimations();
                }
                WatchUi.animate(bomba, :locX, WatchUi.ANIM_TYPE_LINEAR, 0, 100, dura / 1000.0, null);
            } catch (e) {
                bomba = null;
            }
        }
        WatchUi.requestUpdate();
    }

    function quadro() {
        WatchUi.requestUpdate();
    }

    // Para de pedir quadros (a troca em si continua como está).
    function parar() {
        if (timer != null) {
            timer.stop();
            timer = null;
        }
    }

    // Esquece a troca: a tela saiu da frente, ou a animação acabou.
    function acabar() {
        sai = null;
        entra = null;
        comDedo = null;
        parar();
    }

    // Quanto do caminho já foi (0 a 1), ou null quando a animação acabou.
    function quanto() {
        if (comDedo != null) {
            return comDedo;
        }
        var passou = System.getTimer() - desde;
        if (passou < 0 || passou >= dura) {
            return null;
        }
        // Rápida no começo e mansa no fim.
        var falta = 1.0 - passou.toFloat() / dura;
        return de + (ate - de) * (1.0 - falta * falta * falta);
    }

    // Desenha as duas cenas no meio do caminho, com a tela `dona`, e devolve true; false quando não
    // há troca (ou ela acabou agora), e a tela se desenha como sempre.
    function desenhar(dc, dona) {
        if (sai == null) {
            return false;
        }
        var f = quanto();
        if (f == null) {
            acabar();
            return false;
        }
        var lado = dePe ? dc.getHeight() : dc.getWidth();
        var d = Math.round(f * lado).toNumber();
        // Uma cena fora da tela inteira não precisa ser desenhada.
        if (d < lado) {
            deslocada(dc, dona, sai, -sinal * d);
        }
        if (d > 0) {
            deslocada(dc, dona, entra, sinal * (lado - d));
        }
        Tela.assentar();
        return true;
    }

    function deslocada(dc, dona, cena, d) {
        if (dePe) {
            Tela.deslocar(0, d);
        } else {
            Tela.deslocar(d, 0);
        }
        dona.desenharCena(dc, cena);
    }
}

// O gesto de virar a página com o dedo, igual em toda tela que tem páginas: a página acompanha o dedo e,
// ao soltar, passa ou volta. Cuida também de um gesto só virar uma página, chegue ele como o relógio
// quiser entregar: o arrasto e o deslize, só um dos dois, ou o deslize como botão. A tela tem `dedo`,
// seguirDedo(sinal, quanto), soltarDedo(trocou) e virarPagina(sinal).
class Folheio {

    // O dedo está levando a página neste arrasto.
    var levando = false;
    // Este gesto já virou a página (ou já desistiu): o resto dele não vira outra.
    var feito = false;
    // Quando um arrasto virou a página ao soltar (System.getTimer()): o deslize ou o botão que o
    // relógio entregar logo depois é o mesmo gesto.
    var virouEm = null;
    // Quando chegou o último aviso de arrasto.
    var arrastouEm = null;

    // Um aviso de arrasto do dedo: se é o primeiro e se é o último do gesto, quanto o dedo andou desde
    // o começo ([para a direita, para cima], em pontos) e se a tela tem página para virar agora.
    // Devolve se o dedo está levando a página.
    function arrasto(tela, comecou, acabou, andou, pode) {
        arrastouEm = System.getTimer();
        if (comecou) {
            levando = false;
            feito = false;
        }
        if (!pode) {
            if (levando) {
                levando = false;
                tela.soltarDedo(false);
            }
            return false;
        }
        var sobe = andou[1];
        if (!feito && !levando && sobe.abs() >= Tela.p(12) && sobe.abs() > andou[0].abs()) {
            levando = true;
        }
        if (!levando) {
            return false;
        }
        tela.seguirDedo(sobe > 0 ? 1 : -1, sobe.abs().toFloat() / System.getDeviceSettings().screenHeight);
        if (acabou) {
            levando = false;
            feito = true;
            if (sobe.abs() >= Tela.p(Config.PUXAO)) {
                virouEm = System.getTimer();
                tela.soltarDedo(true);
            } else {
                tela.soltarDedo(false);
            }
        }
        return true;
    }

    // Um deslize ou um botão que vira a página: para a próxima (sinal 1) ou a anterior (-1).
    function virar(tela, sinal) {
        var agora = System.getTimer();
        if (levando) {
            // O dedo já vinha levando a página: ela só termina de passar.
            levando = false;
            feito = true;
            if (tela.dedo == sinal) {
                tela.soltarDedo(true);
            } else {
                tela.soltarDedo(false);
                tela.virarPagina(sinal);
            }
            return;
        }
        if (virouEm != null && agora - virouEm >= 0 && agora - virouEm <= 400) {
            // O arrasto deste mesmo gesto já virou a página.
            virouEm = null;
            return;
        }
        if (arrastouEm != null && agora - arrastouEm >= 0 && agora - arrastouEm <= 400) {
            // O relógio avisou do deslize antes de o arrasto acabar: o resto do arrasto não vira outra.
            feito = true;
        }
        tela.virarPagina(sinal);
    }
}

// Redesenha a tela enquanto o app espera a rede, para o anel girar.
class Espera {

    var timer = null;

    function ligar() {
        if (timer == null) {
            timer = new Timer.Timer();
            timer.start(method(:passo), 80, true);
        }
    }

    function desligar() {
        if (timer != null) {
            timer.stop();
            timer = null;
        }
    }

    function passo() {
        WatchUi.requestUpdate();
    }
}

// Os menus do app: os do relógio (os botões funcionam como em qualquer outro), desenhados com as cores
// do NoneFit, para um nome comprido caber em duas linhas.
module Menus {

    // O título vai em maiúsculas, como todo rótulo.
    function novo(titulo) {
        return new WatchUi.CustomMenu(Tela.p(100), Cores.FUNDO, {
            :title => new TituloDoMenu(titulo),
            :titleItemHeight => Tela.p(158),
            :theme => null
        });
    }

    // cor: a do ícone; null, a do texto.
    function item(menu, texto, id, icone, cor) {
        menu.addItem(new ItemDoMenu(texto, id, icone, cor));
    }

    // Um item de ligar e desligar, com o interruptor do relógio à direita.
    function interruptor(menu, texto, id, icone, ligado) {
        var novoItem = new ItemDoMenu(texto, id, icone, null);
        novoItem.ligado = ligado;
        menu.addItem(novoItem);
    }
}

class TituloDoMenu extends WatchUi.Drawable {

    var texto;

    function initialize(t) {
        Drawable.initialize({});
        texto = t;
    }

    function draw(dc) {
        dc.setAntiAlias(true);
        Tela.assentar();
        Tela.rotulo(dc, 104, texto, Cores.TINTA2, Cores.ACENTO);
    }
}

// Um item: o ícone e o texto, numa linha ou em duas. O que está em foco fica num cartão, como o valor em
// destaque no registro da série, que segue até a borda direita da tela.
class ItemDoMenu extends WatchUi.CustomMenuItem {

    // A do texto, em pontos da tela de 416.
    const LARGURA = 262;

    var texto;
    var icone;
    var cor;
    // Num interruptor, se está ligado; null num item comum.
    var ligado = null;
    var fonte = null;
    var linhas = null;
    var passo = 40;

    function initialize(t, id, i, c) {
        CustomMenuItem.initialize(id, {});
        texto = t;
        icone = i;
        cor = c;
    }

    // A maior letra em que o texto cabe em até duas linhas; guardada, para não medir de novo a cada
    // passo da rolagem.
    function medir(dc) {
        var maximo = Tela.p(ligado == null ? LARGURA : LARGURA - 84);
        fonte = Graphics.FONT_SMALL;
        linhas = [texto];
        if (dc.getTextWidthInPixels(texto, fonte) > maximo) {
            fonte = Graphics.FONT_TINY;
            linhas = Tela.emDuas(dc, texto, fonte, maximo);
            passo = 40;
        }
        if (Tela.maior(dc, linhas, fonte) > maximo) {
            fonte = Graphics.FONT_XTINY;
            linhas = Tela.emDuas(dc, texto, fonte, maximo);
            passo = 33;
            for (var i = 0; i < linhas.size(); i++) {
                linhas[i] = Tela.cortar(dc, linhas[i], fonte, maximo);
            }
        }
    }

    function draw(dc) {
        if (linhas == null) {
            medir(dc);
        }
        dc.setAntiAlias(true);
        Tela.assentar();
        var meio = dc.getHeight() / 2;
        // O relógio deixa uma margem à esquerda dos itens: esq é onde a tela começa, contada do item.
        var esq = dc.getWidth() - Tela.p(416);
        var foco = isFocused();
        if (foco) {
            var x = esq + Tela.p(52);
            Tela.cartaoEmFoco(dc, x, Tela.p(3), dc.getWidth() - x + Tela.p(40), dc.getHeight() - Tela.p(6), Tela.p(24));
        }
        var corDoTexto = foco ? Cores.TINTA : Cores.TINTA2;
        Tela.textoEm(dc, esq + Tela.p(88), meio, Icones.fonteGrande(), icone, cor != null ? cor : corDoTexto, Tela.CENTRO);
        var n = linhas.size();
        for (var i = 0; i < n; i++) {
            Tela.textoEm(dc, esq + Tela.p(124), meio + Tela.p((i - (n - 1) / 2.0) * passo), fonte, linhas[i], corDoTexto, Tela.ESQUERDA);
        }
        if (ligado != null) {
            var l = Tela.p(58);
            var a = Tela.p(32);
            var x = esq + Tela.p(314);
            Tela.caixa(dc, x, meio - a / 2, l, a, a / 2, ligado ? Cores.ACENTO : Cores.TRILHO_ATUAL);
            Tela.bola(dc, ligado ? x + l - a / 2 : x + a / 2, meio, a / 2 - Tela.p(5), ligado ? Cores.NO_ACENTO : Cores.TINTA);
        }
    }
}
