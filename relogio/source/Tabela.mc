import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.WatchUi;

// As séries de um exercício numa tabela: a série, a carga × as repetições, o 1RM estimado e o RIR. É a
// mesma no treino (as feitas com o que foi feito, as outras com o previsto) e na ficha vista antes de
// começar. As colunas têm a largura do que há nelas, medida na hora, para nada encostar em nada, e a
// tabela inteira cabe na tela redonda: com muitas séries ela é mais alta e, por isso, mais estreita.
module Tabela {

    // O exercício inteiro, abaixo do rótulo da tela: o nome, as séries e, quando a última vez diz que é
    // hora, a carga a subir. O bloco fica no meio da altura, que é onde a tela é mais larga.
    // aberta: a série da vez (-1, nenhuma). comRir: guarda o lugar do RIR mesmo sem nenhum marcado
    // ainda, para as colunas não mudarem de lugar no meio do treino.
    function exercicio(dc, e, aberta, comRir) {
        var series = e["series"];
        // Até 8 linhas por tela; num exercício com mais séries, as que cercam a da vez.
        var n = series.size() > 8 ? 8 : series.size();
        var primeira = 0;
        if (series.size() > 8 && aberta > 5) {
            primeira = aberta - 5;
            if (primeira > series.size() - 8) {
                primeira = series.size() - 8;
            }
        }
        // O 1RM de cada linha, se há algum para mostrar e se alguma linha leva a seta (acima ou abaixo
        // da última vez).
        var rms = [];
        var comRm = false;
        var comSeta = false;
        for (var j = primeira; j < primeira + n; j++) {
            var rm = pulada(series[j]) ? null : Rm.daSerie(e, series[j]);
            rms.add(rm);
            if (rm != null) {
                comRm = true;
                if (series[j]["feito"] == true && Rm.tendencia(series[j], rm) != 0) {
                    comSeta = true;
                }
            }
        }
        // O cabeçalho ("1RM", "RIR") é mais uma linha; com muitas séries, a tabela fica sem ele.
        var cabecalho = comRm && n <= 6;
        var linhas = cabecalho ? n + 1 : n;

        // O nome, em duas linhas só quando há espaço para elas.
        var fonte = Graphics.FONT_XTINY;
        var nome = Tela.emDuas(dc, e["nome"], fonte, Tela.p(264));
        if (linhas > 6 && nome.size() > 1) {
            nome = [e["nome"]];
        }
        var doNome = nome.size() * 33 + 6;
        var daSubida = e["sugestao"] != null ? 38 : 0;
        // Do rótulo de cima até quase o anel, embaixo.
        var livre = 288 - doNome - daSubida;
        var passo = linhas > 0 ? livre.toFloat() / linhas : 0.0;
        if (passo > 38) {
            passo = 38.0;
        }
        var y = 72 + (livre - passo * linhas) / 2;
        for (var k = 0; k < nome.size(); k++) {
            var yDaLinha = y + 16.5 + k * 33;
            var maximo = Tela.p(Tela.larguraEm(yDaLinha - 14, yDaLinha + 14) - 8);
            Tela.textoEm(dc, dc.getWidth() / 2, Tela.p(yDaLinha), fonte, Tela.cortar(dc, nome[k], fonte, maximo), Cores.TINTA, Tela.CENTRO);
        }
        y += doNome;
        if (n > 0) {
            desenhar(dc, e, y, passo, primeira, n, rms, cabecalho, comSeta, aberta, comRir);
        }
        if (daSubida > 0) {
            var ySubida = y + passo * linhas + 21;
            subir(dc, ySubida, e, Tela.larguraEm(ySubida - 13, ySubida + 13));
        }
    }

