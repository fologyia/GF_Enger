' Mecanica Toolkit - exporta os resultados de cada caso do gerenciador de casos de carga do
' SOLIDWORKS Simulation para CSV: o que a Vista de resultados mostra, sem passar pelo relatorio.
'
' USO (uma vez): com a peca aberta e a aba do estudo do gerenciador selecionada, Ferramentas >
' Macro > Nova..., de um nome e salve; no editor que abrir, apague tudo e cole este texto inteiro.
' Ainda no editor: Ferramentas > Referencias... e marque "SOLIDWORKS Simulation <ano> type
' library" (sem ela o editor acusa "Tipo definido pelo usuario nao definido"). Salve e tecle F5.
' Das proximas vezes: Ferramentas > Macro > Executar... e escolha a macro salva (a referencia fica
' gravada nela).
' Antes de rodar, Executar no gerenciador e esperar terminar: a macro so le os resultados ja
' calculados (nao roda o estudo e nao muda nada nele). Nao precisa selecionar nada.
'
' SAEM, na pasta da peca, para cada caso primario (PP, SC, W0...):
' - <estudo>-<caso>-forcas.csv: os esforcos de cada viga, elemento a elemento, no formato do
'   "Listar forcas da viga";
' - <estudo>-<caso>-reacoes.csv: a soma das reacoes do modelo, no formato do "Listar forcas
'   resultantes";
' - <estudo>-<caso>-apoios.csv: a reacao em cada no apoiado (posicao, Fx, Fy, Fz, Mx, My, Mz);
' e, uma vez por estudo:
' - <estudo>-gerenciador-resultados.csv: cada sensor em cada caso e em cada combinacao;
' - <estudo>-fixacoes.csv: as fixacoes; <estudo>-malha.csv: o centro dos elementos das vigas;
' - <estudo>-diagnostico-da-macro.txt: o que a macro achou (mande este se der problema);
' - a pasta <estudo>-para-conferir: a conferencia de cada viga (conferencia.csv), o diagnostico e uma
'   copia dos resultados, para refazer a conta fora do SOLIDWORKS. Ela nao vai para o programa.
' Envie os CSV na etapa "Rodar no SolidWorks" da estrutura metalica: o caso de cada arquivo vem do
' cabecalho ("Caso de carga: SC"). As combinacoes o programa faz pela NBR 8800.
'
' DE ONDE VEM AS FORCAS DAS VIGAS (desde a v19). A API do Simulation nao separa as vigas no SOLIDWORKS do
' usuario (2026 SP3.2): ou repete os esforcos de uma viga so, ou devolve o codigo 6. Mas o calculo
' grava os esforcos das duas pontas de cada elemento no resultado de cada caso, em
' <pasta de resultados>\<peca>-<estudo>-LoadCaseManager\Primary Load Case n\<...>.CWR. A macro le
' esse arquivo (so leitura) e so usa os numeros se eles fecharem com as reacoes que a API deu
' naquele caso, no a no: assim ela sabe que a pasta e a do caso e que leu certo. Se o arquivo nao
' puder ser lido ou nao fechar, ela tenta a API, como antes; se nenhum dos dois der, nao grava o
' -forcas e diz por que. Nada do formato e suposto: tamanhos, numeros dos elementos e nos sao
' conferidos em cada arquivo, e o que nao bater e recusado.
'
' A CONFERENCIA DE CADA ELEMENTO (v20). As reacoes so conferem as vigas que chegam nos apoios. Para as
' outras a macro usa os deslocamentos que o calculo gravou no mesmo resultado (LCD): em cada elemento a
' axial tem de ser EA vezes o alongamento, os momentos EI vezes a curvatura e o torque GJ vezes a
' torcao, com o mesmo EA, EI e GJ na viga inteira; e a mudanca do momento entre as pontas tem de ser o
' cisalhamento vezes o comprimento. EA dividido pelo E do material da a area do perfil, para comparar com
' o catalogo. So nao fecham, sem ser erro: elemento da ponta com articulacao, viga de secao variavel e
' carga de temperatura.
' Isso tambem resolve o apoio com carga aplicada direto nele, que a v19 recusava: o caso vale se a reacao
' total fechar so com aquela pasta e todos os elementos fecharem com a deformacao.
'
' NAO VOLTE A FAZER (travou ou fechou o SOLIDWORKS):
' - pedir os esforcos de todas as vigas numa chamada so (v4 e v5);
' - parar o redesenho da tela com um comando em andamento ao carregar os casos (v4);
' - trocar a pasta de resultados do estudo (v14). Desde o SOLIDWORKS 2024 ela aponta sozinha para a
'   pasta do ultimo caso carregado: a macro so desconta isso ao procurar as pastas.
'
' Robustez: se algo der errado, a macro diz em que etapa parou e por que. Uma viga ou um caso sem
' resultados fica de fora e e listado no aviso final; os outros saem normalmente. Um CSV de uma
' rodada anterior que esta rodada nao conseguiu refazer ganha o final .antigo, para nao ir junto por
' engano. Os numeros saem com virgula decimal, qualquer que seja a configuracao do Windows.
Option Explicit

Const VERSAO_DA_MACRO As String = "v20"
Const PECA As Long = 1          ' swDocPART
Const CORPO_SOLIDO As Long = 0  ' swSolidBody
Const UNIDADES_SI As Long = 0   ' swsUnitSI: N e N.m
Const FORCA_EM_N As Long = 0    ' swsForceUnitNOrNm

' O resultado do Simulation, em palavras de 4 bytes (visto no SOLIDWORKS 2026 SP3.2).
' STE: cabecalho, um indice por elemento e o registro de cada elemento. O de uma viga:
'   0 elemento; 1 tamanho (31); 2 e 3 pontos e pontas (4 e 2); 7 no 1; 8 a 13 N, V1, V2, T, M1, M2
'   na ponta 1; 19 no 2; 20 a 25 os mesmos na ponta 2.
' GEN: nos (13 palavras: x, y, z em 8 a 10), elementos (35: tipo em 5, corpo em 7, nos em 24 e 25, no
'   de orientacao em 26) e a tabela dos corpos (numero, ..., primeiro e ultimo elemento, nome).
Const PALAVRAS_DA_VIGA As Long = 31
Const PALAVRAS_DO_CABECALHO As Long = 250
Const PALAVRAS_DO_NO As Long = 13
Const PALAVRAS_DO_ELEMENTO As Long = 35
' LCD: cabecalho (quantos registros, bytes de cada um) e um registro por no: o numero e seis reais de 8
'   bytes (deslocamento X, Y, Z em metros e giro X, Y, Z em radianos).
Const SO_NA_NUVEM As Long = 4194304  ' atributo do OneDrive: o arquivo ainda nao foi baixado
Const LIMITE_DA_COPIA As Double = 60000000  ' bytes, no total, na pasta para conferir
Const FOLGA As Double = 0.001        ' da conferencia, sobre o maior valor da viga

Private Type UmInteiro
    v As Long
End Type

Private Type UmReal
    v As Single
End Type

Private Type DoisInteiros
    a As Long
    b As Long
End Type

Private Type UmDuplo
    v As Double
End Type

Private Type ResultadoNoDisco
    achada As Boolean       ' a pasta existe
    lida As Boolean
    porSoltos As Boolean    ' lida dos arquivos soltos, nao do pacote .CWR
    motivo As String        ' por que nao foi lida
    dataDoArquivo As String
    vigas As Long
    nome() As String        ' de cada viga: o nome do corpo, o numero dele e a faixa de elementos
    corpo() As Long
    primeiro() As Long
    ultimo() As Long
    elementos As Long
    vigaDe() As Long        ' de cada elemento: a viga (-1: nao e viga)
    ponta() As Long         ' 3 por elemento: no 1, no 2, no de orientacao
    valor() As Single       ' 12 por elemento: N, V1, V2, T, M1, M2 na ponta 1 e na ponta 2
    nos As Long
    posicao() As Single     ' 3 por no, em metros
    soDeViga() As Boolean   ' de cada no: so vigas chegam nele
    temTotal As Boolean
    total() As Double       ' Fx, Fy, Fz da reacao total que o calculo escreveu
    temDeformacao As Boolean
    deforma() As Double     ' 4 por elemento: alongamento, curvaturas 1 e 2 e torcao, por metro
    quantos() As Long       ' de cada viga: os elementos, os que fecham e o primeiro que nao fecha
    fecham() As Long
    falhou() As Long
    pior() As Double        ' de cada viga: a maior diferenca, sobre o maior valor dela
    rigidez() As Double     ' 4 por viga: EA, EI1, EI2, GJ
    copiada As Boolean      ' ja esta na pasta para conferir
    formato As String       ' o comeco dos arquivos, se o formato nao foi reconhecido
End Type

Dim etapa As String
Dim arquivo As Integer
Dim falhaAoGravar As String
Dim problemas As String
Dim totalProblemas As Long
Dim ultimaFalha As String
Dim falhasDoGerenciador As String
Dim diagnostico As String
Dim modelo As SldWorks.ModelDoc2
Dim comoVieram As String
Dim pastaDoGerenciador As String
Dim ondeProcurei As String

' As vigas, para o caminho da API.
Dim jeito As Long  ' 0 a descobrir; 1 corpo selecionado; 2 corpo direto; 3 viga do estudo; -1 nenhum
Dim totalDeVigas As Long
Dim nomesDasVigas() As String
Dim corposDasVigas() As Object
Dim vigasDoEstudo() As Object
Dim alvos() As Object
Dim ehViga() As Boolean
Dim jaClassificou As Boolean
Dim pelosCorpos As Boolean

' Os nomes da lista de vigas do estudo, para dar nome as vigas lidas dos arquivos.
Dim nomesDoEstudo() As String
Dim totalDoEstudo As Long

Dim nomesDasFixacoes() As String
Dim tiposDasFixacoes() As Long
Dim entidadesDasFixacoes() As Variant
Dim totalDeFixacoes As Long

' Os resultados de cada caso, lidos do disco.
Dim noDisco() As ResultadoNoDisco
Dim totalDePastas As Long

' A pasta para conferir.
Dim pastaParaConferir As String
Dim bytesCopiados As Double
Dim falhaDaCopia As String

' O pacote .CWR aberto (documento composto do Windows).
Dim pacote As Integer
Dim bytesPorSetor As Long
Dim corteDoPacote As Long
Dim cadeias() As Long
Dim cadeiasPequenas() As Long
Dim dadosPequenos() As Long
Dim indiceDoPacote() As Long

