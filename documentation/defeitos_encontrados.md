# Defeitos encontrados no original

Defeitos achados durante a migração, no programa original (fologyia/engenering@7d2e5b2). O usuário
autorizou corrigir os defeitos 1 a 9 em **06/12/2026**, o 10 em **10/12/2026**, o 11 e o 12 em
**15/12/2026**, o 13 a 17 em **22/12/2026**, o 18 a 20 em **23/12/2026**, o 21 em **26/12/2026** e o 22 em **28/12/2026** (o 23 está em aberto). Os arquivos de `backend/core` que mudaram estão em `migration/correcoes.json`, com o patch contra o original em `migration/correcoes/`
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
10. **Junções falsas nas formas redondas e mapa granulado na Análise da seção.**
    - `core.geometria_da_secao.niveis_de_juncao` aceita qualquer par de faixas com mais de 20 % de
      diferença; na ponta de uma barra redonda, tubo ou eixo a corda vai de quase zero ao primeiro
      nível e isso aparecia como "junção" de largura 0,0 a 0,5 mm (q sem sentido para a solda).
      **Corrigido no Studio** (`app/modules/secoes.py`, `niveis_de_juncao`): só conta o salto entre
      dois níveis colados (os dois lados da aresta de uma parte) com as duas larguras não nulas. Os
      perfis de chapa (I, U, T, caixão, C enrijecido etc.) dão as mesmas junções de antes; o tubo e
      a barra redonda não dão nenhuma, e o rasgo da chaveta continua.
    - a figura pinta cada célula da malha de uma cor só e sai em escada. **Melhorado no Studio:** a
      resposta traz os valores nos nós (`campo`) e a tela desenha o mapa em canvas na densidade do
      monitor, bilinear dentro de cada célula e recortado pela geometria exata, com zoom, leitura
      de σ, τ e von Mises no ponto e textos fora da imagem. Nenhum número muda; a figura do memorial
      continua igual à do original ("Figura do memorial").
    - na VPS não havia fonte TrueType e os textos das figuras saíam sem acento. **Corrigido**
      (`scripts/vps_ativar.sh` instala `fonts-dejavu-core` se faltar).
11. **Seção do modelo em duas famílias no quadro "Materiais dos perfis".** A família vinha do perfil
    escolhido para a verificação de cada barra, mas a coluna lista a seção do modelo: num pórtico do
    Robot com IPE 200, a barra verificada como W 150 x 13,0 punha o IPE 200 em "Perfis "W"
    laminados" e as outras barras punham o mesmo IPE 200 em "Perfis "I" laminados". **Corrigido no
    núcleo** (`core/memorial_estrutura.py`): cada seção do modelo tem uma família só, a do perfil que
    é a própria seção (pelo nome ou pelo catálogo); só a seção com nome do usuário, sem família pelo
    nome, fica com a família do perfil que as barras verificam.
12. **"Propriedades das seções" com o nome do Robot e os valores de outro perfil.** A linha levava o
    nome da seção do modelo e as propriedades do perfil da verificação da primeira barra: o IPE 200
    aparecia com A = 16,6 cm² e 13 kg/m, que são do W 150 x 13,0. **Corrigido no núcleo**
    (`core/memorial_estrutura.py`): cada linha traz as propriedades do perfil que é a seção do
    modelo; com barra verificada com outro perfil, o quadro ganha a coluna Perfil, uma linha para o
    perfil da verificação e uma nota com as barras ("1 a 3 (IPE 200 no modelo, W 150 x 13,0 na
    verificação)"), porque os esforços vêm do modelo e as resistências do perfil verificado. Sem
    diferença, o quadro sai como no original.
13. **Perfil U sem as aspas de polegada sai com o peso de outra bitola.** `perfil_do_nome`
    (`core/esforcos_modelo.py`) lê a massa como lb/ft quando a altura é menor que 50 e fica com o
    perfil de massa mais próxima, sem limite de diferença. Na lista de material, `U 6 x 12,2` vira
    `U 6" x 15,62`: 10 peças de 6 m dão 937,2 kg em vez de 732,0 kg, sem pendência. Também
    `U 8 x 17,1` → 20,50, `U 4 x 8,04` → 9,30 e `U 10 x 22,7` → 30,80; e `U 6 x 99`, que não existe,
    vira `U 6" x 15,62`. Com as aspas (`U 6" x 12,2`) sai certo. **Corrigido** em 22/12/2026, com
    autorização (`_u_pela_altura_e_massa`): no U com a altura em polegadas vale primeiro a massa em kg/m e,
    se nenhuma bitola bater (folga de 5%), a massa em lb/ft (`U 6 x 8.2`). Massa longe de todas as bitolas
    fica sem perfil, com a pendência que a lista já tem; isso vale também para a altura em mm
    (`U 150 x 50 x 3`, chapa dobrada, saía como `U 6" x 15,62`). O nome americano com C não mudou.
