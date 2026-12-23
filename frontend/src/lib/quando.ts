/** Quando algo mudou, do jeito que se fala: "há 12 min", "hoje, 14:02", "ontem, 17:40", "18/12". */
import { idiomaAtual } from "@/idioma"

const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

export function quando(momento: string | Date, agora = new Date(), idioma: string = idiomaAtual()): string {
  const data = new Date(momento)
  const minutos = Math.floor((agora.getTime() - data.getTime()) / 60_000)
  const relativo = new Intl.RelativeTimeFormat(idioma, { numeric: "auto", style: "short" })
  if (minutos < 1) return relativo.format(0, "second")
  if (minutos < 60) return relativo.format(-minutos, "minute")
  const dias = Math.round((dia(agora) - dia(data)) / 86_400_000)
  if (dias < 2) {
    return `${relativo.format(-dias, "day")}, ${data.toLocaleTimeString(idioma, { hour: "2-digit", minute: "2-digit" })}`
  }
  const mesmoAno = data.getFullYear() === agora.getFullYear()
  return idioma === "en"
    ? data.toLocaleDateString(idioma, { day: "numeric", month: "short", ...(mesmoAno ? {} : { year: "numeric" }) })
    : data.toLocaleDateString(idioma, { day: "2-digit", month: "2-digit", ...(mesmoAno ? {} : { year: "numeric" }) })
}
