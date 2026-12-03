# Diagnóstico da migração

O GBEnger Studio substitui a interface Streamlit por React e FastAPI, preservando o núcleo do commit `7d2e5b2501085922a081d5362ef094468a81dfd0`. O Montador possui cálculo e recursos de edição já conectados, mas sua migração é parcial. Análise sobre desenho e Desenhar seção ainda dependem de implementação e referências de paridade. Integrações entre documentos também estão pendentes.

Uma capacidade só é considerada migrada quando o comportamento delimitado tem comparação com o original. Testes de API ou unitários, isoladamente, não demonstram equivalência da interface inteira. Consulte a [matriz](matriz_equivalencia.csv) e [CONTINUACAO.md](../CONTINUACAO.md).
