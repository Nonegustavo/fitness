// O endereço da função do NoneFit (supabase/functions/relogio). Público: a chave do relógio,
// que fica em Chave.mc (fora do git, feita por scripts/nova-chave.mjs), é o que dá acesso.
module Config {
    const URL = "https://spxcmcvvosbloasbgnrb.supabase.co/functions/v1/relogio";
    // Aviso curto antes do fim do descanso, em segundos.
    const AVISO_ANTES = 10;
    // O que "Mais 15 s", no menu, soma ao descanso, em segundos.
    const MAIS_DESCANSO = 15;
    // Passo do tempo nas séries por tempo (prancha), em segundos: no registro da série feita e nos
    // botões e itens do menu que mudam o tempo da série a fazer. E até onde esse tempo pode ir.
    const PASSO_TEMPO = 5;
    const TEMPO_MAXIMO = 3600;
    // Quanto o registro da série fica aberto sem ninguém mexer quando já há série para fazer, em segundos.
    const FECHA_REGISTRO = 15;
    // Quanto o indicador de páginas fica à vista depois de trocar de tela, em segundos (como o do relógio).
    const PAGINAS_A_VISTA = 3;
    // Quanto o dedo arrasta para mudar um valor em um passo, em pontos da tela de 416.
    const PASSO_DO_DEDO = 36;
    // Quanto dura a troca de uma tela por outra, em ms, e quanto o dedo precisa levar a página (em pontos
    // da tela de 416) para ela trocar ao soltar; com menos, ela volta.
    const TROCA_MS = 260;
    const PUXAO = 56;
    // Chaves do Storage: o treino em andamento, o treino feito ainda não salvo no NoneFit, a última ficha
    // baixada e o toque na tela (false: desligado no menu do treino).
    const GUARDA_TREINO = "treino";
    const GUARDA_PENDENTE = "pendente";
    const GUARDA_FICHA = "ficha";
    const GUARDA_TOQUE = "toque";
}
