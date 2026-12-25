import Toybox.Application;
import Toybox.Lang;
import Toybox.System;

// O toque na tela: vale quando o relógio aceita toque (e ele está ligado nos ajustes do relógio) e não
// foi desligado em "Toque na tela", no menu do treino. Desligado, a tela não reage a toque nem a
// deslize, e o app fica só nos botões.
module Toque {

    // O que está guardado; null antes de ler.
    var escolha = null;

    function ligado() {
        return permitido() && System.getDeviceSettings().isTouchScreen;
    }

    // O que "Toque na tela" diz (ligado, se nunca mexeram).
    function permitido() {
        if (escolha == null) {
            var guardado = Application.Storage.getValue(Config.GUARDA_TOQUE);
            escolha = guardado == null ? true : guardado;
        }
        return escolha;
    }

    function trocar() {
        escolha = !permitido();
        Application.Storage.setValue(Config.GUARDA_TOQUE, escolha);
    }
}
