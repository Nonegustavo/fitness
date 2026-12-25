import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// O que todas as telas usam: as cores, as letras, os ícones, o anel do contorno, as dicas ao lado dos
// botões e o que aceita toque. As medidas são as da tela de 416 pontos (Forerunner 265); na de 360
// (265S), Tela.p() encolhe tudo na mesma proporção, como as letras, que têm um tamanho para cada tela
// (scripts/visual.mjs).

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

// Os ícones são letras das fontes Icones e IconesGrandes (scripts/visual.mjs).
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
}

module Fontes {

    // As letras com acento que as fontes do app têm (a mesma lista de scripts/visual.mjs).
    const ACENTOS = "ÀÁÂÃÇÉÊÍÓÔÕÚÜÑàáâãçéêíóôõúüñºª°·×–…";

    var prontas = {};

    function de(id) {
        var fonte = prontas[id];
        if (fonte == null) {
            fonte = WatchUi.loadResource(id);
            prontas[id] = fonte;
        }
        return fonte;
    }

    // A fonte de um texto que vem do NoneFit (nome de ficha ou de exercício): a do app ou, se o nome
    // tiver uma letra que ela não tem, a do relógio.
    function para(id, texto, doRelogio) {
        var letras = texto.toCharArray();
        for (var i = 0; i < letras.size(); i++) {
            var codigo = letras[i].toNumber();
            if ((codigo < 32 || codigo > 126) && ACENTOS.find(letras[i].toString()) == null) {
                return doRelogio;
            }
        }
        return de(id);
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

    var escala = 1.0;
    // O que a tela desenhada tem para tocar: o botão de cada dica e os alvos, [qual, x, y, largura, altura].
    var dicas = [];
    var alvos = [];

    // O começo de todo desenho: a medida da tela e o fundo preto.
    function preparar(dc) {
        escala = dc.getWidth() / 416.0;
        dicas = [];
        alvos = [];
        dc.setAntiAlias(true);
        dc.setColor(Cores.FUNDO, Cores.FUNDO);
        dc.clear();
    }

    // Uma medida da tela de 416 pontos, nesta tela.
    function p(valor) {
        return Math.round(valor * escala).toNumber();
    }

    function largura(dc, id, texto) {
        return dc.getTextWidthInPixels(texto, Fontes.de(id));
    }

    // Um texto de uma linha com o meio em y (medida de 416), centrado na tela.
    function texto(dc, y, id, texto, cor) {
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.drawText(dc.getWidth() / 2, p(y), Fontes.de(id), texto, CENTRO);
    }

    // O mesmo, em qualquer x e alinhamento; x e y já são pontos desta tela.
    function textoEm(dc, x, y, id, texto, cor, alinhamento) {
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, Fontes.de(id), texto, alinhamento);
    }

    // O título de um bloco, como no NoneFit: maiúsculas, com um ponto antes (cor do ponto null: sem ponto).
    function rotulo(dc, y, texto, cor, corDoPonto) {
        var x = dc.getWidth() / 2;
        if (corDoPonto != null) {
            var metade = largura(dc, Rez.Fonts.Rotulo, texto) / 2;
            dc.setColor(corDoPonto, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x - metade - p(4), p(y), p(5));
            x += p(9);
        }
        textoEm(dc, x, p(y), Rez.Fonts.Rotulo, texto, cor, CENTRO);
    }

    // Um ícone e um texto na mesma linha, centrados juntos.
    function comIcone(dc, y, icone, id, texto, cor) {
        var doIcone = largura(dc, Rez.Fonts.Icones, icone);
        var vao = p(8);
        var x = (dc.getWidth() - doIcone - vao - largura(dc, id, texto)) / 2;
        textoEm(dc, x, p(y), Rez.Fonts.Icones, icone, cor, ESQUERDA);
        textoEm(dc, x + doIcone + vao, p(y), id, texto, cor, ESQUERDA);
    }