14. **A macro da lista de corte (v8) parava em peça com membro estrutural.** O VBA recusava a chamada
    `GuardarLinha vSeg(s)` ("Tipo incompatível de argumento ByRef"): a lista saía vazia e o esqueleto só
    com o cabeçalho. A mesma versão gravava a mesa como alma nos perfis H de mesa igual ou maior que a
    altura (HP 200 x 53, W 250 x 73), o que troca Lx e Ly do pilar; media errado chapa quadrada girada, com
    furo fora do centro ou canto cortado; e transformava borda em arco em reta. **Corrigido na macro**
    (`macros_solidworks/exportar_lista_de_corte.bas`, v10), que também só troca os CSV no fim, avisa quando
    o comprimento da propriedade não bate com o medido e deixa fora os itens excluídos da lista de corte.
    `core/leitura_do_modelo.py` passa a esperar a v10 e lê da v6 à v9 sem aviso. A v9 rodou no SolidWorks do
    usuário em 22/12/2026 (19 tubos, 65.616 mm, igual ao TOTAL LENGTH); a v10 acrescenta só a troca de
    "898.400 mm" por "898,400 mm", que a leitura tomava por 898 m. Chapa, pilar H e item excluído só
    foram vistos na simulação.
15. **O memorial saía com o nome do programa antigo no cabeçalho.** O PDF trazia "MECÂNICA TOOLKIT |
    MEMORIAL DE CÁLCULO". **Corrigido** em 22/12/2026, com autorização (`core/project_report.py`): "GBEnger
    Studio | MEMORIAL DE CÁLCULO". O Word, o autor dos arquivos sem responsável e os relatórios de fadiga, de
    degraus, de cargas e dos estudos por elementos finitos foram trocados no mesmo dia, com nova autorização
    (`core/memorial_word.py`, `core/fatigue_report.py`, `core/degrau_relatorio.py`,
    `core/exportacao_cargas.py`). Sem acento ("Mecanica Toolkit") o nome fica: é a marca dos arquivos trocados
    com as macros e com o programa antigo.
16. **Perfis I e W sem as aspas têm o mesmo problema do 13.** `I 6 x 18,6` vira `I 6" x 22,00`,
    `W 8 x 22,5` vira `W 200 x 31,3` e `W 8 x 31,3` vira `W 200 x 46,1 (H)`: o peso sai maior e, se a barra for
    verificada com esse perfil, a resistência também. **Corrigido** em 22/12/2026, com autorização
    (`_w_ou_hp_pela_altura_e_massa` e `_u_ou_i_pela_altura_e_massa`). O I segue a regra do U (kg/m e, se nenhuma
    bitola bater, lb/ft). No W e no HP em polegadas, a massa com casa decimal é kg/m; a inteira pode ser kg/m
    (`W 8 x 59`) ou lb/ft (`W8X31`, o W 200 x 46,1), e vale a que bate com uma bitola. Seis números existem nas
    duas tabelas (`W 8 x 15`, `W 18 x 60`…): o nome escrito como o americano (`W8X15`) é lb/ft; os outros são
    kg/m. Massa que não é de nenhuma bitola fica sem perfil (`W10X33`, `W 200 x 500`), em vez de receber a
    vizinha. As 114 bitolas de W, HP e I foram conferidas em todas as escritas. Com as aspas, o W
    pesado ficou para o defeito 20.
17. **A macro dos casos de carga (v18) dizia que terminou bem mesmo sem as forças das vigas.** No SOLIDWORKS 2026
    SP3.2 a API do Simulation não separa as vigas: repete os esforços de uma viga só ou devolve o código 6. A
    macro terminava com as reações e sem os `-forcas.csv`, e o usuário tinha de listar as forças à mão, caso a
    caso. **Corrigido na macro** (`macros_solidworks/exportar_casos_de_carga.bas`, v20, com autorização em
    22/12/2026): os esforços vêm do resultado que o cálculo grava em cada `Primary Load Case n` (fluxo STE do
    `.CWR`) e só valem se fecharem com as reações que a API dá naquele caso; cada elemento é conferido com os
    deslocamentos (LCD). Sem o arquivo, ou se ele não fechar, a macro tenta a API como antes, recusa viga
    repetida e diz por que faltou. A pasta `<estudo>-para-conferir` traz o necessário para refazer a conta fora
    do SolidWorks e não vai para o programa. Conferida em 26 cenas de bancada com os resultados reais do modelo
    teste01 (1.274 elementos fecham). **Ainda não rodou dentro do SolidWorks**, e o formato do resultado no
    SOLIDWORKS 2024 não foi visto: lá, se for outro, vale o caminho da API.
