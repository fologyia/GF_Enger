# Defeitos encontrados no original

Defeitos achados durante a migração, no programa original (fologyia/engenering@7d2e5b2). O usuário
autorizou corrigir todos em **06/12/2026**. Os arquivos de `backend/core` que mudaram estão em
`migration/correcoes.json`, com o patch contra o original em `migration/correcoes/`
(`migration/registrar_correcoes.py` gera os dois; `migration/verificar_nucleo.py` só aceita esses
arquivos com o sha corrigido). Os testes estão em `backend/tests_studio/test_correcoes_do_nucleo.py`.

Os resultados de engenharia dos 29 modelos, das 17 seções e das análises continuam iguais aos do
original: as correções só mudam os casos descritos abaixo.

1. **Cache de "O que mais pesa" ignorava os casos de carga.** O cache estava na tela original
   (`_pesos` em `components/montador_ui.py`), que guardava os pesos pelo grafo e pelos números, sem
   os casos. **Corrigido no Studio:** o Explorar refaz a conta a cada pedido, com os casos atuais.
2. **Cache de `mt.montar` não via mudanças no catálogo de material ou de seção.** O grafo só tem o
   nome; regravar com o mesmo nome deixava a conta velha até reiniciar. **Corrigido no núcleo**
   (`core/montador.py`): o carimbo (hora e tamanho) dos arquivos de catálogo do usuário entra na
   chave do cache. O contorno que o Studio usava antes (`esquecer_contas`) saiu.
3. **Blocos dependiam de importar `core.montador_modelos`.** Pino, chapa, limite num ponto, medida
   do desenho, eixo, peças, térmico e processos sumiam sem esse import. **Corrigido no núcleo**
   (`core/montador.py` importa os módulos que registram os blocos).
4. **Condições com o mesmo nome se fundiam.** Dois blocos com "von Mises na fibra externa"
   mostravam o uso de um só nas duas linhas, e o Explorar podia confundir quem manda. **Corrigido**
   no núcleo (`core/montador_sensibilidade.py`) e no quadro e no "quem manda" do Studio
   (`app/modules/formulas/sessao.py`): a chave é o bloco e o nome.
5. **Limite de casos ambíguo e corte calado.** São 12 casos além do primeiro (13 ao todo); as linhas
   a mais num arquivo sumiam sem aviso. **Corrigido no núcleo** (`core/montador_casos.py` e
   `core/montador_registro.py`): o limite está escrito com todas as letras, e abrir um arquivo com
   linhas demais mostra um alerta. A tela diz "até 12 casos além do primeiro (13 ao todo)".
6. **Abrir o arquivo descartava um adotado negativo**, mesmo em letras com sinal. **Corrigido no
   núcleo** (`core/montador_registro.py`): vale qualquer número finito; só o zero é "sem adotado",
   como na tela.
7. **Análise sobre desenho:**
   - coordenadas em pixel e em mm se misturavam ao trocar o fundo. **Corrigido no Studio**
     (`frontend/src/modules/analise-desenho/lib/fundo.ts`): entre dois fundos em mm as marcas
     ficam onde estão; nas outras trocas vão para o mesmo lugar relativo no desenho novo;
   - corrida de versão entre o servidor e a prancheta. **Corrigido no Studio:** quem muda as
     marcas por fora soma 1.000.000 à versão, e uma edição a caminho não anula mais a troca;
   - não dava para escolher as camadas do DXF, mas o limite de 600 curvas recusava o arquivo.
     **Corrigido** no núcleo (`core/analise_desenho.py`, `fundo_do_arquivo` repassa as camadas),
     na API (`POST /api/v1/drawing-analysis/background/layers` e `camadas` no import) e na tela
     (lista de camadas e "Abrir com estas camadas").
8. **A documentação da seção desenhada citava Green para tudo**, mas cartões, tabela e catálogo
   usam a malha. **Corrigido:** `documentation/desenhar_secao.md` diz qual motor dá cada número, e
   o modo Propriedades explica isso na tela, além do selo em cada valor.
9. **O bloco Medida do desenho sozinho quebrava a conta.** Ele está no grupo Seção mas não devolve
   seção; como primeiro bloco do grupo, `mt.montar` levantava `KeyError: 'saida'`. **Corrigido no
   núcleo** (`core/montador.py`): a área só vem de bloco que devolve seção.
