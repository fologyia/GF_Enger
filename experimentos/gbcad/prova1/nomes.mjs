/**
 * Nome de face pela origem. Não conhece o OpenCASCADE nem o CAD: recebe da operação o que entrou, o que saiu e o
 * histórico, e devolve os nomes. É este arquivo que fica fora do código de terceiros.
 *
 * Primeiro nível, a ORIGEM: a operação e o que a gerou ("E1/lado(a)", "E1/topo", "F2/a0"). Face que juntou duas
 * guarda as duas origens. Face sem explicação no histórico fica marcada, nunca recebe nome por semelhança.
 * Segundo nível, para face que se dividiu: os VIZINHOS e a ORDEM ao longo dos eixos da operação que a criou.
 */
export const chave = (origens) => origens.join(" + ")

/**
 * entradas: por forma de entrada, `{ faces: origens[], aresta: (i) => rótulo | null }`.
 * h (posições no resultado): `iguais[entrada][face]`, `modificadas` e `deFace` [entrada, face, posições],
 * `deAresta` [entrada, aresta, posições], `fundo`, `topo`.
 */
export function nomear({ op, entradas, h, total, vizinhos }) {
  const origens = Array.from({ length: total }, () => new Set())
  const herdar = (e, f, posicao) => { for (const o of entradas[e].faces[f]) origens[posicao].add(o) }
  h.iguais.forEach((lista, e) => lista.forEach((p, f) => { if (p >= 0) herdar(e, f, p) }))
  for (const [e, f, ps] of h.modificadas) for (const p of ps) herdar(e, f, p)
  for (const [e, a, ps] of h.deAresta) {
    const rotulo = entradas[e].aresta?.(a)
    if (rotulo) for (const p of ps) origens[p].add(`${op}/${rotulo}`)
  }
  for (const p of h.fundo) origens[p].add(`${op}/fundo`)
  for (const p of h.topo) origens[p].add(`${op}/topo`)

  const nomes = origens.map((s) => [...s].sort())
  const semNome = nomes.flatMap((n, i) => (n.length ? [] : [i]))
  // O canto do filete nasce de um vértice, que o histórico de faces e arestas não cita: o nome dele é o das faces da
  // mesma operação que ele une. Se nem isso o explica, fica sem explicação.
  for (const i of semNome) {
    const daOperacao = vizinhos[i].map((v) => chave(nomes[v])).filter((n) => n.startsWith(`${op}/`) && !n.includes("/canto("))
    nomes[i] = daOperacao.length >= 2 ? [`${op}/canto(${[...new Set(daOperacao)].sort().join(", ")})`] : [`${op}/sem-explicacao`]
  }
  return nomes
}

/** Folga menor que isto, em mm, é ruído da conta do centro da face (medido: 7e-6 entre as versões 7.8.1 e 8.0.1). */
const RUIDO = 1e-3

/**
 * Em que lugar da fila cada face está, por eixo, e qual eixo as separa melhor. Eixo com folga de ruído, ou cem vezes
 * menor que a do melhor eixo, não serve para distinguir e fica `null`.
 */
function filas(posicoes, centros, eixos) {
  const contas = eixos.map((eixo) => {
    const cota = posicoes.map((p) => centros[p].reduce((s, c, i) => s + c * eixo[i], 0))
    const ordem = cota.map((_, i) => i).sort((a, b) => cota[a] - cota[b]), lugar = []
    ordem.forEach((i, l) => { lugar[i] = l })
    const folga = Math.min(...ordem.slice(1).map((i, l) => cota[i] - cota[ordem[l]]))
    return { lugar, folga }
  })
  const maior = Math.max(...contas.map((c) => c.folga)), minimo = Math.max(RUIDO, maior / 100)
  return { lugares: contas.map((c) => (c.folga >= minimo ? c.lugar : null)), principal: maior >= RUIDO ? contas.findIndex((c) => c.folga === maior) : null }
}

const assinatura = (peca, p) => [...new Set(peca.vizinhos[p].map((v) => chave(peca.nomes[v])))].sort().join(" | ")
const eixosDe = (peca, origens) => peca.eixos[origens[0].split("/")[0]] ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

