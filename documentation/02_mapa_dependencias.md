# Mapa de dependências

Fonte: [manifesto do núcleo](../migration/manifesto_nucleo.json), gerado a partir dos pontos de entrada originais. O fecho contém 199 módulos e 145.600 linhas de núcleo. Contagens por ponto de entrada: Montador 189; Análise sobre desenho 191; Desenhar seção 167; casos de aceite 176. Os conjuntos se sobrepõem e não devem ser somados.

Dependências externas detectadas no manifesto: CoolProp, PIL, docx, ezdxf, fluids, numpy, openpyxl, pandas, pypdfium2, reportlab, scipy e sympy. O manifesto relaciona caminhos e hashes, inclusive dados e macros; ele é a referência detalhada.

Fluxo atual: interface React → API FastAPI → fachada e sessão do Montador → núcleo copiado. Persistência passa por repositórios SQLAlchemy. As interfaces de desenho e seção e suas pontes legadas ainda estão pendentes.
