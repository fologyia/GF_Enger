/**
 * Os módulos que ainda não foram migrados mostram o que vão trazer e o estado de cada parte — e
 * não uma tela de mentira. As funcionalidades listadas são as do inventário do programa original
 * (`documentation/03_inventario.md`).
 */
import { Vazio } from "@/components/ui"

const INVENTARIO = {
  drawing: {
    titulo: "Análise sobre desenho — em migração (etapa 05)",
    texto:
      "Fundo de imagem, PDF, DXF ou esboço salvo, com escala por dois pontos, medição de distância e diâmetro e marcas numeradas que rodam os modelos do Montador (conferir e achar o limite), exportação em Word.",
    itens: [
      "Núcleo copiado e testado: core/analise_desenho.py (testes do original passando no Studio).",
      "Pendente: editor do desenho (ponte para o analise.js original), API de fundos e marcas, documento no projeto.",
    ],
  },
  section: {
    titulo: "Desenhar seção — em migração (etapa 06)",
    texto:
      "Esboço paramétrico com 12 restrições e cotas por letra ou expressão, 17 modelos, perfis do catálogo e DXF, propriedades exatas e por malha (J, Cw, centro de cisalhamento, mapas de tensão).",
    itens: [
      "Núcleo copiado e testado: core/esboco*.py e core/secao_desenhada.py (testes do original passando no Studio).",
      "Pendente: editor (ponte para o esboco.js original, com o solver em paridade), API de propriedades, catálogo.",
    ],
  },
} as const

export function CentroEmMigracao({ modulo }: { modulo: keyof typeof INVENTARIO }) {
  const dados = INVENTARIO[modulo]
  return (
    <Vazio titulo={dados.titulo}>
      <p className="mb-3">{dados.texto}</p>
      <ul className="space-y-1 text-left">
        {dados.itens.map((i) => (
          <li key={i}>• {i}</li>
        ))}
      </ul>
      <p className="mt-3">O estado de cada funcionalidade está na matriz de equivalência (documentation/matriz_equivalencia.csv).</p>
    </Vazio>
  )
}
