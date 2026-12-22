import type { Montagem } from "../conta"
import { CONDICOES } from "./condicoes"
import { DATAS } from "./datas"
import { DINHEIRO } from "./dinheiro"
import { NUMEROS } from "./numeros"
import { SOMAS } from "./somas"
import { TABELAS } from "./tabelas"
import { TEXTOS } from "./textos"

export const PRONTAS: Record<string, Montagem> = { ...SOMAS, ...CONDICOES, ...TABELAS, ...NUMEROS, ...DINHEIRO, ...DATAS, ...TEXTOS }