Sub main()
    Dim swApp As SldWorks.SldWorks
    Dim swModel As SldWorks.ModelDoc2
    Dim swPeca As SldWorks.PartDoc
    Dim suplementoDoSimulation As CosmosWorksLib.CwAddincallback
    Dim simulation As CosmosWorksLib.COSMOSWORKS
    Dim documentoDoSimulation As CosmosWorksLib.CWModelDoc
    Dim gerenteDeEstudos As CosmosWorksLib.CWStudyManager
    Dim estudo As CosmosWorksLib.CWStudy
    Dim gerenciador As CosmosWorksLib.CWLoadCaseManager
    Dim resultados As CosmosWorksLib.CWResults
    Dim casos As Variant, combinacoes As Variant, sensores As Variant
    Dim soma As Variant, nosComReacao As Variant
    Dim selecionadas() As Object, totalSelecionadas As Long, tipoDaSelecao As String
    Dim i As Long, n As Long, numeroDoCaso As Long, totalDeCasos As Long, indiceDoEstudo As Long
    Dim caso As String, pasta As String, nomeDoEstudo As String, quando As String, caminho As String
    Dim motivo As String, relato As String, texto As String, avisos As String, base As String
    Dim gravadas As Long, casosComForcas As Long, casosPelosArquivos As Long, casosComReacoes As Long
    Dim vigasGravadas As Long, primeiraConferida As Long, semResultados As Long
    Dim temForcas As Boolean, temReacoes As Boolean, baseTinhaResultados As Boolean
    Dim reacaoAgora As String, reacoesVistas As Object
    Dim elementosDaMalha As Long, falhaDaMalha As String, semCalculo As String, quantasSemCalculo As Long
    Dim antigos As Long, inicio As Single, numeroDoErro As Long, descricaoDoErro As String
    Dim semForcas As String, faltaEm As String, motivoDaFalta As String, fim As String, espaco As Long
    Dim pastaDoCaso() As Long, elementosFecham As Long, elementosConferidos As Long, naoFecham As String

    On Error GoTo Falha
    ' Um arquivo que ficou aberto numa execucao interrompida trava a proxima: fecha tudo antes.
    Close
    arquivo = 0
    pacote = 0
    falhaAoGravar = ""
    problemas = ""
    totalProblemas = 0
    ultimaFalha = ""
    falhasDoGerenciador = ""
    diagnostico = ""
    jeito = 0
    jaClassificou = False
    totalDoEstudo = 0
    totalDePastas = 0
    pastaParaConferir = ""
    bytesCopiados = 0
    falhaDaCopia = ""
    inicio = Timer

    etapa = "abrir a peca"
    Set swApp = Application.SldWorks
    Set swModel = swApp.ActiveDoc
    If swModel Is Nothing Then
        MsgBox "Abra a peca com o estudo do gerenciador de casos de carga antes de rodar a macro.", vbExclamation
        Exit Sub
    End If
    If swModel.GetType <> PECA Then
        MsgBox "A macro le o estudo de uma PECA. Abra o arquivo da peca, nao o desenho nem a montagem.", vbExclamation
        Exit Sub
    End If
    If swModel.GetPathName = "" Then
        MsgBox "Salve a peca antes: os CSV saem na mesma pasta dela.", vbExclamation
        Exit Sub
    End If
    Set swPeca = swModel
    Set modelo = swModel
    ' A selecao das vigas na arvore do Simulation, antes que qualquer passo a limpe (so para a API).
    totalSelecionadas = SelecaoInicial(swModel, selecionadas, tipoDaSelecao)
    pasta = Left(swModel.GetPathName, InStrRev(swModel.GetPathName, "\"))
    quando = Format(Now, "hh:nn") & "; " & Format(Now, "dd/mm/yyyy")

    etapa = "ligar ao SOLIDWORKS Simulation"
    Set suplementoDoSimulation = Suplemento(swApp)
    If suplementoDoSimulation Is Nothing Then
        MsgBox "Ligue o suplemento SOLIDWORKS Simulation (Ferramentas > Suplementos) e rode de novo.", vbExclamation
        Exit Sub
    End If
    Set simulation = suplementoDoSimulation.COSMOSWORKS
    Set documentoDoSimulation = simulation.ActiveDoc
    If documentoDoSimulation Is Nothing Then
        MsgBox "O Simulation nao achou a peca ativa: clique na peca e rode de novo.", vbExclamation
        Exit Sub
    End If
    Set gerenteDeEstudos = documentoDoSimulation.StudyManager
    indiceDoEstudo = gerenteDeEstudos.ActiveStudy
    Set estudo = gerenteDeEstudos.GetStudy(indiceDoEstudo)
    If estudo Is Nothing Then
        MsgBox "Selecione a aba do estudo do gerenciador de casos de carga e rode de novo.", vbExclamation
        Exit Sub
    End If
    nomeDoEstudo = estudo.Name
    base = pasta & NomeDeArquivo(nomeDoEstudo & "-")

    ' Antes de abrir o gerenciador: carregar um caso pode prender os arquivos dele.
    etapa = "ler os arquivos de resultado do estudo " & nomeDoEstudo
    pastaDoGerenciador = AcharPastaDoGerenciador(estudo, pasta, NomeSemExtensao(swModel.GetPathName), nomeDoEstudo)
    LerTodasAsPastas
    etapa = "copiar os resultados para a pasta para conferir"
    PrepararPastaParaConferir base & "para-conferir"
    CopiarResultados

    etapa = "abrir o gerenciador de casos de carga do estudo " & nomeDoEstudo
    Set gerenciador = estudo.LoadCaseManager
    If gerenciador Is Nothing Then
        MsgBox "O estudo " & nomeDoEstudo & " nao tem gerenciador de casos de carga.", vbExclamation
        Exit Sub
    End If
    Tentar gerenciador, "abrir"
    casos = gerenciador.GetAllPrimaryLoadCaseNames()
    If Not TemItens(casos) Then
        MsgBox "O estudo " & nomeDoEstudo & " nao tem casos primarios no gerenciador de casos de carga.", vbExclamation
        Exit Sub
    End If
    totalDeCasos = UBound(casos) - LBound(casos) + 1
    combinacoes = NomesDoGerenciador(gerenciador, "combinacoes")
    sensores = NomesDoGerenciador(gerenciador, "sensores")
    Tentar gerenciador, "resultados"
    etapa = "conferir os resultados do estudo " & nomeDoEstudo
    baseTinhaResultados = TemResultados(estudo)

    etapa = "ler a lista de vigas do estudo"
    motivo = ""
    PrepararVigas estudo, swPeca, selecionadas, totalSelecionadas, motivo

    etapa = "ler as fixacoes do estudo"
    totalDeFixacoes = LerFixacoes(estudo)
    If totalDeFixacoes > 0 Then
        etapa = "gravar as fixacoes do estudo"
        AbrirParaGravar base & "fixacoes.csv"
        Escrever "sep=;"
        Escrever quando
        Escrever "Nome do estudo:" & nomeDoEstudo
        Escrever "Macro: Mecanica Toolkit - exportar_casos_de_carga " & VERSAO_DA_MACRO
        Escrever ""
        Escrever "Fixacoes do estudo"
        Escrever "Fixacao;Tipo (codigo);Entidades;Entidade;Tipo da entidade;X (m);Y (m);Z (m)"
        GravarFixacoes
        FecharGravado "-fixacoes.csv"
    End If

    ReDim pastaDoCaso(totalDeCasos)
    Set reacoesVistas = CreateObject("Scripting.Dictionary")
    For i = LBound(casos) To UBound(casos)
        caso = CStr(casos(i))
        numeroDoCaso = i - LBound(casos) + 1
        temForcas = False
        temReacoes = False
        relato = ""
        caminho = pasta & NomeDeArquivo(nomeDoEstudo & "-" & caso)
        ' Um arquivo preso no comeco (o caso que estava aberto) pode ter soltado: outro caso esta aberto.
        LerSeFaltar numeroDoCaso
        etapa = "carregar os resultados do caso " & caso
        DoEvents  ' devolve a vez ao SOLIDWORKS entre um caso e outro
        If Not CarregarCaso(gerenciador, caso) Then
            relato = ultimaFalha
            Problema caso & " (" & ultimaFalha & ")"
            Anotar "  " & caso & ": " & ultimaFalha
        Else
            Set resultados = ResultadosDoCaso(gerenteDeEstudos, indiceDoEstudo, estudo, gerenciador, caso)
            Anotar "  " & caso & ": resultados por " & comoVieram
            If resultados Is Nothing Then
                semResultados = semResultados + 1
                relato = "o Simulation devolveu os resultados vazios"
                Problema caso & " (o gerenciador carregou, mas o Simulation devolveu vazio)"
            Else
                etapa = "ler as reacoes do caso " & caso
                If ReacoesDoModelo(resultados, soma, nosComReacao) Then
                    temReacoes = True
                    casosComReacoes = casosComReacoes + 1
                    etapa = "gravar as reacoes do caso " & caso
                    AbrirParaGravar caminho & "-reacoes.csv"
                    CabecalhoDoCaso nomeDoEstudo, caso, quando
                    GravarReacoes soma
                    FecharGravado caso & "-reacoes.csv"
                    etapa = "gravar as reacoes nos apoios do caso " & caso
                    AbrirParaGravar caminho & "-apoios.csv"
                    CabecalhoDoCaso nomeDoEstudo, caso, quando
                    Escrever "Reacoes nos nos (N; N.m)"
                    Escrever "No;X (m);Y (m);Z (m);Fx (N);Fy (N);Fz (N);Mx (N.m);My (N.m);Mz (N.m)"
                    GravarNos estudo, nosComReacao
                    Escrever ""
                    Escrever "Reacoes por fixacao (N; N.m)"
                    Escrever "Fixacao;Fx (N);Fy (N);Fz (N);Mx (N.m);My (N.m);Mz (N.m)"
                    GravarPorFixacao resultados
                    FecharGravado caso & "-apoios.csv"
                    ' Mesmas reacoes de outro caso: podem ser cargas copiadas sem trocar a direcao.
                    reacaoAgora = Format(CDbl(soma(LBound(soma) + 8)), "0.0") & "|" & _
                        Format(CDbl(soma(LBound(soma) + 9)), "0.0") & "|" & Format(CDbl(soma(LBound(soma) + 10)), "0.0")
                    If Abs(CDbl(soma(LBound(soma) + 11))) > 1 Then
                        If reacoesVistas.Exists(reacaoAgora) Then
                            Problema caso & " (mesmas reacoes de " & reacoesVistas(reacaoAgora) & ": confira as cargas dos dois)"
                        Else
                            reacoesVistas.Add reacaoAgora, caso
                        End If
                    End If

                    ' As forcas das vigas: do arquivo do caso, se fechar com as reacoes.
                    etapa = "conferir as forcas das vigas do caso " & caso
                    n = PastaQueConfere(numeroDoCaso, soma, nosComReacao, relato)
                    Anotar "      arquivos: " & relato
                    If n > 0 Then
                        etapa = "gravar as forcas das vigas do caso " & caso
                        vigasGravadas = GravarForcasDoDisco(n, caminho & "-forcas.csv", nomeDoEstudo, caso, quando)
                        temForcas = (vigasGravadas > 0)
                        If temForcas Then casosPelosArquivos = casosPelosArquivos + 1
                        pastaDoCaso(numeroDoCaso) = n
                        Anotar "      deformacao: " & RelatoDaDeformacao(n)
                        SomarConferidos n, caso, elementosFecham, elementosConferidos, naoFecham
                        If primeiraConferida = 0 Then
                            primeiraConferida = n
                            AvisarVigasForaDoDisco n
                        End If
                    End If
                Else
                    relato = "sem as reacoes (" & ultimaFalha & ")"
                    Problema caso & " (sem as reacoes: " & ultimaFalha & ")"
                End If
                If Not temForcas Then
                    ' O caminho de antes: a API, viga a viga.
                    gravadas = ForcasPelaApi(resultados, caminho & "-forcas.csv", nomeDoEstudo, caso, quando)
                    If gravadas > 0 Then
                        temForcas = True
                        vigasGravadas = gravadas
                        Anotar "      API: " & gravadas & " viga(s), jeito " & jeito
                    Else
                        Anotar "      API: " & ultimaFalha
                    End If
                End If
            End If
        End If
        If temForcas Then
            casosComForcas = casosComForcas + 1
        Else
            antigos = antigos + Aposentar(caminho & "-forcas.csv")
            semForcas = semForcas & IIf(semForcas = "", "", ", ") & caso
            If faltaEm = "" Then
                faltaEm = caso
                motivoDaFalta = relato
            End If
        End If
        If Not temReacoes Then antigos = antigos + Aposentar(caminho & "-reacoes.csv") + Aposentar(caminho & "-apoios.csv")
    Next i

    On Error Resume Next
    modelo.ClearSelection2 True
    On Error GoTo Falha

    etapa = "gravar a malha do estudo"
    falhaDaMalha = ""
    elementosDaMalha = GravarMalha(estudo, primeiraConferida, pasta & NomeDeArquivo(nomeDoEstudo & "-malha") & ".csv", _
        nomeDoEstudo, quando, falhaDaMalha)
    If elementosDaMalha = 0 Then Problema "malha do estudo (" & falhaDaMalha & ")"

    ' O quadro da Vista de resultados: cada sensor em cada caso e em cada combinacao.
    If TemItens(sensores) Then
        etapa = "gravar o quadro de resultados"
        AbrirParaGravar base & "gerenciador-resultados.csv"
        Escrever "sep=;"
        Escrever "Nome do estudo:" & nomeDoEstudo
        Escrever "Quadro da Vista de resultados do gerenciador de casos de carga - valores como a API do SOLIDWORKS devolve"
        Escrever ""
        GravarQuadro gerenciador, sensores, casos, combinacoes, semCalculo, quantasSemCalculo
        FecharGravado "-gerenciador-resultados.csv"
    End If

    ' Resumo. A caixa de mensagem corta perto de 1024 letras: a lista dos itens de fora, que pode ser longa,
    ' entra so no espaco que sobrar (inteira, ela esta no diagnostico).
    avisos = ""
    If semResultados = totalDeCasos And Not baseTinhaResultados Then
        ' v17: no SOLIDWORKS 2024 os casos so entregam os resultados com o estudo base rodado sozinho.
        avisos = avisos & "NENHUM CASO ENTREGOU OS RESULTADOS: o estudo ainda nao foi rodado sozinho. Botao " & _
            "direito no estudo > Executar (o estudo, nao o gerenciador), espere e rode a macro de novo." & vbCrLf
    ElseIf semResultados = totalDeCasos Then
        avisos = avisos & "NENHUM CASO ENTREGOU OS RESULTADOS: na Vista de resultados, duplo clique no primeiro " & _
            "caso; se nao abrir o grafico, Executar no gerenciador e esperar terminar." & vbCrLf
    ElseIf semForcas <> "" Then
        avisos = avisos & "SEM AS FORCAS DAS VIGAS: " & Left(semForcas, 80) & ". Motivo em " & faltaEm & ": " & _
            Left(motivoDaFalta, 140) & ". Rode a macro de novo; se repetir, Executar no gerenciador e rode. Se ainda " & _
            "faltar, " & IIf(pastaParaConferir = "", "mande o diagnostico", "compacte e mande a pasta para conferir") & "." & vbCrLf
    End If
    If naoFecham <> "" Then
        avisos = avisos & (elementosConferidos - elementosFecham) & " elemento(s) NAO FECHAM com a deformacao (" & _
            Left(naoFecham, 80) & "). So e normal em ponta articulada, secao variavel ou temperatura; fora disso, nao " & _
            "use o caso." & vbCrLf
    End If
    If quantasSemCalculo > 0 Then
        avisos = avisos & quantasSemCalculo & " combinacao(oes) SEM RESULTADO CALCULADO (" & semCalculo & "): " & _
            "sairam em branco no quadro." & vbCrLf
    End If
    If antigos > 0 Then avisos = avisos & "CSV de outra rodada renomeados para .antigo: " & antigos & "." & vbCrLf
    If casosComForcas = 0 And falhasDoGerenciador <> "" Then avisos = avisos & "Gerenciador: " & Left(falhasDoGerenciador, 120) & vbCrLf

    texto = "Estudo " & nomeDoEstudo & " (macro " & VERSAO_DA_MACRO & "): " & casosComForcas & " de " & totalDeCasos & _
        " casos com as forcas das vigas e " & casosComReacoes & " com as reacoes." & vbCrLf
    If casosPelosArquivos > 0 Then texto = texto & "Forcas de " & vigasGravadas & " viga(s) por caso, lidas do resultado do " & _
        "calculo e conferidas com as reacoes." & vbCrLf
    If elementosConferidos > 0 Then texto = texto & "Conferencia: " & elementosFecham & " de " & elementosConferidos & _
        " elementos fecham com a deformacao da viga." & vbCrLf
    If casosComForcas > casosPelosArquivos Then texto = texto & (casosComForcas - casosPelosArquivos) & _
        " caso(s) com as forcas pela API do Simulation, sem essa conferencia." & vbCrLf
    fim = vbCrLf & "Envie os CSV na etapa Rodar no SolidWorks do programa. Estao em " & _
        IIf(Len(pasta) > 120, "..." & Right(pasta, 117), pasta) & vbCrLf
    If pastaParaConferir <> "" Then
        fim = fim & "Para conferir fora do SOLIDWORKS: a pasta " & NomeDeArquivo(nomeDoEstudo & "-para-conferir") & "."
    Else
        fim = fim & "Diagnostico: " & NomeDeArquivo(nomeDoEstudo & "-diagnostico-da-macro") & ".txt."
    End If
    fim = fim & " Tempo: " & Segundos(Timer - inicio) & "."
    If totalProblemas > 0 And semResultados < totalDeCasos Then
        espaco = 980 - Len(texto) - Len(avisos) - Len(fim)
        avisos = avisos & totalProblemas & " item(ns) de fora"
        If espaco > 40 Then avisos = avisos & ": " & Left(problemas, espaco)
        avisos = avisos & vbCrLf
    End If
    If avisos <> "" Then texto = texto & vbCrLf & "ATENCAO" & vbCrLf & avisos
    texto = texto & fim

    relato = "Mecanica Toolkit - exportar_casos_de_carga " & VERSAO_DA_MACRO & vbCrLf & _
        "Rodada: " & quando & vbCrLf & _
        "SOLIDWORKS " & Revisao(swApp) & vbCrLf & _
        "Peca: " & swModel.GetPathName & vbCrLf & _
        "Estudo: " & nomeDoEstudo & " (indice " & indiceDoEstudo & "); com resultados antes de carregar os casos: " & _
        IIf(baseTinhaResultados, "sim", "nao") & vbCrLf & _
        "Pasta de resultados do estudo: " & PastaDoEstudo(estudo) & vbCrLf & _
        "Pasta do gerenciador: " & IIf(pastaDoGerenciador = "", "(nao achada)", pastaDoGerenciador) & vbCrLf & _
        "Gerenciador: " & IIf(falhasDoGerenciador = "", "abriu e mostrou a Vista de resultados", falhasDoGerenciador) & vbCrLf
    relato = relato & "Lista de vigas do estudo: " & IIf(totalDoEstudo > 0, totalDoEstudo & " viga(s)", "nao respondeu (" & _
        motivo & ")") & "; selecao: " & IIf(totalSelecionadas > 0, totalSelecionadas & " objeto(s) (" & tipoDaSelecao & _
        ")", "nenhuma") & "; jeito da API " & jeito & vbCrLf & _
        "Arquivos de resultado:" & vbCrLf & RelatoDasPastas() & _
        "Casos (" & totalDeCasos & "; com forcas " & casosComForcas & ", pelos arquivos " & casosPelosArquivos & _
        "; com reacoes " & casosComReacoes & "):" & vbCrLf & diagnostico
    relato = relato & "Fixacoes: " & totalDeFixacoes & vbCrLf & _
        "Malha: " & IIf(elementosDaMalha > 0, elementosDaMalha & " elemento(s) " & IIf(primeiraConferida > 0, _
        "dos arquivos", "da API"), "nao gravada (" & falhaDaMalha & ")") & vbCrLf & _
        "Combinacoes sem resultado: " & IIf(quantasSemCalculo > 0, quantasSemCalculo & " (" & semCalculo & ")", "nenhuma") & vbCrLf & _
        "Itens de fora: " & IIf(problemas = "", "nenhum", problemas) & vbCrLf & _
        "Ultima falha: " & IIf(ultimaFalha = "", "nenhuma", ultimaFalha) & vbCrLf & RelatoDoFormato()
    etapa = "montar a pasta para conferir"
    CopiarResultados
    GravarConferencia casos, pastaDoCaso, nomeDoEstudo, quando
    CopiarCsv casos, pasta, nomeDoEstudo
    relato = relato & "Pasta para conferir: " & RelatoDaCopia() & vbCrLf & "Tempo: " & Segundos(Timer - inicio)
    GravarDiagnostico base & "diagnostico-da-macro.txt", relato
    If pastaParaConferir <> "" Then GravarDiagnostico pastaParaConferir & "diagnostico-da-macro.txt", relato

    If avisos <> "" Then
        MsgBox texto, vbExclamation
    Else
        MsgBox texto, vbInformation
    End If
    Exit Sub

Falha:
    numeroDoErro = Err.Number
    descricaoDoErro = Err.Description
    On Error Resume Next
    Close
    Select Case numeroDoErro
        Case 52, 53, 55, 70, 75, 76
            MsgBox "Nao consegui " & etapa & "." & vbCrLf & vbCrLf & _
                "O arquivo esta aberto em outro programa (feche-o no Excel) ou a pasta nao permite " & _
                "gravar (OneDrive sincronizando, pasta somente leitura). Feche, espere e rode a " & _
                "macro de novo." & vbCrLf & vbCrLf & "Erro " & numeroDoErro & ": " & descricaoDoErro, vbExclamation
        Case Else
            MsgBox "A macro parou ao " & etapa & "." & vbCrLf & vbCrLf & "Erro " & numeroDoErro & ": " & _
                descricaoDoErro & vbCrLf & vbCrLf & "O estudo nao foi alterado. Se repetir, mande esta " & _
                "mensagem.", vbExclamation
    End Select
End Sub

' ------------------------------------------------------------------ os resultados no disco

Function AcharPastaDoGerenciador(estudo As CosmosWorksLib.CWStudy, pastaDaPeca As String, nomeDaPeca As String, _
    nomeDoEstudo As String) As String
    ' <pasta de resultados>\<peca>-<estudo>-LoadCaseManager\. A pasta de resultados pode estar apontando
    ' para a de um caso (o SOLIDWORKS faz isso com o ultimo caso carregado): vale a de cima.
    Dim onde As String, p As Long, achada As String
    On Error Resume Next
    AcharPastaDoGerenciador = ""
    onde = PastaDoEstudo(estudo)
    p = InStr(1, onde, "-LoadCaseManager", vbTextCompare)
    If p > 0 Then onde = Left(onde, InStrRev(onde, "\", p) - 1)
    If onde = "" Then onde = pastaDaPeca
    onde = Barra(onde)
    achada = NomeDeArquivo(nomeDaPeca & "-" & nomeDoEstudo & "-LoadCaseManager")
    ondeProcurei = onde & nomeDaPeca
    If Dir(onde & achada, vbDirectory) = "" Then
        If Dir(Barra(pastaDaPeca) & achada, vbDirectory) = "" Then Exit Function
        onde = Barra(pastaDaPeca)
    End If
    AcharPastaDoGerenciador = onde & achada & "\"
    Err.Clear
End Function

Sub LerTodasAsPastas()
    ' Uma pasta "Primary Load Case n" por caso primario, na ordem do gerenciador.
    Dim nome As String, n As Long
    totalDePastas = 0
    If pastaDoGerenciador = "" Then Exit Sub
    nome = Dir(pastaDoGerenciador & "Primary Load Case *", vbDirectory)
    Do While nome <> ""
        n = CLng(Val(Mid(nome, 19)))
        If n > totalDePastas And n < 10000 Then totalDePastas = n
        nome = Dir()
    Loop
    If totalDePastas = 0 Then Exit Sub
    ReDim noDisco(totalDePastas)
    For n = 1 To totalDePastas
        etapa = "ler o resultado do caso " & n
        noDisco(n).achada = (Dir(pastaDoGerenciador & "Primary Load Case " & n, vbDirectory) <> "")
        noDisco(n).motivo = "a pasta nao existe"
        LerSeFaltar n
    Next n
End Sub

Sub LerSeFaltar(ByVal n As Long)
    ' Le a pasta do caso n, se ainda nao foi lida: o pacote .CWR e, sem ele, os arquivos soltos.
    Dim lidaAgora As Boolean
    If n > totalDePastas Then Exit Sub
    If noDisco(n).lida Or Not noDisco(n).achada Then Exit Sub
    noDisco(n).motivo = ""
    lidaAgora = LerResultado(n, False)
    If Not lidaAgora Then lidaAgora = LerResultado(n, True)
End Sub

Function LerResultado(ByVal n As Long, ByVal soltos As Boolean) As Boolean
    ' Os esforcos das vigas do caso n: do pacote .CWR ou dos arquivos que o SOLIDWORKS desempacota ao
    ' lado dele enquanto usa o caso.
    Dim tensoes() As Long, geometria() As Long, saida() As Long, deslocamentos() As Long
    Dim onde As String, nome As String, antes As String, temSaida As Boolean, temDeslocamentos As Boolean
    On Error GoTo Falhou
    LerResultado = False
    antes = noDisco(n).motivo
    noDisco(n).lida = False
    noDisco(n).temTotal = False
    noDisco(n).temDeformacao = False
    noDisco(n).porSoltos = soltos
    onde = pastaDoGerenciador & "Primary Load Case " & n & "\"
    nome = Dir(onde & IIf(soltos, "*.STE", "*.CWR"))
    If nome = "" Then
        noDisco(n).motivo = Juntar(antes, IIf(soltos, "sem arquivos soltos", "sem o .CWR: Executar no gerenciador"))
        Exit Function
    End If
    If NaNuvem(onde & nome) Then
        noDisco(n).motivo = Juntar(antes, nome & " esta so na nuvem: na pasta, botao direito > Sempre manter neste dispositivo")
        Exit Function
    End If
    noDisco(n).dataDoArquivo = Format(FileDateTime(onde & nome), "dd/mm/yyyy hh:nn")
    If soltos Then
        nome = Left(nome, Len(nome) - 4)
        LerSolto onde & nome & ".STE", tensoes
        LerSolto onde & nome & ".GEN", geometria
        temSaida = (Dir(onde & nome & ".OUT") <> "")
        If temSaida Then LerSolto onde & nome & ".OUT", saida
        temDeslocamentos = (Dir(onde & nome & ".LCD") <> "")
        If temDeslocamentos Then LerSolto onde & nome & ".LCD", deslocamentos
    Else
        AbrirPacote onde & nome
        If Not LerFluxo("STE", tensoes) Or Not LerFluxo("GEN", geometria) Then
            FecharPacote
            noDisco(n).formato = "fluxos " & FluxosDoPacote()
            noDisco(n).motivo = Juntar(antes, "o .CWR nao tem os esforcos (caso nao calculado?)")
            Exit Function
        End If
        temSaida = LerFluxo("OUT", saida)
        temDeslocamentos = LerFluxo("LCD", deslocamentos)
        FecharPacote
    End If
    If Interpretar(n, tensoes, geometria) Then
        If temSaida Then LerReacaoTotal n, saida
        If temDeslocamentos Then LerDeformacao n, deslocamentos
        noDisco(n).lida = True
        noDisco(n).motivo = ""
        LerResultado = True
    Else
        noDisco(n).motivo = Juntar(antes, noDisco(n).motivo)
        noDisco(n).formato = IIf(soltos, "arquivos soltos", "fluxos " & FluxosDoPacote()) & vbCrLf & _
            "    STE " & AlgumasPalavras(tensoes, 0, 25) & vbCrLf & "    GEN " & AlgumasPalavras(geometria, 100, 12) & vbCrLf & _
            "    GEN no 1 " & AlgumasPalavras(geometria, PALAVRAS_DO_CABECALHO, 30)
    End If
    Exit Function
Falhou:
    noDisco(n).motivo = Juntar(antes, IIf(soltos, "arquivos soltos", ".CWR") & ": " & IIf(Err.Number = 70, "em uso", _
        "erro " & Err.Number) & " (" & Err.Description & ")")
    FecharPacote
End Function

Function Interpretar(ByVal n As Long, tensoes() As Long, geometria() As Long) As Boolean
    ' Confere o formato e guarda, de cada elemento de viga, os nos e os esforcos nas duas pontas.
    Dim p As Long, indices As Long, registros As Long, tabela As Long, w As Long, q As Long, inicioDosElementos As Long
    Dim nos As Long, elementos As Long, e As Long, k As Long, g As Long, no As Long, vigas As Long, ehBarra As Boolean
    Dim nomes() As String, corpos() As Long, primeiros() As Long, ultimos() As Long, tipoDeViga As Long
    Dim vigaDe() As Long, ponta() As Long, valor() As Single, posicao() As Single, soDeViga() As Boolean
    Interpretar = False
    ' Dentro do .CWR cada fluxo comeca com uma palavra a mais que o arquivo solto nao tem: p e ela.
    For p = 0 To 1
        If UBound(tensoes) > 220 + p Then
            indices = tensoes(2 + p)
            registros = tensoes(20 + p) \ 4
            If indices > 0 And registros > indices And registros + tensoes(7 + p) = UBound(tensoes) + 1 - p Then Exit For
        End If
    Next p
    If p > 1 Then
        noDisco(n).motivo = "o STE nao tem o formato conhecido"
        Exit Function
    End If
    registros = registros + p
    tabela = registros - indices
    If UBound(geometria) < PALAVRAS_DO_CABECALHO + p Then
        noDisco(n).motivo = "o GEN esta incompleto"
        Exit Function
    End If
    nos = geometria(103 + p)
    elementos = geometria(104 + p)
    If nos < 2 Or elementos < 1 Or elementos > indices Then
        noDisco(n).motivo = "o GEN nao tem o formato conhecido (" & nos & " nos, " & elementos & " elementos)"
        Exit Function
    End If
    inicioDosElementos = PALAVRAS_DO_CABECALHO + p + PALAVRAS_DO_NO * nos
    If inicioDosElementos + PALAVRAS_DO_ELEMENTO * elementos > UBound(geometria) + 1 Then
        noDisco(n).motivo = "o GEN e menor que os nos e elementos que ele declara"
        Exit Function
    End If
    ReDim posicao(3 * nos + 2)
    ReDim soDeViga(nos)
    For no = 1 To nos
        q = PALAVRAS_DO_CABECALHO + p + PALAVRAS_DO_NO * (no - 1) + 8
        For k = 0 To 2
            posicao(3 * no + k) = RealDe(geometria(q + k))
        Next k
        soDeViga(no) = True
    Next no
    vigas = 0
    ReDim vigaDe(elementos)
    ReDim ponta(3 * elementos + 2)
    ReDim valor(12 * elementos + 11)
    For e = 1 To elementos
        q = inicioDosElementos + PALAVRAS_DO_ELEMENTO * (e - 1)
        vigaDe(e) = -1
        ehBarra = False
        w = tensoes(tabela + e - 1)
        If w > 0 And w <= UBound(tensoes) Then
            w = registros + w - 1
            If w + PALAVRAS_DA_VIGA - 1 <= UBound(tensoes) Then
                If tensoes(w) <> e Then
                    noDisco(n).motivo = "o indice do STE nao leva ao elemento " & e
                    Exit Function
                End If
                ' O no de orientacao separa a viga da ligacao rigida, que tem o mesmo registro.
                ehBarra = (geometria(q + 26) > 0 And RealDe(tensoes(w + 1)) = PALAVRAS_DA_VIGA And _
                    RealDe(tensoes(w + 2)) = 4 And RealDe(tensoes(w + 3)) = 2)
            End If
        End If
        If ehBarra Then
            For k = 0 To 2
                ponta(3 * e + k) = geometria(q + 24 + k)
                If ponta(3 * e + k) < 1 Or ponta(3 * e + k) > nos Then ehBarra = False
            Next k
            If Not ehBarra Or tensoes(w + 7) <> ponta(3 * e) Or tensoes(w + 19) <> ponta(3 * e + 1) Then
                noDisco(n).motivo = "os nos do elemento " & e & " nao batem entre o STE e o GEN"
                Exit Function
            End If
            For k = 0 To 5
                valor(12 * e + k) = RealDe(tensoes(w + 8 + k))
                valor(12 * e + 6 + k) = RealDe(tensoes(w + 20 + k))
            Next k
            For g = vigas - 1 To 0 Step -1
                If corpos(g) = geometria(q + 7) Then Exit For
            Next g
            If g < 0 Then
                g = vigas
                vigas = vigas + 1
                ReDim Preserve nomes(g)
                ReDim Preserve corpos(g)
                ReDim Preserve primeiros(g)
                ReDim Preserve ultimos(g)
                corpos(g) = geometria(q + 7)
                primeiros(g) = e
                If g = 0 Then tipoDeViga = geometria(q + 5)
            End If
            ultimos(g) = e
            vigaDe(e) = g
        Else
            For k = 24 To 33
                no = geometria(q + k)
                If no >= 1 And no <= nos Then soDeViga(no) = False
            Next k
        End If
    Next e
    If vigas = 0 Then
        noDisco(n).motivo = "o resultado nao tem elementos de viga"
        Exit Function
    End If
    For e = 1 To elementos
        If vigaDe(e) < 0 And geometria(inicioDosElementos + PALAVRAS_DO_ELEMENTO * (e - 1) + 5) = tipoDeViga Then
            noDisco(n).motivo = "o elemento " & e & " e de viga, mas esta sem esforcos ou sem o no de orientacao"
            Exit Function
        End If
    Next e
    ' O nome de cada corpo: um registro por corpo, com a faixa de elementos antes do nome.
    For q = inicioDosElementos + PALAVRAS_DO_ELEMENTO * elementos + 4 To UBound(geometria) - 2
        e = geometria(q)
        If e >= 1 And e <= elementos Then
            g = vigaDe(e)
            If g >= 0 Then
                If nomes(g) = "" And primeiros(g) = e And ultimos(g) = geometria(q + 1) And corpos(g) = geometria(q - 4) Then
                    nomes(g) = TextoDe(geometria, q + 2, 64)
                End If
            End If
        End If
    Next q
    noDisco(n).vigas = vigas
    noDisco(n).nome = nomes
    noDisco(n).corpo = corpos
    noDisco(n).primeiro = primeiros
    noDisco(n).ultimo = ultimos
    noDisco(n).elementos = elementos
    noDisco(n).vigaDe = vigaDe
    noDisco(n).ponta = ponta
    noDisco(n).valor = valor
    noDisco(n).nos = nos
    noDisco(n).posicao = posicao
    noDisco(n).soDeViga = soDeViga
    Interpretar = True
End Function

Sub LerReacaoTotal(ByVal n As Long, saida() As Long)
    ' O relatorio do calculo (texto) traz "Total React." com Fx, Fy e Fz, 11 letras cada.
    Dim texto As String, k As Long, j As Long, v As Long, p As Long
    If UBound(saida) > 500000 Then Exit Sub
    texto = Space(4 * (UBound(saida) + 1))
    For k = 0 To UBound(saida)
        v = saida(k)
        For j = 1 To 4
            Mid(texto, 4 * k + j, 1) = Chr(v And 255)
            v = ((v And &HFFFFFF00) \ 256) And &HFFFFFF
        Next j
    Next k
    p = InStr(texto, "Total React.")
    If p = 0 Then Exit Sub
    ReDim noDisco(n).total(2)
    For k = 0 To 2
        noDisco(n).total(k) = Val(Trim(Mid(texto, p + 12 + 11 * k, 11)))
    Next k
    noDisco(n).temTotal = True
End Sub

Function PastaQueConfere(ByVal preferida As Long, soma As Variant, nos As Variant, relato As String) As Long
    ' A pasta com o resultado deste caso: a do numero dele e, se nao fechar com as reacoes, outra que
    ' feche. 0 se nenhuma fechar (e o relato diz por que).
    Dim n As Long, lidaAgora As Boolean, doOutro As String
    PastaQueConfere = 0
    If totalDePastas = 0 Then
        relato = "nao achei as pastas Primary Load Case"
        Exit Function
    End If
    relato = "sem a pasta Primary Load Case " & preferida
    If preferida <= totalDePastas Then
        LerSeFaltar preferida
        If Confere(preferida, soma, nos, relato) Then
            PastaQueConfere = preferida
            Exit Function
        End If
        If noDisco(preferida).lida Then
            ' O pacote pode ser de antes dos arquivos soltos, ou o contrario.
            lidaAgora = LerResultado(preferida, Not noDisco(preferida).porSoltos)
            If lidaAgora Then
                If Confere(preferida, soma, nos, doOutro) Then
                    relato = doOutro
                    PastaQueConfere = preferida
                    Exit Function
                End If
            End If
            noDisco(preferida).motivo = ""
            lidaAgora = LerResultado(preferida, Not noDisco(preferida).porSoltos)
        End If
    End If
    For n = 1 To totalDePastas
        If n <> preferida Then
            If Confere(n, soma, nos, doOutro) Then
                relato = doOutro & " (nao e a pasta do numero do caso)"
                PastaQueConfere = n
                Exit Function
            End If
        End If
    Next n
End Function

Function Confere(ByVal n As Long, soma As Variant, nos As Variant, relato As String) As Boolean
    ' Os esforcos da pasta n fecham com as reacoes que a API deu? No a no, onde so chegam vigas; se
    ' nao houver no assim (apoio numa chapa), pela reacao total que o calculo escreveu.
    Dim conferidos As Long, maior As Double, escala As Double, pior As Long, k As Long, b As Long
    Confere = False
    If Not noDisco(n).lida Then
        relato = "pasta " & n & " nao lida (" & noDisco(n).motivo & ")"
        Exit Function
    End If
    conferidos = ApoiosQueFecham(n, nos, maior, escala, pior)
    If conferidos > 0 Then
        Confere = (maior <= 0.001 * escala + 0.01)
        relato = "pasta " & n & IIf(Confere, " fecha", " NAO fecha") & " com as reacoes em " & conferidos & _
            " apoio(s), diferenca de ate " & NumLivre(maior) & " em " & NumLivre(escala) & IIf(Confere, "", " (no " & pior & ")")
        If Not Confere Then
            ' Carga aplicada direto num apoio: a reacao dele nao e a forca da viga. A reacao total diz qual e
            ' a pasta (se fechar so com ela) e a deformacao confere cada elemento.
            If TotalFecha(n, soma) And SoEstaTemATotal(n, soma) And TudoFecha(n) Then
                Confere = True
                relato = "pasta " & n & " fecha com a reacao total (so ela) e com a deformacao em todos os elementos; " & _
                    "no apoio do no " & pior & " a reacao difere " & NumLivre(maior) & " da forca da viga (carga " & _
                    "aplicada direto nele?)"
            End If
        End If
        Exit Function
    End If
    If Not noDisco(n).temTotal Then
        relato = "pasta " & n & " sem apoio direto em viga nem reacao total para conferir"
        Exit Function
    End If
    b = LBound(soma) + 8
    maior = 0
    escala = 0
    For k = 0 To 2
        If Abs(CDbl(soma(b + k))) > escala Then escala = Abs(CDbl(soma(b + k)))
        If Abs(CDbl(soma(b + k)) - noDisco(n).total(k)) > maior Then maior = Abs(CDbl(soma(b + k)) - noDisco(n).total(k))
    Next k
    Confere = (escala > 0.01 And maior <= 0.002 * escala + 0.01)
    relato = "pasta " & n & IIf(Confere, " fecha", " NAO fecha") & " com a reacao total, diferenca de ate " & _
        NumLivre(maior) & " em " & NumLivre(escala)
End Function

Function TotalFecha(ByVal n As Long, soma As Variant) As Boolean
    ' A reacao total que o calculo escreveu na pasta n e a que a API deu para o caso?
    Dim k As Long, b As Long, maior As Double, escala As Double, dif As Double
    TotalFecha = False
    If Not noDisco(n).lida Or Not noDisco(n).temTotal Then Exit Function
    b = LBound(soma) + 8
    For k = 0 To 2
        If Abs(CDbl(soma(b + k))) > escala Then escala = Abs(CDbl(soma(b + k)))
        dif = Abs(CDbl(soma(b + k)) - noDisco(n).total(k))
        If dif > maior Then maior = dif
    Next k
    TotalFecha = (escala > 0.01 And maior <= 0.002 * escala + 0.01)
End Function

Function SoEstaTemATotal(ByVal n As Long, soma As Variant) As Boolean
    ' Falso tambem se alguma pasta nao pode ser lida: ela poderia ser a certa.
    Dim m As Long
    SoEstaTemATotal = False
    For m = 1 To totalDePastas
        If m <> n And noDisco(m).achada Then
            If Not noDisco(m).lida Or Not noDisco(m).temTotal Then Exit Function
            If TotalFecha(m, soma) Then Exit Function
        End If
    Next m
    SoEstaTemATotal = True
End Function

Function TudoFecha(ByVal n As Long) As Boolean
    Dim g As Long
    TudoFecha = False
    If Not noDisco(n).temDeformacao Then Exit Function
    For g = 0 To noDisco(n).vigas - 1
        If noDisco(n).fecham(g) < noDisco(n).quantos(g) Then Exit Function
    Next g
    TudoFecha = True
End Function

' ------------------------------------------------------------------ a conferencia pela deformacao

Sub LerDeformacao(ByVal n As Long, dados() As Long)
    ' Dos deslocamentos dos nos, o alongamento, as curvaturas e a torcao de cada elemento de viga. Se o
    ' formato nao for o conhecido ou faltar um no, fica sem esta conferencia (as reacoes ainda conferem).
    Dim p As Long, passo As Long, quantos As Double, palavras As Double, i As Long, k As Long, no As Long, e As Long
    Dim c As Long, w As Long, a As Long, b As Long, comprimento As Double, eixos(8) As Double, d As Double
    Dim mover() As Double, tem() As Boolean, par As DoisInteiros, longo As UmDuplo, deforma() As Double
    On Error GoTo Falhou
    noDisco(n).temDeformacao = False
    For p = 0 To 1
        quantos = dados(p)
        passo = dados(p + 1) \ 4
        palavras = CDbl(UBound(dados)) + 1 - p
        If quantos > 1 And passo >= 13 And dados(p + 1) Mod 4 = 0 Then
            If palavras = (quantos - 1) * passo Or palavras = quantos * passo Then Exit For
        End If
    Next p
    If p > 1 Then Exit Sub
    ReDim mover(6 * noDisco(n).nos + 5)
    ReDim tem(noDisco(n).nos)
    For i = 1 To CLng(palavras / passo) - 1
        w = p + i * passo
        no = dados(w)
        If no >= 1 And no <= noDisco(n).nos Then
            For k = 0 To 5
                par.a = dados(w + 1 + 2 * k)
                par.b = dados(w + 2 + 2 * k)
                LSet longo = par
                mover(6 * no + k) = longo.v
            Next k
            tem(no) = True
        End If
    Next i
    ReDim deforma(4 * noDisco(n).elementos + 3)
    For e = 1 To noDisco(n).elementos
        If noDisco(n).vigaDe(e) >= 0 Then
            a = noDisco(n).ponta(3 * e)
            b = noDisco(n).ponta(3 * e + 1)
            comprimento = ComprimentoDe(n, e)
            If Not tem(a) Or Not tem(b) Or comprimento = 0 Then Exit Sub
            EixosDoElemento n, e, eixos
            For c = 0 To 2
                d = (mover(6 * b + c) - mover(6 * a + c)) / comprimento
                deforma(4 * e) = deforma(4 * e) + d * eixos(c)
                d = (mover(6 * b + 3 + c) - mover(6 * a + 3 + c)) / comprimento
                deforma(4 * e + 1) = deforma(4 * e + 1) + d * eixos(3 + c)
                deforma(4 * e + 2) = deforma(4 * e + 2) + d * eixos(6 + c)
                deforma(4 * e + 3) = deforma(4 * e + 3) + d * eixos(c)
            Next c
        End If
    Next e
    noDisco(n).deforma = deforma
    ConferirVigas n
    noDisco(n).temDeformacao = True
    Exit Sub
Falhou:
    noDisco(n).temDeformacao = False
End Sub

Function ComprimentoDe(ByVal n As Long, ByVal e As Long) As Double
    Dim c As Long, d As Double, soma As Double, a As Long, b As Long
    a = 3 * noDisco(n).ponta(3 * e)
    b = 3 * noDisco(n).ponta(3 * e + 1)
    For c = 0 To 2
        d = CDbl(noDisco(n).posicao(b + c)) - noDisco(n).posicao(a + c)
        soma = soma + d * d
    Next c
    ComprimentoDe = Sqr(soma)
End Function

Sub EsforcosNoMeio(ByVal n As Long, ByVal e As Long, y() As Double, sobra() As Double)
    ' y: a axial, os momentos 1 e 2 e o torque medios do elemento, do lado de dentro (a carga ao longo do
    ' elemento muda o momento medio em qL2/12, com um sinal em cada plano). sobra: o que falta para a
    ' mudanca do momento ser o cisalhamento vezes o comprimento, nos dois planos.
    Dim a As Long, z As Long, vao As Double
    a = 12 * e
    z = a + 6
    vao = ComprimentoDe(n, e)
    With noDisco(n)
        y(0) = (CDbl(.valor(z)) - .valor(a)) / 2
        y(1) = (CDbl(.valor(z + 4)) - .valor(a + 4)) / 2 - (CDbl(.valor(a + 2)) + .valor(z + 2)) * vao / 12
        y(2) = (CDbl(.valor(z + 5)) - .valor(a + 5)) / 2 + (CDbl(.valor(a + 1)) + .valor(z + 1)) * vao / 12
        y(3) = (CDbl(.valor(z + 3)) - .valor(a + 3)) / 2
        sobra(0) = CDbl(.valor(a + 4)) + .valor(z + 4) + (CDbl(.valor(a + 2)) - .valor(z + 2)) / 2 * vao
        sobra(1) = CDbl(.valor(a + 5)) + .valor(z + 5) - (CDbl(.valor(a + 1)) - .valor(z + 1)) / 2 * vao
    End With
End Sub

Sub ConferirVigas(ByVal n As Long)
    ' Em cada viga: a rigidez que melhor liga os esforcos a deformacao (sem os elementos das pontas, que
    ' podem ter articulacao) e quantos elementos fecham com ela e com o proprio equilibrio.
    Dim g As Long, e As Long, k As Long, total As Long, ordem As Long, x As Double, dif As Double, fecha As Boolean
    Dim xx(3) As Double, xy(3) As Double, rigido(3) As Double, escala(3) As Double, y(3) As Double, sobra(1) As Double
    Dim limite As Double, relativo As Double
    Dim quantos() As Long, fecham() As Long, falhou() As Long, pior() As Double, rigidez() As Double
    ReDim quantos(noDisco(n).vigas - 1)
    ReDim fecham(noDisco(n).vigas - 1)
    ReDim falhou(noDisco(n).vigas - 1)
    ReDim pior(noDisco(n).vigas - 1)
    ReDim rigidez(4 * noDisco(n).vigas - 1)
    For g = 0 To noDisco(n).vigas - 1
        total = 0
        For e = noDisco(n).primeiro(g) To noDisco(n).ultimo(g)
            If noDisco(n).vigaDe(e) = g Then total = total + 1
        Next e
        For k = 0 To 3
            xx(k) = 0
            xy(k) = 0
            escala(k) = 0
        Next k
        ordem = 0
        For e = noDisco(n).primeiro(g) To noDisco(n).ultimo(g)
            If noDisco(n).vigaDe(e) = g Then
                ordem = ordem + 1
                EsforcosNoMeio n, e, y, sobra
                For k = 0 To 3
                    If Abs(y(k)) > escala(k) Then escala(k) = Abs(y(k))
                    If total < 4 Or (ordem > 1 And ordem < total) Then
                        x = noDisco(n).deforma(4 * e + k)
                        xx(k) = xx(k) + x * x
                        xy(k) = xy(k) + x * y(k)
                    End If
                Next k
            End If
        Next e
        For k = 0 To 3
            rigido(k) = 0
            If xx(k) > 0 Then rigido(k) = xy(k) / xx(k)
            rigidez(4 * g + k) = rigido(k)
        Next k
        For e = noDisco(n).primeiro(g) To noDisco(n).ultimo(g)
            If noDisco(n).vigaDe(e) = g Then
                EsforcosNoMeio n, e, y, sobra
                fecha = True
                For k = 0 To 5
                    ' 0 a 3 a deformacao; 4 e 5 o equilibrio do elemento, na escala dos momentos.
                    If k < 4 Then
                        dif = Abs(y(k) - rigido(k) * noDisco(n).deforma(4 * e + k))
                        limite = FOLGA * escala(k) + IIf(k = 0, 0.01, 0.001)
                    Else
                        dif = Abs(sobra(k - 4))
                        limite = FOLGA * MaiorDe(escala(1), escala(2)) + 0.001
                    End If
                    If dif > limite Then fecha = False
                    relativo = FOLGA * dif / limite
                    If relativo > pior(g) Then pior(g) = relativo
                Next k
                quantos(g) = quantos(g) + 1
                If fecha Then
                    fecham(g) = fecham(g) + 1
                ElseIf falhou(g) = 0 Then
                    falhou(g) = e
                End If
            End If
        Next e
    Next g
    noDisco(n).quantos = quantos
    noDisco(n).fecham = fecham
    noDisco(n).falhou = falhou
    noDisco(n).pior = pior
    noDisco(n).rigidez = rigidez
End Sub

Function MaiorDe(ByVal a As Double, ByVal b As Double) As Double
    MaiorDe = a
    If b > a Then MaiorDe = b
End Function

Sub SomarConferidos(ByVal n As Long, caso As String, fecham As Long, quantos As Long, quais As String)
    Dim g As Long
    If Not noDisco(n).temDeformacao Then Exit Sub
    For g = 0 To noDisco(n).vigas - 1
        fecham = fecham + noDisco(n).fecham(g)
        quantos = quantos + noDisco(n).quantos(g)
        If noDisco(n).falhou(g) > 0 And Len(quais) < 200 Then
            quais = quais & IIf(quais = "", "", ", ") & caso & " elemento " & noDisco(n).falhou(g)
        End If
    Next g
End Sub

Function RelatoDaDeformacao(ByVal n As Long) As String
    Dim g As Long, fecham As Long, quantos As Long, quais As String, maior As Double
    If Not noDisco(n).temDeformacao Then
        RelatoDaDeformacao = "sem os deslocamentos no resultado: conferido so com as reacoes"
        Exit Function
    End If
    For g = 0 To noDisco(n).vigas - 1
        fecham = fecham + noDisco(n).fecham(g)
        quantos = quantos + noDisco(n).quantos(g)
        maior = MaiorDe(maior, noDisco(n).pior(g))
        If noDisco(n).falhou(g) > 0 Then quais = quais & "; " & RotuloDaViga(n, g) & ": " & noDisco(n).fecham(g) & _
            " de " & noDisco(n).quantos(g) & ", o primeiro que nao fecha e o " & noDisco(n).falhou(g)
    Next g
    RelatoDaDeformacao = fecham & " de " & quantos & " elementos fecham, maior diferenca " & NumLivre(100 * maior) & " %" & quais
End Function

' ------------------------------------------------------------------ a pasta para conferir

Sub PrepararPastaParaConferir(caminho As String)
    ' So arquivos desta macro moram nela: os "caso-..." de outra rodada saem.
    Dim nome As String, velhos As String, v As Variant
    If totalDePastas = 0 Then Exit Sub
    On Error GoTo Falhou
    If Dir(caminho, vbDirectory) = "" Then MkDir caminho
    nome = Dir(caminho & "\caso-*.*")
    Do While nome <> ""
        velhos = velhos & "|" & nome
        nome = Dir()
    Loop
    For Each v In Split(Mid(velhos, 2), "|")
        Kill caminho & "\" & CStr(v)
    Next v
    pastaParaConferir = caminho & "\"
    Exit Sub
Falhou:
    falhaDaCopia = "erro " & Err.Number & " (" & Err.Description & ")"
End Sub

Sub CopiarResultados()
    ' Uma copia do resultado de cada caso (o original fica como esta). Um arquivo preso no comeco tem outra
    ' chance no fim da macro.
    Dim n As Long, onde As String, nome As String, extensao As Variant
    If pastaParaConferir = "" Then Exit Sub
    For n = 1 To totalDePastas
        If noDisco(n).achada And Not noDisco(n).copiada Then
            onde = pastaDoGerenciador & "Primary Load Case " & n & "\"
            nome = Dir(onde & "*.CWR")
            If nome <> "" Then noDisco(n).copiada = Copiar(onde & nome, "caso-" & n & ".CWR")
            If Not noDisco(n).copiada Then
                nome = Dir(onde & "*.STE")
                If nome <> "" Then
                    noDisco(n).copiada = True
                    For Each extensao In Array("STE", "GEN", "OUT", "LCD")
                        If Not Copiar(onde & Left(nome, Len(nome) - 3) & extensao, "caso-" & n & "." & extensao) Then
                            noDisco(n).copiada = False
                        End If
                    Next extensao
                End If
            End If
        End If
    Next n
End Sub

Function Copiar(origem As String, nome As String) As Boolean
    Dim f As Integer, g As Integer, bloco() As Byte, falta As Long, tamanho As Long
    On Error GoTo Falhou
    Copiar = False
    If Dir(origem) = "" Then Exit Function
    If NaNuvem(origem) Then Exit Function
    f = FreeFile
    Open origem For Binary Access Read Shared As #f
    falta = LOF(f)
    If falta < 1 Or bytesCopiados + falta > LIMITE_DA_COPIA Then
        Close #f
        If falta > 0 Then falhaDaCopia = "limite de " & Format(LIMITE_DA_COPIA / 1000000, "0") & " MB: nem tudo entrou"
        Exit Function
    End If
    If Dir(pastaParaConferir & nome) <> "" Then Kill pastaParaConferir & nome
    g = FreeFile
    Open pastaParaConferir & nome For Binary Access Write As #g
    bytesCopiados = bytesCopiados + falta
    Do While falta > 0
        tamanho = IIf(falta > 4000000, 4000000, falta)
        ReDim bloco(tamanho - 1)
        Get #f, , bloco
        Put #g, , bloco
        falta = falta - tamanho
    Loop
    Close #g
    Close #f
    Copiar = True
    Exit Function
Falhou:
    falhaDaCopia = nome & ": erro " & Err.Number & " (" & Err.Description & ")"
    On Error Resume Next
    If g > 0 Then Close #g
    If f > 0 Then Close #f
End Function

Sub CopiarCsv(casos As Variant, pasta As String, nomeDoEstudo As String)
    ' O que esta rodada gravou, com o numero do caso no nome.
    Dim i As Long, fim As Variant, origem As String
    If pastaParaConferir = "" Then Exit Sub
    For i = LBound(casos) To UBound(casos)
        For Each fim In Array("forcas", "reacoes", "apoios")
            origem = pasta & NomeDeArquivo(nomeDoEstudo & "-" & CStr(casos(i))) & "-" & fim & ".csv"
            If Dir(origem) <> "" Then
                If Not Copiar(origem, "caso-" & (i - LBound(casos) + 1) & "-" & fim & ".csv") And falhaDaCopia = "" Then
                    falhaDaCopia = "faltou um -" & fim
                End If
            End If
        Next fim
    Next i
End Sub

Function RelatoDaCopia() As String
    Dim n As Long, copiadas As Long, faltam As String
    If pastaParaConferir = "" Then
        RelatoDaCopia = "nao montada (" & IIf(falhaDaCopia = "", "sem as pastas dos casos", falhaDaCopia) & ")"
        Exit Function
    End If
    For n = 1 To totalDePastas
        If noDisco(n).copiada Then
            copiadas = copiadas + 1
        Else
            faltam = faltam & " " & n
        End If
    Next n
    RelatoDaCopia = copiadas & " de " & totalDePastas & " resultado(s), " & Format(bytesCopiados / 1000000, "0") & " MB" & _
        IIf(faltam = "", "", "; sem copia:" & faltam & IIf(falhaDaCopia = "", "", " (" & falhaDaCopia & ")"))
End Function

Sub GravarConferencia(casos As Variant, pastaDoCaso() As Long, nomeDoEstudo As String, quando As String)
    ' Para olhar no SOLIDWORKS, o elemento de maior axial de cada caso; e a conta de cada viga.
    Dim i As Long, n As Long, g As Long, e As Long, k As Long, maior As Double, qual As Long, linha As String
    Dim lado As Long, ordem As Variant
    If pastaParaConferir = "" Then Exit Sub
    On Error GoTo Falhou
    ordem = Array(0, 1, 2, 4, 5, 3)  ' N, V1, V2, M1, M2, T
    AbrirParaGravar pastaParaConferir & "conferencia.csv"
    Escrever "sep=;"
    Escrever quando
    Escrever "Nome do estudo:" & nomeDoEstudo
    Escrever "Macro: Mecanica Toolkit - exportar_casos_de_carga " & VERSAO_DA_MACRO
    Escrever ""
    Escrever "1. Compare com o SOLIDWORKS: Vista de resultados - clique no caso - Resultados - Listar forcas da viga"
    Escrever "Caso;Viga;Elemento;Fim;Axial (N);Cisalhamento1 (N);Cisalhamento2 (N);Momento 1 (N.m);Momento 2 (N.m);Torque (N.m)"
    For i = LBound(casos) To UBound(casos)
        n = pastaDoCaso(i - LBound(casos) + 1)
        If n = 0 Then
            Escrever CStr(casos(i)) & ";sem as forcas pelos arquivos"
        Else
            maior = -1
            For e = 1 To noDisco(n).elementos
                If noDisco(n).vigaDe(e) >= 0 Then
                    If Abs(noDisco(n).valor(12 * e)) > maior Then
                        maior = Abs(noDisco(n).valor(12 * e))
                        qual = e
                    End If
                End If
            Next e
            For lado = 0 To 1
                linha = CStr(casos(i)) & ";" & RotuloDaViga(n, noDisco(n).vigaDe(qual)) & ";" & qual & ";" & (lado + 1)
                For k = 0 To 5
                    linha = linha & ";" & NumLivre(noDisco(n).valor(12 * qual + 6 * lado + ordem(k)))
                Next k
                Escrever linha
            Next lado
        End If
    Next i
    Escrever ""
    Escrever "2. Cada elemento contra a deformacao calculada. EA (kN) dividido por 20000 da a area em cm2 se E = 200 GPa"
    Escrever "Caso;Viga;Elementos;Fecham;Primeiro que nao fecha;Maior diferenca (%);EA (kN);EI 1 (kN.m2);EI 2 (kN.m2);GJ (kN.m2)"
    For i = LBound(casos) To UBound(casos)
        n = pastaDoCaso(i - LBound(casos) + 1)
        If n > 0 Then
            If Not noDisco(n).temDeformacao Then
                Escrever CStr(casos(i)) & ";sem os deslocamentos no resultado"
            Else
                For g = 0 To noDisco(n).vigas - 1
                    linha = CStr(casos(i)) & ";" & RotuloDaViga(n, g) & ";" & noDisco(n).quantos(g) & ";" & noDisco(n).fecham(g) & _
                        ";" & IIf(noDisco(n).falhou(g) > 0, noDisco(n).falhou(g), "") & ";" & NumLivre(100 * noDisco(n).pior(g))
                    For k = 0 To 3
                        linha = linha & ";" & NumLivre(noDisco(n).rigidez(4 * g + k) / 1000)
                    Next k
                    Escrever linha
                Next g
            End If
        End If
    Next i
    FecharGravado "conferencia.csv"
    Exit Sub
Falhou:
    falhaDaCopia = "conferencia.csv: erro " & Err.Number & " (" & Err.Description & ")"
    If arquivo > 0 Then Close #arquivo
    arquivo = 0
End Sub

' ------------------------------------------------------------------ o formato que nao foi reconhecido

Function RelatoDoFormato() As String
    ' O primeiro resultado que a macro nao entendeu, para ajustar a leitura a outra versao do SOLIDWORKS.
    Dim n As Long
    RelatoDoFormato = ""
    For n = 1 To totalDePastas
        If Not noDisco(n).lida And noDisco(n).formato <> "" Then
            RelatoDoFormato = "Formato da pasta " & n & ": " & noDisco(n).formato & vbCrLf
            Exit Function
        End If
    Next n
End Function

Function FluxosDoPacote() As String
    Dim q As Long, texto As String
    On Error Resume Next
    For q = 0 To UBound(indiceDoPacote) - 31 Step 32
        If ((indiceDoPacote(q + 16) \ 65536) And 255) = 2 Then
            texto = texto & " " & TextoDe(indiceDoPacote, q, 16) & "=" & indiceDoPacote(q + 30)
        End If
    Next q
    FluxosDoPacote = Left(Trim(texto), 400)
End Function

Function AlgumasPalavras(dados() As Long, ByVal inicio As Long, ByVal quantas As Long) As String
    Dim k As Long, texto As String
    On Error Resume Next
    texto = (UBound(dados) + 1) & " palavras; de " & inicio & ":"
    For k = inicio To inicio + quantas - 1
        If k <= UBound(dados) Then texto = texto & " " & dados(k)
    Next k
    AlgumasPalavras = texto
End Function

Function ApoiosQueFecham(ByVal n As Long, nos As Variant, maior As Double, escala As Double, pior As Long) As Long
    ' Em cada no com reacao onde so chegam vigas, a soma das forcas das pontas (nos eixos do modelo)
    ' menos a reacao da API. Devolve quantos nos serviram e a maior diferenca, em N. Onde chega uma
    ' viga so, confere tambem o momento normal a ela (o torque fica de fora: nos perfis U ele e em
    ' relacao ao centro de cisalhamento, e a reacao e no no).
    Dim marca() As Long, soma() As Double, pontas() As Long, ultima() As Long, eixos(8) As Double
    Dim b As Long, k As Long, m As Long, no As Long, quantos As Long, e As Long, lado As Long, c As Long, v As Long
    Dim forca As Double, dif As Double, aoLongo As Double
    ApoiosQueFecham = 0
    maior = 0
    escala = 0
    pior = 0
    If Not TemItens(nos) Then Exit Function
    b = LBound(nos)
    quantos = (UBound(nos) - b + 1) \ 9
    If quantos < 1 Then Exit Function
    ReDim marca(noDisco(n).nos)
    ReDim soma(6 * quantos + 5)
    ReDim pontas(quantos)
    ReDim ultima(quantos)
    For k = 0 To quantos - 1
        If Abs(CDbl(nos(b + 9 * k + 4))) > 0.000001 Then
            no = CLng(nos(b + 9 * k))
            If no >= 1 And no <= noDisco(n).nos Then
                If noDisco(n).soDeViga(no) Then marca(no) = k + 1
            End If
        End If
    Next k
    For e = 1 To noDisco(n).elementos
        If noDisco(n).vigaDe(e) >= 0 Then
            For lado = 0 To 1
                m = marca(noDisco(n).ponta(3 * e + lado))
                If m > 0 Then
                    EixosDoElemento n, e, eixos
                    v = 12 * e + 6 * lado
                    For c = 0 To 2
                        soma(6 * m + c) = soma(6 * m + c) + noDisco(n).valor(v) * eixos(c) + _
                            noDisco(n).valor(v + 1) * eixos(3 + c) + noDisco(n).valor(v + 2) * eixos(6 + c)
                        soma(6 * m + 3 + c) = soma(6 * m + 3 + c) + noDisco(n).valor(v + 4) * eixos(3 + c) + _
                            noDisco(n).valor(v + 5) * eixos(6 + c)
                    Next c
                    pontas(m) = pontas(m) + 1
                    ultima(m) = e
                End If
            Next lado
        End If
    Next e
    For m = 1 To quantos
        If pontas(m) > 0 Then
            ApoiosQueFecham = ApoiosQueFecham + 1
            k = b + 9 * (m - 1)
            For c = 0 To 2
                forca = CDbl(nos(k + 1 + c))
                If Abs(forca) > escala Then escala = Abs(forca)
                dif = Abs(soma(6 * m + c) - forca)
                If dif > maior Then pior = CLng(nos(k))
                If dif > maior Then maior = dif
            Next c
            If pontas(m) = 1 Then
                EixosDoElemento n, ultima(m), eixos
                aoLongo = CDbl(nos(k + 5)) * eixos(0) + CDbl(nos(k + 6)) * eixos(1) + CDbl(nos(k + 7)) * eixos(2)
                For c = 0 To 2
                    dif = Abs(soma(6 * m + 3 + c) - (CDbl(nos(k + 5 + c)) - aoLongo * eixos(c)))
                    If dif > maior Then pior = CLng(nos(k))
                    If dif > maior Then maior = dif
                Next c
            End If
        End If
    Next m
End Function

Sub EixosDoElemento(ByVal n As Long, ByVal e As Long, eixos() As Double)
    ' 0 a 2 o eixo (fim 1 -> fim 2); 3 a 5 a direcao 1 (para o no de orientacao, normal ao eixo); 6 a 8
    ' a direcao 2 (eixo x direcao 1).
    Dim a As Long, b As Long, o As Long, c As Long, tamanho As Double, projecao As Double
    a = 3 * noDisco(n).ponta(3 * e)
    b = 3 * noDisco(n).ponta(3 * e + 1)
    o = 3 * noDisco(n).ponta(3 * e + 2)
    For c = 0 To 2
        eixos(c) = CDbl(noDisco(n).posicao(b + c)) - noDisco(n).posicao(a + c)
        eixos(3 + c) = CDbl(noDisco(n).posicao(o + c)) - noDisco(n).posicao(a + c)
    Next c
    tamanho = Sqr(eixos(0) * eixos(0) + eixos(1) * eixos(1) + eixos(2) * eixos(2))
    If tamanho = 0 Then tamanho = 1
    For c = 0 To 2
        eixos(c) = eixos(c) / tamanho
    Next c
    projecao = eixos(0) * eixos(3) + eixos(1) * eixos(4) + eixos(2) * eixos(5)
    For c = 0 To 2
        eixos(3 + c) = eixos(3 + c) - projecao * eixos(c)
    Next c
    tamanho = Sqr(eixos(3) * eixos(3) + eixos(4) * eixos(4) + eixos(5) * eixos(5))
    If tamanho = 0 Then tamanho = 1
    For c = 3 To 5
        eixos(c) = eixos(c) / tamanho
    Next c
    eixos(6) = eixos(1) * eixos(5) - eixos(2) * eixos(4)
    eixos(7) = eixos(2) * eixos(3) - eixos(0) * eixos(5)
    eixos(8) = eixos(0) * eixos(4) - eixos(1) * eixos(3)
End Sub

Function GravarForcasDoDisco(ByVal n As Long, caminho As String, nomeDoEstudo As String, caso As String, _
    quando As String) As Long
    ' Todas as vigas do resultado, na ordem dos elementos (a ordem do Listar forcas da viga).
    Dim g As Long, e As Long, k As Long, linha1 As String, linha2 As String, ordem As Variant
    ordem = Array(0, 1, 2, 4, 5, 3)  ' N, V1, V2, M1, M2, T
    AbrirParaGravar caminho
    CabecalhoDoCaso nomeDoEstudo, caso, quando
    TituloDasForcas
    For g = 0 To noDisco(n).vigas - 1
        Escrever RotuloDaViga(n, g) & ";;;;;;;;"
        For e = noDisco(n).primeiro(g) To noDisco(n).ultimo(g)
            If noDisco(n).vigaDe(e) = g Then
                linha1 = ";" & e & ";1"
                linha2 = ";;2"
                For k = 0 To 5
                    linha1 = linha1 & ";" & NumLivre(noDisco(n).valor(12 * e + ordem(k)))
                    linha2 = linha2 & ";" & NumLivre(noDisco(n).valor(12 * e + 6 + ordem(k)))
                Next k
                Escrever linha1
                Escrever linha2
            End If
        Next e
    Next g
    GravarForcasDoDisco = noDisco(n).vigas
    FecharGravado caso & "-forcas.csv"
End Function

Function RotuloDaViga(ByVal n As Long, ByVal g As Long) As String
    ' "Viga-n(corpo)", como no Listar forcas da viga: o nome da lista do estudo que tem esse corpo ou,
    ' se nenhum tiver, o numero na ordem dos elementos (a mesma da lista).
    Dim j As Long, nome As String
    nome = noDisco(n).nome(g)
    If nome = "" Then nome = "corpo " & noDisco(n).corpo(g)
    For j = 0 To totalDoEstudo - 1
        If TemOCorpo(nomesDoEstudo(j), nome) Then
            RotuloDaViga = NomeNoArquivo(nomesDoEstudo(j), g)
            Exit Function
        End If
    Next j
    RotuloDaViga = NomeNoArquivo("Viga-" & (g + 1) & "(" & nome & ")", g)
End Function

Sub AvisarVigasForaDoDisco(ByVal n As Long)
    ' As vigas da lista do estudo que o resultado nao tem (excluidas do calculo, trelica...).
    Dim j As Long, g As Long, faltam As Long, nomes As String
    If totalDoEstudo <= noDisco(n).vigas Then Exit Sub
    For j = 0 To totalDoEstudo - 1
        For g = 0 To noDisco(n).vigas - 1
            If TemOCorpo(nomesDoEstudo(j), noDisco(n).nome(g)) Then Exit For
        Next g
        If g = noDisco(n).vigas Then
            faltam = faltam + 1
            If faltam <= 5 Then nomes = nomes & IIf(nomes = "", "", ", ") & nomesDoEstudo(j)
        End If
    Next j
    If faltam > 0 Then Problema faltam & " viga(s) do estudo sem elementos de viga no resultado (" & nomes & ")"
End Sub

Function TemOCorpo(nomeDaViga As String, corpo As String) As Boolean
    TemOCorpo = False
    If corpo <> "" Then TemOCorpo = (nomeDaViga = corpo Or InStr(1, nomeDaViga, "(" & corpo & ")", vbBinaryCompare) > 0)
End Function

Function Conteudo(comeco As String) As String
    ' Os nomes que comecam assim (os da peca, na pasta de resultados), para saber onde esta versao grava.
    Dim nome As String, texto As String, quantos As Long
    On Error Resume Next
    nome = Dir(comeco & "*", vbDirectory)
    Do While nome <> "" And quantos < 30
        If Left(nome, 1) <> "." Then
            quantos = quantos + 1
            texto = texto & IIf(texto = "", "", " | ") & nome
        End If
        nome = Dir()
    Loop
    Conteudo = IIf(texto = "", "nada", texto)
End Function

Function RelatoDasPastas() As String
    Dim n As Long, texto As String
    If totalDePastas = 0 Then texto = "  nenhuma pasta Primary Load Case. Achei: " & _
        Conteudo(IIf(pastaDoGerenciador = "", ondeProcurei, pastaDoGerenciador)) & vbCrLf
    For n = 1 To totalDePastas
        texto = texto & "  Primary Load Case " & n & ": "
        If noDisco(n).lida Then
            texto = texto & noDisco(n).vigas & " viga(s), " & noDisco(n).elementos & " elementos, " & _
                IIf(noDisco(n).porSoltos, "arquivos soltos", ".CWR") & " de " & noDisco(n).dataDoArquivo & vbCrLf
        Else
            texto = texto & "nao lida (" & noDisco(n).motivo & ")" & vbCrLf
        End If
    Next n
    RelatoDasPastas = texto
End Function

' ------------------------------------------------------------------ o pacote .CWR (documento composto)

Sub AbrirPacote(caminho As String)
    ' O .CWR e um documento composto do Windows (como um .doc antigo): setores encadeados por uma
    ' tabela, e um indice com o nome, o comeco e o tamanho de cada fluxo. So leitura.
    Dim cabecalho(127) As Long, bloco() As Long, setores() As Long
    Dim i As Long, k As Long, n As Long, s As Long, porSetor As Long, total As Long
    pacote = FreeFile
    Open caminho For Binary Access Read Shared As #pacote
    If LOF(pacote) < 1536 Then Err.Raise 1001, , "arquivo vazio, incompleto ou maior que 2 GB"
    Get #pacote, 1, cabecalho
    If cabecalho(0) <> &HE011CFD0 Or cabecalho(1) <> &HE11AB1A1 Then Err.Raise 1002, , "nao e um pacote de resultados"
    bytesPorSetor = 2 ^ ((cabecalho(7) \ 65536) And 31)
    If bytesPorSetor <> 512 And bytesPorSetor <> 4096 Then Err.Raise 1002, , "setor de " & bytesPorSetor & " bytes"
    porSetor = bytesPorSetor \ 4
    corteDoPacote = cabecalho(14)
    ' Os setores da tabela: 109 no cabecalho e o resto numa cadeia propria.
    total = cabecalho(11)
    ReDim setores(total)
    n = 0
    For i = 19 To 127
        If n < total And cabecalho(i) >= 0 Then
            setores(n) = cabecalho(i)
            n = n + 1
        End If
    Next i
    s = cabecalho(17)
    Do While s >= 0 And n < total
        LerSetor s, bloco
        For i = 0 To porSetor - 2
            If n < total And bloco(i) >= 0 Then
                setores(n) = bloco(i)
                n = n + 1
            End If
        Next i
        s = bloco(porSetor - 1)
    Loop
    If n < 1 Then Err.Raise 1002, , "pacote sem tabela de setores"
    ReDim cadeias(n * porSetor - 1)
    For k = 0 To n - 1
        LerSetor setores(k), bloco
        For i = 0 To porSetor - 1
            cadeias(k * porSetor + i) = bloco(i)
        Next i
    Next k
    LerCadeia cabecalho(12), indiceDoPacote
    ' Os fluxos pequenos moram juntos no fluxo da raiz, em pedacos de 64 bytes.
    ReDim cadeiasPequenas(0)
    ReDim dadosPequenos(0)
    If cabecalho(16) > 0 Then
        LerCadeia cabecalho(15), cadeiasPequenas
        LerCadeia indiceDoPacote(29), dadosPequenos
    End If
End Sub

Sub FecharPacote()
    On Error Resume Next
    If pacote > 0 Then Close #pacote
    pacote = 0
End Sub

Sub LerSetor(ByVal numero As Long, bloco() As Long)
    If (CDbl(numero) + 1) * bytesPorSetor >= CDbl(LOF(pacote)) Then Err.Raise 1003, , "pacote cortado"
    ReDim bloco(bytesPorSetor \ 4 - 1)
    Get #pacote, (numero + 1) * bytesPorSetor + 1, bloco
End Sub

Sub LerCadeia(ByVal comeco As Long, dados() As Long)
    ' Os setores de um fluxo, na ordem da cadeia.
    Dim bloco() As Long, s As Long, n As Long, i As Long, k As Long, porSetor As Long
    porSetor = bytesPorSetor \ 4
    s = comeco
    n = 0
    Do While s >= 0
        If s > UBound(cadeias) Or n > UBound(cadeias) Then Err.Raise 1004, , "cadeia de setores quebrada"
        n = n + 1
        s = cadeias(s)
    Loop
    If n = 0 Then Err.Raise 1004, , "fluxo vazio"
    ReDim dados(n * porSetor - 1)
    s = comeco
    For k = 0 To n - 1
        LerSetor s, bloco
        For i = 0 To porSetor - 1
            dados(k * porSetor + i) = bloco(i)
        Next i
        s = cadeias(s)
    Next k
End Sub

Function LerFluxo(nome As String, dados() As Long) As Boolean
    ' Um fluxo do pacote (STE, GEN, OUT), em palavras de 4 bytes. Falso se nao houver.
    Dim r As Long, q As Long, tamanho As Long, palavras As Long, s As Long, k As Long, i As Long
    LerFluxo = False
    For r = 0 To (UBound(indiceDoPacote) + 1) \ 32 - 1
        q = 32 * r
        If ((indiceDoPacote(q + 16) \ 65536) And 255) = 2 Then
            If TextoDe(indiceDoPacote, q, 16) = nome Then
                tamanho = indiceDoPacote(q + 30)
                palavras = tamanho \ 4
                If palavras < 1 Then Exit Function
                s = indiceDoPacote(q + 29)
                If tamanho >= corteDoPacote Then
                    LerCadeia s, dados
                    If palavras > UBound(dados) + 1 Then Err.Raise 1003, , "fluxo " & nome & " cortado"
                    ReDim Preserve dados(palavras - 1)
                Else
                    ReDim dados(palavras - 1)
                    k = 0
                    Do While s >= 0 And k < palavras
                        For i = 0 To 15
                            If k < palavras Then dados(k) = dadosPequenos(16 * s + i)
                            k = k + 1
                        Next i
                        s = cadeiasPequenas(s)
                    Loop
                    If k < palavras Then Err.Raise 1003, , "fluxo " & nome & " cortado"
                End If
                LerFluxo = True
                Exit Function
            End If
        End If
    Next r
End Function

Sub LerSolto(caminho As String, dados() As Long)
    ' Confere antes: o Open de um arquivo que nao existe criaria um vazio na pasta de resultados.
    If Dir(caminho) = "" Then Err.Raise 1001, , "falta o " & Right(caminho, 4)
    If NaNuvem(caminho) Then Err.Raise 1001, , "o " & Right(caminho, 4) & " esta so na nuvem"
    pacote = FreeFile
    Open caminho For Binary Access Read Shared As #pacote
    If LOF(pacote) < 8 Then Err.Raise 1001, , "arquivo vazio ou maior que 2 GB"
    ReDim dados(LOF(pacote) \ 4 - 1)
    Get #pacote, 1, dados
    FecharPacote
End Sub

Function TextoDe(dados() As Long, ByVal inicio As Long, ByVal palavras As Long) As String
    ' Texto do Windows (2 bytes por letra) ate o primeiro zero.
    Dim k As Long, letra As Long, texto As String
    texto = ""
    For k = inicio To inicio + palavras - 1
        If k > UBound(dados) Then Exit For
        letra = dados(k) And 65535
        If letra = 0 Then Exit For
        texto = texto & ChrW(letra)
        letra = ((dados(k) And &HFFFF0000) \ 65536) And 65535
        If letra = 0 Then Exit For
        texto = texto & ChrW(letra)
    Next k
    TextoDe = texto
End Function

Function RealDe(ByVal palavra As Long) As Single
    ' Os mesmos 4 bytes, lidos como numero real.
    Dim a As UmInteiro, b As UmReal
    a.v = palavra
    LSet b = a
    RealDe = b.v
End Function

Function NaNuvem(caminho As String) As Boolean
    ' Abrir um arquivo que o OneDrive ainda nao baixou para o SOLIDWORKS ate ele chegar.
    On Error Resume Next
    NaNuvem = False
    NaNuvem = ((GetAttr(caminho) And SO_NA_NUVEM) <> 0)
    Err.Clear
End Function

' ------------------------------------------------------------------ a API do Simulation

Function Suplemento(swApp As SldWorks.SldWorks) As CosmosWorksLib.CwAddincallback
    ' O objeto do Simulation: o nome mudou entre as versoes do SOLIDWORKS.
    On Error Resume Next
    Set Suplemento = Nothing
    Set Suplemento = swApp.GetAddInObject("SldWorks.Simulation")
    If Suplemento Is Nothing Then Set Suplemento = swApp.GetAddInObject("CosmosWorks.CosmosWorks")
End Function

Sub Tentar(gerenciador As CosmosWorksLib.CWLoadCaseManager, acao As String)
    ' Abre o gerenciador e a Vista de resultados como o exemplo da API; se falhar, anota e segue.
    Dim ok As Boolean
    On Error Resume Next
    ok = True
    If acao = "abrir" Then
        ok = gerenciador.OpenLoadCaseManager()
    Else
        ok = gerenciador.ShowResultsViewTab()
    End If
    If Err.Number <> 0 Then
        falhasDoGerenciador = falhasDoGerenciador & IIf(acao = "abrir", "OpenLoadCaseManager", _
            "ShowResultsViewTab") & ": erro " & Err.Number & " (" & Err.Description & "); "
    ElseIf Not ok Then
        falhasDoGerenciador = falhasDoGerenciador & IIf(acao = "abrir", "OpenLoadCaseManager", _
            "ShowResultsViewTab") & " devolveu Falso; "
    End If
    Err.Clear
End Sub

Function SelecaoInicial(m As SldWorks.ModelDoc2, lista() As Object, tipo As String) As Long
    ' O que estava selecionado quando a macro comecou (as vigas na arvore do Simulation).
    Dim gerente As Object, n As Long, k As Long
    On Error Resume Next
    SelecaoInicial = 0
    tipo = ""
    Set gerente = m.SelectionManager
    If gerente Is Nothing Then Exit Function
    n = gerente.GetSelectedObjectCount2(-1)
    If n < 1 Then Exit Function
    ReDim lista(n - 1)
    For k = 1 To n
        Set lista(k - 1) = gerente.GetSelectedObject6(k, -1)
    Next k
    If Not lista(0) Is Nothing Then tipo = TypeName(lista(0))
    SelecaoInicial = n
    Err.Clear
End Function

Sub PrepararVigas(estudo As CosmosWorksLib.CWStudy, swPeca As SldWorks.PartDoc, selecionadas() As Object, _
    ByVal totalSelecionadas As Long, motivo As String)
    ' A lista de vigas do estudo (os nomes "Viga-n(...)" do Simulation), que da nome as vigas lidas dos
    ' arquivos. Para a API: a selecao de quem rodou a macro ou, sem ela, a lista do estudo ou os corpos.
    Dim corpos As Object, listaDeCorpos As Variant, corpo As Variant, j As Long
    Set corpos = CreateObject("Scripting.Dictionary")
    listaDeCorpos = swPeca.GetBodies2(CORPO_SOLIDO, False)
    If TemItens(listaDeCorpos) Then
        For Each corpo In listaDeCorpos
            If Not corpos.Exists(corpo.Name) Then corpos.Add corpo.Name, corpo
        Next corpo
    End If
    totalDeVigas = LerVigasDoEstudo(estudo, corpos, motivo)
    totalDoEstudo = totalDeVigas
    If totalDeVigas > 0 Then nomesDoEstudo = nomesDasVigas
    pelosCorpos = (totalDeVigas < 1)
    If pelosCorpos And corpos.Count > 0 Then
        totalDeVigas = corpos.Count
        ReDim nomesDasVigas(totalDeVigas - 1)
        ReDim corposDasVigas(totalDeVigas - 1)
        ReDim vigasDoEstudo(totalDeVigas - 1)
        j = 0
        For Each corpo In corpos.Keys
            nomesDasVigas(j) = "Viga-" & (j + 1) & "(" & CStr(corpo) & ")"
            Set corposDasVigas(j) = corpos(corpo)
            j = j + 1
        Next corpo
    End If
    If totalSelecionadas > 1 Then
        ReDim nomesDasVigas(totalSelecionadas - 1)
        ReDim corposDasVigas(totalSelecionadas - 1)
        ReDim vigasDoEstudo(totalSelecionadas - 1)
        For j = 0 To totalSelecionadas - 1
            Set corposDasVigas(j) = selecionadas(j)
            nomesDasVigas(j) = NomeDaSelecionada(selecionadas(j), j)
        Next j
        totalDeVigas = totalSelecionadas
        pelosCorpos = False
    End If
    If totalDeVigas < 1 Then Exit Sub
    ReDim ehViga(totalDeVigas - 1)
    ReDim alvos(totalDeVigas - 1)
    For j = 0 To totalDeVigas - 1
        ehViga(j) = True
    Next j
End Sub

Function NomeDaSelecionada(objeto As Object, ByVal indice As Long) As String
    ' "Viga-n(corpo)" como no Listar forcas da viga: pelo nome do corpo, na lista do estudo.
    Dim nome As String, k As Long
    On Error Resume Next
    nome = ""
    nome = objeto.Name
    If nome = "" Then nome = objeto.BeamBodyName
    For k = 0 To totalDoEstudo - 1
        If TemOCorpo(nomesDoEstudo(k), nome) Then
            NomeDaSelecionada = nomesDoEstudo(k)
            Exit Function
        End If
    Next k
    If nome = "" Then nome = "selecao " & (indice + 1)
    NomeDaSelecionada = nome
    Err.Clear
End Function

Function ResultadosDoCaso(gerente As CosmosWorksLib.CWStudyManager, ByVal indice As Long, _
    estudo As CosmosWorksLib.CWStudy, gerenciador As CosmosWorksLib.CWLoadCaseManager, _
    caso As String) As CosmosWorksLib.CWResults
    ' Como no exemplo da API: o Study.Results logo depois do LoadResultsOfPrimaryLoadCase. Se vier
    ' vazio, o estudo pego de novo, o estudo ativado e, por ultimo, a Vista de resultados aberta
    ' de novo com o caso carregado outra vez. comoVieram diz qual deu (ou que nenhum deu).
    Dim r As CosmosWorksLib.CWResults, outro As CosmosWorksLib.CWStudy, ok As Boolean
    On Error Resume Next
    Set ResultadosDoCaso = Nothing
    Set r = Nothing
    Set r = estudo.Results
    If Not r Is Nothing Then
        comoVieram = "Study.Results"
        Set ResultadosDoCaso = r
        Exit Function
    End If
    Err.Clear
    Set outro = Nothing
    Set outro = gerente.GetStudy(indice)
    If Not outro Is Nothing Then Set r = outro.Results
    If Not r Is Nothing Then
        comoVieram = "o estudo pego de novo"
        Set ResultadosDoCaso = r
        Exit Function
    End If
    Err.Clear
    gerente.ActiveStudy = indice
    Err.Clear
    Set outro = Nothing
    Set outro = gerente.GetStudy(indice)
    If Not outro Is Nothing Then Set r = outro.Results
    If Not r Is Nothing Then
        comoVieram = "o estudo ativado"
        Set ResultadosDoCaso = r
        Exit Function
    End If
    Err.Clear
    ok = gerenciador.ShowResultsViewTab()
    DoEvents
    ok = False
    ok = gerenciador.LoadResultsOfPrimaryLoadCase(caso)
    DoEvents
    Set outro = Nothing
    Set outro = gerente.GetStudy(indice)
    If Not outro Is Nothing Then Set r = outro.Results
    If r Is Nothing Then Set r = estudo.Results
    If Not r Is Nothing Then
        comoVieram = "a Vista de resultados aberta de novo"
        Set ResultadosDoCaso = r
        Err.Clear
        Exit Function
    End If
    comoVieram = "nenhum: Study.Results, o estudo pego de novo, o estudo ativado e a Vista de " & _
        "resultados aberta de novo vieram vazios" & _
        IIf(ok, "", " (o segundo LoadResultsOfPrimaryLoadCase devolveu Falso)")
    Err.Clear
End Function

Function PastaDoEstudo(estudo As CosmosWorksLib.CWStudy) As String
    ' So leitura: trocar esta pasta fechou o SOLIDWORKS (v14).
    On Error Resume Next
    PastaDoEstudo = ""
    PastaDoEstudo = estudo.StaticStudyOptions.ResultFolder
    Err.Clear
End Function

Function TemResultados(estudo As CosmosWorksLib.CWStudy) As Boolean
    On Error Resume Next
    TemResultados = False
    TemResultados = Not (estudo.Results Is Nothing)
    Err.Clear
End Function

Function Revisao(swApp As SldWorks.SldWorks) As String
    On Error Resume Next
    Revisao = "?"
    Revisao = swApp.RevisionNumber()
End Function

Function NomesDoGerenciador(gerenciador As CosmosWorksLib.CWLoadCaseManager, qual As String) As Variant
    On Error Resume Next
    NomesDoGerenciador = Empty
    If qual = "combinacoes" Then
        NomesDoGerenciador = gerenciador.GetAllLoadCaseCombinationNames()
    Else
        NomesDoGerenciador = gerenciador.GetAllTrackResultsSensorNames()
    End If
End Function

Function CarregarCaso(gerenciador As CosmosWorksLib.CWLoadCaseManager, caso As String) As Boolean
    On Error Resume Next
    CarregarCaso = False
    CarregarCaso = gerenciador.LoadResultsOfPrimaryLoadCase(caso)
    If Err.Number <> 0 Then
        ultimaFalha = "LoadResultsOfPrimaryLoadCase: erro " & Err.Number & " (" & Err.Description & ")"
        CarregarCaso = False
    ElseIf Not CarregarCaso Then
        ultimaFalha = "LoadResultsOfPrimaryLoadCase devolveu Falso: Executar no gerenciador antes"
    End If
End Function

Function LerVigasDoEstudo(estudo As CosmosWorksLib.CWStudy, corpos As Object, motivo As String) As Long
    ' A lista de vigas do Simulation; 0 (e o motivo) se alguma chamada nao responder.
    Dim gerente As CosmosWorksLib.CWBeamManager, viga As CosmosWorksLib.CWBeamBody
    Dim total As Long, i As Long, erro As Long, passo As String
    On Error GoTo Falhou
    LerVigasDoEstudo = 0
    passo = "BeamManager"
    Set gerente = estudo.BeamManager
    If gerente Is Nothing Then
        motivo = "BeamManager vazio"
        Exit Function
    End If
    passo = "BeamCount"
    total = gerente.BeamCount
    If total < 1 Then
        motivo = "BeamCount = 0"
        Exit Function
    End If
    ReDim nomesDasVigas(total - 1)
    ReDim corposDasVigas(total - 1)
    ReDim vigasDoEstudo(total - 1)
    For i = 0 To total - 1
        passo = "GetBeamBodyAt(" & i & ")"
        erro = 0
        Set viga = gerente.GetBeamBodyAt(i, erro)
        If viga Is Nothing Then
            motivo = passo & " vazio"
            Exit Function
        End If
        passo = "BeamBodyName"
        nomesDasVigas(i) = viga.BeamBodyName
        Set vigasDoEstudo(i) = viga
        Set corposDasVigas(i) = CorpoDaViga(nomesDasVigas(i), corpos)
    Next i
    LerVigasDoEstudo = total
    Exit Function
Falhou:
    motivo = passo & ": erro " & Err.Number & " (" & Err.Description & ")"
    LerVigasDoEstudo = 0
End Function

Function CorpoDaViga(nome As String, corpos As Object) As Object
    ' "Viga-1(U8""x17,1[5])" -> o corpo "U8""x17,1[5]" da peca; Nothing se nao achar.
    Dim dentro As String, abre As Long, fecha As Long
    Set CorpoDaViga = Nothing
    dentro = nome
    abre = InStr(nome, "(")
    fecha = InStrRev(nome, ")")
    If abre > 0 And fecha > abre Then dentro = Mid(nome, abre + 1, fecha - abre - 1)
    If corpos.Exists(dentro) Then
        Set CorpoDaViga = corpos(dentro)
    ElseIf corpos.Exists(nome) Then
        Set CorpoDaViga = corpos(nome)
    End If
End Function

Function ForcasPelaApi(resultados As CosmosWorksLib.CWResults, caminho As String, nomeDoEstudo As String, _
    caso As String, quando As String) As Long
    ' O caminho do exemplo oficial da API, viga a viga. So vale se cada viga trouxer elementos que
    ' nenhuma outra trouxe: ha versoes em que o Simulation repete uma viga so para todas.
    Dim vistos As Object, valores(5) As Variant, j As Long, gravadas As Long, chave As String, repetida As Boolean
    ForcasPelaApi = 0
    If totalDeVigas < 1 Then Exit Function
    If jeito = 0 Then
        etapa = "descobrir como o Simulation reconhece cada viga"
        jeito = DescobrirJeito(resultados)
        If jeito = 0 Then jeito = -1  ' a API nao separa as vigas
    End If
    If jeito < 0 Then Exit Function
    Set vistos = CreateObject("Scripting.Dictionary")
    gravadas = 0
    repetida = False
    ' Num .parcial ate o fim: se o Simulation cair no meio, nao fica um -forcas.csv pela metade.
    AbrirParaGravar caminho & ".parcial"
    CabecalhoDoCaso nomeDoEstudo, caso, quando
    TituloDasForcas
    For j = 0 To totalDeVigas - 1
        If ehViga(j) And Not repetida Then
            etapa = "ler os esforcos de " & nomesDasVigas(j) & " no caso " & caso
            If LerDaApi(resultados, j, valores) Then
                chave = Inteiro(valores(0)(LBound(valores(0))))
                If vistos.Exists(chave) Then
                    repetida = True
                    ultimaFalha = "a API repetiu em " & nomesDasVigas(j) & " os elementos de " & vistos(chave)
                Else
                    vistos.Add chave, nomesDasVigas(j)
                    GravarDaViga NomeNoArquivo(nomesDasVigas(j), j), valores
                    gravadas = gravadas + 1
                End If
            ElseIf jaClassificou Or Not pelosCorpos Then
                Problema nomesDasVigas(j) & " no caso " & caso & " (sem esforcos: " & ultimaFalha & ")"
            Else
                ehViga(j) = False  ' um corpo da peca que nao e viga no estudo (chapa)
            End If
        End If
    Next j
    FecharGravado caso & "-forcas.csv"
    jaClassificou = True
    If repetida Then jeito = -1
    If repetida Or gravadas = 0 Then
        Kill caminho & ".parcial"
        Exit Function
    End If
    If Dir(caminho) <> "" Then Kill caminho
    Name caminho & ".parcial" As caminho
    If totalDoEstudo > gravadas Then Problema caso & " (so " & gravadas & " de " & totalDoEstudo & " vigas pela API)"
    ForcasPelaApi = gravadas
End Function

Function LerDaApi(resultados As CosmosWorksLib.CWResults, ByVal j As Long, valores() As Variant) As Boolean
    ' Os seis esforcos da viga j. No primeiro caso guarda a entidade que respondeu, para os seguintes.
    If jaClassificou Then
        LerDaApi = SeisListas(resultados, alvos(j), valores)
    Else
        LerDaApi = AlvoDaViga(resultados, corposDasVigas(j), vigasDoEstudo(j), alvos(j), valores)
    End If
End Function

Function UmaLista(resultados As CosmosWorksLib.CWResults, alvo As Object, ByVal componente As Long, _
    lista As Variant) As Boolean
    ' Um esforco (0 axial, 1 e 2 cisalhamento, 3 e 4 momento, 5 torque) de uma viga:
    ' elemento, fim 1, fim 2, elemento, fim 1, fim 2...
    Dim selecao(0) As Object, entidades As Variant, erro As Long
    On Error GoTo Falhou
    UmaLista = False
    If jeito = 1 Then
        Set selecao(0) = Selecionada(alvo)
    Else
        Set selecao(0) = alvo
    End If
    entidades = selecao
    erro = 0
    lista = Empty
    lista = resultados.GetBeamForcesForEntities(componente, 1, (entidades), UNIDADES_SI, erro)
    If erro <> 0 Or Not TemItens(lista) Then
        ultimaFalha = "GetBeamForcesForEntities devolveu o codigo " & erro
        Exit Function
    End If
    UmaLista = ((UBound(lista) - LBound(lista) + 1) Mod 3 = 0)
    Exit Function
Falhou:
    ultimaFalha = "GetBeamForcesForEntities: erro " & Err.Number & " (" & Err.Description & ")"
    UmaLista = False
End Function

Function Selecionada(alvo As Object) As Object
    ' Seleciona o corpo no modelo e devolve o objeto que a selecao entrega - e esse que a API
    ' reconhece como a viga. Se nao der para selecionar, vai o proprio alvo.
    Dim corpo As SldWorks.Body2, objeto As Object
    On Error Resume Next
    Set Selecionada = alvo
    If modelo Is Nothing Or Not TypeOf alvo Is SldWorks.Body2 Then Exit Function
    Set corpo = alvo
    modelo.ClearSelection2 True
    If corpo.Select2(False, Nothing) Then
        Set objeto = modelo.SelectionManager.GetSelectedObject6(1, -1)
        If Not objeto Is Nothing Then Set Selecionada = objeto
    End If
    Err.Clear
End Function

Function AlvoDaViga(resultados As CosmosWorksLib.CWResults, corpo As Object, viga As Object, _
    alvo As Object, valores() As Variant) As Boolean
    ' Os seis esforcos da viga pelo corpo da peca (como no exemplo da API) ou, se nao der, pela
    ' viga do estudo; alvo fica com a entidade que respondeu, para os casos seguintes.
    Set alvo = Nothing
    If jeito = 3 Then
        If Not viga Is Nothing Then
            If SeisListas(resultados, viga, valores) Then Set alvo = viga
        End If
    ElseIf Not corpo Is Nothing Then
        If SeisListas(resultados, corpo, valores) Then Set alvo = corpo
    End If
    AlvoDaViga = Not alvo Is Nothing
End Function

Function DescobrirJeito(resultados As CosmosWorksLib.CWResults) As Long
    ' Com duas vigas diferentes, o primeiro jeito de indicar a viga que da esforcos diferentes.
    Dim a As Long, b As Long, j As Long, tentativa As Long
    Dim listaA As Variant, listaB As Variant, alvoA As Object, alvoB As Object
    DescobrirJeito = 0
    a = -1
    b = -1
    For j = 0 To totalDeVigas - 1
        If Not corposDasVigas(j) Is Nothing Or Not vigasDoEstudo(j) Is Nothing Then
            If a < 0 Then
                a = j
            ElseIf b < 0 Then
                b = j
            End If
        End If
    Next j
    If a < 0 Then
        ultimaFalha = "nenhuma viga achada na peca nem no estudo"
        Exit Function
    End If
    If b < 0 Then
        DescobrirJeito = 2  ' uma viga so: nao ha o que comparar
        Exit Function
    End If
    For tentativa = 1 To 3
        jeito = tentativa
        If tentativa = 3 Then
            Set alvoA = vigasDoEstudo(a)
            Set alvoB = vigasDoEstudo(b)
        Else
            Set alvoA = corposDasVigas(a)
            Set alvoB = corposDasVigas(b)
        End If
        If Not alvoA Is Nothing And Not alvoB Is Nothing Then
            If UmaLista(resultados, alvoA, 0, listaA) And UmaLista(resultados, alvoB, 0, listaB) Then
                If Diferentes(listaA, listaB) Then
                    DescobrirJeito = tentativa
                    Exit Function
                End If
                ultimaFalha = "jeito " & tentativa & ": as duas vigas deram os mesmos esforcos"
            End If
        End If
    Next tentativa
    jeito = 0
End Function

Function Diferentes(a As Variant, b As Variant) As Boolean
    Dim k As Long
    Diferentes = True
    If UBound(a) - LBound(a) <> UBound(b) - LBound(b) Then Exit Function
    For k = 0 To UBound(a) - LBound(a)
        If Abs(CDbl(a(LBound(a) + k)) - CDbl(b(LBound(b) + k))) > 0.000001 Then Exit Function
    Next k
    Diferentes = False
End Function

Function SeisListas(resultados As CosmosWorksLib.CWResults, alvo As Object, valores() As Variant) As Boolean
    ' Os seis esforcos de uma viga, um a um.
    Dim k As Long
    SeisListas = False
    If alvo Is Nothing Then Exit Function
    For k = 0 To 5
        If Not UmaLista(resultados, alvo, k, valores(k)) Then Exit Function
    Next k
    For k = 1 To 5
        If UBound(valores(k)) - LBound(valores(k)) <> UBound(valores(0)) - LBound(valores(0)) Then Exit Function
    Next k
    SeisListas = True
End Function

Function ReacoesDoModelo(resultados As CosmosWorksLib.CWResults, soma As Variant, nos As Variant) As Boolean
    ' A soma das reacoes do modelo inteiro (posicoes 8 a 15 do segundo retorno) e, no retorno, a
    ' reacao de cada no: no, Fx, Fy, Fz, F, Mx, My, Mz, M (9 por no).
    Dim cada As Variant, vazio As Variant, erro As Long
    On Error Resume Next
    ReacoesDoModelo = False
    soma = Empty
    erro = 0
    nos = resultados.GetReactionForcesAndMomentsWithSelections(1, Nothing, FORCA_EM_N, vazio, soma, cada, erro)
    If Err.Number <> 0 Or erro <> 0 Or Not TemItens(soma) Then
        Err.Clear
        erro = 0
        vazio = Array()
        nos = resultados.GetReactionForcesAndMomentsWithSelections(1, Nothing, FORCA_EM_N, vazio, soma, cada, erro)
    End If
    If Err.Number <> 0 Or erro <> 0 Or Not TemItens(soma) Then
        ultimaFalha = "GetReactionForcesAndMomentsWithSelections: erro " & Err.Number & " " & _
            Err.Description & " / codigo " & erro
        Exit Function
    End If
    ReacoesDoModelo = (UBound(soma) - LBound(soma) + 1 >= 16)
End Function

Function LerFixacoes(estudo As CosmosWorksLib.CWStudy) As Long
    ' As fixacoes do estudo: nome, tipo e as entidades de cada uma.
    Dim gerente As Object, item As Object, n As Long, i As Long, k As Long, erro As Long
    Dim total As Long, lista() As Variant
    On Error Resume Next
    LerFixacoes = 0
    Set gerente = estudo.LoadsAndRestraintsManager
    If gerente Is Nothing Then Exit Function
    total = gerente.Count
    If total < 1 Then Exit Function
    ReDim nomesDasFixacoes(total - 1)
    ReDim tiposDasFixacoes(total - 1)
    ReDim entidadesDasFixacoes(total - 1)
    n = 0
    For i = 0 To total - 1
        erro = 0
        Set item = Nothing
        Set item = gerente.GetLoadsAndRestraints(i, erro)
        If Not item Is Nothing Then
            If TypeOf item Is CosmosWorksLib.CWRestraint Then
                nomesDasFixacoes(n) = item.Name
                tiposDasFixacoes(n) = item.RestraintType
                If item.EntityCount > 0 Then
                    ReDim lista(item.EntityCount - 1)
                    For k = 0 To item.EntityCount - 1
                        erro = 0
                        Set lista(k) = item.GetEntityAt(k, erro)
                    Next k
                    entidadesDasFixacoes(n) = lista
                Else
                    entidadesDasFixacoes(n) = Empty
                End If
                n = n + 1
            End If
        End If
        Err.Clear
    Next i
    LerFixacoes = n
End Function

' ------------------------------------------------------------------ os CSV

Sub AbrirParaGravar(caminho As String)
    falhaAoGravar = ""
    arquivo = FreeFile
    Open caminho For Output As #arquivo
End Sub

Sub Escrever(linha As String)
    ' Grava uma linha e guarda a falha: quem chama pode estar com o On Error Resume Next.
    On Error GoTo Falhou
    Print #arquivo, linha
    Exit Sub
Falhou:
    If falhaAoGravar = "" Then falhaAoGravar = "erro " & Err.Number & " (" & Err.Description & ")"
End Sub

Sub FecharGravado(nome As String)
    Close #arquivo
    arquivo = 0
    If falhaAoGravar <> "" Then Problema nome & " saiu incompleto: " & falhaAoGravar
    falhaAoGravar = ""
End Sub

Function Aposentar(caminho As String) As Long
    ' Um CSV de outra rodada que esta nao refez: muda o final para .antigo, que o programa nao recebe.
    On Error Resume Next
    Aposentar = 0
    If Dir(caminho) = "" Then Exit Function
    If Dir(caminho & ".antigo") <> "" Then Kill caminho & ".antigo"
    Err.Clear
    Name caminho As caminho & ".antigo"
    If Err.Number = 0 Then Aposentar = 1
    Err.Clear
End Function

Sub GravarDiagnostico(caminho As String, relato As String)
    ' Nao para a macro se nao der para gravar (pasta sincronizando, arquivo aberto).
    Dim f As Integer
    On Error Resume Next
    f = FreeFile
    Open caminho For Output As #f
    Print #f, relato
    Close #f
    Err.Clear
End Sub

Sub CabecalhoDoCaso(nomeDoEstudo As String, caso As String, quando As String)
    Escrever "sep=;"
    Escrever quando
    Escrever "Nome do estudo:" & nomeDoEstudo
    Escrever "Caso de carga: " & caso
    Escrever "Macro: Mecanica Toolkit - exportar_casos_de_carga " & VERSAO_DA_MACRO
    Escrever ""
End Sub

Sub TituloDasForcas()
    Escrever "Nome da viga;Elemento;Fim;Axial (N);Cisalhamento1 (N);Cisalhamento2 (N);" & _
        "Momento 1 (N.m);Momento 2 (N.m);Torque (N.m)"
End Sub

Sub GravarDaViga(nome As String, valores() As Variant)
    ' A viga a partir das seis listas dela.
    Dim e As Long, n As Long, k As Long, linha1 As String, linha2 As String
    Escrever nome & ";;;;;;;;"
    n = (UBound(valores(0)) - LBound(valores(0)) + 1) \ 3
    For e = 0 To n - 1
        linha1 = ";" & Inteiro(valores(0)(LBound(valores(0)) + 3 * e)) & ";1"
        linha2 = ";;2"
        For k = 0 To 5
            linha1 = linha1 & ";" & NumLivre(valores(k)(LBound(valores(k)) + 3 * e + 1))
            linha2 = linha2 & ";" & NumLivre(valores(k)(LBound(valores(k)) + 3 * e + 2))
        Next k
        Escrever linha1
        Escrever linha2
    Next e
End Sub

Sub GravarFixacoes()
    Dim i As Long, k As Long, ponto As Variant, entidade As Object, tipoDaEntidade As String
    On Error Resume Next
    For i = 0 To totalDeFixacoes - 1
        If TemItens(entidadesDasFixacoes(i)) Then
            For k = LBound(entidadesDasFixacoes(i)) To UBound(entidadesDasFixacoes(i))
                Set entidade = Nothing
                Set entidade = entidadesDasFixacoes(i)(k)
                tipoDaEntidade = "?"
                ponto = Empty
                If Not entidade Is Nothing Then
                    tipoDaEntidade = TypeName(entidade)
                    If TypeOf entidade Is SldWorks.Vertex Then ponto = entidade.GetPoint
                End If
                If TemItens(ponto) Then
                    Escrever nomesDasFixacoes(i) & ";" & tiposDasFixacoes(i) & ";" & _
                        (UBound(entidadesDasFixacoes(i)) - LBound(entidadesDasFixacoes(i)) + 1) & ";" & _
                        (k + 1) & ";" & tipoDaEntidade & ";" & NumLivre(ponto(0)) & ";" & _
                        NumLivre(ponto(1)) & ";" & NumLivre(ponto(2))
                Else
                    Escrever nomesDasFixacoes(i) & ";" & tiposDasFixacoes(i) & ";" & _
                        (UBound(entidadesDasFixacoes(i)) - LBound(entidadesDasFixacoes(i)) + 1) & ";" & _
                        (k + 1) & ";" & tipoDaEntidade & ";;;"
                End If
                Err.Clear
            Next k
        Else
            Escrever nomesDasFixacoes(i) & ";" & tiposDasFixacoes(i) & ";0;;;;;"
        End If
    Next i
End Sub

Sub GravarNos(estudo As CosmosWorksLib.CWStudy, nos As Variant)
    ' 9 valores por no: no, Fx, Fy, Fz, F, Mx, My, Mz, M. So os nos com alguma reacao.
    ' Malha com o tipo do Simulation: pelo Object (sem tipo) o GetNodeLocation devolveu 0, 0, 0
    ' em todos os nos no SOLIDWORKS 2026 (as saidas ByRef nao voltaram).
    Dim malha As CosmosWorksLib.CWMesh, b As Long, k As Long, no As Long
    Dim x As Double, y As Double, z As Double, erroDaMalha As Long
    Dim forca As Double, momento As Double
    On Error Resume Next
    If Not TemItens(nos) Then Exit Sub
    Set malha = estudo.Mesh
    b = LBound(nos)
    For k = 0 To (UBound(nos) - b + 1) \ 9 - 1
        forca = Abs(CDbl(nos(b + 9 * k + 4)))
        momento = Abs(CDbl(nos(b + 9 * k + 8)))
        If forca > 0.000001 Or momento > 0.000001 Then
            no = CLng(nos(b + 9 * k))
            x = 0: y = 0: z = 0
            If Not malha Is Nothing Then erroDaMalha = malha.GetNodeLocation(no, x, y, z)
            ' As coordenadas como a malha devolve (o SOLIDWORKS 2026 deu metro com a malha em mm): o
            ' programa acha a escala pelo esqueleto.
            Escrever no & ";" & NumLivre(x) & ";" & NumLivre(y) & ";" & _
                NumLivre(z) & ";" & NumLivre(nos(b + 9 * k + 1)) & ";" & _
                NumLivre(nos(b + 9 * k + 2)) & ";" & NumLivre(nos(b + 9 * k + 3)) & ";" & _
                NumLivre(nos(b + 9 * k + 5)) & ";" & NumLivre(nos(b + 9 * k + 6)) & ";" & _
                NumLivre(nos(b + 9 * k + 7))
        End If
        Err.Clear
    Next k
End Sub

Function GravarMalha(estudo As CosmosWorksLib.CWStudy, ByVal doDisco As Long, caminho As String, nomeDoEstudo As String, _
    quando As String, motivo As String) As Long
    ' O centro de cada elemento, com o numero que esta no -forcas: o programa liga cada viga ao corpo do
    ' esqueleto pela posicao. Com as forcas lidas do disco, os elementos das vigas de la (em metros).
    ' Senao, a malha da API: GetElements da 16 valores por elemento (numero, 10 nos, X, Y, Z do centro,
    ' razao de aspecto, jacobiano); se nao responder, elemento a elemento pelo GetElementLocation.
    Dim malha As CosmosWorksLib.CWMesh, lista As Variant, b As Long, k As Long, n As Long, c As Long
    Dim quantos As Long, elemento As Long, x As Double, y As Double, z As Double, erroDaMalha As Long
    Dim meio(2) As Double
    On Error GoTo Falhou
    GravarMalha = 0
    motivo = ""
    n = 0
    AbrirParaGravar caminho
    Escrever "sep=;"
    Escrever quando
    Escrever "Nome do estudo:" & nomeDoEstudo
    Escrever "Macro: Mecanica Toolkit - exportar_casos_de_carga " & VERSAO_DA_MACRO
    Escrever ""
    Escrever "Centros dos elementos da malha (como a malha devolve)"
    Escrever "Elemento;X;Y;Z"
    If doDisco > 0 Then
        For elemento = 1 To noDisco(doDisco).elementos
            If noDisco(doDisco).vigaDe(elemento) >= 0 Then
                For c = 0 To 2
                    meio(c) = (CDbl(noDisco(doDisco).posicao(3 * noDisco(doDisco).ponta(3 * elemento) + c)) + _
                        noDisco(doDisco).posicao(3 * noDisco(doDisco).ponta(3 * elemento + 1) + c)) / 2
                Next c
                Escrever elemento & ";" & NumLivre(meio(0)) & ";" & NumLivre(meio(1)) & ";" & NumLivre(meio(2))
                n = n + 1
            End If
        Next elemento
    Else
        On Error Resume Next
        Set malha = Nothing
        Set malha = estudo.Mesh
        If malha Is Nothing Then
            motivo = "o estudo nao tem malha: Executar o estudo antes"
        Else
            lista = Empty
            lista = malha.GetElements()
            Err.Clear
            If Not TemItens(lista) Then
                motivo = "GetElements vazio"
            ElseIf (UBound(lista) - LBound(lista) + 1) Mod 16 <> 0 Then
                motivo = "GetElements com " & (UBound(lista) - LBound(lista) + 1) & " valores (nao multiplo de 16)"
            Else
                b = LBound(lista)
                For k = 0 To (UBound(lista) - b + 1) \ 16 - 1
                    Escrever Inteiro(lista(b + 16 * k)) & ";" & NumLivre(lista(b + 16 * k + 11)) & ";" & _
                        NumLivre(lista(b + 16 * k + 12)) & ";" & NumLivre(lista(b + 16 * k + 13))
                    n = n + 1
                Next k
            End If
            If n = 0 Then
                quantos = 0
                quantos = malha.ElementCount
                Err.Clear
                For elemento = 1 To quantos
                    x = 0: y = 0: z = 0
                    erroDaMalha = -1
                    erroDaMalha = malha.GetElementLocation(elemento, x, y, z)
                    If Err.Number = 0 And erroDaMalha = 0 Then
                        Escrever elemento & ";" & NumLivre(x) & ";" & NumLivre(y) & ";" & NumLivre(z)
                        n = n + 1
                    End If
                    Err.Clear
                Next elemento
                If n = 0 Then motivo = motivo & "; GetElementLocation sem resposta em " & quantos & " elemento(s)"
            End If
        End If
    End If
    On Error GoTo Falhou
    FecharGravado "-malha.csv"
    If n = 0 Then Kill caminho
    GravarMalha = n
    Exit Function
Falhou:
    motivo = "nao deu para gravar " & caminho & " (" & Err.Description & ")"
    If arquivo > 0 Then Close #arquivo
    arquivo = 0
End Function

Sub GravarPorFixacao(resultados As CosmosWorksLib.CWResults)
    ' A soma das reacoes nas entidades de cada fixacao (o primeiro bloco do segundo retorno).
    Dim i As Long, porFixacao As Variant, cada As Variant, nos As Variant, erro As Long
    On Error Resume Next
    For i = 0 To totalDeFixacoes - 1
        If TemItens(entidadesDasFixacoes(i)) Then
            erro = 0
            porFixacao = Empty
            nos = resultados.GetReactionForcesAndMomentsWithSelections(1, Nothing, FORCA_EM_N, _
                (entidadesDasFixacoes(i)), porFixacao, cada, erro)
            If Err.Number = 0 And erro = 0 And TemItens(porFixacao) Then
                Escrever nomesDasFixacoes(i) & ";" & NumLivre(porFixacao(LBound(porFixacao))) & ";" & _
                    NumLivre(porFixacao(LBound(porFixacao) + 1)) & ";" & NumLivre(porFixacao(LBound(porFixacao) + 2)) & _
                    ";" & NumLivre(porFixacao(LBound(porFixacao) + 4)) & ";" & _
                    NumLivre(porFixacao(LBound(porFixacao) + 5)) & ";" & NumLivre(porFixacao(LBound(porFixacao) + 6))
            Else
                Escrever nomesDasFixacoes(i) & ";;;;;;"
            End If
        End If
        Err.Clear
    Next i
End Sub

Sub GravarReacoes(soma As Variant)
    Dim b As Long
    b = LBound(soma)
    Escrever "Forca de reacao (N)"
    Escrever ""
    Escrever "Componente;Selecao;Modelo inteiro"
    Escrever "Soma X:;" & NumLivre(soma(b + 8)) & ";" & NumLivre(soma(b + 8))
    Escrever "Soma Y:;" & NumLivre(soma(b + 9)) & ";" & NumLivre(soma(b + 9))
    Escrever "Soma Z:;" & NumLivre(soma(b + 10)) & ";" & NumLivre(soma(b + 10))
    Escrever "Resultante:;" & NumLivre(soma(b + 11)) & ";" & NumLivre(soma(b + 11))
    Escrever ""
    Escrever "Momento de reacao (N.m)"
    Escrever ""
    Escrever "Componente;Selecao;Modelo inteiro"
    Escrever "Soma X:;" & NumLivre(soma(b + 12)) & ";" & NumLivre(soma(b + 12))
    Escrever "Soma Y:;" & NumLivre(soma(b + 13)) & ";" & NumLivre(soma(b + 13))
    Escrever "Soma Z:;" & NumLivre(soma(b + 14)) & ";" & NumLivre(soma(b + 14))
    Escrever "Resultante:;" & NumLivre(soma(b + 15)) & ";" & NumLivre(soma(b + 15))
End Sub

Sub GravarQuadro(gerenciador As CosmosWorksLib.CWLoadCaseManager, sensores As Variant, casos As Variant, _
    combinacoes As Variant, semCalculo As String, quantasSemCalculo As Long)
    ' Uma linha por caso e por combinacao. O gerenciador guarda cada combinacao calculada em "Secondary
    ' Load Case n"; para uma sem essa pasta, a API repete o valor da ultima que ela carregou: fica em
    ' branco. So quando as duas coisas se confirmam: sem a pasta e com os numeros da anterior.
    Dim i As Long, k As Long, linha As String, valores As String, anteriores As String, titulo As String
    Dim temPastas As Boolean, ultima As String
    titulo = "Caso;Tipo"
    For k = LBound(sensores) To UBound(sensores)
        titulo = titulo & ";" & CStr(sensores(k))
    Next k
    Escrever titulo
    For i = LBound(casos) To UBound(casos)
        Escrever CStr(casos(i)) & ";caso primario" & ValoresDosSensores(gerenciador, sensores, CStr(casos(i)), True)
    Next i
    semCalculo = ""
    quantasSemCalculo = 0
    If Not TemItens(combinacoes) Then Exit Sub
    temPastas = False
    If pastaDoGerenciador <> "" Then temPastas = (Dir(pastaDoGerenciador & "Secondary Load Case 1", vbDirectory) <> "")
    For i = LBound(combinacoes) To UBound(combinacoes)
        linha = CStr(combinacoes(i)) & ";combinacao"
        valores = ValoresDosSensores(gerenciador, sensores, CStr(combinacoes(i)), False)
        If temPastas And valores = anteriores Then
            If Dir(pastaDoGerenciador & "Secondary Load Case " & (i - LBound(combinacoes) + 1), vbDirectory) = "" Then
                quantasSemCalculo = quantasSemCalculo + 1
                If semCalculo = "" Then semCalculo = CStr(combinacoes(i))
                ultima = CStr(combinacoes(i))
                valores = String(UBound(sensores) - LBound(sensores) + 1, ";")
            Else
                anteriores = valores
            End If
        Else
            anteriores = valores
        End If
        Escrever linha & valores
    Next i
    If quantasSemCalculo > 1 Then semCalculo = semCalculo & " a " & ultima
End Sub

Function ValoresDosSensores(gerenciador As CosmosWorksLib.CWLoadCaseManager, sensores As Variant, _
    nome As String, ByVal primario As Boolean) As String
    Dim k As Long, valor As Double, ok As Boolean, linha As String
    On Error Resume Next
    linha = ""
    For k = LBound(sensores) To UBound(sensores)
        valor = 0
        ok = False
        If primario Then
            ok = gerenciador.GetSensorResultValueForPrimaryLoadCase(CStr(sensores(k)), nome, valor)
        Else
            ok = gerenciador.GetSensorResultValueForLoadCaseCombination(CStr(sensores(k)), nome, valor)
        End If
        If Err.Number <> 0 Then
            ok = False
            Err.Clear
        End If
        linha = linha & ";" & IIf(ok, Replace(Format(valor, "0.000000E+00"), ".", ","), "")
    Next k
    ValoresDosSensores = linha
End Function

' ------------------------------------------------------------------ apoio

Sub Anotar(linha As String)
    diagnostico = diagnostico & linha & vbCrLf
End Sub

Sub Problema(texto As String)
    totalProblemas = totalProblemas + 1
    If totalProblemas <= 15 Then
        If problemas <> "" Then problemas = problemas & "; "
        problemas = problemas & texto
    ElseIf totalProblemas = 16 Then
        problemas = problemas & "; ..."
    End If
End Sub

Function Juntar(antes As String, agora As String) As String
    Juntar = antes & IIf(antes = "", "", "; ") & agora
End Function

Function TemItens(lista As Variant) As Boolean
    On Error Resume Next
    TemItens = False
    If IsArray(lista) Then TemItens = (UBound(lista) >= LBound(lista))
End Function

Function Barra(texto As String) As String
    Barra = texto
    If Right(texto, 1) <> "\" Then Barra = texto & "\"
End Function

Function NomeSemExtensao(caminho As String) As String
    Dim nome As String
    nome = Mid(caminho, InStrRev(caminho, "\") + 1)
    If InStrRev(nome, ".") > 0 Then nome = Left(nome, InStrRev(nome, ".") - 1)
    NomeSemExtensao = nome
End Function

Function NomeNoArquivo(nome As String, ByVal indice As Long) As String
    ' Como o "Listar forcas da viga" escreve: Viga-1(nome do corpo). Ponto e virgula nao entra.
    Dim t As String
    t = Replace(nome, ";", ",")
    If Not (LCase(t) Like "viga-*" Or LCase(t) Like "beam-*") Then t = "Viga-" & (indice + 1) & "(" & t & ")"
    NomeNoArquivo = t
End Function

Function NomeDeArquivo(texto As String) As String
    Dim t As String, proibidos As Variant, c As Variant
    t = texto
    proibidos = Array("\", "/", ":", "*", "?", """", "<", ">", "|")
    For Each c In proibidos
        t = Replace(t, CStr(c), "_")
    Next c
    NomeDeArquivo = t
End Function

Function Segundos(ByVal valor As Single) As String
    If valor < 0 Then valor = valor + 86400  ' passou da meia-noite
    Segundos = Replace(Format(valor, "0.0"), ".", ",") & " s"
End Function

Function Inteiro(valor As Variant) As String
    On Error Resume Next
    Inteiro = CStr(valor)
    Inteiro = CStr(CLng(valor))
End Function

Function NumLivre(valor As Variant) As String
    ' Virgula decimal sempre, sem separador de milhar e sem zeros sobrando: -19606,1 e 4500.
    Dim t As String
    NumLivre = ""
    If IsEmpty(valor) Or IsNull(valor) Then Exit Function
    t = Replace(Format(CDbl(valor), "0.000000"), ".", ",")
    If InStr(t, ",") > 0 Then
        Do While Right(t, 1) = "0"
            t = Left(t, Len(t) - 1)
        Loop
        If Right(t, 1) = "," Then t = Left(t, Len(t) - 1)
    End If
    If t = "-0" Then t = "0"
    NumLivre = t
End Function