18. **Canal americano que o catálogo não tem recebia a bitola mais próxima.** `C4X4.5` virava `U 4" x 8,04` (20% mais
    pesado, contra a segurança) e `C10X30` virava `U 10" x 30,80` (31% mais leve). **Corrigido** em 23/12/2026, com
    autorização (`core/esforcos_modelo.py`): a massa tem de bater com folga de 3%; senão fica sem perfil.
19. **`U 10" x 30,80` e `U 12" x 29,76` têm as propriedades trocadas entre si no catálogo**
    (`data/perfis_ref_gerdau_u.json`). O de 10" traz Ix = 5.370 cm⁴, que é o do C12X20.7 (30,8 kg/m); o de 12" traz
    Ix = 3.290 cm⁴, o do C10X20 (29,8 kg/m). A viga de 10" sai com inércia 63% maior que a real, contra a segurança.
    **Corrigido** em 23/12/2026, com autorização: só a altura (e o nome) estava trocada, então os perfis passam a ser
    `U 10" x 29,76` e `U 12" x 30,80`, com a área, as inércias e a massa que já tinham. Zx, Zy, J e a área da alma
    foram recalculados pela conta do catálogo, que repete exatamente os outros dez U. Conferido com a geometria e com
    os C10X20 e C12X20.7 americanos; a tabela da Gerdau não foi vista.
20. **O W pesado com aspas saía sem perfil ou como a bitola de baixo.** O W é chamado pela altura nominal, mas a busca
    usava a real, que cresce com a massa: `W 12" x 158` não era achado, `W 12" x 143` virava `W 310 x 129,0` (10% mais
    leve) e `W 14" x 202` virava `W 310 x 202,0`. **Corrigido** em 23/12/2026, com autorização
    (`core/esforcos_modelo.py`): vale a altura nominal, como já era sem as aspas. Todas as bitolas de W do catálogo
    conferidas; U, I e HP não mudaram.
21. **O memorial das barras dizia "torção não verificada", e ela é verificada.** A tabela da barra traz a torção pela
    NBR 8800:2008, 5.5.2 (`core/torcao_barras.py`): momento resistente e interação nos tubos, tensões elásticas nos
    outros perfis, só informativa até 20 % da resistência. **Corrigido** em 26/12/2026, com autorização
    (`core/verificacao_barras.py`): só o texto das premissas e das referências mudou; nenhuma conta mudou.
22. **Estruturas acusava mecanismo numa estrutura que não se mexe (defeito do Studio, não do original).** O motor
    `backend/app/calculo/conjuntos/portico.py` divide cada peça em 20 trechos. Se um nó caía em cima de uma divisão, o
    arredondamento podia deixar um ponto sem peça nenhuma e a matriz ficava singular. Se caía a até cerca de 1 mm dela, sobrava um
    trecho minúsculo, e a razão entre o menor e o maior autovalor passava do limite de 1e-10 (`_fatorar`). Nos dois casos a tela
    dizia "O conjunto se mexe sem resistência" e não dava resultado. **Corrigido** em 28/12/2026, com autorização: a divisão a menos
    de 5 % do trecho de um nó ou de uma carga não entra, e o ponto de cálculo só nasce depois de juntados os que coincidem. Numa mesa
    com a escora deslizando de 1 em 1 mm, os avisos falsos caem de 26 para 6 em 360 posições. O defeito tirava o resultado, não dava
    resultado errado: em 1.190 estruturas sorteadas, os esforços e as reações mudam menos de 1 parte em 1 milhão, a flecha até
    0,03 %, e todo mecanismo de verdade continua sendo visto. **O que sobra**, porque o limite de 1e-10 não mudou: carga digitada a
    menos de uns 2 mm de um nó, peça de poucos milímetros (as 6 posições, com escora de uns 15 mm) e barra muito esbelta.
23. **Estruturas acusa mecanismo com base elástica macia em peça curta e robusta (defeito do Studio, em aberto).** Uma barra de
    365 mm com seção 50 × 80, apoiada só num apoio distribuído de 140 mm, não dá resultado com k de 100 N/mm² ou menos (com 300 dá);
    com seção 50 × 25, só abaixo de uns 10. É o mesmo limite de 1e-10 do defeito 22 (`_fatorar`): a base é tão mais mole que a peça que o
    motor a confunde com falta de apoio. Um calço de borracha cai nessa faixa. Tira o resultado, não dá resultado errado. Achado em
    28/12/2026. **Não corrigido:** o limite é critério de cálculo e pede autorização.