    // Um texto corrido, em quantas linhas precisar (no máximo 4), com o meio do bloco em y.
    function paragrafo(dc, y, texto, larguraMaxima, cor) {
        var fonte = Fontes.para(Rez.Fonts.Texto, texto, Graphics.FONT_XTINY);
        var maximo = p(larguraMaxima);
        var linhas = emDuas(dc, texto, fonte, maximo);
        if (maior(dc, linhas, fonte) > maximo) {
            linhas = quebrar(dc, texto, fonte, maximo);
        }
        var n = linhas.size() > 4 ? 4 : linhas.size();
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        for (var i = 0; i < n; i++) {
            dc.drawText(dc.getWidth() / 2, p(y + (i - (n - 1) / 2.0) * 33), fonte, linhas[i], CENTRO);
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
    // diminui, e o que ainda sobrar é cortado. Devolve quantas linhas usou.
    function nome(dc, texto, y, larguraMaxima, grande) {
        var maximo = p(larguraMaxima);
        var passo = 34;
        var fonte = null;
        var linhas = null;
        if (grande) {
            fonte = Fontes.para(Rez.Fonts.Nome, texto, Graphics.FONT_TINY);
            linhas = emDuas(dc, texto, fonte, maximo);
            passo = 40;
        }
        if (linhas == null || maior(dc, linhas, fonte) > maximo) {
            fonte = Fontes.para(Rez.Fonts.NomeMenor, texto, Graphics.FONT_XTINY);
            linhas = emDuas(dc, texto, fonte, maximo);
            passo = 34;
        }
        var n = linhas.size();
        dc.setColor(Cores.TINTA, Graphics.COLOR_TRANSPARENT);
        for (var i = 0; i < n; i++) {
            dc.drawText(dc.getWidth() / 2, p(y + (i - (n - 1) / 2.0) * passo), fonte, cortar(dc, linhas[i], fonte, maximo), CENTRO);
        }
        return n;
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

    function cortar(dc, texto, fonte, maximo) {
        if (dc.getTextWidthInPixels(texto, fonte) <= maximo) {
            return texto;
        }
        var n = texto.length() - 1;
        while (n > 1 && dc.getTextWidthInPixels(texto.substring(0, n) + "…", fonte) > maximo) {
            n--;
        }
        // Sem uma ou duas letras soltas antes das reticências ("Desenvolvimento c…").
        for (var i = 1; i <= 3 && i < n; i++) {
            if (texto.substring(n - i, n - i + 1).equals(" ")) {
                n -= i;
                break;
            }
        }
        return texto.substring(0, n) + "…";
    }

    // ------------------------------------------------------------ o contorno da tela

    // Um arco de pontas redondas, de um grau a outro do mostrador (inteiros, 0 em cima).
    function arco(dc, raio, grossura, de, ate, cor) {
        var c = dc.getWidth() / 2;
        var r = p(raio);
        var meia = Math.round(grossura * escala / 2).toNumber();
        dc.setColor(cor, Graphics.COLOR_TRANSPARENT);
        if (ate - de >= 360) {
            dc.setPenWidth(meia * 2);
            dc.drawCircle(c, c, r);
            dc.setPenWidth(1);
            return;
        }
        if (ate > de) {
            dc.setPenWidth(meia * 2);
            dc.drawArc(c, c, r, Graphics.ARC_CLOCKWISE, (450 - de) % 360, (450 - ate) % 360);
            dc.setPenWidth(1);
        }
        ponta(dc, c, r, de, meia);
        ponta(dc, c, r, ate, meia);
    }

    // Meio ponto a menos que o arco: do mesmo tamanho, a ponta aparece como uma bolinha.
    function ponta(dc, c, r, grau, meia) {
        var a = Math.toRadians(grau);
        dc.fillCircle(c + r * Math.sin(a), c - r * Math.cos(a), meia - 0.5);
    }

    // O anel do treino: um pedaço por exercício, que enche com as séries dele. O pedaço de `destaque` é o do
    // exercício que está na tela.
    function anelDoTreino(dc, progressos, destaque) {
        var n = progressos.size();
        for (var i = 0; i < n; i++) {
            var de = n == 1 ? 0 : (i * 360 + n / 2) / n + 2;
            var ate = n == 1 ? 360 : ((i + 1) * 360 + n / 2) / n - 2;
            var feitas = progressos[i][0];
            var total = progressos[i][1];
            arco(dc, 202, 8, de, ate, i == destaque ? Cores.TRILHO_ATUAL : Cores.TRILHO);
            if (feitas > 0 && total > 0) {
                arco(dc, 202, 8, de, de + (ate - de) * feitas / total, Cores.ACENTO);
            }
        }
    }

    // O anel de uma contagem, que fecha quando ela acaba (fracao de 0 a 1).
    function anelDaContagem(dc, fracao, grossura, cor) {
        var raio = 206 - grossura / 2;
        arco(dc, raio, grossura, 0, 360, Cores.TRILHO);
        var ate = Math.round(360 * fracao).toNumber();
        if (ate > 0) {
            arco(dc, raio, grossura, 0, ate, cor);
        }
    }

    // O anel que gira enquanto espera a rede (Espera, abaixo, redesenha a tela).
    function anelDaEspera(dc) {
        arco(dc, 202, 8, 0, 360, Cores.TRILHO);
        var de = (System.getTimer() % 1400) * 360 / 1400;
        arco(dc, 202, 8, de, de + 80, Cores.ACENTO);
    }

    // O indicador de páginas do relógio: uma bolinha por tela na borda esquerda, a da vez em destaque.
    function paginas(dc, total, atual) {
        if (total < 2) {
            return;
        }
        var passo = total > 11 ? 70.0 / (total - 1) : 7.0;
        var c = dc.getWidth() / 2;
        var r = 184 * escala;
        for (var i = 0; i < total; i++) {
            var a = Math.toRadians(270 + (total - 1) * passo / 2 - i * passo);
            dc.setColor(i == atual ? Cores.TINTA : Cores.APAGADO, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(c + r * Math.sin(a), c - r * Math.cos(a), p(i == atual ? 5 : 3));
        }
    }

    // ------------------------------------------------------------ as dicas dos botões

    // Ao lado de um botão do relógio, a dica dele como as do relógio (um arco claro na borda, no lugar do
    // anel) e o ícone do que o botão faz nesta tela. Vem depois do anel, que ela corta.
    function dica(dc, botao, icone, cor) {
        arco(dc, 200, 18, botao - 15, botao + 15, Cores.FUNDO);
        arco(dc, 202, 4, botao - 12, botao + 12, Cores.TINTA);
        var a = Math.toRadians(botao);
        var c = dc.getWidth() / 2;
        var r = 172 * escala;
        textoEm(dc, Math.round(c + r * Math.sin(a)).toNumber(), Math.round(c - r * Math.cos(a)).toNumber(), Rez.Fonts.Icones, icone, cor, CENTRO);
        dicas.add(botao);
    }

    // ------------------------------------------------------------ o toque

    // Um lugar da tela que aceita toque (em pontos desta tela).
    function alvo(qual, x, y, l, a) {
        alvos.add([qual, x, y, l, a]);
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
        var r = 176 * escala;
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
    function botaoDeToque(dc, y, icone, texto, qual) {
        var doIcone = icone != null ? largura(dc, Rez.Fonts.Icones, icone) + p(8) : 0;
        var l = doIcone + largura(dc, Rez.Fonts.Texto, texto) + p(36);
        var a = p(40);
        var x = (dc.getWidth() - l) / 2;
        dc.setColor(Cores.CARTAO2, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x, p(y) - a / 2, l, a, a / 2);
        if (icone != null) {
            textoEm(dc, x + p(18), p(y), Rez.Fonts.Icones, icone, Cores.TINTA2, ESQUERDA);
        }
        textoEm(dc, x + p(18) + doIcone, p(y), Rez.Fonts.Texto, texto, Cores.TINTA, ESQUERDA);
        alvo(qual, x - p(24), p(y) - a / 2 - p(20), l + p(48), a + p(40));
    }

    // Um ícone grande num círculo, para o resultado de uma tela inteira (salvo, sem conexão).
    function selo(dc, y, icone, cor, fundo) {
        dc.setColor(fundo, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(dc.getWidth() / 2, p(y), p(44));
        texto(dc, y, Rez.Fonts.IconesGrandes, icone, cor);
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

// Os menus do app: os do relógio (os botões funcionam como em qualquer outro), desenhados com as letras e
// as cores do NoneFit, para um nome comprido caber em duas linhas.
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
        Tela.rotulo(dc, 104, texto, Cores.TINTA2, Cores.ACENTO);
    }
}

// Um item: o ícone e o texto, numa linha ou em duas. O que está em foco fica num cartão, como o valor em
// destaque no registro da série, que segue até a borda direita da tela.
class ItemDoMenu extends WatchUi.CustomMenuItem {

    // A do texto, em pontos da tela de 416.
    const LARGURA = 268;

    var texto;
    var icone;
    var cor;
    // Num interruptor, se está ligado; null num item comum.
    var ligado = null;
    var fonte = null;
    var linhas = null;

    function initialize(t, id, i, c) {
        CustomMenuItem.initialize(id, {});
        texto = t;
        icone = i;
        cor = c;
    }

    // A maior letra em que o texto cabe; guardada, para não medir de novo a cada passo da rolagem.
    function medir(dc) {
        var maximo = Tela.p(ligado == null ? LARGURA : LARGURA - 84);
        fonte = Fontes.para(Rez.Fonts.Nome, texto, Graphics.FONT_TINY);
        linhas = Tela.emDuas(dc, texto, fonte, maximo);
        if (Tela.maior(dc, linhas, fonte) > maximo) {
            fonte = Fontes.para(Rez.Fonts.NomeMenor, texto, Graphics.FONT_XTINY);
            linhas = Tela.emDuas(dc, texto, fonte, maximo);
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
        var meio = dc.getHeight() / 2;
        // O relógio deixa uma margem à esquerda dos itens: esq é onde a tela começa, contada do item.
        var esq = dc.getWidth() - Tela.p(416);
        var foco = isFocused();
        if (foco) {
            var x = esq + Tela.p(52);
            var l = dc.getWidth() - x + Tela.p(40);
            var a = dc.getHeight() - Tela.p(6);
            dc.setColor(Cores.ACENTO, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x, Tela.p(3), l, a, Tela.p(24));
            dc.setColor(Cores.ACENTO_FUNDO, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x + 3, Tela.p(3) + 3, l - 6, a - 6, Tela.p(24) - 3);
        }
        var corDoTexto = foco ? Cores.TINTA : Cores.TINTA2;
        Tela.textoEm(dc, esq + Tela.p(88), meio, Rez.Fonts.IconesGrandes, icone, cor != null ? cor : corDoTexto, Tela.CENTRO);
        dc.setColor(corDoTexto, Graphics.COLOR_TRANSPARENT);
        var n = linhas.size();
        for (var i = 0; i < n; i++) {
            dc.drawText(esq + Tela.p(124), meio + Tela.p((i - (n - 1) / 2.0) * 36), fonte, linhas[i], Tela.ESQUERDA);
        }
        if (ligado != null) {
            var l = Tela.p(58);
            var a = Tela.p(32);
            var x = esq + Tela.p(314);
            dc.setColor(ligado ? Cores.ACENTO : Cores.TRILHO_ATUAL, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x, meio - a / 2, l, a, a / 2);
            dc.setColor(ligado ? Cores.NO_ACENTO : Cores.TINTA, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(ligado ? x + l - a / 2 : x + a / 2, meio, a / 2 - Tela.p(5));
        }
    }
}
