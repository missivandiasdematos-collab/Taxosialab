/* ============================================================
   ARMAZENAMENTO LOCAL À PROVA DE FALHA (rodada 24)

   O navegador pode recusar o localStorage inteiro (Safari em janela
   privada, cookies bloqueados, iframe sem permissão) e pode estourar a
   cota (5 MB) quando o histórico guarda miniaturas. Antes, qualquer um
   desses casos lançava exceção dentro de useEffect — e a tela ficava em
   branco no próximo clique.

   Regras daqui:
   • leitura nunca lança: em caso de bloqueio, cai para memória e, se o
     conteúdo salvo estiver corrompido, devolve o valor padrão;
   • gravação tenta o armazenamento real e, se a cota estourar, o
     chamador decide o que descartar (ver gravarComFaxina);
   • nada de migração: o formato salvo continua o mesmo das rodadas
     anteriores, então os dados que já existem são lidos como estão.
   ============================================================ */

/** espelho em memória — mantém a sessão viva mesmo sem localStorage */
const memoria = new Map<string, string>();

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage, se o navegador permitir; null quando bloqueado */
export function armazenamento(): StorageLike | null {
  try {
    const g = globalThis as unknown as { localStorage?: StorageLike };
    const ls = g.localStorage;
    if (!ls) return null;
    // teste de escrita: alguns navegadores expõem o objeto e falham só ao usar
    const probe = "__taxosia_probe__";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

/** true quando o navegador aceita gravação (útil para avisar o usuário) */
export function armazenamentoDisponivel(): boolean {
  return armazenamento() !== null;
}

export function lerTexto(chave: string): string | null {
  try {
    const valor = armazenamento()?.getItem(chave);
    if (valor !== null && valor !== undefined) return valor;
  } catch {
    /* cai para a memória */
  }
  return memoria.get(chave) ?? null;
}

/** grava; devolve false quando não foi possível guardar no navegador */
export function gravarTexto(chave: string, valor: string): boolean {
  try {
    const ls = armazenamento();
    if (ls) {
      ls.setItem(chave, valor);
      memoria.delete(chave);
      return true;
    }
  } catch {
    /* cota estourada → fica só na memória */
  }
  memoria.set(chave, valor);
  return false;
}

export function apagarChave(chave: string): void {
  memoria.delete(chave);
  try {
    armazenamento()?.removeItem(chave);
  } catch {
    /* nada a fazer */
  }
}

/** JSON com validação: conteúdo corrompido ou de formato antigo vira o padrão */
export function lerJson<T>(chave: string, valido: (v: unknown) => v is T, padrao: T): T {
  const raw = lerTexto(chave);
  if (!raw) return padrao;
  try {
    const parsed: unknown = JSON.parse(raw);
    return valido(parsed) ? parsed : padrao;
  } catch {
    return padrao;
  }
}

/**
 * Gravação em degraus: tenta o valor completo; se estourar a cota, aplica
 * `enxugar` (ex.: remover miniaturas, cortar itens antigos) até caber.
 * Devolve o valor que foi realmente guardado e quantas tentativas houve.
 */
export function gravarComFaxina<T>(
  chave: string,
  valor: T,
  enxugar: (atual: T, tentativa: number) => T | null,
  serializar: (v: T) => string = (v) => JSON.stringify(v),
): { guardado: T; caberNoNavegador: boolean; tentativas: number } {
  let atual = valor;
  let tentativas = 0;
  for (;;) {
    tentativas++;
    if (gravarTexto(chave, serializar(atual))) {
      return { guardado: atual, caberNoNavegador: true, tentativas };
    }
    const menor = enxugar(atual, tentativas);
    if (menor === null) return { guardado: atual, caberNoNavegador: false, tentativas };
    atual = menor;
  }
}

/* ---------------- validadores usados pelo app ---------------- */

export const ehArray = <T>(v: unknown): v is T[] => Array.isArray(v);

export function ehObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** registro do histórico: só entra o que o app consegue desenhar */
export function pareceRegistroHistorico(v: unknown): boolean {
  if (!ehObjeto(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.assetName === "string" &&
    typeof r.timestamp === "number" &&
    typeof r.thumbnail === "string" &&
    ehObjeto(r.metrics) &&
    (r.report === null || ehObjeto(r.report))
  );
}

/** entrada do diário: WIN/LOSS precisa de sinal, nota e desfecho válidos */
export function pareceEntradaDiario(v: unknown): boolean {
  if (!ehObjeto(v)) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    typeof e.timestamp === "number" &&
    typeof e.nota === "number" &&
    (e.outcome === "WIN" || e.outcome === "LOSS" || e.outcome === null || e.outcome === undefined) &&
    Array.isArray(e.gatilhos ?? [])
  );
}

/** regra de aprendizado: id/texto/ajuste numérico coerentes */
export function pareceRegra(v: unknown): boolean {
  if (!ehObjeto(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.text === "string" &&
    typeof r.delta === "number" &&
    Number.isFinite(r.delta) &&
    (r.trigger === "compra" || r.trigger === "venda" || r.trigger === "qualquer")
  );
}
