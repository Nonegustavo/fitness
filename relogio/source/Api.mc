import Toybox.Communications;
import Toybox.Lang;
import Toybox.Time;
import Toybox.Time.Gregorian;

// As duas chamadas à função do NoneFit, pelo celular (app Garmin Connect, via Bluetooth).
module Api {

    // O dia de hoje no relógio, AAAA-MM-DD.
    function hoje() {
        var info = Gregorian.info(Time.now(), Time.FORMAT_SHORT);
        return info.year.format("%04d") + "-" + info.month.format("%02d") + "-" + info.day.format("%02d");
    }

    function opcoes() {
        return {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => {
                "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON,
                "X-Chave" => Chave.VALOR
            },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };
    }

    // O treino do dia; fichaId (ou null) pede uma ficha específica.
    // callback(codigo, dados): codigo 200 com o treino, ou o erro.
    function treino(fichaId, callback) {
        var corpo = { "acao" => "treino", "dia" => hoje() };
        if (fichaId != null) {
            corpo["fichaId"] = fichaId;
        }
        Communications.makeWebRequest(Config.URL, corpo, opcoes(), callback);
    }

    // Salva o treino feito. callback(codigo, dados).
    function salvar(sessao, callback) {
        Communications.makeWebRequest(Config.URL, { "acao" => "salvar", "sessao" => sessao }, opcoes(), callback);
    }

    // Uma frase para o erro de uma chamada.
    function textoDoErro(codigo) {
        if (codigo == 401) {
            return "Chave recusada";
        }
        if (codigo == Communications.BLE_CONNECTION_UNAVAILABLE || codigo == Communications.BLE_HOST_TIMEOUT
            || codigo == Communications.BLE_SERVER_TIMEOUT || codigo == Communications.BLE_NO_DATA
            || codigo == Communications.BLE_REQUEST_CANCELLED || codigo == Communications.BLE_QUEUE_FULL) {
            return "Sem conexão com o celular";
        }
        if (codigo == Communications.NETWORK_REQUEST_TIMED_OUT) {
            return "O servidor demorou";
        }
        return "Erro " + codigo;
    }
}
