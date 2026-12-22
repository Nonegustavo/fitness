import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// NoneFit Treino: segue no relógio a ficha de musculação do dia do NoneFit, conta o descanso
// com vibração e salva o treino feito no NoneFit (e a atividade no Garmin Connect).
class RelogioApp extends Application.AppBase {

    // O treino em andamento (Treino), ou null.
    var treino = null;

    function initialize() {
        AppBase.initialize();
    }

    function onStart(state) {
    }

    // Fechando no meio: guarda o treino e salva a atividade gravada até aqui no Garmin.
    function onStop(state) {
        if (treino != null) {
            treino.salvarEstado();
            treino.parar(true);
        }
    }

    function getInitialView() {
        var guardado = Treino.guardado();
        if (guardado != null) {
            treino = guardado;
            treino.comecar();
            var view = new TreinoView();
            return [view, new TreinoDelegate(view)];
        }
        var inicio = new InicioView();
        return [inicio, new InicioDelegate(inicio)];
    }
}

function app() {
    return Application.getApp();
}
