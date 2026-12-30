/** O motor de desenho do lado da tela: uma peça por vez, com o último pedido valendo quando ele está ocupado. */
import { useEffect, useRef, useState } from "react"

import type { NaTela, Pedido, Resposta, Respostas } from "./protocolo"
import type { Operacao } from "./tipos"

/** Passado este tempo numa conta que já não interessa, o motor é parado e começa de novo. */
const PACIENCIA = 12_000

export class MotorParou extends Error {
  constructor(readonly caiu: boolean, detalhe = "") { super(detalhe) }
}
type Sem<T> = T extends unknown ? Omit<T, "id"> : never

export class Motor {
  private trabalhador: Worker | null = null
  private esperas = new Map<number, { aceitar: (valor: never) => void; recusar: (erro: Error) => void }>()
  private n = 0
  private enviados = new Set<string>()

  /** `buscar`: o conteúdo de um STEP guardado no projeto; `null` se ele não está mais lá. */
  constructor(private readonly buscar: (sha: string) => Promise<ArrayBuffer | null>) {}

  private ligar(): Worker {
    if (this.trabalhador) return this.trabalhador
    const novo = new Worker(new URL("./trabalhador.ts", import.meta.url), { type: "module" })
    novo.onmessage = ({ data }: MessageEvent<Resposta>) => {
      const espera = this.esperas.get(data.id)
      this.esperas.delete(data.id)
      if ("valor" in data) espera?.aceitar(data.valor as never)
      else { espera?.recusar(new MotorParou(data.caiu, data.erro)); if (data.caiu) this.fechar() }
    }
    // O próprio Worker não carregou (rede, arquivo ausente).
    novo.onerror = (e) => { e.preventDefault(); this.fechar(e.message) }
    return (this.trabalhador = novo)
  }

  private pedir<T extends Pedido["tipo"]>(pedido: Sem<Extract<Pedido, { tipo: T }>>, levar: Transferable[] = []): Promise<Respostas[T]> {
    const id = ++this.n
    return new Promise((aceitar, recusar) => {
      this.esperas.set(id, { aceitar: aceitar as (valor: never) => void, recusar })
      this.ligar().postMessage({ ...pedido, id }, levar)
    })
  }

  /** Para tudo o que está em curso. O próximo pedido liga outro. */
  fechar(detalhe = "") {
    this.trabalhador?.terminate()
    this.trabalhador = null
    this.enviados.clear()
    const paradas = [...this.esperas.values()]
    this.esperas.clear()
    for (const { recusar } of paradas) recusar(new MotorParou(false, detalhe))
  }

  async montar(operacoes: Operacao[], ate: number): Promise<NaTela> {
    const enviar = async () => {
      for (const o of operacoes) {
        if (o.tipo !== "step" || o.suprimida || this.enviados.has(o.arquivo)) continue
        const dados = await this.buscar(o.arquivo)
        if (!dados) continue
        this.enviados.add(o.arquivo)
        void this.pedir<"arquivo">({ tipo: "arquivo", sha: o.arquivo, dados }, [dados]).catch(() => undefined)
      }
      return this.pedir<"montar">({ tipo: "montar", operacoes, ate })
    }
    try {
      return await enviar()
    } catch (e) {
      // A memória do motor pode ter acabado depois de muito uso: um novo refaz a peça do começo, uma vez.
      if (!(e instanceof MotorParou && e.caiu)) throw e
      return enviar()
    }
  }

  face(face: number, vez: number) { return this.pedir<"face">({ tipo: "face", face, vez }) }
  esboco(operacao: number) { return this.pedir<"esboco">({ tipo: "esboco", operacao }) }
  step() { return this.pedir<"step">({ tipo: "step" }) }
}

export interface NoDesenho {
  /** A última peça montada, e as operações de que ela saiu. */
  montada: NaTela | null
  de: Operacao[] | null
  ate: number
  erro: string | null
}

/** A peça montada a partir das operações. `null` deixa na tela a última que foi montada. */
export function useMontagem(buscar: (sha: string) => Promise<ArrayBuffer | null>, operacoes: Operacao[] | null, ate: number) {
  const comoBuscar = useRef(buscar)
  comoBuscar.current = buscar
  const [motor] = useState(() => new Motor((sha) => comoBuscar.current(sha)))
  const [estado, definir] = useState<NoDesenho>({ montada: null, de: null, ate: 0, erro: null })
  const [tentativa, tentar] = useState(0)
  const quer = useRef<{ operacoes: Operacao[]; ate: number } | null>(null)
  const inicio = useRef<number | null>(null)
  const viva = useRef(true)

  useEffect(() => {
    viva.current = true
    return () => { viva.current = false; quer.current = null; motor.fechar() }
  }, [motor])

  useEffect(() => {
    if (!operacoes) return
    quer.current = { operacoes, ate }
    if (inicio.current !== null) {
      const daVez = inicio.current
      const espera = window.setTimeout(() => { if (inicio.current === daVez && quer.current) motor.fechar() }, Math.max(0, PACIENCIA - (performance.now() - daVez)))
      return () => window.clearTimeout(espera)
    }
    void (async () => {
      while (quer.current) {
        const agora = quer.current
        quer.current = null
        inicio.current = performance.now()
        let novo: NoDesenho | null = null
        try {
          novo = { montada: await motor.montar(agora.operacoes, agora.ate), de: agora.operacoes, ate: agora.ate, erro: null }
        } catch (e) {
          // Parado porque já havia um pedido mais novo: não é erro.
          if (!quer.current) novo = { montada: null, de: agora.operacoes, ate: agora.ate, erro: (e as Error).message || "?" }
        }
        inicio.current = null
        if (novo && viva.current) definir((antes) => ({ ...novo, montada: novo.montada ?? antes.montada }))
      }
    })()
  }, [motor, operacoes, ate, tentativa])

  return {
    motor, ...estado, emDia: operacoes === null || (estado.de === operacoes && estado.ate === ate && !estado.erro),
    tentarDeNovo: () => tentar((n) => n + 1),
  }
}
