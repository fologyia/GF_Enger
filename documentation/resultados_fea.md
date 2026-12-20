# Resultados do SolidWorks

Ferramenta em **Análises avançadas › Resultados do SolidWorks**. Lê o que o Simulation exporta, mostra
as tensões na peça em 3D, verifica e emite o memorial em Word. O texto sai de regras fixas
(`interpretacao.py`): os mesmos dados geram sempre o mesmo memorial.

## O que enviar

| Arquivo | Como sai do SolidWorks | O que libera |
|---|---|---|
| Pacote da macro | `exportar_resultados_fea.bas`, baixada na própria tela | Tudo abaixo, menos a deformação plástica |
| CSV de plotagem | Botão direito na plotagem › salvar; um por grandeza e etapa | O campo daquela grandeza |
| STL | Salvar como STL, com "Não converter dados de saída STL para espaço positivo" | A peça em 3D |
| `modelo_de_forcas.csv` | Preenchido à mão com a lista de forças do Simulation | Reações, contato e conectores |

Selecionar a **peça inteira** evita perder o pico. Na não linear, exportar o **pico e o alívio**.
A deformação plástica não aparece na API do Simulation: vai à mão, tipo "Plástica".

A macro só lê o estudo aberto. Ela grava uma pasta ao lado do modelo com o STL da malha, um CSV por
etapa, o `-dados.csv` e o `diagnostico.txt`. **Ainda não foi rodada num SolidWorks de verdade**; antes
de confiar nela, comparar nó a nó com um CSV exportado à mão do mesmo estudo.

## Verificações

| Verificação | Regra |
|---|---|
| Escoamento (linear) | σvM,máx ≤ fy/FS |
| Deformação plástica (não linear) | εp ≤ limite, 5 % por padrão (EN 1993-1-5, Anexo C, por analogia). Só com a total, ela serve de teto com carga crescente |
| Carga de verificação (não linear) | Carga da etapa avaliada ≥ carga de verificação |
| Fator de segurança | FOS mínimo ≥ requerido |
| Coerência do material | σ × FOS contra o fy informado |
| Lei do material | σ/ε contra a lei elástica e a bilinear. Elástico acima do fy impede aprovar a não linear |
| Cobertura | Pico do FOS ou da deformação fora dos nós do CSV de tensão |
| Pico localizado | Sinaliza; nunca descarta o valor |
| Deslocamento | Máximo ≤ limite, quando há os dois |
| Equilíbrio | Reação contra carga, desvio de 5 % por padrão |

A conclusão é APROVADO, REPROVADO, INCOMPLETO ou BLOQUEADO. Máximos e tabelas usam sempre o valor
bruto do arquivo; a interpolação serve só para colorir a peça.

## Onde está

- Contas: `backend/app/calculo/fea/` (`leitura`, `entrada`, `malha`, `campos`, `solver`,
  `verificacoes`, `analise`, `interpretacao`, `cena`, `desenho`, `memorial`).
- Contrato e API: `backend/app/schemas/resultados_fea.py`, `backend/app/modules/analises/fea_api.py`.
- Tela: `frontend/src/modules/analises/fea/` e `frontend/src/components/cena-3d/CampoNaPeca.tsx`.
- Gravação: `fea_study` (configuração e resultado) e `fea_file` (arquivo compactado, citado pelo
  sha256). Não há tabela nova.
- Testes: `backend/tests_studio/plataforma/test_resultados_fea*.py` (dados sintéticos) e
  `frontend/tests/e2e/resultados-fea.spec.ts`.
