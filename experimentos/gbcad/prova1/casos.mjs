/**
 * As peças da prova. `ponto(p)` diz, só pela geometria, onde a face escolhida tem de estar com as cotas `p`; `null` quer
 * dizer que ela não existe mais e que a resposta certa é perguntar. É a verdade de fora: não usa nome nenhum.
 */
import { circulo, poligono, ret, XZ } from "./peca.mjs"

const R2 = Math.SQRT1_2
const bloco = (L, W, H, id = "E1") => ({ id, tipo: "extrusao", esboco: [ret(0, 0, L, W)], ate: H })
const corte = (id, esboco, de, ate, plano) => ({ id, tipo: "extrusao", corta: true, esboco: [esboco], de, ate, plano })
const furo = (id, x, y, d, H) => corte(id, circulo("c", x, y, d / 2), -5, H + 5)
const noFuro = (x, y, d, z) => [x + (d / 2) * R2, y + (d / 2) * R2, z]
const quinas = (op) => ["a", "b", "c", "d"].map((l, i, t) => ({ entre: [`${op}/lado(${l})`, `${op}/lado(${t[(i + 1) % 4]})`] }))
const faixa = (n) => Array.from({ length: n }, (_, i) => i)

export const casos = [
  { nome: "Bloco simples", base: { L: 100, W: 60, H: 20 }, variantes: [{ L: 40 }, { W: 200, H: 5 }, { L: 60, W: 60, H: 60 }],
    ops: (p) => [bloco(p.L, p.W, p.H)],
    alvos: { topo: (p) => [p.L * 0.4, p.W * 0.4, p.H], direita: (p) => [p.L, p.W * 0.4, p.H * 0.4], fundo: (p) => [p.L * 0.4, p.W * 0.4, 0] } },

  { nome: "Placa com furo", base: { L: 100, W: 60, H: 20, x: 50, d: 20 }, variantes: [{ d: 40 }, { x: 20, d: 8 }, { L: 200, H: 6, x: 170 }],
    ops: (p) => [bloco(p.L, p.W, p.H), furo("F1", p.x, 30, p.d, p.H)],
    alvos: { furo: (p) => noFuro(p.x, 30, p.d, p.H / 2), topo: (p) => [2, 2, p.H] } },

  { nome: "Furos em padrão", base: { n: 4, passo: 25 }, variantes: [{ passo: 40 }, { passo: 21 }, { n: 6 }, { n: 2 }],
    ops: (p) => [bloco(300, 60, 20), ...faixa(p.n).map((i) => furo(`P1.${i + 1}`, 30 + i * p.passo, 30, 14, 20))],
    alvos: { terceiro: (p) => (p.n >= 3 ? noFuro(30 + 2 * p.passo, 30, 14, 10) : null), segundo: (p) => noFuro(30 + p.passo, 30, 14, 10) } },

  { nome: "Rasgo que divide o topo", base: { x: 40, l: 20 }, variantes: [{ x: 5 }, { x: 70, l: 25 }, { l: 2 }, { x: -5 }],
    ops: (p) => [bloco(100, 60, 20), corte("C1", ret(p.x, -5, p.x + p.l, 65), 10, 25)],
    alvos: { "topo à esquerda": (p) => (p.x > 0 ? [p.x / 2, 30, 20] : null), "topo à direita": (p) => [(p.x + p.l + 100) / 2, 30, 20],
      "fundo do rasgo": (p) => [Math.max(p.x, 0) + 1, 30, 10] } },

  { nome: "Dois rasgos, e um passa pelo outro", base: { x1: 20, x2: 60 }, variantes: [{ x1: 5 }, { x2: 80 }, { x1: 75 }, { x1: 50, x2: 60 }],
    ops: (p) => [bloco(100, 60, 20), corte("C1", ret(p.x1, -5, p.x1 + 10, 65), 10, 25), corte("C2", ret(p.x2, -5, p.x2 + 10, 65), 10, 25)],
    alvos: { "topo do meio": (p) => (p.x1 + 10 < p.x2 ? [(p.x1 + 10 + p.x2) / 2, 30, 20] : p.x2 + 10 < p.x1 ? null : null),
      "parede do primeiro": (p) => [p.x1, 30, 15] } },

  { nome: "Cantoneira de um esboço só", base: { t1: 10, t2: 10, a: 80, b: 60 }, variantes: [{ t1: 25 }, { t1: 4, t2: 30 }, { a: 200, b: 35 }],
    ops: (p) => [{ id: "E1", tipo: "extrusao", ate: 50, esboco: [poligono(["base", 0, 0], ["ponta", p.a, 0], ["aba", p.a, p.t1], ["alma", p.t2, p.t1], ["cima", p.t2, p.b], ["costas", 0, p.b])] }],
    alvos: { "face de dentro da aba": (p) => [(p.t2 + p.a) / 2, p.t1, 20], "face de dentro da alma": (p) => [p.t2, (p.t1 + p.b) / 2, 20], costas: (p) => [0, p.b / 2, 20] } },

  { nome: "Ressalto que fica rente à lateral", base: { x: 40 }, variantes: [{ x: 10 }, { x: 69 }, { x: 70 }],
    ops: (p) => [bloco(100, 60, 20), { id: "E2", tipo: "extrusao", esboco: [ret(p.x, 15, p.x + 30, 45)], de: 20, ate: 35 }],
    alvos: { "lateral da base": () => [100, 5, 10], "topo do ressalto": (p) => [p.x + 14, 29, 35], "topo da base": () => [5, 5, 20], "lateral do ressalto": (p) => [p.x + 30, 30, 30] } },

  { nome: "Eixo escalonado", base: { d1: 40, d2: 30, d3: 20 }, variantes: [{ d1: 60 }, { d2: 22, d3: 12 }, { d2: 40 }],
    ops: (p) => [p.d1, p.d2, p.d3].map((d, i) => ({ id: `E${i + 1}`, tipo: "extrusao", esboco: [circulo("c", 0, 0, d / 2)], de: 50 * i, ate: 50 * (i + 1) })),
    alvos: { "primeiro encosto": (p) => (p.d2 < p.d1 ? [((p.d1 + p.d2) / 4) * R2, ((p.d1 + p.d2) / 4) * R2, 50] : null),
      "assento do meio": (p) => noFuro(0, 0, p.d2, 75), ponta: () => [3, 3, 150] } },

  { nome: "Tubo com furo atravessado", base: { R: 30, r: 20, d: 12, z: 50, de: -40 }, variantes: [{ d: 20 }, { z: 20, d: 6 }, { R: 36, r: 32 }, { de: 0 }],
    ops: (p) => [{ id: "E1", tipo: "extrusao", ate: 100, esboco: [circulo("fora", 0, 0, p.R), circulo("dentro", 0, 0, p.r)] },
      corte("F1", circulo("c", 0, p.z, p.d / 2), p.de, 45, { o: [0, 0, 0], x: [0, 1, 0], n: [1, 0, 0] })],
    alvos: { "furo do lado +x": (p) => [(p.R + p.r) / 2, 0, p.z + p.d / 2], "furo do lado -x": (p) => (p.de < 0 ? [-(p.R + p.r) / 2, 0, p.z + p.d / 2] : null),
      "parede de dentro": (p) => [0, p.r, 90] } },

  { nome: "Filete numa aresta", base: { r: 5, L: 100 }, variantes: [{ r: 1 }, { r: 18 }, { L: 30, r: 10 }],
    ops: (p) => [bloco(p.L, 60, 20), { id: "A1", tipo: "filete", raio: p.r, arestas: [{ entre: ["E1/lado(b)", "E1/topo"] }] }],
    alvos: { topo: () => [5, 30, 20], direita: (p) => [p.L, 30, 1], filete: (p) => [p.L - p.r + p.r * R2, 30, 20 - p.r + p.r * R2] } },

  { nome: "Filetes em volta e no topo", base: { rv: 10, rt: 3 }, variantes: [{ rv: 20 }, { rt: 8 }, { rv: 5, rt: 4 }, { rv: 4, rt: 6 }],
    ops: (p) => [bloco(100, 60, 20), { id: "A1", tipo: "filete", raio: p.rv, arestas: quinas("E1") },
      { id: "A2", tipo: "filete", raio: p.rt, arestas: [{ entre: ["E1/lado(a)", "E1/topo"] }] }],
    alvos: { topo: () => [50, 30, 20], "quina vertical": (p) => [100 - p.rv + p.rv * R2, p.rv - p.rv * R2, 5],
      "filete do topo": (p) => [50, p.rt - p.rt * R2, 20 - p.rt + p.rt * R2] } },

  { nome: "Canto de três filetes", base: { r: 5 }, variantes: [{ r: 2 }, { r: 9 }],
    ops: (p) => [bloco(100, 60, 20), { id: "A1", tipo: "filete", raio: p.r, arestas: [{ entre: ["E1/lado(a)", "E1/topo"] }, { entre: ["E1/lado(b)", "E1/topo"] }, { entre: ["E1/lado(a)", "E1/lado(b)"] }] }],
    alvos: { canto: (p) => { const q = p.r / Math.sqrt(3); return [100 - p.r + q, p.r - q, 20 - p.r + q] }, topo: () => [5, 50, 20] } },

  { nome: "OBRIGATÓRIO 2: filete que muda o vértice", obrigatorio: true, base: { r: 4 }, variantes: [{ r: 2 }, { r: 7.9 }, { r: 8 }, { r: 8.1 }, { r: 12 }],
    // O rasgo é inclinado: a 0 mm da ponta a faixa do topo tem 8 mm. Com r = 8 o fim do filete cai no vértice do rasgo.
    ops: (p) => [bloco(100, 60, 30), corte("C1", poligono(["perto", -10, 6], ["fim", 110, 30], ["longe", 110, 45], ["comeco", -10, 21]), 18, 35),
      { id: "A1", tipo: "filete", raio: p.r, arestas: [{ entre: ["E1/lado(a)", "E1/topo"] }] }],
    alvos: { "parede do rasgo": () => [50, 18, 20], "piso do rasgo": () => [50, 25, 18], "topo do outro lado": () => [50, 50, 30], frente: () => [50, 0, 5],
      "faixa do topo": (p) => [99, (p.r + 27.8) / 2, 30] } },

  { nome: "Chanfro e filete em sequência", base: { c: 4, r: 3 }, variantes: [{ c: 9 }, { r: 6 }, { c: 1, r: 1 }],
    ops: (p) => [bloco(100, 60, 20), { id: "Q1", tipo: "chanfro", raio: p.c, arestas: [{ entre: ["E1/lado(b)", "E1/topo"] }] },
      { id: "A1", tipo: "filete", raio: p.r, arestas: [{ entre: ["E1/lado(d)", "E1/topo"] }] }],
    alvos: { chanfro: (p) => [100 - p.c / 2, 30, 20 - p.c / 2], filete: (p) => [p.r - p.r * R2, 30, 20 - p.r + p.r * R2], topo: () => [50, 30, 20] } },

  { nome: "Bolso com cantos arredondados", base: { prof: 10, r: 6 }, variantes: [{ prof: 3 }, { r: 12, prof: 18 }, { prof: 25 }],
    ops: (p) => [bloco(100, 60, 20), corte("C1", ret(20, 15, 80, 45), 20 - p.prof, 25), { id: "A1", tipo: "filete", raio: p.r, arestas: quinas("C1") }],
    alvos: { piso: (p) => (p.prof < 20 ? [50, 30, 20 - p.prof] : null), "canto do bolso": (p) => [20 + p.r - p.r * R2, 15 + p.r - p.r * R2, 19], topo: () => [5, 5, 20] } },

  { nome: "OBRIGATÓRIO 1: corte coplanar à face com carga", obrigatorio: true, base: { sobra: 0, y: 20 }, variantes: [{ sobra: 5 }, { sobra: -5 }, { y: 10 }, { sobra: 0, y: 30 }],
    ops: (p) => [bloco(100, 60, 20), corte("C1", ret(75, p.y, 100 + p.sobra, p.y + 20), 10, 20)],
    alvos: { "face com carga": () => [100, 5, 10], topo: () => [10, 10, 20], "piso do corte": (p) => [80, p.y + 10, 10] } },

  { nome: "Corte que chega na borda", base: { sobra: -5, y: 20 }, variantes: [{ sobra: -1 }, { sobra: 0 }, { sobra: 3 }],
    ops: (p) => [bloco(100, 60, 20), corte("C1", ret(75, p.y, 100 + p.sobra, p.y + 20), 10, 20)],
    alvos: { "face com carga": () => [100, 5, 10], "parede do lado da borda": (p) => (p.sobra < 0 ? [100 + p.sobra, p.y + 10, 15] : null) } },

  { nome: "Nervuras em padrão", base: { n: 3, e: 6 }, variantes: [{ e: 14 }, { e: 2 }, { n: 5 }],
    ops: (p) => [bloco(200, 60, 10), ...faixa(p.n).map((i) => ({ id: `N1.${i + 1}`, tipo: "extrusao", esboco: [ret(30 + 30 * i, 0, 30 + 30 * i + p.e, 60)], de: 10, ate: 40 }))],
    alvos: { "chapa entre a 1ª e a 2ª": (p) => [30 + p.e + (30 - p.e) / 2, 30, 10], "chapa depois da última": (p) => [195, 30, 10], "lado da 2ª nervura": () => [60, 30, 25] } },

  { nome: "Barras em cruz", base: { h1: 20, h2: 20, l: 20 }, variantes: [{ l: 35 }, { h2: 12 }],
    ops: (p) => [{ id: "E1", tipo: "extrusao", esboco: [ret(-60, -10, 60, 10)], ate: p.h1 }, { id: "E2", tipo: "extrusao", esboco: [ret(-p.l / 2, -50, p.l / 2, 50)], ate: p.h2 }],
    alvos: { topo: (p) => (p.h1 === p.h2 ? [0, 0, p.h1] : null), "ponta da primeira": () => [60, 0, 5], "ponta da segunda": () => [0, 50, 5] } },

  { nome: "ARTIGO A: chanfro que entra na união", base: { h1: 50, h2: 150 }, variantes: [{ h1: 60 }, { h2: 200 }, { h1: 100, h2: 70 }],
    ops: (p) => [["R1", 0, 0, 50, p.h1], ["R2", 50, 0, 80, p.h2], ["R3", 50, p.h2 - 40, 160, p.h2], ["R4", 130, 0, 160, p.h2], ["R5", 160, 0, 210, p.h1]]
      .map(([id, ...r]) => ({ id, tipo: "extrusao", esboco: [ret(...r)], ate: 20 }))
      .concat({ id: "Q1", tipo: "chanfro", raio: 15, arestas: [{ entre: ["R2/lado(c) + R3/lado(c) + R4/lado(c)", "R2/lado(d) + R3/lado(d)"] }] }),
    alvos: { chanfro: (p) => (p.h2 > p.h1 ? [57.5, p.h2 - 7.5, 10] : null), "topo da travessa": (p) => [105, p.h2, 10] } },

  { nome: "ARTIGO B: canto que troca de dono", base: { y: 30 }, variantes: [{ y: 20 }, { y: 50 }],
    ops: (p) => [{ id: "R", tipo: "extrusao", esboco: [ret(0, 0, 65, 130)], ate: 20 }, corte("L1", ret(23, 40, 65, 115), -5, 25), corte("L2", ret(23, p.y, 103, p.y + 33), -5, 25),
      { id: "Q1", tipo: "chanfro", raio: 5, arestas: [{ entre: ["R/lado(b)", "L2/lado(a)"] }] }],
    alvos: { chanfro: (p) => (p.y < 40 ? [62.5, p.y - 2.5, 10] : null), "parede de baixo": (p) => (p.y < 40 ? [40, p.y, 10] : null), fundo: () => [30, 0, 10] } },

  { nome: "Furos que trocam de lugar", base: { xa: 30, xb: 70 }, variantes: [{ xa: 70, xb: 30 }, { xa: 72, xb: 25 }, { xa: 50, xb: 20 }],
    ops: (p) => [bloco(100, 60, 20), furo("FA", p.xa, 30, 12, 20), furo("FB", p.xb, 30, 12, 20)],
    alvos: { "furo A": (p) => noFuro(p.xa, 30, 12, 10), "furo B": (p) => noFuro(p.xb, 30, 12, 10) } },

  { nome: "Esboço sobre a face de outra operação", base: { H: 20, h: 15 }, variantes: [{ H: 45 }, { H: 8, h: 40 }],
    ops: (p) => [bloco(100, 60, p.H), { id: "E2", tipo: "extrusao", plano: { sobre: "E1/topo", x: [1, 0, 0] }, esboco: [circulo("c", 50, 30, 20)], ate: p.h },
      { ...corte("F1", circulo("c", 50, 30, 8), -p.h - 5, 5, { sobre: "E2/topo", x: [1, 0, 0] }) }],
    alvos: { "topo do ressalto": (p) => [50 + 14 * R2, 30 + 14 * R2, p.H + p.h], furo: (p) => noFuro(50, 30, 16, p.H + p.h / 2), "topo da base": (p) => [5, 5, p.H], "piso do furo": (p) => [50, 30, p.H - 5] } },
]
