# Defeitos encontrados no original

Registro reproduzido de [CONTINUACAO.md](../CONTINUACAO.md); não alterar critérios ou cálculos sem autorização.

1. Cache de “O que mais pesa” ignora casos de carga.
2. Cache de `mt.montar` não acompanha alterações em catálogos de material ou seção.
   *Contorno no Studio (autorizado em 06/12/2026):* ao gravar uma seção no catálogo, `app/engines/nucleo.py::esquecer_contas` esvazia o cache de `mt.montar`, sem editar o núcleo (teste `backend/tests_studio/test_secao_no_montador.py`). O catálogo de materiais continua com o defeito.
3. Alguns blocos dependem de importação lateral de `core.montador_modelos`.
4. Nomes de condições repetidos se fundem em dicionários de pesos e usos.
5. Limite de 12 casos corresponde a 12 linhas extras; excedentes são descartados sem aviso.
6. Leitura do documento descarta adotado negativo mesmo em letras com sinal.
7. Na análise sobre desenho, coordenadas em pixels e mm se misturam ao trocar fundo; há corrida de versão Python/JS; seleção de camadas DXF não está disponível apesar do limite de 600 curvas.
8. Na seção desenhada, a documentação cita Green, enquanto cartões e catálogo usam motor de malha.
9. O bloco Medida do desenho (`core/montador_desenho.py`) está no grupo Seção mas não devolve `saida`: se ele for o primeiro bloco de seção que faz a conta (sozinho na prancheta, ou antes de uma Seção desenhada sem seção escolhida), `mt.montar` levanta `KeyError: 'saida'` (`core/montador.py`, linha 457). Reproduzido no original com uma seção salva com cota nomeada. No Studio a conta responde com erro do servidor; com a seção desenhada escolhida antes, funciona. Não corrigido: aguarda autorização.
