import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "@/theme/tokens.css"
import "@/idioma"

import { App } from "@/app/App"

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
