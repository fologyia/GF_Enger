/**
 * O padrão das páginas de cálculo (`documentation/paginas_a_melhorar.md`): cabeçalho com o título e
 * a barra do item; embaixo, os dados à esquerda e o resultado à direita, cada coluna com a sua
 * rolagem, para o desenho não sair da vista enquanto se muda um dado. Sem largura para as duas
 * (painéis abertos ou tela pequena), vira uma coluna só.
 *
 * A largura que conta é a da área central, não a da janela: por isso as consultas de contêiner.
 */
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

export function PaginaDeCalculo({ titulo, intro, barra, dados, children }: {
  titulo: string; intro?: string; barra?: ReactNode; dados: ReactNode; children: ReactNode
}) {
  const { t } = useTranslation()
  return <div className="@container h-full">
    <div className="h-full overflow-y-auto text-[12px] @5xl:flex @5xl:flex-col @5xl:overflow-hidden">
      <header className="shrink-0 space-y-2 border-b border-line bg-panel px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">{t(titulo)}</h1>
          {intro && <p className="max-w-5xl text-muted">{t(intro)}</p>}
        </div>
        {barra}
      </header>
      <div className="@5xl:grid @5xl:min-h-0 @5xl:flex-1 @5xl:grid-cols-[minmax(21rem,27rem)_minmax(0,1fr)]">
        <div className="space-y-3 p-3 @5xl:overflow-y-auto">{dados}</div>
        <div className="space-y-3 p-3 @5xl:overflow-y-auto @5xl:border-l @5xl:border-line">{children}</div>
      </div>
    </div>
  </div>
}
