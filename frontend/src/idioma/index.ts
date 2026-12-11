import i18next from "i18next"
import { initReactI18next } from "react-i18next"

import en from "./en.json"
import ptBR from "./pt-BR.json"

export type Idioma = "pt-BR" | "en"
export type PreferenciaDeIdioma = Idioma | "navegador"

const CHAVE = "gbenger-studio:idioma"
const instancia = i18next.createInstance()

function idiomaDoNavegador(): Idioma {
  for (const preferido of navigator.languages.length ? navigator.languages : [navigator.language]) {
    const base = preferido.toLowerCase().split("-")[0]
    if (base === "en") return "en"
    if (base === "pt") return "pt-BR"
  }
  return "pt-BR"
}

export function preferenciaDeIdioma(): PreferenciaDeIdioma {
  try {
    const salvo = localStorage.getItem(CHAVE)
    return salvo === "en" || salvo === "pt-BR" ? salvo : "navegador"
  } catch {
    return "navegador"
  }
}

function resolver(preferencia: PreferenciaDeIdioma): Idioma {
  return preferencia === "navegador" ? idiomaDoNavegador() : preferencia
}

instancia.on("languageChanged", (idioma) => { document.documentElement.lang = idioma })
void instancia.use(initReactI18next).init({
  resources: { "pt-BR": { translation: ptBR }, en: { translation: en } },
  lng: resolver(preferenciaDeIdioma()),
  supportedLngs: ["pt-BR", "en"],
  fallbackLng: "pt-BR",
  keySeparator: false,
  nsSeparator: false,
  initAsync: false,
  interpolation: { escapeValue: false },
})

export function escolherIdioma(preferencia: PreferenciaDeIdioma) {
  try {
    if (preferencia === "navegador") localStorage.removeItem(CHAVE)
    else localStorage.setItem(CHAVE, preferencia)
  } catch {
    // A troca ainda vale para a janela quando o navegador bloqueia o armazenamento.
  }
  void instancia.changeLanguage(resolver(preferencia))
}

export function aplicarIdiomaDaConta(idioma: Idioma | null) {
  void instancia.changeLanguage(idioma ?? idiomaDoNavegador())
}

export function tituloNoIdioma(titulo: { pt_br: string; en: string } | undefined): string | undefined {
  return titulo?.[instancia.resolvedLanguage === "en" ? "en" : "pt_br"]
}

export const idiomaAtual = () => instancia.resolvedLanguage ?? "pt-BR"
export const traduzir = instancia.t.bind(instancia)