/** Guarda a referência de uma face: origem, quantas faces têm essa origem, vizinhos e lugar na fila. */
export function referenciar(peca, p) {
  const origem = peca.nomes[p], nome = chave(origem)
  const iguais = peca.nomes.flatMap((n, i) => (chave(n) === nome ? [i] : []))
  const meu = iguais.indexOf(p)
  const { lugares, principal } = filas(iguais, peca.centros, eixosDe(peca, origem))
  return { nome, origem, quantas: iguais.length, vizinhos: assinatura(peca, p), lugar: lugares.map((l) => (l ? l[meu] : null)), principal }
}

const pergunta = (motivo) => ({ estado: "pergunta", motivo })

/** Acha a face de novo. Ou é ela, com certeza, ou é uma pergunta com o motivo. Nunca um palpite. */
export function resolver(peca, ref) {
  if (ref.nome.includes("/sem-explicacao")) return pergunta("a face não tem origem conhecida")
  const achadas = peca.nomes.flatMap((n, i) => (chave(n) === ref.nome ? [i] : []))
  if (!achadas.length) {
    const parte = peca.nomes.find((n) => n.some((o) => ref.origem.includes(o)))
    return pergunta(parte ? `a face mudou de formação: agora é ${chave(parte)}` : "a face não existe mais")
  }
  if (achadas.length !== ref.quantas) return pergunta(`eram ${ref.quantas} faces com essa origem e agora são ${achadas.length}`)
  if (achadas.length === 1) {
    return { estado: "ok", face: achadas[0], aviso: assinatura(peca, achadas[0]) === ref.vizinhos ? null : "a vizinhança mudou" }
  }
  const mesmosVizinhos = achadas.filter((p) => assinatura(peca, p) === ref.vizinhos)
  if (ref.principal === null) {
    return mesmosVizinhos.length === 1 ? { estado: "ok", face: mesmosVizinhos[0], aviso: null } : pergunta("as faces divididas são indistinguíveis")
  }
  const { lugares } = filas(achadas, peca.centros, eixosDe(peca, ref.origem))
  if (!lugares[ref.principal]) return pergunta("as faces divididas mudaram de arranjo")
  // O eixo principal decide; os outros que valem agora e valiam antes não podem contradizer.
  const certas = mesmosVizinhos.filter((p) => ref.lugar.every((l, e) => l === null || !lugares[e] || lugares[e][achadas.indexOf(p)] === l))
  return certas.length === 1 ? { estado: "ok", face: certas[0], aviso: null } : pergunta("a face se divide de outro jeito agora")
}

/**
 * Pares prováveis entre as faces de duas revisões de um arquivo importado. É só uma proposta, para a pessoa confirmar:
 * `resolver` nunca a usa sozinho. Face sem par claro volta com `para: null`.
 */
export function propor(antes, depois) {
  const lado = (c) => Math.sqrt(c.area)
  const custo = (a, b) => {
    if (a.tipo !== b.tipo || a.normal.reduce((s, x, i) => s + x * b.normal[i], 0) < 0.99) return Infinity
    return Math.hypot(...a.centro.map((x, i) => x - b.centro[i])) / Math.max(lado(a), lado(b)) + Math.abs(Math.log(a.area / b.area))
  }
  const tabela = antes.map((a) => depois.map((b) => custo(a, b)))
  const menores = (linha) => { const o = linha.map((c, i) => [c, i]).sort((x, y) => x[0] - y[0]); return { i: o[0][1], c: o[0][0], folga: (o[1]?.[0] ?? Infinity) - o[0][0] } }
  return antes.map((_, i) => {
    const m = menores(tabela[i])
    if (!Number.isFinite(m.c) || m.c > 1.5) return { de: i, para: null }
    const volta = menores(tabela.map((l) => l[m.i]))
    return volta.i === i && m.folga > 0.1 && volta.folga > 0.1 ? { de: i, para: m.i } : { de: i, para: null }
  })
}
