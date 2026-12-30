/** O motor de desenho (OpenCASCADE em WebAssembly) fora da linha principal da tela. O `.wasm` é um arquivo à parte, trocável. */
import { OcctKernel } from "occt-wasm"
import endereco from "occt-wasm/dist/occt-wasm.wasm?url"

import { Montagem } from "./montagem"
import type { Pedido, Resposta, Respostas } from "./protocolo"

const arquivos = new Map<string, ArrayBuffer>()
const pronta = OcctKernel.init({ wasm: endereco }).then((k) => new Montagem(k, (sha) => arquivos.get(sha)))
let vez = 0

function responder(m: Montagem, p: Pedido): Respostas[keyof Respostas] {
  switch (p.tipo) {
    case "montar": return { ...m.montar(p.operacoes, p.ate), vez: (vez = p.id) }
    case "face": return p.vez === vez ? m.face(p.face) : null
    case "esboco": return m.esboco(p.operacao)
    case "step": return m.step()
    case "arquivo": arquivos.set(p.sha, p.dados); return null
  }
}

self.onmessage = async ({ data }: MessageEvent<Pedido>) => {
  let resposta: Resposta
  const levar: Transferable[] = []
  try {
    const valor = responder(await pronta, data)
    resposta = { id: data.id, valor }
    if (valor && typeof valor === "object" && "peca" in valor && valor.peca) {
      const { posicoes, normais, indices, trechos, arestas } = valor.peca.malha
      levar.push(...[posicoes, normais, indices, trechos, arestas].map((a) => a.buffer as ArrayBuffer))
    }
  } catch (e) {
    resposta = { id: data.id, erro: String((e as Error)?.message ?? e), caiu: true }
  }
  self.postMessage(resposta, { transfer: levar })
}
