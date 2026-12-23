import { describe, expect, it } from "vitest"

import { arquivosSoltos } from "@/components/soltar"

const arquivo = (nome: string) => ({ isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File(["x"], nome)) })
// O navegador entrega a pasta em partes e termina com uma vazia.
const pasta = (partes: unknown[][]) => ({ isFile: false, isDirectory: true, createReader: () => {
  const fila = [...partes, []]
  return { readEntries: (ok: (e: unknown[]) => void) => ok(fila.shift()!) }
} })
const soltar = (aceitos: string, entradas: unknown[], arquivos: File[] = []) =>
  arquivosSoltos({ items: entradas.map((e) => ({ webkitGetAsEntry: () => e })), files: arquivos } as unknown as DataTransfer, aceitos)
    .then((l) => l.map((f) => f.name))

describe("arquivos soltos na tela", () => {
  it("arquivos avulsos vão como vieram, para o servidor dizer o que não leu", async () => {
    expect(await soltar(".csv,.stl", [arquivo("a.csv")], [new File(["x"], "a.csv"), new File(["x"], "foto.png")])).toEqual(["a.csv", "foto.png"])
  })
  it("da pasta da macro vão só os que a ferramenta lê, com as pastas de dentro", async () => {
    const daMacro = () => [pasta([[arquivo("peca-dados.csv"), arquivo("peca.STL")], [pasta([[arquivo("etapa-1.csv"), arquivo("LEIA.pdf")]]), arquivo("resultado.CWR")]])]
    expect(await soltar(".csv,.stl,.zip,.txt", daMacro())).toEqual(["peca-dados.csv", "peca.STL", "etapa-1.csv"])
    expect(await soltar(".csv,.txt,.json", daMacro())).toEqual(["peca-dados.csv", "etapa-1.csv"])
  })
})