    // As linhas da tabela, de deCima para baixo (medidas de 416), cada uma com `passo` de altura.
    function desenhar(dc, e, deCima, passo, primeira, n, rms, cabecalho, comSeta, aberta, comRir) {
        var series = e["series"];
        var peso = e["tipo"].equals("peso");
        var linhas = cabecalho ? n + 1 : n;
        // Onde a tabela cabe: a tela é redonda, à direita ficam as dicas do START e do BACK e, à
        // esquerda, os pontos das páginas. A série da vez tem um fundo que passa um pouco das colunas,
        // e também precisa caber.
        var metade = Tela.larguraEm(deCima + 4, deCima + passo * linhas - 4) / 2;
        var esquerda = 208 - metade + 8;
        if (esquerda < 44) {
            esquerda = 44;
        }
        var direita = 208 + metade - 8;
        if (direita > 336) {
            direita = 336;
        }
        var maxima = Tela.p(direita - esquerda);
        // Do mais completo ao mais enxuto, até caber na largura: 0, a carga e as repetições em letra
        // maior; 1, tudo na menor; 2, "A" em vez de "Aq"; 3, o 1RM sem o décimo; 4, o RIR sem o nome
        // em cima; 5, sem o RIR.
        var nivel = passo >= 34 ? 0 : 1;
        var colunas = medir(dc, e, primeira, n, rms, nivel, comRir, cabecalho, comSeta);
        while (colunas[6] > maxima && nivel < 5) {
            nivel++;
            colunas = medir(dc, e, primeira, n, rms, nivel, comRir, cabecalho, comSeta);
        }
        var pequena = Graphics.FONT_XTINY;
        var fonte = nivel == 0 ? Graphics.FONT_TINY : pequena;
        // No meio da tela, se couber; senão, encostada no limite da direita.
        var x = dc.getWidth() / 2 - colunas[6] / 2;
        if (x + colunas[6] > Tela.p(direita)) {
            x = Tela.p(direita) - colunas[6];
        }
        if (x < Tela.p(esquerda)) {
            x = Tela.p(esquerda);
        }
        // Onde fica cada coluna: a marca (pelo meio), a carga (pela direita), o ×, as repetições (pela
        // esquerda), o 1RM (pela direita), a seta e o RIR (pelo meio).
        var xMarca = x + colunas[0] / 2;
        var xCarga = x + colunas[0] + Tela.p(VAO) + colunas[1];
        var xVezes = xCarga + colunas[2] / 2;
        var xReps = xCarga + colunas[2];
        var xRm = xReps + colunas[3] + colunas[4];
        var xRir = xRm + Tela.p(SETA) + (colunas[5] - Tela.p(SETA)) / 2;
        var y = deCima + passo / 2;
        if (cabecalho) {
            Tela.textoEm(dc, xRm, Tela.p(y), pequena, "1RM", Cores.APAGADO, Tela.DIREITA);
            if (colunas[5] > 0 && nivel < 4) {
                Tela.textoEm(dc, xRir, Tela.p(y), pequena, "RIR", Cores.APAGADO, Tela.CENTRO);
            }
            y += passo;
        }
        for (var j = primeira; j < primeira + n; j++) {
            var s = series[j];
            var yLinha = Tela.p(y);
            var daVez = j == aberta;
            if (daVez) {
                Tela.caixa(dc, x - Tela.p(8), Tela.p(y - passo / 2 + 1), colunas[6] + Tela.p(16), Tela.p(passo - 2), Tela.p(12), Cores.CARTAO2);
            }
            var feita = s["feito"] == true;
            var cor = feita ? Cores.ACENTO : (daVez ? Cores.TINTA : (pulada(s) ? Cores.APAGADO : Cores.TINTA2));
            var corMenor = feita ? Cores.ACENTO : Cores.APAGADO;
            Tela.textoEm(dc, xMarca, yLinha, pequena, marca(series, j, nivel >= 2), feita ? Cores.ACENTO : (s["aq"] == true ? Cores.ALERTA : Cores.APAGADO), Tela.CENTRO);
            y += passo;
            if (pulada(s)) {
                Tela.textoEm(dc, x + colunas[0] + Tela.p(VAO), yLinha, pequena, "pulada", cor, Tela.ESQUERDA);
                continue;
            }
            Tela.textoEm(dc, xCarga, yLinha, fonte, valor(e, s), cor, Tela.DIREITA);
            if (!peso) {
                // Sem carga: "12 reps" ou "60 seg" e, na feita, o RIR por extenso.
                Tela.textoEm(dc, xCarga + Tela.p(6), yLinha, pequena, unidade(e), corMenor, Tela.ESQUERDA);
                if (colunas[5] > 0 && feita && s["rir"] != null) {
                    Tela.textoEm(dc, xReps + colunas[3] + Tela.p(SETA), yLinha, pequena, "RIR " + s["rir"].format("%d"), Cores.TINTA2, Tela.ESQUERDA);
                }
                continue;
            }
            Tela.textoEm(dc, xVezes, yLinha, pequena, "×", corMenor, Tela.CENTRO);
            Tela.textoEm(dc, xReps, yLinha, fonte, Texto.numero(s["reps"]), cor, Tela.ESQUERDA);
            var rm = rms[j - primeira];
            if (rm != null) {
                Tela.textoEm(dc, xRm, yLinha, pequena, doRm(rm, nivel >= 3), feita ? Cores.TINTA : Cores.APAGADO, Tela.DIREITA);
                var sobe = feita ? Rm.tendencia(s, rm) : 0;
                if (sobe != 0) {
                    Tela.seta(dc, xRm + Tela.p(10), yLinha, sobe > 0, sobe > 0 ? Cores.ACENTO : Cores.CRITICO);
                }
            }
            if (colunas[5] > 0 && feita && s["rir"] != null) {
                Tela.textoEm(dc, xRir, yLinha, pequena, s["rir"].format("%d"), Cores.TINTA2, Tela.CENTRO);
            }
        }
    }

