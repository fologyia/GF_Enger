' GBEnger Studio - exporta os resultados de um estudo do SOLIDWORKS Simulation (linear ou nao linear)
' para a tela "Resultados do SolidWorks".
'
' Uso (uma vez): com a peca ou a montagem aberta, Ferramentas > Macro > Nova..., de um nome e salve;
' no editor que abrir, apague tudo e cole este texto inteiro. Ainda no editor: Ferramentas >
' Referencias... e marque "SOLIDWORKS Simulation <ano> type library". Salve e tecle F5.
' Das proximas vezes: Ferramentas > Macro > Executar...
' Antes de rodar: clique na aba do estudo, com os resultados ja calculados. A macro so le: nao roda
' o estudo, nao muda nada nele e nao mexe na pasta de resultados.
' Opcional: selecione no modelo as faces em contato antes de rodar, para sair a forca de contato de cada
' uma. Na nao linear, marque antes "Calcular forcas de corpo livre" nas propriedades do estudo.
'
' Na nao linear a macro pergunta as etapas. O P ja escrito na pergunta exporta o que decide: cada pico e
' cada alivio da curva de tempo da carga, e alguns pontos da primeira subida. T exporta todas (demora).
' I e o numero de uma etapa (por exemplo, P;I34) grava todos os nos dessa etapa, inclusive os internos:
' serve para linearizar a tensao na espessura. So essa etapa fica maior (cerca de 0,25 MB a cada 1.000 nos).
'
' Fadiga: se o modelo tem um estudo de fadiga ja calculado que usa este estudo, a vida, o dano, o fator de
' carga e a biaxialidade saem juntos, com os eventos, o metodo e a curva S-N. Tanto faz rodar na
' aba do estudo ou na da fadiga: sai tudo numa pasta so. Se o estudo associado estiver sem resultados, a aba
' da fadiga exporta so a fadiga.
'
' Saem numa pasta nova ao lado do modelo (<modelo>-<estudo>-resultados). Envie a pasta toda:
' - <modelo>.stl: a superficie da MALHA, com os mesmos nos dos resultados (dispensa o STL manual);
' - <modelo>-<estudo>-etapa-<n>.csv: tensao (VON, P1, P2, P3 e componentes) e deslocamentos, em cada no
'   da superficie e nos nos internos mais solicitados;
' - <modelo>-<estudo>-etapa-<n>-elementos.csv: deformacao equivalente total (ESTRN) e componentes, nos
'   elementos da superficie e nos internos mais deformados;
' - <modelo>-<estudo>-dados.csv: pecas e materiais, cargas com a curva de tempo, vinculos, contatos,
'   malha, opcoes do estudo, reacoes e esforcos dos conectores. E o que preenche a tela sozinho;
' - <modelo>-<fadiga>-fadiga.csv e -dados.csv: a vida e o dano em cada no da superficie, e os eventos;
' - diagnostico.txt: o que cada chamada devolveu. Mande este arquivo se algo der errado.
'
' A deformacao PLASTICA nao existe na API do Simulation. O programa calcula entre quais valores ela esta,
' pela deformacao total e pela tensao. Para o valor exato: plotagem de deformacao, tipo Plastica >
' Sonda > Salvar, e envie o CSV junto.
'
' Robustez: o que nao responder fica de fora e aparece no aviso final; o resto sai normalmente. Os
' numeros saem com virgula decimal, qualquer que seja a configuracao do Windows.
Option Explicit

Const VERSAO_DA_MACRO As String = "v5"
Const MALHA_NODAL As Long = 0
Const POR_ELEMENTO As Long = 1   ' na nao linear a deformacao nos nos vem zerada; por elemento vem certa
Const PASCAL As Long = 0         ' swsStrengthUnitPascal
Const MILIMETRO As Long = 0      ' swsLinearUnitMillimeters
Const UNIDADES_SI As Long = 0    ' swsUnitSI / swsUnitSystemSI
Const FORCA_NORMAL As Long = 0   ' swsNForceTypeNormal
Const FORCA_DE_ATRITO As Long = 1 ' swsNForceTypeFriction
Const VON As Long = 9            ' posicao do von Mises: SX SY SZ TXY TXZ TYZ P1 P2 P3 VON INT
Const ESTRN As Long = 6          ' posicao do ESTRN: EPSX EPSY EPSZ GMXY GMXZ GMYZ ESTRN ...
Const PONTOS_DA_SUBIDA As Long = 3
Const ESTUDO_DE_FADIGA As Long = 7 ' swsAnalysisStudyTypeFatigue

Dim etapaDoTrabalho As String
Dim diagnostico As String
Dim problemas As String

' A malha, em mm. As listas comecam em 1, no numero do no ou do elemento.
Dim nos As Long, elementos As Long, triangulos As Long
Dim x() As Double, y() As Double, z() As Double
Dim noNaSuperficie() As Boolean, pecaDoNo() As Long
Dim ligacoes() As Long          ' 10 nos por elemento: ligacoes((elemento - 1) * 10 + k), k de 1 a 10
Dim centro() As Double          ' 3 por elemento
Dim elementoNaSuperficie() As Boolean
Dim face1() As Long, face2() As Long, face3() As Long
Dim escalaDaMalha As Double
Dim qualidade As String
Dim etapaInterior As Long       ' etapa em que vao todos os nos: I e o numero na pergunta das etapas
' As pecas do modelo.
Dim pecas As Long
Dim nomeDaPeca() As String, caixaDaPeca() As Double, linhaDaPeca() As String, nosDaPeca() As Long
' A fadiga em cada no. A primeira posicao: 0 vida, 1 dano, 2 fator de carga, 3 biaxialidade (swsFatigueComponent_e).
Dim valorDaFadiga() As Double, temFadiga() As Boolean

