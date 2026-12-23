/** Sem acento e em minúsculas, para comparar nomes e procurar. */
export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR")