    // O vão entre a marca da série e a carga, e o que fica depois do 1RM, onde vai a seta.
    const VAO = 10;
    const SETA = 22;

    // O 1RM de uma linha: com um décimo ou, na tabela apertada, inteiro.
    function doRm(valor, inteiro) {
        return inteiro ? Math.round(valor).toNumber().format("%d") : Texto.decimo(valor);
    }

    // A largura de cada coluna, em pontos desta tela: [marca, carga, × (com o vão dos dois lados),
    // repetições (ou a unidade, sem carga), 1RM (com o vão antes), RIR (com o vão antes, onde vai a
    // seta), tudo].
    function medir(dc, e, primeira, n, rms, nivel, comRir, cabecalho, comSeta) {
        var series = e["series"];
        var peso = e["tipo"].equals("peso");
        var pequena = Graphics.FONT_XTINY;
        var fonte = nivel == 0 ? Graphics.FONT_TINY : pequena;
        var marcas = 0;
        var cargas = 0;
        var reps = 0;
        var rm = 0;
        for (var j = primeira; j < primeira + n; j++) {
            var s = series[j];
            marcas = maior(marcas, dc.getTextWidthInPixels(marca(series, j, nivel >= 2), pequena));
            if (pulada(s)) {
                continue;
            }
            cargas = maior(cargas, dc.getTextWidthInPixels(valor(e, s), fonte));
            if (peso) {
                reps = maior(reps, dc.getTextWidthInPixels(Texto.numero(s["reps"]), fonte));
            }
            if (rms[j - primeira] != null) {
                rm = maior(rm, dc.getTextWidthInPixels(doRm(rms[j - primeira], nivel >= 3), pequena));
            }
        }
        var vezes = 0;
        if (peso) {
            vezes = dc.getTextWidthInPixels("×", pequena) + Tela.p(12);
        } else {
            reps = Tela.p(6) + dc.getTextWidthInPixels(unidade(e), pequena);
        }
        if (rm > 0) {
            if (cabecalho) {
                rm = maior(rm, dc.getTextWidthInPixels("1RM", pequena));
            }
            rm += Tela.p(12);
        }
        var doRir = 0;
        if (comRir && nivel < 5) {
            doRir = Tela.p(SETA) + dc.getTextWidthInPixels(!peso ? "RIR 0" : (cabecalho && nivel < 4 ? "RIR" : "0"), pequena);
        }
        var tudo = marcas + Tela.p(VAO) + cargas + vezes + reps + rm + doRir;
        if (doRir == 0 && comSeta) {
            tudo += Tela.p(SETA);
        }
        return [marcas, cargas, vezes, reps, rm, doRir, tudo];
    }

    function maior(a, b) {
        return a > b ? a : b;
    }

    function pulada(s) {
        return s["pulada"] == true;
    }

    // A carga, o tempo ou, num exercício sem carga, as repetições.
    function valor(e, s) {
        var tipo = e["tipo"];
        return tipo.equals("peso") ? Texto.peso(s["peso"]) : Texto.numero(tipo.equals("tempo") ? s["tempo"] : s["reps"]);
    }

    function unidade(e) {
        return e["tipo"].equals("tempo") ? "seg" : "reps";
    }

    // "Aq" (ou "A", na tabela apertada) ou o número da série de trabalho.
    function marca(series, j, curta) {
        if (series[j]["aq"] == true) {
            return curta ? "A" : "Aq";
        }
        var numero = 0;
        for (var k = 0; k <= j; k++) {
            if (series[k]["aq"] != true) {
                numero++;
            }
        }
        return numero.format("%d");
    }

    // A linha de subir a carga de um exercício ("subir: 32 kg × 7"), com o meio em y, na forma mais
    // completa que couber em `maxima` (medida de 416); nada, se a última vez não disse para subir.
    function subir(dc, y, e, maxima) {
        var sugestao = e["sugestao"];
        if (sugestao == null) {
            return;
        }
        var meta = e["sugestaoReps"];
        var carga = Texto.peso(sugestao);
        var fim = meta != null ? " × " + meta : "";
        var formas = ["subir: " + carga + " kg" + fim, "subir: " + carga + fim, carga + " kg" + fim, carga + fim];
        var livre = Tela.p(maxima) - Tela.larguraDoIcone(dc, Icones.SUBIR) - Tela.p(8);
        var texto = formas[formas.size() - 1];
        for (var k = 0; k < formas.size(); k++) {
            if (dc.getTextWidthInPixels(formas[k], Graphics.FONT_XTINY) <= livre) {
                texto = formas[k];
                break;
            }
        }
        Tela.comIcone(dc, y, Icones.SUBIR, Graphics.FONT_XTINY, texto, Cores.ALERTA);
    }
}
