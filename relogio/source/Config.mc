// O endereço da função do NoneFit (supabase/functions/relogio). Público: a chave do relógio,
// que fica em Chave.mc (fora do git, feita por scripts/nova-chave.mjs), é o que dá acesso.
module Config {
    const URL = "https://spxcmcvvosbloasbgnrb.supabase.co/functions/v1/relogio";
    // Aviso curto antes do fim do descanso, em segundos.
    const AVISO_ANTES = 10;
    // O que "Mais 15 s", no menu, soma ao descanso, em segundos.
    const MAIS_DESCANSO = 15;
    // Passo do tempo nas séries por tempo (prancha), em segundos.
    const PASSO_TEMPO = 5;
    // Chaves do Storage: o treino em andamento, o treino feito ainda não salvo no NoneFit e a última ficha baixada.
    const GUARDA_TREINO = "treino";
    const GUARDA_PENDENTE = "pendente";
    const GUARDA_FICHA = "ficha";
}
