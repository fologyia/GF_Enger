import { beforeEach, describe, expect, it } from "vitest"

import { traduzir } from "@/idioma"
import { abrirNaBancada, lerAberto, mudarEstudo, useEstudoAberto } from "@/modules/pecas/aberto"
import { arquivosSoltos } from "@/modules/pecas/Comeco"
import { estudoInicial, type Estudo, type Gravado } from "@/modules/pecas/modelo"
import { alternarSoPeca, MEDIDAS, mostrarDados, mostrarResultados, mostrarSecao, SECOES, secaoDa, useVista } from "@/modules/pecas/vista"

const vista = () => { const { secao, dados, resultados, soPeca } = useVista.getState(); return { secao, dados, resultados, soPeca } }

describe("arranjo da bancada", () => {
  beforeEach(() => useVista.setState({ secao: "arquivos", dados: true, resultados: true, lugar: "lado", soPeca: false, medidas: MEDIDAS }))

  it("cada pendência leva a uma parte dos dados que existe", () => {
    expect(["arquivos", "escopo", "material", "rodada:abc", "rodada", "criterios", "projeto", "linhas", "regioes", "identificacao"].map(secaoDa))
      .toEqual(["arquivos", "escopo", "material", "rodadas", "rodadas", "criterios", "criterios", "medicoes", "medicoes", "identificacao"])
    expect(SECOES).toContain(secaoDa("um destino novo do servidor"))
  })
  it("a faixa troca de parte, e a parte que já está à vista recolhe o painel", () => {
    mostrarSecao("material", true)
    expect(vista()).toMatchObject({ secao: "material", dados: true })
    mostrarSecao("material", true)
    expect(vista()).toMatchObject({ secao: "material", dados: false })
    mostrarSecao("material", true)
    expect(vista().dados).toBe(true)
  })
  it("uma pendência traz a parte dela mesmo com o painel recolhido ou só a peça à vista", () => {
    mostrarDados(false)
    mostrarSecao("escopo")
    expect(vista()).toMatchObject({ secao: "escopo", dados: true })
    mostrarSecao("escopo")
    expect(vista().dados).toBe(true)
    alternarSoPeca()
    mostrarSecao("criterios")
    expect(vista()).toEqual({ secao: "criterios", dados: true, resultados: true, soPeca: false })
  })
  it("só a peça: volta ao que estava aberto, e com tudo recolhido traz os painéis", () => {
    mostrarResultados(false)
    alternarSoPeca()
    expect(vista()).toMatchObject({ soPeca: true })
    alternarSoPeca()
    expect(vista()).toMatchObject({ dados: true, resultados: false, soPeca: false })
    mostrarDados(false)
    alternarSoPeca()
    expect(vista()).toMatchObject({ dados: true, resultados: true, soPeca: false })
  })
})

describe("estudo aberto", () => {
  const comRodada = (): Estudo => ({ ...estudoInicial(), nome: "Garra", rodadas: [{ chave: "a", arquivos: [], pecas: [], etapas: [] }] as unknown as Estudo["rodadas"] })
  const gravado = (nome = "Garra"): Gravado => ({ documento: { id: "d1", projeto_id: "p1", nome, versao: 1 }, estudo: comRodada() }) as unknown as Gravado
  const ler = (projeto: string | null) => lerAberto(useEstudoAberto.getState(), projeto)

  it("a bancada vazia não tem o que guardar; um envio novo tem", () => {
    abrirNaBancada(null)
    expect(ler(null)).toMatchObject({ doc: null, porGuardar: false, alterado: false })
    abrirNaBancada(null, comRodada())
    expect(ler(null)).toMatchObject({ doc: null, titulo: "Garra", porGuardar: true })
  })
  it("sem nome, o estudo leva o do modelo do SolidWorks", () => {
    const com = (modelo: string): Estudo => ({ ...estudoInicial(), rodadas: [{ ...comRodada().rodadas[0]!, modelo }] })
    abrirNaBancada(null, com("Cantoneira 5.SLDPRT"))
    expect(ler(null).titulo).toBe("Cantoneira 5")
    abrirNaBancada(null, com("Garra v2.sldasm"))
    expect(ler(null).titulo).toBe("Garra v2")
    abrirNaBancada(null, com(""))
    expect(ler(null).titulo).toBe(traduzir("fea.defaultName"))
    useEstudoAberto.setState({ nome: "Garra revisada" })
    expect(ler(null).titulo).toBe("Garra revisada")
  })
  it("o estudo gravado só fica por guardar quando algo muda, no conteúdo ou no nome", () => {
    abrirNaBancada(gravado())
    expect(ler("p1")).toMatchObject({ alterado: false, porGuardar: false })
    mudarEstudo((e) => ({ ...e, principal: "a" }))
    expect(ler("p1")).toMatchObject({ alterado: true, porGuardar: true })
    abrirNaBancada(gravado())
    useEstudoAberto.setState({ nome: "Garra revisada" })
    expect(ler("p1")).toMatchObject({ titulo: "Garra revisada", alterado: true })
  })
  it("em outro projeto, o estudo aberto vira uma cópia a guardar, sem mexer no documento", () => {
    abrirNaBancada(gravado())
    expect(ler("p2")).toMatchObject({ doc: null, alterado: false, titulo: "Garra" })
  })
  it("cada estudo aberto recomeça a vista da peça", () => {
    const antes = useEstudoAberto.getState().vez
    abrirNaBancada(gravado())
    abrirNaBancada(null)
    expect(useEstudoAberto.getState().vez).toBe(antes + 2)
  })
})

describe("arquivos soltos na tela", () => {
  const arquivo = (nome: string) => ({ isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File(["x"], nome)) })
  // O navegador entrega a pasta em partes e termina com uma vazia.
  const pasta = (partes: unknown[][]) => ({ isFile: false, isDirectory: true, createReader: () => {
    const fila = [...partes, []]
    return { readEntries: (ok: (e: unknown[]) => void) => ok(fila.shift()!) }
  } })
  const soltar = (entradas: unknown[], arquivos: File[] = []) =>
    arquivosSoltos({ items: entradas.map((e) => ({ webkitGetAsEntry: () => e })), files: arquivos } as unknown as DataTransfer).then((l) => l.map((f) => f.name))

  it("arquivos avulsos vão como vieram, para o servidor dizer o que não leu", async () => {
    expect(await soltar([arquivo("a.csv")], [new File(["x"], "a.csv"), new File(["x"], "foto.png")])).toEqual(["a.csv", "foto.png"])
  })
  it("da pasta da macro vão só os que servem, com as pastas de dentro", async () => {
    expect(await soltar([pasta([[arquivo("peca-dados.csv"), arquivo("peca.STL")], [pasta([[arquivo("etapa-1.csv"), arquivo("LEIA.pdf")]]), arquivo("resultado.CWR")]])]))
      .toEqual(["peca-dados.csv", "peca.STL", "etapa-1.csv"])
  })
})