Sub main()
    Dim swApp As SldWorks.SldWorks
    Dim modelo As SldWorks.ModelDoc2
    Dim suplemento As CosmosWorksLib.CwAddincallback
    Dim simulation As CosmosWorksLib.COSMOSWORKS
    Dim documento As CosmosWorksLib.CWModelDoc
    Dim gerente As CosmosWorksLib.CWStudyManager
    Dim estudo As CosmosWorksLib.CWStudy
    Dim associado As CosmosWorksLib.CWStudy
    Dim resultados As CosmosWorksLib.CWResults
    Dim malha As CosmosWorksLib.CWMesh
    Dim pasta As String, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, base As String
    Dim tempos As Variant, etapas() As Long, quantas As Long, facesEscolhidas As Variant
    Dim ultima As Long, gravados As Long, i As Long, fadigas As String
    Dim inicio As Single

    On Error GoTo Falha
    Close
    diagnostico = "Macro exportar_resultados_fea " & VERSAO_DA_MACRO & " - " & Format(Now, "dd/mm/yyyy hh:nn") & vbCrLf
    problemas = ""

    etapaDoTrabalho = "abrir o modelo"
    Set swApp = Application.SldWorks
    Set modelo = swApp.ActiveDoc
    If modelo Is Nothing Then MsgBox "Abra a peca ou a montagem do estudo antes de rodar a macro.", vbExclamation: Exit Sub
    If modelo.GetPathName = "" Then MsgBox "Salve o modelo antes: os arquivos saem ao lado dele.", vbExclamation: Exit Sub
    Anotar "SOLIDWORKS " & swApp.RevisionNumber

    etapaDoTrabalho = "ligar ao SOLIDWORKS Simulation"
    Set suplemento = PegarSuplemento(swApp)
    If suplemento Is Nothing Then MsgBox "Ligue o suplemento SOLIDWORKS Simulation (Ferramentas > Suplementos) e rode de novo.", vbExclamation: Exit Sub
    Set simulation = suplemento.COSMOSWORKS
    Set documento = simulation.ActiveDoc
    If documento Is Nothing Then MsgBox "O Simulation nao achou o modelo ativo: clique no modelo e rode de novo.", vbExclamation: Exit Sub
    Set gerente = documento.StudyManager
    Set estudo = gerente.GetStudy(gerente.ActiveStudy)
    If estudo Is Nothing Then MsgBox "Clique na aba do estudo do Simulation e rode de novo.", vbExclamation: Exit Sub
    If estudo.AnalysisType = ESTUDO_DE_FADIGA Then
        Set associado = AssociadoComResultados(gerente, AssociadosDe(estudo))
        If associado Is Nothing Then
            ExportarFadiga swApp, modelo, gerente, estudo, pasta
            Exit Sub
        End If
        ' O estudo associado sai inteiro, com a fadiga na mesma pasta: tanto faz a aba em que a macro roda.
        Anotar "Aba da fadiga " & estudo.Name & ": exportando o estudo associado " & associado.Name
        Set estudo = associado
    End If
    Set resultados = estudo.Results
    If resultados Is Nothing Then MsgBox "O estudo " & estudo.Name & " nao tem resultados: use Executar antes.", vbExclamation: Exit Sub
    Set malha = estudo.Mesh
    If malha Is Nothing Then MsgBox "O estudo " & estudo.Name & " nao tem malha.", vbExclamation: Exit Sub

    nomeDoEstudo = estudo.Name
    nomeDoModelo = SemExtensao(modelo.GetPathName)
    configuracao = TextoDe(modelo.ConfigurationManager.ActiveConfiguration, "Name")
    base = NomeDeArquivo(nomeDoModelo & "-" & nomeDoEstudo)

    etapaDoTrabalho = "ler as faces selecionadas"
    facesEscolhidas = FacesSelecionadas(modelo)
    Anotar "Faces selecionadas: " & Tamanho(facesEscolhidas)

    etapaDoTrabalho = "ler as etapas do estudo"
    ultima = resultados.GetMaximumAvailableSteps()
    If ultima < 1 Then ultima = 1
    tempos = LerTempos(resultados)
    Anotar "Estudo " & nomeDoEstudo & ": " & ultima & " etapa(s)"
    quantas = EscolherEtapas(estudo, tempos, ultima, etapas)
    If quantas = 0 Then Exit Sub
    inicio = Timer

    etapaDoTrabalho = "ler a malha"
    LerNos modelo, malha
    LerElementos malha
    etapaDoTrabalho = "montar a superficie da malha"
    MontarSuperficie
    If triangulos = 0 Then
        Problema "A superficie da malha nao veio: exporte o STL a mao. Os CSV saem com todos os nos."
        For i = 1 To nos: noNaSuperficie(i) = True: Next i
        For i = 1 To elementos: elementoNaSuperficie(i) = True: Next i
    End If
    etapaDoTrabalho = "separar as pecas"
    LerPecas modelo, estudo
    SepararPecas

    etapaDoTrabalho = "criar a pasta dos arquivos"
    pasta = Left(modelo.GetPathName, InStrRev(modelo.GetPathName, "\")) & base & "-resultados"
    If Dir(pasta, vbDirectory) = "" Then MkDir pasta
    pasta = pasta & "\"

    etapaDoTrabalho = "gravar a superficie da malha"
    If triangulos > 0 Then GravarSTL pasta & NomeDeArquivo(nomeDoModelo) & ".stl"

    For i = 0 To quantas - 1
        etapaDoTrabalho = "exportar a etapa " & etapas(i)
        Avisar swApp, "GBEnger: etapa " & etapas(i) & " (" & (i + 1) & " de " & quantas & ")"
        If GravarEtapa(resultados, pasta & base & "-etapa-" & etapas(i), nomeDoModelo, nomeDoEstudo, configuracao, _
            ultima, etapas(i), TempoDa(tempos, etapas(i))) Then gravados = gravados + 1
        DoEvents
    Next i

    etapaDoTrabalho = "gravar os dados do estudo"
    Avisar swApp, "GBEnger: reacoes e conectores"
    GravarDados estudo, resultados, malha, pasta & base & "-dados.csv", nomeDoModelo, nomeDoEstudo, configuracao, _
        ultima, etapas, quantas, tempos, facesEscolhidas

    etapaDoTrabalho = "exportar a fadiga"
    fadigas = FadigasDoEstudo(swApp, modelo, gerente, estudo, malha, pasta, nomeDoModelo, configuracao)

    Avisar swApp, ""
    GravarTexto pasta & "diagnostico.txt", diagnostico & problemas & "Tempo: " & Format(Timer - inicio, "0") & " s"
    MsgBox gravados & " etapa(s) e " & triangulos & " triangulos gravados em " & Format(Timer - inicio, "0") & " s." & vbCrLf & _
        IIf(fadigas = "", "", "Fadiga: " & fadigas & "." & vbCrLf) & vbCrLf & pasta & vbCrLf & vbCrLf & "Envie os arquivos desta pasta na tela Resultados do SolidWorks." & _
        IIf(problemas = "", "", vbCrLf & vbCrLf & "Atencao:" & vbCrLf & problemas), vbInformation
    Exit Sub

Falha:
    Dim motivo As String
    motivo = Err.Number & " - " & Err.Description
    Close
    If pasta <> "" Then GravarTexto pasta & "diagnostico.txt", diagnostico & problemas & "Parou ao " & etapaDoTrabalho & ": " & motivo
    MsgBox "A macro parou ao " & etapaDoTrabalho & "." & vbCrLf & motivo, vbCritical
End Sub

' ---------------------------------------------------------------------------------- leitura

Function PegarSuplemento(swApp As SldWorks.SldWorks) As CosmosWorksLib.CwAddincallback
    ' O nome do objeto do Simulation mudou entre as versoes do SOLIDWORKS.
    On Error Resume Next
    Set PegarSuplemento = swApp.GetAddInObject("SldWorks.Simulation")
    If PegarSuplemento Is Nothing Then Set PegarSuplemento = swApp.GetAddInObject("CosmosWorks.CosmosWorks")
End Function

Function LerTempos(resultados As CosmosWorksLib.CWResults) As Variant
    Dim erro As Long
    On Error Resume Next
    LerTempos = Empty
    LerTempos = resultados.GetTimeOrFrequencyAtEachStep2(True, erro)
    Anotar "GetTimeOrFrequencyAtEachStep2: codigo " & erro & ", " & Tamanho(LerTempos) & " valores, erro " & Err.Number
    Err.Clear
End Function

Function TempoDa(tempos As Variant, etapa As Long) As Double
    On Error Resume Next
    TempoDa = etapa
    If TemItens(tempos) Then TempoDa = CDbl(tempos(LBound(tempos) + etapa - 1))
    Err.Clear
End Function

Function CaixaDoModelo(modelo As SldWorks.ModelDoc2) As Variant
    Dim o As Object
    On Error Resume Next
    CaixaDoModelo = Empty
    Set o = modelo
    If modelo.GetType = 1 Then CaixaDoModelo = o.GetPartBox(True) Else CaixaDoModelo = o.GetBox(0)
    Err.Clear
End Function

Sub Formato(lista As Variant, nos As Long, componentes As Long, largura As Long, desloca As Long, nome As String)
    ' As listas da API vem com ou sem o numero do no em cada linha: descobre pela divisao.
    Dim total As Long
    total = Tamanho(lista)
    largura = 0
    desloca = 0
    If total > 0 And total Mod nos = 0 Then largura = total \ nos
    If largura > componentes And NumeraOsNos(lista, largura) Then
        desloca = 1
    ElseIf largura = componentes + 1 And componentes > 3 Then
        ' No deslocamento a quarta coluna sem numero do no e o resultante, no fim da linha.
        desloca = 1
    ElseIf largura < componentes Then
        largura = 0
    End If
    Anotar nome & ": " & total & " valores, " & largura & " por no, comeca em " & desloca & AmostraDe(lista)
End Sub

Function NumeraOsNos(lista As Variant, largura As Long) As Boolean
    On Error Resume Next
    NumeraOsNos = (lista(LBound(lista)) = 1 And lista(LBound(lista) + largura) = 2 And lista(LBound(lista) + 2 * largura) = 3)
End Function

Function AmostraDe(lista As Variant) As String
    Dim k As Long
    On Error Resume Next
    AmostraDe = " | amostra"
    For k = 0 To IIf(Tamanho(lista) < 15, Tamanho(lista), 15) - 1
        AmostraDe = AmostraDe & " " & Cientifico(lista(LBound(lista) + k))
    Next k
    Err.Clear
End Function

Function EscolherEtapas(estudo As CosmosWorksLib.CWStudy, tempos As Variant, ultima As Long, etapas() As Long) As Long
    ' Estudo de uma etapa vai direto. Nos outros, a pergunta: P, numeros, faixa (1-13) ou T para todas.
    Dim resposta As String, partes As Variant, parte As Variant, faixa As Variant, n As Long, de As Long, ate As Long, k As Long
    Dim quais() As Boolean, resumo As String, texto As String, item As String
    EscolherEtapas = 0
    etapaInterior = 0
    ReDim etapas(0)
    If ultima = 1 Then etapas(0) = 1: EscolherEtapas = 1: Exit Function
    ReDim quais(1 To ultima)
    SugerirEtapas estudo, tempos, ultima, quais
    For k = 1 To ultima
        If quais(k) Then resumo = resumo & IIf(resumo = "", "", ";") & k: n = n + 1
    Next k
    Anotar "Etapas sugeridas: " & resumo
    resposta = InputBox("O estudo tem " & ultima & " etapas. Quais exportar?" & vbCrLf & vbCrLf & _
        "P = picos, alivios e a primeira subida (" & n & " etapas: " & Left(resumo, 120) & ")" & vbCrLf & _
        "T = todas (demora mais)" & vbCrLf & "Ou os numeros: 7;" & ultima & "   ou   1-" & ultima & vbCrLf & vbCrLf & _
        "I e o numero grava todos os nos dessa etapa, para linearizar a tensao na espessura: P;I" & ultima, _
        "Resultados para o GBEnger Studio", "P")
    resposta = UCase(Replace(Replace(Trim(resposta), ",", ";"), " ", ""))
    If resposta = "" Then Exit Function
    ' P e T viram a lista de etapas; I34 vira 34 e marca a etapa do interior.
    partes = Split(resposta, ";")
    For Each parte In partes
        item = CStr(parte)
        If item = "P" Then item = resumo
        If item = "T" Then item = "1-" & ultima
        If Left(item, 1) = "I" Then item = Mid(item, 2): etapaInterior = CLng(Val(item))
        texto = texto & ";" & item
    Next parte
    If etapaInterior > 0 Then Anotar "Todos os nos na etapa " & etapaInterior
    ReDim quais(1 To ultima)
    partes = Split(Mid(texto, 2), ";")
    For Each parte In partes
        faixa = Split(CStr(parte), "-")
        de = 0: ate = 0
        If UBound(faixa) >= 0 Then de = CLng(Val(faixa(0))): ate = CLng(Val(faixa(UBound(faixa))))
        For k = de To ate
            If k >= 1 And k <= ultima Then quais(k) = True
        Next k
    Next parte
    n = 0
    For k = 1 To ultima
        If quais(k) Then
            ReDim Preserve etapas(n)
            etapas(n) = k
            n = n + 1
        End If
    Next k
    If n = 0 Then MsgBox "Nenhuma etapa valida em """ & resposta & """.", vbExclamation
    EscolherEtapas = n
End Function

Sub SugerirEtapas(estudo As CosmosWorksLib.CWStudy, tempos As Variant, ultima As Long, quais() As Boolean)
    ' A etapa de cada vertice das curvas de tempo das cargas, a ultima, e pontos da primeira subida.
    Dim cargas As Object, item As Object, curva As Variant, i As Long, k As Long, b As Long, n As Long, erro As Long
    Dim vertices As Long, primeira As Long, e As Long, pontos As Long, tipo As Long
    On Error Resume Next
    quais(ultima) = True
    primeira = ultima
    Set cargas = estudo.LoadsAndRestraintsManager
    For i = 0 To cargas.Count - 1
        Set item = Nothing
        Set item = cargas.GetLoadsAndRestraints(i, erro)
        tipo = 0
        If Not item Is Nothing Then tipo = CLng(Val(NumeroDe(item, "Type")))
        If tipo = 1 Or tipo = 3 Then
            curva = CurvaDoItem(item, tipo)
            If Tamanho(curva) >= 3 Then
                b = LBound(curva)
                n = CLng(curva(b))
                For k = 1 To n
                    If CDbl(curva(b + 2 * k - 1)) > 0 Then
                        e = EtapaNoTempo(tempos, ultima, CDbl(curva(b + 2 * k - 1)))
                        quais(e) = True
                        vertices = vertices + 1
                        If e < primeira Then primeira = e
                    End If
                Next k
            End If
        End If
        Err.Clear
    Next i
    pontos = IIf(vertices > 2, PONTOS_DA_SUBIDA, 3 * PONTOS_DA_SUBIDA)
    For k = 1 To pontos
        e = CLng(primeira * k / (pontos + 1))
        If e >= 1 Then quais(e) = True
    Next k
    Err.Clear
End Sub

Function EtapaNoTempo(tempos As Variant, ultima As Long, tempo As Double) As Long
    Dim k As Long, d As Double, melhor As Double
    melhor = 1E+30
    EtapaNoTempo = ultima
    For k = 1 To ultima
        d = Abs(TempoDa(tempos, k) - tempo)
        If d < melhor Then melhor = d: EtapaNoTempo = k
    Next k
End Function

Function CurvaDoItem(item As Object, tipo As Long) As Variant
    ' [quantos, t1, v1, t2, v2, ...]
    Dim forca As CosmosWorksLib.CWForce, pressao As CosmosWorksLib.CWPressure, vinculo As CosmosWorksLib.CWRestraint
    On Error Resume Next
    CurvaDoItem = Empty
    If tipo = 1 Then Set pressao = item: CurvaDoItem = pressao.GetTimeCurve()
    If tipo = 2 Then Set vinculo = item: CurvaDoItem = vinculo.GetTimeCurve()
    If tipo = 3 Then Set forca = item: CurvaDoItem = forca.GetTimeCurve()
    Err.Clear
End Function

Sub LerNos(modelo As SldWorks.ModelDoc2, malha As CosmosWorksLib.CWMesh)
    ' As coordenadas saem em mm. A malha diz uma unidade e as vezes devolve outra (o SOLIDWORKS 2026
    ' deu metro com a malha em mm): a escala certa e a que faz a malha caber na caixa do modelo.
    Dim lista As Variant, i As Long, k As Long, b As Long, q As Long, erro As Long, caixa As Variant, fatores As Variant
    Dim minimo(2) As Double, maximo(2) As Double, daMalha As Double, doModelo As Double, melhor As Double, d As Double
    Dim achou As Boolean
    nos = malha.NodeCount
    If nos < 1 Then Err.Raise vbObjectError + 2, , "a malha do estudo veio vazia; rode o estudo de novo"
    ReDim x(1 To nos): ReDim y(1 To nos): ReDim z(1 To nos)
    ReDim noNaSuperficie(1 To nos): ReDim pecaDoNo(1 To nos)
    lista = ListaDaMalha(malha, True)
    Anotar "Malha: " & nos & " nos; GetNodes " & Tamanho(lista) & " valores"
    If Tamanho(lista) >= 4 * nos Then
        b = LBound(lista)
        For i = 0 To Tamanho(lista) \ 4 - 1
            q = CLng(lista(b + 4 * i))
            If q >= 1 And q <= nos Then x(q) = lista(b + 4 * i + 1): y(q) = lista(b + 4 * i + 2): z(q) = lista(b + 4 * i + 3)
        Next i
    Else
        For i = 1 To nos: erro = malha.GetNodeLocation(i, x(i), y(i), z(i)): Next i
    End If
    For k = 0 To 2: minimo(k) = 1E+30: maximo(k) = -1E+30: Next k
    For i = 1 To nos
        If x(i) < minimo(0) Then minimo(0) = x(i)
        If y(i) < minimo(1) Then minimo(1) = y(i)
        If z(i) < minimo(2) Then minimo(2) = z(i)
        If x(i) > maximo(0) Then maximo(0) = x(i)
        If y(i) > maximo(1) Then maximo(1) = y(i)
        If z(i) > maximo(2) Then maximo(2) = z(i)
    Next i
    daMalha = Sqr((maximo(0) - minimo(0)) ^ 2 + (maximo(1) - minimo(1)) ^ 2 + (maximo(2) - minimo(2)) ^ 2)
    If daMalha <= 0 Then Err.Raise vbObjectError + 1, , "a malha devolveu os nos todos no mesmo ponto"
    caixa = CaixaDoModelo(modelo)
    escalaDaMalha = 1000
    If TemItens(caixa) Then
        doModelo = 1000 * Sqr((caixa(3) - caixa(0)) ^ 2 + (caixa(4) - caixa(1)) ^ 2 + (caixa(5) - caixa(2)) ^ 2)
        melhor = 1E+30
        fatores = Array(1, 10, 25.4, 304.8, 1000)
        For k = 0 To UBound(fatores)
            If doModelo > 0 Then
                d = Abs(Log(daMalha * fatores(k) / doModelo))
                If d < melhor Then melhor = d: escalaDaMalha = fatores(k)
            End If
        Next k
        achou = melhor < 0.4
    End If
    If Not achou Then Problema "Confira o tamanho da peca no programa: a unidade da malha nao bateu com a caixa do modelo (usei x " & Num(escalaDaMalha) & ")."
    Anotar "Diagonal da malha " & Num(daMalha) & ", do modelo " & Num(doModelo) & " mm, escala " & Num(escalaDaMalha)
    If escalaDaMalha <> 1 Then
        For i = 1 To nos
            x(i) = x(i) * escalaDaMalha: y(i) = y(i) * escalaDaMalha: z(i) = z(i) * escalaDaMalha
        Next i
    End If
End Sub

Function ListaDaMalha(malha As CosmosWorksLib.CWMesh, dosNos As Boolean) As Variant
    On Error Resume Next
    ListaDaMalha = Empty
    If dosNos Then ListaDaMalha = malha.GetNodes() Else ListaDaMalha = malha.GetElements()
    If Err.Number <> 0 Then Anotar "Lista da malha: erro " & Err.Number & " " & Err.Description
    Err.Clear
End Function

Sub LerElementos(malha As CosmosWorksLib.CWMesh)
    ' 16 por elemento: numero, 10 nos (-1 onde nao ha), centro X Y Z, razao de aspecto e jacobiano.
    Dim lista As Variant, i As Long, k As Long, b As Long, q As Long, total As Long
    Dim boas As Long, ruins As Long, pior As Double, jacobiano As Double, piorElemento As Long, v As Double, j As Double
    elementos = malha.ElementCount
    If elementos < 1 Then elementos = 0: Exit Sub
    ReDim ligacoes(1 To elementos * 10)
    ReDim centro(1 To elementos * 3)
    ReDim elementoNaSuperficie(1 To elementos)
    lista = ListaDaMalha(malha, False)
    total = Tamanho(lista) \ 16
    Anotar "Elementos: " & elementos & "; GetElements " & Tamanho(lista) & " valores" & AmostraDe(lista)
    If total < 1 Then Exit Sub
    b = LBound(lista)
    For i = 0 To total - 1
        q = CLng(lista(b + 16 * i))
        If q >= 1 And q <= elementos Then
            For k = 1 To 10
                ligacoes((q - 1) * 10 + k) = CLng(lista(b + 16 * i + k))
                If ligacoes((q - 1) * 10 + k) > nos Then ligacoes((q - 1) * 10 + k) = -1
            Next k
            For k = 1 To 3: centro((q - 1) * 3 + k) = lista(b + 16 * i + 10 + k) * escalaDaMalha: Next k
            v = lista(b + 16 * i + 14): j = lista(b + 16 * i + 15)
            If v < 3 Then boas = boas + 1
            If v > 10 Then ruins = ruins + 1
            If v > pior Then pior = v: piorElemento = q
            If Abs(j) > Abs(jacobiano) Then jacobiano = j
        End If
    Next i
    ' qualidade;% com razao de aspecto < 3;% com razao > 10;pior razao;elemento;x;y;z;pior jacobiano
    qualidade = "qualidade;" & Num(100 * boas / total) & ";" & Num(100 * ruins / total) & ";" & Num(pior) & ";" & piorElemento & ";"
    If piorElemento > 0 Then
        qualidade = qualidade & Num(centro(piorElemento * 3 - 2)) & ";" & Num(centro(piorElemento * 3 - 1)) & ";" & Num(centro(piorElemento * 3))
    Else
        qualidade = qualidade & ";;"
    End If
    qualidade = qualidade & ";" & Num(jacobiano)
End Sub

Sub MontarSuperficie()
    ' A superficie e o conjunto das faces que um so tetraedro usa. (GetConnectivity devolve triangulos
    ' trocados no SOLIDWORKS 2026, e a peca aparece rasgada.) Elemento de casca ja e a propria superficie.
    Dim primeira() As Long, proxima() As Long, meio() As Long, alto() As Long, dono() As Long, oposto() As Long, dupla() As Boolean
    Dim e As Long, k As Long, i As Long, n As Long, quantos As Long, a As Long, b As Long, c As Long, t As Long, base As Long
    Dim casca As Boolean, nosDaFace(3) As Long
    triangulos = 0
    If elementos < 1 Then Exit Sub
    ReDim primeira(1 To nos)
    ReDim proxima(1 To elementos * 4): ReDim meio(1 To elementos * 4): ReDim alto(1 To elementos * 4)
    ReDim dono(1 To elementos * 4): ReDim oposto(1 To elementos * 4): ReDim dupla(1 To elementos * 4)
    For e = 1 To elementos
        base = (e - 1) * 10
        quantos = 0
        For k = 1 To 10
            If ligacoes(base + k) > 0 Then quantos = quantos + 1
        Next k
        casca = (quantos = 3 Or quantos = 6)
        If quantos = 4 Or quantos = 10 Or casca Then
            For k = 0 To 3: nosDaFace(k) = ligacoes(base + k + 1): Next k
            For k = 0 To 3
                ' Face k: os tres cantos que nao sao o k. Na casca, so os tres primeiros nos.
                If casca And k < 3 Then GoTo OutraFace
                a = nosDaFace((k + 1) Mod 4): b = nosDaFace((k + 2) Mod 4): c = nosDaFace((k + 3) Mod 4)
                If a > b Then t = a: a = b: b = t
                If b > c Then t = b: b = c: c = t
                If a > b Then t = a: a = b: b = t
                i = primeira(a)
                Do While i > 0
                    If meio(i) = b And alto(i) = c Then Exit Do
                    i = proxima(i)
                Loop
                If i > 0 Then
                    dupla(i) = Not casca
                Else
                    n = n + 1
                    meio(n) = b: alto(n) = c: dono(n) = e
                    oposto(n) = 0
                    If Not casca Then oposto(n) = nosDaFace(k)
                    proxima(n) = primeira(a): primeira(a) = n
                End If
OutraFace:
            Next k
        End If
    Next e
    For i = 1 To n
        If Not dupla(i) Then triangulos = triangulos + 1
    Next i
    Anotar "Superficie: " & triangulos & " triangulos de " & n & " faces"
    If triangulos = 0 Then Exit Sub
    ReDim face1(1 To triangulos): ReDim face2(1 To triangulos): ReDim face3(1 To triangulos)
    t = 0
    For a = 1 To nos
        i = primeira(a)
        Do While i > 0
            If Not dupla(i) Then
                t = t + 1
                b = meio(i): c = alto(i)
                If oposto(i) > 0 Then
                    If ParaDentro(a, b, c, oposto(i)) Then k = b: b = c: c = k
                End If
                face1(t) = a: face2(t) = b: face3(t) = c
                noNaSuperficie(a) = True: noNaSuperficie(b) = True: noNaSuperficie(c) = True
                elementoNaSuperficie(dono(i)) = True
            End If
            i = proxima(i)
        Loop
    Next a
End Sub

Function ParaDentro(a As Long, b As Long, c As Long, d As Long) As Boolean
    ' A normal da face aponta para o no oposto do tetraedro?
    Dim ux As Double, uy As Double, uz As Double, vx As Double, vy As Double, vz As Double
    ux = x(b) - x(a): uy = y(b) - y(a): uz = z(b) - z(a)
    vx = x(c) - x(a): vy = y(c) - y(a): vz = z(c) - z(a)
    ParaDentro = ((uy * vz - uz * vy) * (x(d) - x(a)) + (uz * vx - ux * vz) * (y(d) - y(a)) + (ux * vy - uy * vx) * (z(d) - z(a))) > 0
End Function

Sub LerPecas(modelo As SldWorks.ModelDoc2, estudo As CosmosWorksLib.CWStudy)
    ' Numa montagem, uma peca por componente; numa peca, uma por corpo. Com o material e a caixa de cada uma.
    Dim solidos As Object, componente As Object, corpo As Object, material As Object
    Dim c As Long, k As Long, i As Long, corpos As Long, erro As Long, nome As String, caixa As Variant, montagem As Boolean
    On Error Resume Next
    pecas = 0
    ReDim nomeDaPeca(0): ReDim linhaDaPeca(0): ReDim caixaDaPeca(5, 0): ReDim nosDaPeca(0)
    montagem = (modelo.GetType = 2)
    Set solidos = estudo.SolidManager
    If solidos Is Nothing Then Exit Sub
    For c = 0 To solidos.ComponentCount - 1
        Set componente = Nothing
        Set componente = solidos.GetComponentAt(c, erro)
        If Not componente Is Nothing Then
            corpos = componente.SolidBodyCount
            If montagem And corpos > 1 Then corpos = 1
            For k = 0 To corpos - 1
                Set corpo = Nothing: Set material = Nothing
                Set corpo = componente.GetSolidBodyAt(k, erro)
                If Not corpo Is Nothing Then
                    Set material = corpo.GetSolidBodyMaterial
                    nome = TextoDe(componente, "ComponentName")
                    If corpos > 1 Then nome = TextoDe(corpo, "SolidBodyName")
                    pecas = pecas + 1
                    ReDim Preserve nomeDaPeca(pecas): ReDim Preserve linhaDaPeca(pecas): ReDim Preserve nosDaPeca(pecas)
                    ReDim Preserve caixaDaPeca(5, pecas)
                    nomeDaPeca(pecas) = Limpo(nome)
                    caixa = CaixaDaPecaNoModelo(modelo, montagem, nome)
                    For i = 0 To 5
                        If Tamanho(caixa) >= 6 Then caixaDaPeca(i, pecas) = 1000 * caixa(LBound(caixa) + i)
                    Next i
                    linhaDaPeca(pecas) = ";;;;;;"
                    If Not material Is Nothing Then
                        linhaDaPeca(pecas) = Limpo(TextoDe(material, "MaterialName")) & ";" & NumeroDe(material, "ModelType") & ";" & _
                            ValorDoMaterial(material, "EX") & ";" & ValorDoMaterial(material, "NUXY") & ";" & ValorDoMaterial(material, "SIGYLD") & ";" & _
                            ValorDoMaterial(material, "SIGXT") & ";" & ValorDoMaterial(material, "ETAN")
                    End If
                    Anotar "Peca " & nomeDaPeca(pecas) & ": " & linhaDaPeca(pecas)
                End If
                Err.Clear
            Next k
        End If
        Err.Clear
    Next c
End Sub

Function CaixaDaPecaNoModelo(modelo As SldWorks.ModelDoc2, montagem As Boolean, nome As String) As Variant
    Dim o As Object, lista As Variant, i As Long, item As Object, nomeDoItem As String
    On Error Resume Next
    CaixaDaPecaNoModelo = Empty
    Set o = modelo
    If montagem Then lista = o.GetComponents(False) Else lista = o.GetBodies2(0, False)
    If Not TemItens(lista) Then Exit Function
    For i = LBound(lista) To UBound(lista)
        Set item = lista(i)
        nomeDoItem = TextoDe(item, IIf(montagem, "Name2", "Name"))
        If nomeDoItem = nome Or Right(nomeDoItem, Len(nome) + 1) = "/" & nome Or (Not montagem And UBound(lista) = LBound(lista)) Then
            If montagem Then CaixaDaPecaNoModelo = item.GetBox(False, False) Else CaixaDaPecaNoModelo = item.GetBodyBox()
            Exit Function
        End If
    Next i
    Err.Clear
End Function

Sub SepararPecas()
    ' Nos ligados por elementos formam um corpo da malha; o corpo e da peca de caixa mais parecida.
    Dim pai() As Long, corpoDoNo() As Long, caixa() As Double, dono() As Long
    Dim e As Long, k As Long, i As Long, j As Long, a As Long, b As Long, n As Long, melhor As Double, d As Double
    If pecas = 0 Then Exit Sub
    ReDim pai(1 To nos)
    For i = 1 To nos: pai(i) = i: Next i
    For e = 1 To elementos
        a = ligacoes((e - 1) * 10 + 1)
        If a > 0 Then
            a = Raiz(pai, a)
            For k = 2 To 10
                b = ligacoes((e - 1) * 10 + k)
                If b > 0 Then
                    b = Raiz(pai, b)
                    If b <> a Then pai(b) = a
                End If
            Next k
        End If
    Next e
    ReDim corpoDoNo(1 To nos)
    ReDim caixa(5, nos)
    For i = 1 To nos
        a = Raiz(pai, i)
        If corpoDoNo(a) = 0 Then
            n = n + 1: corpoDoNo(a) = n
            For k = 0 To 2: caixa(k, n) = 1E+30: caixa(k + 3, n) = -1E+30: Next k
        End If
        corpoDoNo(i) = corpoDoNo(a)
        j = corpoDoNo(i)
        If x(i) < caixa(0, j) Then caixa(0, j) = x(i)
        If y(i) < caixa(1, j) Then caixa(1, j) = y(i)
        If z(i) < caixa(2, j) Then caixa(2, j) = z(i)
        If x(i) > caixa(3, j) Then caixa(3, j) = x(i)
        If y(i) > caixa(4, j) Then caixa(4, j) = y(i)
        If z(i) > caixa(5, j) Then caixa(5, j) = z(i)
    Next i
    ReDim dono(1 To n)
    For j = 1 To n
        melhor = 1E+30
        For i = 1 To pecas
            d = 0
            For k = 0 To 5: d = d + Abs(caixa(k, j) - caixaDaPeca(k, i)): Next k
            If d < melhor Then melhor = d: dono(j) = i
        Next i
    Next j
    For i = 1 To nos
        pecaDoNo(i) = dono(corpoDoNo(i))
        nosDaPeca(pecaDoNo(i)) = nosDaPeca(pecaDoNo(i)) + 1
    Next i
    Anotar "Corpos da malha: " & n & " para " & pecas & " peca(s)"
    For i = 1 To pecas
        Anotar "  " & nomeDaPeca(i) & ": " & nosDaPeca(i) & " nos"
    Next i
End Sub

Function Raiz(pai() As Long, ByVal i As Long) As Long
    Do While pai(i) <> i
        pai(i) = pai(pai(i))
        i = pai(i)
    Loop
    Raiz = i
End Function

Sub Avisar(swApp As SldWorks.SldWorks, texto As String)
    Dim quadro As Object
    On Error Resume Next
    Set quadro = swApp.Frame
    quadro.SetStatusBarText texto
    Err.Clear
End Sub

' ---------------------------------------------------------------------------------- gravacao

Function GravarEtapa(resultados As CosmosWorksLib.CWResults, caminho As String, nomeDoModelo As String, nomeDoEstudo As String, _
    configuracao As String, ultima As Long, etapa As Long, tempo As Double) As Boolean
    Dim tensao As Variant, deformacao As Variant, desloc As Variant, erro As Long, partes() As String, n As Long
    Dim lT As Long, dT As Long, lE As Long, dE As Long, lU As Long, dU As Long, bT As Long, bU As Long
    Dim arquivo As Integer, i As Long, k As Long, j As Long, linha As String, maximo() As Double, v As Double, gravados As Long

    GravarEtapa = False
    tensao = Empty: deformacao = Empty: desloc = Empty
    On Error Resume Next
    tensao = resultados.GetStress(MALHA_NODAL, etapa, Nothing, PASCAL, erro)
    Anotar "Etapa " & etapa & ": GetStress codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear: erro = 0
    deformacao = resultados.GetStrain(POR_ELEMENTO, etapa, Nothing, erro)
    Anotar "Etapa " & etapa & ": GetStrain codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear: erro = 0
    desloc = resultados.GetTranslationalDisplacement(etapa, Nothing, MILIMETRO, erro)
    Anotar "Etapa " & etapa & ": GetTranslationalDisplacement codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear
    On Error GoTo 0

    Formato tensao, nos, 11, lT, dT, "  tensao"
    If elementos > 0 Then Formato deformacao, elementos, 12, lE, dE, "  deformacao"
    Formato desloc, nos, 3, lU, dU, "  deslocamento"
    If lT = 0 And lE = 0 And lU = 0 Then Problema "A etapa " & etapa & " nao devolveu resultados.": Exit Function
    If lT = 0 Then Problema "A etapa " & etapa & " saiu sem a tensao: exporte a plotagem a mao."
    If lU = 0 Then Problema "A etapa " & etapa & " saiu sem o deslocamento."
    If lE > 0 Then
        If Not GravarElementos(deformacao, lE, dE, caminho & "-elementos.csv", nomeDoModelo, nomeDoEstudo, configuracao, ultima, etapa, tempo) Then lE = 0
    End If
    If lE = 0 Then Problema "A etapa " & etapa & " saiu sem a deformacao: exporte a plotagem ESTRN a mao."
    GravarEtapa = True
    If lT = 0 And lU = 0 Then Exit Function
    ReDim maximo(pecas)
    If lT > 0 Then
        bT = LBound(tensao) + dT - lT
        For i = 1 To nos
            v = tensao(bT + i * lT + VON)
            If v > maximo(pecaDoNo(i)) Then maximo(pecaDoNo(i)) = v
        Next i
    End If
    If lU > 0 Then bU = LBound(desloc) + dU - lU

    arquivo = FreeFile
    Open caminho & ".csv" For Output As #arquivo
    CabecalhoDaEtapa arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima, etapa, tempo
    linha = "No"
    If lT > 0 Then linha = linha & ";VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);SX (N/m^2);SY (N/m^2);SZ (N/m^2);TXY (N/m^2);TXZ (N/m^2);TYZ (N/m^2)"
    If lU > 0 Then linha = linha & ";UX (mm);UY (mm);UZ (mm);URES (mm)"
    Print #arquivo, linha & ";X (mm);Y (mm);Z (mm);Componente"
    ReDim partes(20)
    For i = 1 To nos
        v = 0
        If lT > 0 Then v = tensao(bT + i * lT + VON)
        If noNaSuperficie(i) Or etapa = etapaInterior Or (v > 0 And v >= 0.7 * maximo(pecaDoNo(i))) Then
            n = 0
            partes(0) = CStr(i)
            If lT > 0 Then
                k = bT + i * lT
                partes(1) = Curto(v)
                For j = 0 To 2: partes(2 + j) = Curto(tensao(k + 6 + j)): Next j
                For j = 0 To 5: partes(5 + j) = Curto(tensao(k + j)): Next j
                n = 10
            End If
            If lU > 0 Then
                k = bU + i * lU
                For j = 0 To 2: partes(n + 1 + j) = Curto(desloc(k + j)): Next j
                partes(n + 4) = Curto(Sqr(desloc(k) ^ 2 + desloc(k + 1) ^ 2 + desloc(k + 2) ^ 2))
                n = n + 4
            End If
            partes(n + 1) = Num(x(i)): partes(n + 2) = Num(y(i)): partes(n + 3) = Num(z(i))
            linha = Juntar(partes, n + 3) & ";" & nomeDaPeca(pecaDoNo(i))
            Print #arquivo, linha
            gravados = gravados + 1
        End If
    Next i
    Close #arquivo
    Anotar "  gravados " & gravados & " nos"
    GravarEtapa = gravados > 0
End Function

Function GravarElementos(deformacao As Variant, largura As Long, desloca As Long, caminho As String, nomeDoModelo As String, nomeDoEstudo As String, _
    configuracao As String, ultima As Long, etapa As Long, tempo As Double) As Boolean
    ' Na superficie e, por dentro, os que passam da metade da maior deformacao da peca.
    Dim arquivo As Integer, e As Long, j As Long, k As Long, b As Long, q As Long, v As Double, maximo() As Double, partes() As String, gravados As Long, linha As String
    GravarElementos = False
    ReDim maximo(pecas)
    ReDim partes(10)
    b = LBound(deformacao) + desloca - largura
    For e = 1 To elementos
        v = deformacao(b + e * largura + ESTRN)
        q = PecaDoElemento(e)
        If v > maximo(q) Then maximo(q) = v
    Next e
    v = 0
    For q = 0 To pecas
        If maximo(q) > v Then v = maximo(q)
    Next q
    Anotar "  deformacao maxima " & Cientifico(v)
    If v <= 0 Then Exit Function
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    CabecalhoDaEtapa arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima, etapa, tempo
    Print #arquivo, "Elemento;ESTRN;EPSX;EPSY;EPSZ;GMXY;GMXZ;GMYZ;X (mm);Y (mm);Z (mm);Componente"
    For e = 1 To elementos
        k = b + e * largura
        v = deformacao(k + ESTRN)
        q = PecaDoElemento(e)
        If elementoNaSuperficie(e) Or (v > 0 And v >= 0.5 * maximo(q)) Then
            partes(0) = CStr(e)
            partes(1) = Curto(v)
            For j = 0 To 5: partes(2 + j) = Curto(deformacao(k + j)): Next j
            For j = 1 To 3: partes(7 + j) = Num(centro((e - 1) * 3 + j)): Next j
            linha = Juntar(partes, 10) & ";" & nomeDaPeca(q)
            Print #arquivo, linha
            gravados = gravados + 1
        End If
    Next e
    Close #arquivo
    Anotar "  gravados " & gravados & " elementos"
    GravarElementos = gravados > 0
End Function

Function PecaDoElemento(e As Long) As Long
    PecaDoElemento = 0
    If ligacoes((e - 1) * 10 + 1) > 0 Then PecaDoElemento = pecaDoNo(ligacoes((e - 1) * 10 + 1))
End Function

Function Juntar(partes() As String, ultimo As Long) As String
    Dim k As Long
    Juntar = partes(0)
    For k = 1 To ultimo: Juntar = Juntar & ";" & partes(k): Next k
    Juntar = Replace(Juntar, ".", ",")
End Function

Sub CabecalhoDaEtapa(arquivo As Integer, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, ultima As Long, etapa As Long, tempo As Double)
    Print #arquivo, "Data: " & Format(Now, "dd/mm/yyyy hh:nn")
    Cabecalho arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima
    If ultima > 1 Then Print #arquivo, "Etapa da plotagem: " & etapa & "   tempo : " & Num(tempo) & " Segundos"
    Print #arquivo, "Tipo de resultado: varios"
    Print #arquivo, ""
End Sub

Sub Cabecalho(arquivo As Integer, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, ultima As Long)
    Print #arquivo, "Nome do modelo: " & nomeDoModelo
    Print #arquivo, "Nome do estudo: " & nomeDoEstudo & "(-" & configuracao & "-)"
    Print #arquivo, "Tipo de plotagem: " & IIf(ultima > 1, "Nao linear", "Estatica linear") & " - macro exportar_resultados_fea " & VERSAO_DA_MACRO
End Sub

Sub GravarSTL(caminho As String)
    ' STL binario da superficie da malha.
    Dim arquivo As Integer, nome(79) As Byte, t As Long, k As Long, q As Long, p(11) As Single, zero As Integer
    If Dir(caminho) <> "" Then Kill caminho
    arquivo = FreeFile
    Open caminho For Binary Access Write As #arquivo
    Put #arquivo, , nome
    Put #arquivo, , triangulos
    For t = 1 To triangulos
        For k = 0 To 2
            q = face1(t)
            If k = 1 Then q = face2(t)
            If k = 2 Then q = face3(t)
            p(3 + 3 * k) = x(q): p(4 + 3 * k) = y(q): p(5 + 3 * k) = z(q)
        Next k
        Put #arquivo, , p
        Put #arquivo, , zero
    Next t
    Close #arquivo
End Sub

Sub GravarDados(estudo As CosmosWorksLib.CWStudy, resultados As CosmosWorksLib.CWResults, malha As CosmosWorksLib.CWMesh, caminho As String, _
    nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, ultima As Long, etapas() As Long, quantas As Long, tempos As Variant, _
    facesEscolhidas As Variant)
    Dim arquivo As Integer, i As Long, k As Long, n As Long, soma As Variant, forcas As Variant, linha As String
    Dim nomes() As String, b As Long, porNo As Variant, q As Long
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, "Dados do estudo do SolidWorks Simulation"
    Cabecalho arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima
    Print #arquivo, ""
    Print #arquivo, "# Forcas em N, momentos em N.m, posicoes em mm e propriedades do material em Pa."
    Print #arquivo, "malha;" & nos & ";" & elementos & ";" & Num(malha.ElementSize * escalaDaMalha) & ";0"
    If qualidade <> "" Then Print #arquivo, qualidade
    GravarMateriais arquivo, estudo
    For i = 1 To pecas
        Print #arquivo, "peca;" & nomeDaPeca(i) & ";" & linhaDaPeca(i) & ";" & nosDaPeca(i)
    Next i
    GravarOpcoes arquivo, estudo, ultima
    n = GravarCondicoes(arquivo, estudo, nomes)
    GravarInteracoes arquivo, estudo
    For i = 0 To quantas - 1
        soma = Empty
        porNo = Reacao(resultados, etapas(i), soma)
        linha = "reacao;" & etapas(i) & ";" & Num(TempoDa(tempos, etapas(i)))
        If Tamanho(soma) >= 16 Then
            ' Posicoes 8 a 15: o modelo inteiro. Fx, Fy, Fz, F, Mx, My, Mz, M.
            b = LBound(soma) + 8
            For k = 0 To 7: linha = linha & ";" & Num(soma(b + k)): Next k
            Print #arquivo, linha
        Else
            Problema "A reacao da etapa " & etapas(i) & " nao veio."
        End If
        ' 9 por no: no, Fx, Fy, Fz, F, Mx, My, Mz, M. So os nos com reacao, com a posicao em mm.
        If Tamanho(porNo) >= 9 Then
            b = LBound(porNo)
            For k = 0 To Tamanho(porNo) \ 9 - 1
                q = CLng(porNo(b + 9 * k))
                If q >= 1 And q <= nos Then
                    If Abs(porNo(b + 9 * k + 4)) > 0.000001 Then
                        Print #arquivo, "no;" & etapas(i) & ";" & q & ";" & Num(x(q)) & ";" & Num(y(q)) & ";" & Num(z(q)) & ";" & _
                            Num(porNo(b + 9 * k + 1)) & ";" & Num(porNo(b + 9 * k + 2)) & ";" & Num(porNo(b + 9 * k + 3)) & ";" & nomeDaPeca(pecaDoNo(q))
                    End If
                End If
            Next k
        End If
        GravarContato arquivo, resultados, etapas(i), facesEscolhidas
    Next i
    For k = 0 To n - 1
        For i = 0 To quantas - 1
            forcas = Conector(resultados, etapas(i), nomes(k))
            If Tamanho(forcas) >= 16 Then
                b = LBound(forcas)
                ' Resultantes de cortante, axial, momento fletor e torque.
                If Abs(forcas(b + 3)) + Abs(forcas(b + 7)) + Abs(forcas(b + 11)) + Abs(forcas(b + 15)) > 0 Then
                    Print #arquivo, "conector;" & etapas(i) & ";" & Limpo(nomes(k)) & ";" & Num(forcas(b + 3)) & ";" & _
                        Num(forcas(b + 7)) & ";" & Num(forcas(b + 11)) & ";" & Num(forcas(b + 15))
                End If
            End If
        Next i
    Next k
    Close #arquivo
End Sub

Sub GravarOpcoes(arquivo As Integer, estudo As CosmosWorksLib.CWStudy, ultima As Long)
    ' opcao;grandes deslocamentos (1 ou 0);grandes deformacoes;tempo inicial;tempo final;etapas
    Dim opcoes As Object
    On Error Resume Next
    If ultima <= 1 Then Exit Sub
    Set opcoes = estudo.NonLinearStudyOptions
    If opcoes Is Nothing Then Exit Sub
    Print #arquivo, "opcao;" & SimOuNao(opcoes, "UseLargeDisplacement2") & ";" & SimOuNao(opcoes, "UseLargeStrain2") & ";" & _
        NumeroDe(opcoes, "StartTime") & ";" & NumeroDe(opcoes, "EndTime") & ";" & ultima
    Err.Clear
End Sub

Function SimOuNao(objeto As Object, propriedade As String) As String
    On Error Resume Next
    SimOuNao = ""
    SimOuNao = IIf(CBool(CallByName(objeto, propriedade, VbGet)), "1", "0")
    Err.Clear
End Function

Function GravarCondicoes(arquivo As Integer, estudo As CosmosWorksLib.CWStudy, conectores() As String) As Long
    ' Uma linha por carga e por vinculo. O resto (pinos, parafusos...) volta na lista, para pedir os esforcos.
    ' carga;nome;tipo;valor em N, N.m ou Pa;direcao x;y;z;ponto do eixo x;y;z em mm;pecas;curva de tempo
    ' vinculo;nome;tipo;deslocamento imposto 1;2;3 em mm (vazio = livre);pecas;curva de tempo
    Dim gerente As Object, item As Object, i As Long, n As Long, erro As Long, tipo As Long, linha As String
    On Error Resume Next
    GravarCondicoes = 0
    ReDim conectores(0)
    Set gerente = estudo.LoadsAndRestraintsManager
    If gerente Is Nothing Then Exit Function
    For i = 0 To gerente.Count - 1
        Set item = Nothing
        Set item = gerente.GetLoadsAndRestraints(i, erro)
        If Not item Is Nothing Then
            tipo = CLng(Val(NumeroDe(item, "Type")))
            Anotar "Condicao " & TextoDe(item, "Name") & ": tipo " & tipo & ", estado " & NumeroDe(item, "State")
            If Val(NumeroDe(item, "State")) <> 0 Then
                Anotar "  suprimida"
            ElseIf tipo = 1 Or tipo = 3 Then
                linha = LinhaDaCarga(item, tipo)
                If linha <> "" Then Print #arquivo, "carga;" & Limpo(TextoDe(item, "Name")) & ";" & linha & ";" & PecasDoItem(item) & ";" & TextoDaCurva(CurvaDoItem(item, tipo))
            ElseIf tipo = 2 Then
                Print #arquivo, "vinculo;" & Limpo(TextoDe(item, "Name")) & ";" & LinhaDoVinculo(item) & ";" & PecasDoItem(item) & ";" & TextoDaCurva(CurvaDoItem(item, tipo))
            ElseIf tipo = 4 Then
                Print #arquivo, "carga;" & Limpo(TextoDe(item, "Name")) & ";gravidade;;;;;;;;;"
            Else
                ReDim Preserve conectores(n)
                conectores(n) = TextoDe(item, "Name")
                If conectores(n) <> "" Then n = n + 1
            End If
        End If
        Err.Clear
    Next i
    GravarCondicoes = n
End Function

Function LinhaDaCarga(item As Object, tipo As Long) As String
    Dim forca As CosmosWorksLib.CWForce, pressao As CosmosWorksLib.CWPressure, carga As CosmosWorksLib.CWLoadsAndRestraints
    Dim direcao As Variant, eixo As Variant, valor As Double, nome As String, k As Long, b As Long
    Dim u1 As Boolean, u2 As Boolean, u3 As Boolean, v1 As Double, v2 As Double, v3 As Double, dx As Double, dy As Double, dz As Double
    On Error Resume Next
    LinhaDaCarga = ""
    If tipo = 1 Then
        Set pressao = item
        ' Pa, psi, kgf/cm2, N/mm2 e ksi.
        valor = pressao.Value * Choose(pressao.Unit + 1, 1#, 6894.757293, 98066.5, 1000000#, 6894757.293)
        LinhaDaCarga = "pressao;" & Num(valor) & ";;;;;;"
        Exit Function
    End If
    Set forca = item
    Set carga = item
    direcao = carga.GetDirection()
    If Tamanho(direcao) >= 3 Then b = LBound(direcao): dx = direcao(b): dy = direcao(b + 1): dz = direcao(b + 2)
    valor = forca.NormalForceOrTorqueValue
    If forca.ForceType = 2 Then
        nome = "torque"
        valor = valor * Choose(forca.Unit + 1, 1#, 0.112984829, 0.0980665)
        eixo = EixoDaFace(carga)
    ElseIf forca.ForceType = 1 Then
        nome = "forca normal"
        valor = valor * Choose(forca.Unit + 1, 1#, 4.4482216153, 9.80665)
    Else
        nome = "forca"
        forca.GetForceComponentValues2 u1, u2, u3, v1, v2, v3
        If Not u1 Then v1 = 0
        If Not u2 Then v2 = 0
        If Not u3 Then v3 = 0
        valor = Sqr(v1 * v1 + v2 * v2 + v3 * v3) * Choose(forca.Unit + 1, 1#, 4.4482216153, 9.80665)
    End If
    LinhaDaCarga = nome & ";" & Num(valor) & ";" & Num(dx) & ";" & Num(dy) & ";" & Num(dz)
    For k = 0 To 2
        LinhaDaCarga = LinhaDaCarga & ";"
        If Tamanho(eixo) >= 3 Then LinhaDaCarga = LinhaDaCarga & Num(eixo(k))
    Next k
    Err.Clear
End Function

Function EixoDaFace(carga As CosmosWorksLib.CWLoadsAndRestraints) As Variant
    ' Um ponto do eixo da primeira face cilindrica da carga, em mm, na posicao da montagem.
    Dim face As SldWorks.Face2, superficie As SldWorks.Surface, entidade As SldWorks.Entity, componente As SldWorks.Component2
    Dim i As Long, tipo As Long, c As Variant, m As Variant, p(2) As Double, k As Long
    On Error Resume Next
    EixoDaFace = Empty
    For i = 0 To carga.EntityCount - 1
        Set face = Nothing: Set superficie = Nothing: Set componente = Nothing
        Set face = carga.GetEntityAt(i, tipo)
        If Not face Is Nothing Then Set superficie = face.GetSurface
        If Not superficie Is Nothing Then
            If superficie.IsCylinder Then
                c = superficie.CylinderParams
                For k = 0 To 2: p(k) = c(k): Next k
                Set entidade = face
                Set componente = entidade.GetComponent
                If Not componente Is Nothing Then
                    m = componente.Transform2.ArrayData
                    For k = 0 To 2: p(k) = c(0) * m(k) + c(1) * m(3 + k) + c(2) * m(6 + k) + m(9 + k): Next k
                End If
                EixoDaFace = Array(1000 * p(0), 1000 * p(1), 1000 * p(2))
                Exit Function
            End If
        End If
        Err.Clear
    Next i
End Function

Function PecasDoItem(item As Object) As String
    Dim carga As CosmosWorksLib.CWLoadsAndRestraints, entidade As SldWorks.Entity, componente As SldWorks.Component2, i As Long, tipo As Long, nome As String, lista As String
    On Error Resume Next
    Set carga = item
    For i = 0 To carga.EntityCount - 1
        Set entidade = Nothing: Set componente = Nothing
        Set entidade = carga.GetEntityAt(i, tipo)
        If Not entidade Is Nothing Then
            Set componente = entidade.GetComponent
            nome = ""
            If Not componente Is Nothing Then nome = Limpo(TextoDe(componente, "Name2"))
            If nome <> "" And InStr(", " & lista & ",", ", " & nome & ",") = 0 Then lista = lista & IIf(lista = "", "", ", ") & nome
        End If
        Err.Clear
    Next i
    PecasDoItem = lista
End Function

Function LinhaDoVinculo(item As Object) As String
    Dim vinculo As CosmosWorksLib.CWRestraint, tipo As Long, fator As Double
    Dim u1 As Boolean, u2 As Boolean, u3 As Boolean, v1 As Double, v2 As Double, v3 As Double
    On Error Resume Next
    LinhaDoVinculo = ";;;"
    Set vinculo = item
    tipo = vinculo.RestraintType
    fator = 1
    If tipo > 2 Then
        vinculo.GetTranslationComponentsValues2 u1, u2, u3, v1, v2, v3
        fator = Choose(vinculo.Unit + 1, 1#, 10#, 1000#, 25.4, 304.8)
    End If
    LinhaDoVinculo = tipo & ";" & IIf(u1, Num(v1 * fator), "") & ";" & IIf(u2, Num(v2 * fator), "") & ";" & IIf(u3, Num(v3 * fator), "")
    Err.Clear
End Function

Function TextoDaCurva(curva As Variant) As String
    ' "0:0 1:1 2:0": tempo e multiplicador.
    Dim k As Long, b As Long
    On Error Resume Next
    TextoDaCurva = ""
    If Tamanho(curva) < 3 Then Exit Function
    b = LBound(curva)
    For k = 1 To CLng(curva(b))
        TextoDaCurva = TextoDaCurva & IIf(k = 1, "", " ") & Num(curva(b + 2 * k - 1)) & ":" & Num(curva(b + 2 * k))
    Next k
    Err.Clear
End Function

Sub GravarInteracoes(arquivo As Integer, estudo As CosmosWorksLib.CWStudy)
    ' interacao;nome;global (1 ou 0);tipo;atrito. Tipos: 0 sem penetracao, 1 unida, 2 ajuste por contracao, 3 livre, 4 parede.
    Dim gerente As CosmosWorksLib.CWContactManager, par As CosmosWorksLib.CWContactSet, geral As CosmosWorksLib.CWContactComponent, i As Long, atrito As String
    On Error Resume Next
    Set gerente = estudo.ContactManager
    If gerente Is Nothing Then Exit Sub
    For i = 0 To gerente.ContactComponentCount - 1
        Set geral = Nothing
        Set geral = gerente.GetContactComponentAt(i)
        If Not geral Is Nothing Then
            If geral.State = 0 Then
                atrito = ""
                If geral.IncludeFriction2 Then atrito = Num(geral.FrictionValue)
                ' Aqui a ordem e outra: 0 unida, 1 livre, 2 sem penetracao.
                Print #arquivo, "interacao;" & Limpo(geral.ContactName) & ";" & IIf(geral.GlobalContact2, "1", "0") & ";" & Choose(geral.ContactComponentType + 1, 1, 3, 0) & ";" & atrito
            End If
        End If
        Err.Clear
    Next i
    For i = 0 To gerente.ContactSetCount - 1
        Set par = Nothing
        Set par = gerente.GetContactSetAt(i)
        If Not par Is Nothing Then
            If par.State = 0 Then
                atrito = ""
                If par.IncludeFriction2 Then atrito = Num(par.FrictionValue)
                Print #arquivo, "interacao;" & Limpo(par.ContactName) & ";0;" & par.ContactSetType & ";" & atrito
            End If
        End If
        Err.Clear
    Next i
End Sub

Sub GravarMateriais(arquivo As Integer, estudo As CosmosWorksLib.CWStudy)
    ' Um por material diferente: nome, E, Poisson, fy, fu e Et em SI. O que o material nao tem sai vazio.
    Dim solidos As Object, componente As Object, corpo As Object, material As Object
    Dim c As Long, k As Long, erro As Long, vistos As String, nome As String
    On Error Resume Next
    Set solidos = estudo.SolidManager
    If solidos Is Nothing Then Exit Sub
    For c = 0 To solidos.ComponentCount - 1
        Set componente = Nothing
        Set componente = solidos.GetComponentAt(c, erro)
        If Not componente Is Nothing Then
            For k = 0 To componente.SolidBodyCount - 1
                Set corpo = Nothing: Set material = Nothing
                Set corpo = componente.GetSolidBodyAt(k, erro)
                If Not corpo Is Nothing Then Set material = corpo.GetSolidBodyMaterial
                If Not material Is Nothing Then
                    nome = TextoDe(material, "MaterialName")
                    If InStr(vistos, "|" & nome & "|") = 0 Then
                        vistos = vistos & "|" & nome & "|"
                        Print #arquivo, "material;" & Replace(nome, ";", ",") & ";" & ValorDoMaterial(material, "EX") & ";" & _
                            ValorDoMaterial(material, "NUXY") & ";" & ValorDoMaterial(material, "SIGYLD") & ";" & _
                            ValorDoMaterial(material, "SIGXT") & ";" & ValorDoMaterial(material, "ETAN")
                    End If
                End If
                Err.Clear
            Next k
        End If
        Err.Clear
    Next c
    Anotar "Materiais: " & vistos
End Sub

Function ValorDoMaterial(material As Object, nome As String) As String
    Dim m As CosmosWorksLib.CWMaterial, v As Double, depende As Boolean
    On Error Resume Next
    ValorDoMaterial = ""
    Set m = material
    v = m.GetPropertyByName2(UNIDADES_SI, nome, depende)
    If Err.Number = 0 And v > 0 Then ValorDoMaterial = Cientifico(v)
    Anotar "  " & nome & " = " & Cientifico(v) & IIf(Err.Number = 0, "", " erro " & Err.Number)
    Err.Clear
End Function

Function Reacao(resultados As CosmosWorksLib.CWResults, etapa As Long, soma As Variant) As Variant
    ' Devolve a reacao de cada no; a soma do modelo volta no ultimo argumento.
    Dim nosComReacao As Variant, vazio As Variant, cada As Variant, erro As Long
    On Error Resume Next
    nosComReacao = resultados.GetReactionForcesAndMomentsWithSelections(etapa, Nothing, 0, vazio, soma, cada, erro)
    If Err.Number <> 0 Or erro <> 0 Or Not TemItens(soma) Then
        Err.Clear: erro = 0
        vazio = Array()
        nosComReacao = resultados.GetReactionForcesAndMomentsWithSelections(etapa, Nothing, 0, vazio, soma, cada, erro)
    End If
    Anotar "Reacao da etapa " & etapa & ": codigo " & erro & ", erro " & Err.Number & ", " & Tamanho(soma) & " valores" & AmostraDe(soma)
    Reacao = nosComReacao
    Err.Clear
End Function

Function FacesSelecionadas(modelo As SldWorks.ModelDoc2) As Variant
    ' Lidas antes de tudo: os pedidos ao Simulation podem limpar a selecao.
    Dim escolha As Object, lista() As Variant, n As Long, i As Long
    On Error Resume Next
    FacesSelecionadas = Empty
    Set escolha = modelo.SelectionManager
    For i = 1 To escolha.GetSelectedObjectCount2(-1)
        If escolha.GetSelectedObjectType3(i, -1) = 2 Then
            ReDim Preserve lista(n)
            Set lista(n) = escolha.GetSelectedObject6(i, -1)
            n = n + 1
        End If
    Next i
    If n > 0 Then FacesSelecionadas = lista
    Err.Clear
End Function

Sub GravarContato(arquivo As Integer, resultados As CosmosWorksLib.CWResults, etapa As Long, facesEscolhidas As Variant)
    ' Uma face por pedido: Fx, Fy, Fz e resultante da forca normal e a resultante do atrito.
    Dim i As Long, uma As Variant, lidas As Variant, atrito As Variant, erro As Long, b As Long, linha As String
    On Error Resume Next
    If Not TemItens(facesEscolhidas) Then Exit Sub
    For i = LBound(facesEscolhidas) To UBound(facesEscolhidas)
        uma = Array(facesEscolhidas(i))
        erro = 0
        lidas = Empty
        lidas = resultados.GetContactForcesAndFriction(etapa, Nothing, uma, FORCA_NORMAL, UNIDADES_SI, erro)
        Anotar "Contato da face " & (i + 1) & ", etapa " & etapa & ": codigo " & erro & ", erro " & Err.Number & AmostraDe(lidas)
        If Tamanho(lidas) >= 4 And erro = 0 Then
            b = LBound(lidas)
            linha = "contato;" & etapa & ";Face " & (i + 1) & ";" & Num(lidas(b)) & ";" & Num(lidas(b + 1)) & ";" & _
                Num(lidas(b + 2)) & ";" & Num(lidas(b + 3)) & ";"
            atrito = Empty
            atrito = resultados.GetContactForcesAndFriction(etapa, Nothing, uma, FORCA_DE_ATRITO, UNIDADES_SI, erro)
            If Tamanho(atrito) >= 4 And erro = 0 Then linha = linha & Num(atrito(LBound(atrito) + 3))
            Print #arquivo, linha
        End If
        Err.Clear
    Next i
End Sub

Function Conector(resultados As CosmosWorksLib.CWResults, etapa As Long, nome As String) As Variant
    Dim erro As Long, lidos As Variant
    On Error Resume Next
    Conector = Empty
    lidos = resultados.GetConnectorForces2(etapa, nome, UNIDADES_SI, erro)
    If Err.Number = 0 And erro = 0 Then Conector = lidos
    If TemItens(lidos) Then Anotar "Conector " & nome & " etapa " & etapa & ": codigo " & erro & AmostraDe(lidos)
    Err.Clear
End Function

' ---------------------------------------------------------------------------------- fadiga

Sub ExportarFadiga(swApp As SldWorks.SldWorks, modelo As SldWorks.ModelDoc2, gerente As CosmosWorksLib.CWStudyManager, _
    estudo As CosmosWorksLib.CWStudy, pasta As String)
    ' A aba ativa e a da fadiga e o estudo associado esta sem resultados: sai so a fadiga, com a malha dele.
    Dim dono As CosmosWorksLib.CWStudy, malha As CosmosWorksLib.CWMesh, associados As String
    Dim nomeDoModelo As String, configuracao As String, base As String, resumo As String, inicio As Single
    inicio = Timer
    etapaDoTrabalho = "achar o estudo associado a fadiga"
    associados = AssociadosDe(estudo)
    Anotar "Estudo de fadiga " & estudo.Name & ", associado a " & associados
    Set dono = EstudoDaMalha(gerente, associados)
    If dono Is Nothing Then MsgBox "Nenhum estudo do modelo tem malha. Rode o estudo associado a fadiga e tente de novo.", vbExclamation: Exit Sub
    If estudo.Results Is Nothing Then MsgBox "O estudo " & estudo.Name & " nao tem resultados: use Executar antes.", vbExclamation: Exit Sub
    Set malha = dono.Mesh
    nomeDoModelo = SemExtensao(modelo.GetPathName)
    configuracao = TextoDe(modelo.ConfigurationManager.ActiveConfiguration, "Name")
    base = NomeDeArquivo(nomeDoModelo & "-" & estudo.Name)

    etapaDoTrabalho = "ler a malha"
    Avisar swApp, "GBEnger: malha do estudo " & dono.Name
    LerNos modelo, malha
    LerElementos malha
    etapaDoTrabalho = "montar a superficie da malha"
    MontarSuperficie
    etapaDoTrabalho = "separar as pecas"
    LerPecas modelo, dono
    SepararPecas

    etapaDoTrabalho = "criar a pasta dos arquivos"
    pasta = Left(modelo.GetPathName, InStrRev(modelo.GetPathName, "\")) & base & "-resultados"
    If Dir(pasta, vbDirectory) = "" Then MkDir pasta
    pasta = pasta & "\"

    etapaDoTrabalho = "exportar a fadiga"
    resumo = GravarFadiga(swApp, modelo, estudo, dono, malha, pasta & base, nomeDoModelo, configuracao, associados)
    Avisar swApp, ""
    GravarTexto pasta & "diagnostico.txt", diagnostico & problemas & "Tempo: " & Format(Timer - inicio, "0") & " s"
    MsgBox IIf(resumo = "", "A fadiga nao saiu.", "Fadiga: " & resumo & ".") & vbCrLf & vbCrLf & pasta & vbCrLf & vbCrLf & _
        "Envie os arquivos desta pasta na tela Resultados do SolidWorks, junto com a pasta do estudo " & dono.Name & "." & _
        IIf(problemas = "", "", vbCrLf & vbCrLf & "Atencao:" & vbCrLf & problemas), IIf(resumo = "", vbExclamation, vbInformation)
End Sub

Function FadigasDoEstudo(swApp As SldWorks.SldWorks, modelo As SldWorks.ModelDoc2, gerente As CosmosWorksLib.CWStudyManager, _
    estudo As CosmosWorksLib.CWStudy, malha As CosmosWorksLib.CWMesh, pasta As String, nomeDoModelo As String, configuracao As String) As String
    ' Os estudos de fadiga que usam o estudo exportado saem na mesma pasta. A malha ja esta lida.
    Dim fadiga As CosmosWorksLib.CWStudy, i As Long, associados As String, resumo As String
    On Error Resume Next
    FadigasDoEstudo = ""
    For i = 0 To gerente.StudyCount - 1
        Set fadiga = Nothing
        Set fadiga = gerente.GetStudy(i)
        If Not fadiga Is Nothing Then
            If fadiga.AnalysisType = ESTUDO_DE_FADIGA Then
                associados = AssociadosDe(fadiga)
                Anotar "Estudo de fadiga " & fadiga.Name & ", associado a " & associados
                If InStr("|" & associados & "|", "|" & Limpo(estudo.Name) & "|") > 0 Then
                    Avisar swApp, "GBEnger: fadiga " & fadiga.Name
                    resumo = ""
                    Err.Clear
                    resumo = GravarFadiga(swApp, modelo, fadiga, estudo, malha, pasta & NomeDeArquivo(nomeDoModelo & "-" & fadiga.Name), _
                        nomeDoModelo, configuracao, associados)
                    If Err.Number <> 0 Then
                        Problema "A fadiga " & fadiga.Name & " parou: " & Err.Description
                        Close
                    End If
                    If resumo <> "" Then FadigasDoEstudo = FadigasDoEstudo & IIf(FadigasDoEstudo = "", "", "; ") & resumo
                End If
            End If
        End If
        Err.Clear
    Next i
End Function

Function AssociadosDe(estudo As CosmosWorksLib.CWStudy) As String
    ' Os estudos dos eventos de fadiga, separados por barra vertical.
    Dim opcoes As Object, evento As Object, i As Long, k As Long, n As Long, nomes As Variant, escalas As Variant, passos As Variant, nome As String, lista As String
    On Error Resume Next
    AssociadosDe = ""
    Set opcoes = estudo.FatigueStudyOptions
    If opcoes Is Nothing Then Exit Function
    n = opcoes.LoadingEventCount
    For i = 0 To n - 1
        Set evento = EventoDaFadiga(opcoes, i)
        If Not evento Is Nothing Then
            nomes = Empty
            evento.GetStudyAssociationData nomes, escalas, passos
            For k = 0 To Tamanho(nomes) - 1
                nome = Limpo(CStr(nomes(LBound(nomes) + k)))
                If nome <> "" And InStr("|" & lista & "|", "|" & nome & "|") = 0 Then lista = lista & IIf(lista = "", "", "|") & nome
            Next k
        End If
        Err.Clear
    Next i
    AssociadosDe = lista
End Function

Function EventoDaFadiga(opcoes As Object, i As Long) As Object
    Dim erro As Long
    On Error Resume Next
    Set EventoDaFadiga = Nothing
    Set EventoDaFadiga = opcoes.GetFatigueEvent(i, erro)
    If Err.Number <> 0 Or erro <> 0 Then Anotar "GetFatigueEvent " & i & ": codigo " & erro & ", erro " & Err.Number & " " & Err.Description
    Err.Clear
End Function

Function AssociadoComResultados(gerente As CosmosWorksLib.CWStudyManager, associados As String) As CosmosWorksLib.CWStudy
    ' O primeiro estudo dos eventos que tem malha e resultados. Os outros precisam de uma rodada na aba deles.
    Dim item As CosmosWorksLib.CWStudy, i As Long, nosDele As Long, etapasDele As Long
    On Error Resume Next
    Set AssociadoComResultados = Nothing
    For i = 0 To gerente.StudyCount - 1
        Set item = Nothing
        nosDele = 0: etapasDele = 0
        Set item = gerente.GetStudy(i)
        If Not item Is Nothing Then
            If item.AnalysisType <> ESTUDO_DE_FADIGA And InStr("|" & associados & "|", "|" & Limpo(item.Name) & "|") > 0 Then
                Err.Clear
                nosDele = item.Mesh.NodeCount
                If Not item.Results Is Nothing Then etapasDele = 1
                If nosDele > 0 And etapasDele > 0 Then
                    If AssociadoComResultados Is Nothing Then
                        Set AssociadoComResultados = item
                    Else
                        Problema "A fadiga usa tambem o estudo " & item.Name & ": rode a macro na aba dele."
                    End If
                End If
            End If
        End If
        Err.Clear
    Next i
End Function

Function EstudoDaMalha(gerente As CosmosWorksLib.CWStudyManager, associados As String) As CosmosWorksLib.CWStudy
    ' O estudo associado; sem malha nele, o primeiro do modelo que tenha uma.
    Dim item As CosmosWorksLib.CWStudy, i As Long, volta As Long, nosDele As Long
    On Error Resume Next
    Set EstudoDaMalha = Nothing
    For volta = 1 To 2
        For i = 0 To gerente.StudyCount - 1
            Set item = Nothing
            nosDele = 0
            Set item = gerente.GetStudy(i)
            If Not item Is Nothing Then nosDele = item.Mesh.NodeCount
            Err.Clear
            If nosDele > 0 Then
                If volta = 2 Or InStr("|" & associados & "|", "|" & Limpo(item.Name) & "|") > 0 Then
                    If volta = 2 Then Problema "O estudo associado a fadiga esta sem malha: usei a do estudo " & item.Name & "."
                    Set EstudoDaMalha = item
                    Exit Function
                End If
            End If
        Next i
    Next volta
End Function

Function GravarFadiga(swApp As SldWorks.SldWorks, modelo As SldWorks.ModelDoc2, estudo As CosmosWorksLib.CWStudy, dono As CosmosWorksLib.CWStudy, _
    malha As CosmosWorksLib.CWMesh, caminho As String, nomeDoModelo As String, configuracao As String, associados As String) As String
    ' Devolve o resumo para o aviso final; vazio quando o estudo nao tem resultados.
    Dim resultados As CosmosWorksLib.CWResults, extremos(3) As Variant, vieram(3) As Long, faces As Variant, c As Long, total As Long, algum As Boolean
    GravarFadiga = ""
    Set resultados = estudo.Results
    If Not resultados Is Nothing Then
        For c = 0 To 3
            extremos(c) = ExtremosDaFadiga(resultados, c)
            If TemItens(extremos(c)) Then algum = True
        Next c
    End If
    If Not algum Then
        Problema "A fadiga " & estudo.Name & " nao devolveu resultados. Clique na aba dela, use Executar e rode a macro de novo."
        Exit Function
    End If
    ReDim valorDaFadiga(3, nos)
    ReDim temFadiga(3, nos)
    faces = FacesDoModelo(modelo)
    For c = 0 To 3
        If TemItens(extremos(c)) Then vieram(c) = LerFadiga(swApp, resultados, malha, faces, c, extremos(c))
        total = total + vieram(c)
    Next c
    If total > 0 Then
        GravarCampoDaFadiga caminho & "-fadiga.csv", nomeDoModelo, estudo.Name, configuracao, associados, vieram
    Else
        Problema "Da fadiga " & estudo.Name & " sairam so o menor e o maior valor. Para ver a vida na peca: plotagem de vida > Sonda > faces > Salvar."
    End If
    GravarDadosDaFadiga estudo, dono, caminho & "-dados.csv", nomeDoModelo, configuracao, associados, extremos
    GravarFadiga = estudo.Name
    If TemItens(extremos(0)) Then GravarFadiga = GravarFadiga & ", menor vida " & Num(Int(extremos(0)(LBound(extremos(0)) + 1))) & " ciclos"
    If TemItens(extremos(1)) Then GravarFadiga = GravarFadiga & ", maior dano " & Num(Round(extremos(1)(LBound(extremos(1)) + 3), 4))
End Function

Function ExtremosDaFadiga(resultados As CosmosWorksLib.CWResults, componente As Long) As Variant
    ' no do menor, menor, no do maior, maior: no modelo inteiro.
    Dim erro As Long, lidos As Variant
    On Error Resume Next
    ExtremosDaFadiga = Empty
    lidos = resultados.GetMinMaxFatigue(componente, erro)
    If Err.Number = 0 And erro = 0 And Tamanho(lidos) >= 4 Then ExtremosDaFadiga = lidos
    Anotar "Fadiga " & NomeDaFadiga(componente) & ": GetMinMaxFatigue codigo " & erro & ", erro " & Err.Number & " " & Err.Description & AmostraDe(lidos)
    Err.Clear
End Function

Function NomeDaFadiga(componente As Long) As String
    NomeDaFadiga = Choose(componente + 1, "vida", "dano", "fator", "biaxialidade")
End Function

Function FacesDoModelo(modelo As SldWorks.ModelDoc2) As Variant
    ' Todas as faces solidas. A API so devolve a fadiga por face.
    Dim o As Object, item As Object, lista() As Variant, n As Long, i As Long, itens As Variant, info As Variant
    On Error Resume Next
    FacesDoModelo = Empty
    Set o = modelo
    If modelo.GetType = 2 Then
        itens = o.GetComponents(False)
        For i = 0 To Tamanho(itens) - 1
            Set item = itens(LBound(itens) + i)
            JuntarFaces item.GetBodies3(0, info), lista, n
            Err.Clear
        Next i
    Else
        JuntarFaces o.GetBodies2(0, False), lista, n
    End If
    Anotar "Faces do modelo: " & n
    If n > 0 Then FacesDoModelo = lista
    Err.Clear
End Function

Sub JuntarFaces(corpos As Variant, lista() As Variant, n As Long)
    Dim corpo As Object, i As Long, k As Long, dele As Variant
    On Error Resume Next
    For i = 0 To Tamanho(corpos) - 1
        Set corpo = corpos(LBound(corpos) + i)
        dele = Empty
        dele = corpo.GetFaces()
        For k = 0 To Tamanho(dele) - 1
            ReDim Preserve lista(n)
            Set lista(n) = dele(LBound(dele) + k)
            n = n + 1
        Next k
        Err.Clear
    Next i
End Sub

Function LerFadiga(swApp As SldWorks.SldWorks, resultados As CosmosWorksLib.CWResults, malha As CosmosWorksLib.CWMesh, faces As Variant, _
    componente As Long, extremos As Variant) As Long
    ' Quantos nos receberam o valor. Primeiro todas as faces num pedido so; se nao der para ler, uma por uma.
    Dim i As Long, k As Long, q As Long, n As Long, b As Long, v As Double, uma As Variant, bate As Boolean
    LerFadiga = 0
    If Not TemItens(faces) Then Exit Function
    b = LBound(faces)
    n = GuardarFadiga(FadigaDasFaces(resultados, componente, faces, True), componente, Empty)
    If n = 0 Then
        For i = 0 To Tamanho(faces) - 1
            If i = 8 And n = 0 Then Exit For
            If i Mod 10 = 0 Then Avisar swApp, "GBEnger: " & NomeDaFadiga(componente) & " na face " & (i + 1) & " de " & Tamanho(faces): DoEvents
            uma = Array(faces(b + i))
            n = n + GuardarFadiga(FadigaDasFaces(resultados, componente, uma, i < 3), componente, NosDeUmaFace(malha, uma))
        Next i
    End If
    If n = 0 Then Exit Function
    n = 0
    For i = 1 To nos
        If temFadiga(componente, i) Then n = n + 1
    Next i
    ' A prova de que a lista foi lida na ordem certa: o menor e o maior do modelo, no mesmo no.
    bate = True
    For k = 0 To 2 Step 2
        q = CLng(extremos(LBound(extremos) + k))
        v = CDbl(extremos(LBound(extremos) + k + 1))
        If q >= 1 And q <= nos Then
            If temFadiga(componente, q) Then
                Anotar "  no " & q & ": extremo " & Cientifico(v) & ", na face " & Cientifico(valorDaFadiga(componente, q))
                If Abs(valorDaFadiga(componente, q) - v) > 0.01 * Abs(v) + 0.000001 Then bate = False
            Else
                Anotar "  no " & q & " do extremo " & Cientifico(v) & " fora das faces lidas"
            End If
        End If
    Next k
    If Not bate Then
        Problema "O campo de " & NomeDaFadiga(componente) & " nao bateu com o extremo do modelo e ficou de fora. Mande o diagnostico.txt."
        For i = 1 To nos: temFadiga(componente, i) = False: Next i
        Exit Function
    End If
    Anotar "  " & NomeDaFadiga(componente) & " em " & n & " nos"
    LerFadiga = n
End Function

Function FadigaDasFaces(resultados As CosmosWorksLib.CWResults, componente As Long, faces As Variant, mostrar As Boolean) As Variant
    Dim erro As Long, lidos As Variant
    On Error Resume Next
    FadigaDasFaces = Empty
    lidos = resultados.GetFatigueForEntities(componente, faces, erro)
    If Err.Number = 0 And TemItens(lidos) Then FadigaDasFaces = lidos
    If mostrar Or Err.Number <> 0 Then
        Anotar "Fadiga " & NomeDaFadiga(componente) & " em " & Tamanho(faces) & " face(s): codigo " & erro & ", erro " & Err.Number & " " & _
            Err.Description & ", " & Tamanho(lidos) & " valores" & AmostraDe(lidos)
    End If
    Err.Clear
End Function

Function NosDeUmaFace(malha As CosmosWorksLib.CWMesh, uma As Variant) As Variant
    ' 4 por no: numero, X, Y e Z.
    Dim quantos As Long
    On Error Resume Next
    NosDeUmaFace = Empty
    NosDeUmaFace = malha.GetNodeDataFromEntity(uma(LBound(uma)), quantos)
    Err.Clear
End Function

Function GuardarFadiga(lista As Variant, componente As Long, daFace As Variant) As Long
    ' A ajuda da API nao diz a ordem da lista. Aceita pares (no, valor), com ou sem a contagem na frente, e a
    ' lista so de valores, na ordem dos nos da face. O que nao for reconhecido fica de fora.
    Dim n As Long, b As Long, k As Long, inicio As Long, q As Long, f As Long, pares As Boolean
    GuardarFadiga = 0
    n = Tamanho(lista)
    If n = 0 Then Exit Function
    b = LBound(lista)
    For inicio = 0 To 1
        If n - inicio >= 2 And (n - inicio) Mod 2 = 0 Then
            pares = True
            For k = b + inicio To b + n - 1 Step 2
                If Not NoDaMalha(lista(k)) Then pares = False: Exit For
            Next k
            If pares And n - inicio >= 4 Then pares = (lista(b + inicio) <> lista(b + inicio + 2))
            If pares Then
                For k = b + inicio To b + n - 1 Step 2
                    q = CLng(lista(k))
                    valorDaFadiga(componente, q) = CDbl(lista(k + 1))
                    temFadiga(componente, q) = True
                    GuardarFadiga = GuardarFadiga + 1
                Next k
                Exit Function
            End If
        End If
    Next inicio
    If Tamanho(daFace) = 0 Or Tamanho(daFace) <> 4 * n Then Exit Function
    f = LBound(daFace)
    For k = 0 To n - 1
        If NoDaMalha(daFace(f + 4 * k)) Then
            q = CLng(daFace(f + 4 * k))
            valorDaFadiga(componente, q) = CDbl(lista(b + k))
            temFadiga(componente, q) = True
            GuardarFadiga = GuardarFadiga + 1
        End If
    Next k
End Function

Function NoDaMalha(valor As Variant) As Boolean
    ' A face traz tambem os nos do meio das arestas, que nao sao cantos dos triangulos da superficie.
    NoDaMalha = False
    If valor < 1 Or valor > nos Then Exit Function
    NoDaMalha = (valor = Int(valor))
End Function

Sub CabecalhoDaFadiga(arquivo As Integer, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, associados As String)
    Print #arquivo, "Nome do modelo: " & nomeDoModelo
    Print #arquivo, "Nome do estudo: " & nomeDoEstudo & "(-" & configuracao & "-)"
    Print #arquivo, "Tipo de plotagem: Fadiga - macro exportar_resultados_fea " & VERSAO_DA_MACRO
    Print #arquivo, "Estudos associados: " & associados
End Sub

Sub GravarCampoDaFadiga(caminho As String, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, associados As String, vieram() As Long)
    ' Uma linha por no da superficie. O dano sai como a API devolve: o programa descobre se e fracao ou porcentagem.
    Dim arquivo As Integer, i As Long, c As Long, linha As String, algum As Boolean
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, "Data: " & Format(Now, "dd/mm/yyyy hh:nn")
    CabecalhoDaFadiga arquivo, nomeDoModelo, nomeDoEstudo, configuracao, associados
    Print #arquivo, "Tipo de resultado: varios"
    Print #arquivo, ""
    linha = "No"
    For c = 0 To 3
        If vieram(c) > 0 Then linha = linha & ";" & Choose(c + 1, "Vida (ciclos)", "Dano", "Fator de carga", "Biaxialidade")
    Next c
    Print #arquivo, linha & ";X (mm);Y (mm);Z (mm);Componente"
    For i = 1 To nos
        linha = CStr(i)
        algum = False
        For c = 0 To 3
            If vieram(c) > 0 Then
                linha = linha & ";"
                If temFadiga(c, i) Then linha = linha & Replace(Curto(valorDaFadiga(c, i)), ".", ","): algum = True
            End If
        Next c
        If algum Then Print #arquivo, linha & ";" & Num(x(i)) & ";" & Num(y(i)) & ";" & Num(z(i)) & ";" & nomeDaPeca(pecaDoNo(i))
    Next i
    Close #arquivo
End Sub

Sub GravarDadosDaFadiga(estudo As CosmosWorksLib.CWStudy, dono As CosmosWorksLib.CWStudy, caminho As String, nomeDoModelo As String, _
    configuracao As String, associados As String, extremos() As Variant)
    Dim arquivo As Integer, c As Long, k As Long, b As Long, linha As String
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, "Dados do estudo do SolidWorks Simulation"
    CabecalhoDaFadiga arquivo, nomeDoModelo, estudo.Name, configuracao, associados
    Print #arquivo, ""
    GravarEventos arquivo, estudo
    If GravarCurvasSN(arquivo, estudo) = 0 Then
        If GravarCurvasSN(arquivo, dono) = 0 Then Problema "A curva S-N do material nao veio: informe a curva na Analise de fadiga do programa."
    End If
    For c = 0 To 3
        If TemItens(extremos(c)) Then
            b = LBound(extremos(c))
            linha = "fadiga_extremo;" & NomeDaFadiga(c)
            For k = 0 To 3: linha = linha & ";" & Replace(Curto(extremos(c)(b + k)), ".", ","): Next k
            Print #arquivo, linha
        End If
    Next c
    Close #arquivo
End Sub

Sub GravarEventos(arquivo As Integer, estudo As CosmosWorksLib.CWStudy)
    ' fadiga;tensao alternada 0-2;tensao media 0-3;Kf;interacao entre eventos 0-1;ciclos da vida infinita
    ' evento;nome;tipo 0-4;R;ciclos;repeticoes. Tipo 4: amplitude variavel, com a historia da carga.
    ' evento_estudo;evento;estudo;escala;etapa
    Dim opcoes As Object, evento As Object, i As Long, k As Long, n As Long, ligada As Boolean, ciclos As Double, infinita As String
    Dim nome As String, tipo As String, quantos As String, historia As Variant, qual As Long, passo As Double, nomes As Variant, escalas As Variant, passos As Variant
    On Error Resume Next
    Set opcoes = estudo.FatigueStudyOptions
    If opcoes Is Nothing Then Exit Sub
    Err.Clear
    opcoes.GetInfiniteLifeSettings2 ligada, ciclos
    If Err.Number = 0 And ligada Then infinita = Num(ciclos)
    Anotar "Vida infinita: " & ligada & " " & Num(ciclos) & ", erro " & Err.Number
    Err.Clear
    Print #arquivo, "fadiga;" & NumeroDe(opcoes, "ComputingAlternatingStressOption") & ";" & NumeroDe(opcoes, "MeanStressCorrectionOption") & ";" & _
        NumeroDe(opcoes, "FatigueStrengthReductionFactor") & ";" & NumeroDe(opcoes, "ConstantAmplitudeEventInteractionOption") & ";" & infinita
    n = opcoes.LoadingEventCount
    Anotar "Eventos de fadiga: " & n
    For i = 0 To n - 1
        Set evento = EventoDaFadiga(opcoes, i)
        If Not evento Is Nothing Then
            nome = Limpo(TextoDe(evento, "Name"))
            tipo = NumeroDe(evento, "LoadingType")
            quantos = NumeroDe(evento, "Cycles2")
            If quantos = "" Then quantos = NumeroDe(evento, "Cycles")
            historia = Empty
            historia = evento.GetLoadHistoryCurve(qual, passo)
            If Tamanho(historia) >= 5 Then tipo = "4": quantos = ""
            Err.Clear
            Print #arquivo, "evento;" & nome & ";" & tipo & ";" & NumeroDe(evento, "LoadingRatio") & ";" & quantos & ";" & NumeroDe(evento, "NoOfRepeats")
            Anotar "Evento " & nome & ": tipo " & tipo & ", R " & NumeroDe(evento, "LoadingRatio") & ", ciclos " & quantos & ", historia " & Tamanho(historia)
            nomes = Empty: escalas = Empty: passos = Empty
            evento.GetStudyAssociationData nomes, escalas, passos
            For k = 0 To Tamanho(nomes) - 1
                Print #arquivo, "evento_estudo;" & nome & ";" & Limpo(CStr(nomes(LBound(nomes) + k))) & ";" & ItemDe(escalas, k) & ";" & ItemDe(passos, k)
            Next k
        End If
        Err.Clear
    Next i
End Sub

Function ItemDe(lista As Variant, k As Long) As String
    On Error Resume Next
    ItemDe = ""
    If k < Tamanho(lista) Then ItemDe = Num(lista(LBound(lista) + k))
    Err.Clear
End Function

Function GravarCurvasSN(arquivo As Integer, estudo As CosmosWorksLib.CWStudy) As Long
    ' curva_sn;material;fonte (0 usuario, 1 ASME austenitico, 2 ASME carbono, 3 equacao);R;ciclos:tensao ciclos:tensao ...
    Dim solidos As Object, componente As Object, corpo As Object, material As CosmosWorksLib.CWMaterial
    Dim c As Long, k As Long, i As Long, n As Long, erro As Long, fonte As Long, razao As Double, curva As Variant, pontos As String, antes As String
    Dim vistos As String, nome As String
    On Error Resume Next
    GravarCurvasSN = 0
    Set solidos = estudo.SolidManager
    If solidos Is Nothing Then Exit Function
    For c = 0 To solidos.ComponentCount - 1
        Set componente = Nothing
        Set componente = solidos.GetComponentAt(c, erro)
        If Not componente Is Nothing Then
            For k = 0 To componente.SolidBodyCount - 1
                Set corpo = Nothing: Set material = Nothing
                Set corpo = componente.GetSolidBodyAt(k, erro)
                If Not corpo Is Nothing Then Set material = corpo.GetSolidBodyMaterial
                If Not material Is Nothing Then
                    nome = Limpo(material.MaterialName)
                    If InStr(vistos, "|" & nome & "|") = 0 Then
                        vistos = vistos & "|" & nome & "|"
                        Err.Clear
                        fonte = -1
                        fonte = material.SNCurveSource
                        Anotar "Curva S-N de " & nome & ": fonte " & fonte & ", erro " & Err.Number
                        antes = ""
                        For i = 0 To 9
                            curva = Empty: razao = 0: Err.Clear
                            curva = material.GetFatigueSNCurve(i, razao)
                            pontos = TextoDaCurva(curva)
                            If i = 0 Then Anotar "  GetFatigueSNCurve: erro " & Err.Number & ", R " & Num(razao) & ", " & Tamanho(curva) & " valores" & AmostraDe(curva)
                            If pontos = "" Or pontos = antes Then Exit For
                            antes = pontos
                            Print #arquivo, "curva_sn;" & nome & ";" & fonte & ";" & Num(razao) & ";" & pontos
                            n = n + 1
                        Next i
                        If antes = "" And fonte > 0 Then Print #arquivo, "curva_sn;" & nome & ";" & fonte & ";;": n = n + 1
                    End If
                End If
                Err.Clear
            Next k
        End If
        Err.Clear
    Next c
    GravarCurvasSN = n
End Function

' ---------------------------------------------------------------------------------- apoio

Function TextoDe(objeto As Object, propriedade As String) As String
    On Error Resume Next
    TextoDe = ""
    TextoDe = CStr(CallByName(objeto, propriedade, VbGet))
    Err.Clear
End Function

Function NumeroDe(objeto As Object, propriedade As String) As String
    On Error Resume Next
    NumeroDe = ""
    NumeroDe = Num(CallByName(objeto, propriedade, VbGet))
    Err.Clear
End Function

Sub GravarTexto(caminho As String, texto As String)
    Dim arquivo As Integer
    On Error Resume Next
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, texto
    Close #arquivo
    Err.Clear
End Sub

Sub Anotar(texto As String)
    diagnostico = diagnostico & texto & vbCrLf
End Sub

Sub Problema(texto As String)
    problemas = problemas & "- " & texto & vbCrLf
End Sub

Function TemItens(lista As Variant) As Boolean
    On Error Resume Next
    TemItens = False
    If IsArray(lista) Then TemItens = (UBound(lista) >= LBound(lista))
End Function

Function Tamanho(lista As Variant) As Long
    Tamanho = 0
    If TemItens(lista) Then Tamanho = UBound(lista) - LBound(lista) + 1
End Function

Function SemExtensao(caminho As String) As String
    SemExtensao = Mid(caminho, InStrRev(caminho, "\") + 1)
    If InStrRev(SemExtensao, ".") > 1 Then SemExtensao = Left(SemExtensao, InStrRev(SemExtensao, ".") - 1)
End Function

Function NomeDeArquivo(ByVal texto As String) As String
    Dim c As Variant
    For Each c In Array("\", "/", ":", "*", "?", """", "<", ">", "|")
        texto = Replace(texto, CStr(c), "_")
    Next c
    NomeDeArquivo = texto
End Function

Function Num(valor As Variant) As String
    ' Virgula decimal sempre, com 6 casas e sem separador de milhar.
    If IsEmpty(valor) Or IsNull(valor) Then Exit Function
    Num = Replace(Format(CDbl(valor), "0.######"), ".", ",")
    If Right(Num, 1) = "," Then Num = Left(Num, Len(Num) - 1)
End Function

Function Cientifico(valor As Variant) As String
    On Error Resume Next
    Cientifico = Replace(Format(CDbl(valor), "0.00000E+00"), ".", ",")
End Function

Function Curto(valor As Variant) As String
    ' Sete algarismos, com ponto: bem mais rapido que Format. Quem grava a linha troca o ponto por virgula.
    Curto = LTrim(Str(CSng(valor)))
End Function

Function Limpo(ByVal texto As String) As String
    Limpo = Trim(Replace(Replace(Replace(texto, ";", ","), vbCr, " "), vbLf, " "))
End Function
