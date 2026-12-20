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
' Saem numa pasta nova ao lado do modelo (<modelo>-<estudo>-resultados). Envie a pasta toda:
' - <modelo>.stl: a superficie da MALHA, com os mesmos nos dos resultados (dispensa o STL manual);
' - <modelo>-<estudo>-etapa-<n>.csv: tensao (VON, P1, P2, P3 e componentes), deformacao equivalente
'   total (ESTRN) e deslocamentos, em cada no da superficie e nos nos internos mais solicitados;
' - <modelo>-<estudo>-dados.csv: material, malha, tempo e reacao de cada etapa (soma e por no), esforcos
'   dos pinos, parafusos e outros conectores e a forca de contato das faces selecionadas;
' - diagnostico.txt: o que cada chamada devolveu. Mande este arquivo se algo der errado.
'
' A deformacao PLASTICA nao existe na API do Simulation: continua pela plotagem de deformacao, tipo
' Plastica > Sonda > Salvar. Envie o CSV dela junto.
'
' Robustez: o que nao responder fica de fora e aparece no aviso final; o resto sai normalmente. Os
' numeros saem com virgula decimal, qualquer que seja a configuracao do Windows.
Option Explicit

Const VERSAO_DA_MACRO As String = "v1"
Const MALHA_NODAL As Long = 0
Const PASCAL As Long = 0        ' swsStrengthUnitPascal
Const MILIMETRO As Long = 0     ' swsLinearUnitMillimeters
Const UNIDADES_SI As Long = 0   ' swsUnitSI / swsUnitSystemSI
Const FORCA_NORMAL As Long = 0   ' swsNForceTypeNormal
Const FORCA_DE_ATRITO As Long = 1 ' swsNForceTypeFriction
Const VON As Long = 9           ' posicao do von Mises: SX SY SZ TXY TYZ TXZ P1 P2 P3 VON INT
Const ESTRN As Long = 6         ' posicao do ESTRN: EPSX EPSY EPSZ GMXY GMYZ GMXZ ESTRN ...

Dim etapaDoTrabalho As String
Dim diagnostico As String
Dim problemas As String

Sub main()
    Dim swApp As SldWorks.SldWorks
    Dim modelo As SldWorks.ModelDoc2
    Dim suplemento As CosmosWorksLib.CwAddincallback
    Dim simulation As CosmosWorksLib.COSMOSWORKS
    Dim documento As CosmosWorksLib.CWModelDoc
    Dim gerente As CosmosWorksLib.CWStudyManager
    Dim estudo As CosmosWorksLib.CWStudy
    Dim resultados As CosmosWorksLib.CWResults
    Dim malha As CosmosWorksLib.CWMesh
    Dim pasta As String, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, base As String
    Dim ligacoes As Variant, tempos As Variant, etapas() As Long, quantas As Long
    Dim x() As Double, y() As Double, z() As Double, naSuperficie() As Boolean
    Dim facesEscolhidas As Variant
    Dim nos As Long, ultima As Long, triangulos As Long, gravados As Long, i As Long, erro As Long
    Dim inicio As Single

    On Error GoTo Falha
    Close
    diagnostico = "Macro exportar_resultados_fea " & VERSAO_DA_MACRO & " - " & Format(Now, "dd/mm/yyyy hh:nn") & vbCrLf
    problemas = ""
    inicio = Timer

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
    quantas = EscolherEtapas(ultima, etapas)
    If quantas = 0 Then Exit Sub

    etapaDoTrabalho = "ler a malha"
    nos = malha.NodeCount
    erro = 0
    ligacoes = malha.GetConnectivity(erro)
    Anotar "Malha: " & nos & " nos; GetConnectivity codigo " & erro & ", " & Tamanho(ligacoes) & " valores"
    If nos < 1 Then MsgBox "A malha do estudo veio vazia. Rode o estudo de novo e tente outra vez.", vbExclamation: Exit Sub
    ReDim naSuperficie(1 To nos)
    If Not MarcarSuperficie(ligacoes, naSuperficie) Then
        Problema "A superficie da malha nao veio: exporte o STL a mao. Os CSV saem com todos os nos."
        For i = 1 To nos: naSuperficie(i) = True: Next i
        ligacoes = Empty
    End If
    LerNos modelo, malha, nos, x, y, z

    etapaDoTrabalho = "criar a pasta dos arquivos"
    pasta = Left(modelo.GetPathName, InStrRev(modelo.GetPathName, "\")) & base & "-resultados"
    If Dir(pasta, vbDirectory) = "" Then MkDir pasta
    pasta = pasta & "\"

    etapaDoTrabalho = "gravar a superficie da malha"
    If TemItens(ligacoes) Then triangulos = GravarSTL(pasta & NomeDeArquivo(nomeDoModelo) & ".stl", ligacoes, x, y, z)

    For i = 0 To quantas - 1
        etapaDoTrabalho = "exportar a etapa " & etapas(i)
        If GravarEtapa(resultados, pasta & base & "-etapa-" & etapas(i) & ".csv", nomeDoModelo, nomeDoEstudo, configuracao, _
            ultima, etapas(i), TempoDa(tempos, etapas(i)), nos, x, y, z, naSuperficie) Then gravados = gravados + 1
    Next i

    etapaDoTrabalho = "gravar os dados do estudo"
    GravarDados estudo, resultados, malha, pasta & base & "-dados.csv", nomeDoModelo, nomeDoEstudo, configuracao, _
        ultima, etapas, quantas, tempos, nos, x, y, z, facesEscolhidas

    GravarTexto pasta & "diagnostico.txt", diagnostico & problemas
    MsgBox gravados & " etapa(s) e " & triangulos & " triangulos gravados em " & Format(Timer - inicio, "0") & " s." & vbCrLf & vbCrLf & _
        pasta & vbCrLf & vbCrLf & "Envie os arquivos desta pasta na tela Resultados do SolidWorks." & _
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

Function EscolherEtapas(ultima As Long, etapas() As Long) As Long
    ' Estudo de uma etapa vai direto. Nos outros, a pergunta: numeros, faixa (1-13) ou T para todas.
    Dim resposta As String, partes As Variant, parte As Variant, faixa As Variant, n As Long, de As Long, ate As Long, k As Long
    EscolherEtapas = 0
    ReDim etapas(0)
    If ultima = 1 Then etapas(0) = 1: EscolherEtapas = 1: Exit Function
    resposta = InputBox("O estudo tem " & ultima & " etapas. Quais exportar?" & vbCrLf & vbCrLf & _
        "Exemplos: " & ultima & "   ou   7;" & ultima & "   ou   1-" & ultima & "   ou   T (todas)." & vbCrLf & _
        "O ideal e o pico e o alivio de cada carga.", "Resultados para o GBEnger Studio", CStr(ultima))
    resposta = Replace(Replace(Trim(resposta), ",", ";"), " ", "")
    If resposta = "" Then Exit Function
    If UCase(resposta) = "T" Then resposta = "1-" & ultima
    partes = Split(resposta, ";")
    n = 0
    For Each parte In partes
        faixa = Split(CStr(parte), "-")
        de = 0: ate = 0
        If UBound(faixa) >= 0 Then de = CLng(Val(faixa(0))): ate = CLng(Val(faixa(UBound(faixa))))
        For k = de To ate
            If k >= 1 And k <= ultima Then
                ReDim Preserve etapas(n)
                etapas(n) = k
                n = n + 1
            End If
        Next k
    Next parte
    If n = 0 Then MsgBox "Nenhuma etapa valida em """ & resposta & """.", vbExclamation
    EscolherEtapas = n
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

Function MarcarSuperficie(ligacoes As Variant, marcas() As Boolean) As Boolean
    ' [quantos, n1, n2, n3, ...]: 2 nos e viga (fica de fora), 3 triangulo, 4 quadrilatero.
    Dim i As Long, k As Long, c As Long, fim As Long
    MarcarSuperficie = False
    If Not TemItens(ligacoes) Then Exit Function
    i = LBound(ligacoes)
    fim = UBound(ligacoes)
    Do While i <= fim
        c = CLng(ligacoes(i))
        If c < 2 Or c > 8 Or i + c > fim Then Exit Function
        For k = 1 To c
            If CLng(ligacoes(i + k)) < 1 Or CLng(ligacoes(i + k)) > UBound(marcas) Then Exit Function
            If c >= 3 Then marcas(CLng(ligacoes(i + k))) = True: MarcarSuperficie = True
        Next k
        i = i + c + 1
    Loop
End Function

Sub LerNos(modelo As SldWorks.ModelDoc2, malha As CosmosWorksLib.CWMesh, nos As Long, x() As Double, y() As Double, z() As Double)
    ' As coordenadas saem em mm. A malha diz uma unidade e as vezes devolve outra (o SOLIDWORKS 2026
    ' deu metro com a malha em mm): a escala certa e a que faz a malha caber na caixa do modelo.
    Dim i As Long, k As Long, erro As Long, caixa As Variant, fatores As Variant
    Dim minimo(2) As Double, maximo(2) As Double, daMalha As Double, doModelo As Double, escala As Double, melhor As Double, d As Double
    Dim achou As Boolean
    ReDim x(1 To nos): ReDim y(1 To nos): ReDim z(1 To nos)
    For k = 0 To 2: minimo(k) = 1E+30: maximo(k) = -1E+30: Next k
    For i = 1 To nos
        erro = malha.GetNodeLocation(i, x(i), y(i), z(i))
        If x(i) < minimo(0) Then minimo(0) = x(i)
        If y(i) < minimo(1) Then minimo(1) = y(i)
        If z(i) < minimo(2) Then minimo(2) = z(i)
        If x(i) > maximo(0) Then maximo(0) = x(i)
        If y(i) > maximo(1) Then maximo(1) = y(i)
        If z(i) > maximo(2) Then maximo(2) = z(i)
    Next i
    daMalha = Sqr((maximo(0) - minimo(0)) ^ 2 + (maximo(1) - minimo(1)) ^ 2 + (maximo(2) - minimo(2)) ^ 2)
    If daMalha <= 0 Then Err.Raise vbObjectError + 1, , "GetNodeLocation devolveu os nos todos no mesmo ponto"
    caixa = CaixaDoModelo(modelo)
    escala = 1000
    If TemItens(caixa) Then
        doModelo = 1000 * Sqr((caixa(3) - caixa(0)) ^ 2 + (caixa(4) - caixa(1)) ^ 2 + (caixa(5) - caixa(2)) ^ 2)
        melhor = 1E+30
        fatores = Array(1, 10, 25.4, 304.8, 1000)
        For k = 0 To UBound(fatores)
            If doModelo > 0 Then
                d = Abs(Log(daMalha * fatores(k) / doModelo))
                If d < melhor Then melhor = d: escala = fatores(k)
            End If
        Next k
        achou = melhor < 0.4
    End If
    If Not achou Then Problema "Confira o tamanho da peca no programa: a unidade da malha nao bateu com a caixa do modelo (usei x " & Num(escala) & ")."
    Anotar "Diagonal da malha " & Num(daMalha) & ", do modelo " & Num(doModelo) & " mm, escala " & Num(escala)
    If escala <> 1 Then
        For i = 1 To nos
            x(i) = x(i) * escala: y(i) = y(i) * escala: z(i) = z(i) * escala
        Next i
    End If
End Sub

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
    For k = 0 To 14
        AmostraDe = AmostraDe & " " & Cientifico(lista(LBound(lista) + k))
    Next k
End Function

' ---------------------------------------------------------------------------------- gravacao

Function GravarEtapa(resultados As CosmosWorksLib.CWResults, caminho As String, nomeDoModelo As String, nomeDoEstudo As String, _
    configuracao As String, ultima As Long, etapa As Long, tempo As Double, nos As Long, x() As Double, y() As Double, z() As Double, _
    naSuperficie() As Boolean) As Boolean
    Dim tensao As Variant, deformacao As Variant, desloc As Variant, erro As Long
    Dim lT As Long, dT As Long, lE As Long, dE As Long, lU As Long, dU As Long, bT As Long, bE As Long, bU As Long
    Dim arquivo As Integer, i As Long, k As Long, linha As String, maximo As Double, v As Double, gravados As Long

    GravarEtapa = False
    tensao = Empty: deformacao = Empty: desloc = Empty
    On Error Resume Next
    tensao = resultados.GetStress(MALHA_NODAL, etapa, Nothing, PASCAL, erro)
    Anotar "Etapa " & etapa & ": GetStress codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear: erro = 0
    deformacao = resultados.GetStrain(MALHA_NODAL, etapa, Nothing, erro)
    Anotar "Etapa " & etapa & ": GetStrain codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear: erro = 0
    desloc = resultados.GetTranslationalDisplacement(etapa, Nothing, MILIMETRO, erro)
    Anotar "Etapa " & etapa & ": GetTranslationalDisplacement codigo " & erro & ", erro " & Err.Number & " " & Err.Description: Err.Clear
    On Error GoTo 0

    Formato tensao, nos, 11, lT, dT, "  tensao"
    Formato deformacao, nos, 12, lE, dE, "  deformacao"
    Formato desloc, nos, 3, lU, dU, "  deslocamento"
    If lT = 0 And lE = 0 And lU = 0 Then Problema "A etapa " & etapa & " nao devolveu resultados.": Exit Function
    If lT = 0 Then Problema "A etapa " & etapa & " saiu sem a tensao: exporte a plotagem a mao."
    If lE = 0 Then Problema "A etapa " & etapa & " saiu sem a deformacao."
    If lU = 0 Then Problema "A etapa " & etapa & " saiu sem o deslocamento."
    If lT > 0 Then
        bT = LBound(tensao) + dT - lT
        For i = 1 To nos
            v = tensao(bT + i * lT + VON)
            If v > maximo Then maximo = v
        Next i
    End If
    If lE > 0 Then bE = LBound(deformacao) + dE - lE
    If lU > 0 Then bU = LBound(desloc) + dU - lU

    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, "Data: " & Format(Now, "dd/mm/yyyy hh:nn")
    Cabecalho arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima
    If ultima > 1 Then Print #arquivo, "Etapa da plotagem: " & etapa & "   tempo : " & Num(tempo) & " Segundos"
    Print #arquivo, "Tipo de resultado: varios"
    Print #arquivo, ""
    linha = "No"
    If lT > 0 Then linha = linha & ";VON (N/m^2);P1 (N/m^2);P2 (N/m^2);P3 (N/m^2);SX (N/m^2);SY (N/m^2);SZ (N/m^2);TXY (N/m^2);TYZ (N/m^2);TXZ (N/m^2)"
    If lE > 0 Then linha = linha & ";ESTRN"
    If lU > 0 Then linha = linha & ";UX (mm);UY (mm);UZ (mm);URES (mm)"
    Print #arquivo, linha & ";X (mm);Y (mm);Z (mm)"
    For i = 1 To nos
        v = 0
        If lT > 0 Then v = tensao(bT + i * lT + VON)
        If naSuperficie(i) Or (v > 0 And v >= 0.7 * maximo) Then
            linha = CStr(i)
            If lT > 0 Then
                k = bT + i * lT
                linha = linha & ";" & Cientifico(v) & ";" & Cientifico(tensao(k + 6)) & ";" & Cientifico(tensao(k + 7)) & ";" & _
                    Cientifico(tensao(k + 8)) & ";" & Cientifico(tensao(k)) & ";" & Cientifico(tensao(k + 1)) & ";" & _
                    Cientifico(tensao(k + 2)) & ";" & Cientifico(tensao(k + 3)) & ";" & Cientifico(tensao(k + 4)) & ";" & Cientifico(tensao(k + 5))
            End If
            If lE > 0 Then linha = linha & ";" & Cientifico(deformacao(bE + i * lE + ESTRN))
            If lU > 0 Then
                k = bU + i * lU
                linha = linha & ";" & Cientifico(desloc(k)) & ";" & Cientifico(desloc(k + 1)) & ";" & Cientifico(desloc(k + 2)) & ";" & _
                    Cientifico(Sqr(desloc(k) ^ 2 + desloc(k + 1) ^ 2 + desloc(k + 2) ^ 2))
            End If
            Print #arquivo, linha & ";" & Num(x(i)) & ";" & Num(y(i)) & ";" & Num(z(i))
            gravados = gravados + 1
        End If
    Next i
    Close #arquivo
    Anotar "  gravados " & gravados & " nos; von Mises maximo " & Cientifico(maximo) & " Pa"
    GravarEtapa = gravados > 0
End Function

Sub Cabecalho(arquivo As Integer, nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, ultima As Long)
    Print #arquivo, "Nome do modelo: " & nomeDoModelo
    Print #arquivo, "Nome do estudo: " & nomeDoEstudo & "(-" & configuracao & "-)"
    Print #arquivo, "Tipo de plotagem: " & IIf(ultima > 1, "Nao linear", "Estatica linear") & " - macro exportar_resultados_fea " & VERSAO_DA_MACRO
End Sub

Function GravarSTL(caminho As String, ligacoes As Variant, x() As Double, y() As Double, z() As Double) As Long
    ' STL binario da superficie da malha. O quadrilatero vira dois triangulos.
    Dim arquivo As Integer, nome(79) As Byte, total As Long, i As Long, c As Long, k As Long, q As Long
    Dim p(11) As Single, zero As Integer, canto(2) As Long, t As Long
    i = LBound(ligacoes)
    Do While i <= UBound(ligacoes)
        c = CLng(ligacoes(i))
        If c >= 3 Then total = total + c - 2
        i = i + c + 1
    Loop
    If Dir(caminho) <> "" Then Kill caminho
    arquivo = FreeFile
    Open caminho For Binary Access Write As #arquivo
    Put #arquivo, , nome
    Put #arquivo, , total
    i = LBound(ligacoes)
    Do While i <= UBound(ligacoes)
        c = CLng(ligacoes(i))
        For t = 1 To c - 2
            If c < 3 Then Exit For
            canto(0) = ligacoes(i + 1): canto(1) = ligacoes(i + 1 + t): canto(2) = ligacoes(i + 2 + t)
            For k = 0 To 2
                q = canto(k)
                p(3 + 3 * k) = x(q): p(4 + 3 * k) = y(q): p(5 + 3 * k) = z(q)
            Next k
            Put #arquivo, , p
            Put #arquivo, , zero
        Next t
        i = i + c + 1
    Loop
    Close #arquivo
    GravarSTL = total
End Function

Sub GravarDados(estudo As CosmosWorksLib.CWStudy, resultados As CosmosWorksLib.CWResults, malha As CosmosWorksLib.CWMesh, caminho As String, _
    nomeDoModelo As String, nomeDoEstudo As String, configuracao As String, ultima As Long, etapas() As Long, quantas As Long, tempos As Variant, nos As Long, _
    x() As Double, y() As Double, z() As Double, facesEscolhidas As Variant)
    Dim arquivo As Integer, i As Long, k As Long, n As Long, soma As Variant, forcas As Variant, linha As String
    Dim nomes() As String, b As Long, porNo As Variant, q As Long
    arquivo = FreeFile
    Open caminho For Output As #arquivo
    Print #arquivo, "Dados do estudo do SolidWorks Simulation"
    Cabecalho arquivo, nomeDoModelo, nomeDoEstudo, configuracao, ultima
    Print #arquivo, ""
    Print #arquivo, "# Forcas em N, momentos em N.m, posicoes em mm e propriedades do material em Pa."
    Print #arquivo, "malha;" & nos & ";" & NumeroDe(malha, "ElementCount") & ";" & NumeroDe(malha, "ElementSize") & ";" & NumeroDe(malha, "Unit")
    GravarMateriais arquivo, estudo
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
                If q >= 1 And q <= nos And Abs(porNo(b + 9 * k + 4)) > 0.000001 Then
                    Print #arquivo, "no;" & etapas(i) & ";" & q & ";" & Num(x(q)) & ";" & Num(y(q)) & ";" & Num(z(q)) & ";" & _
                        Num(porNo(b + 9 * k + 1)) & ";" & Num(porNo(b + 9 * k + 2)) & ";" & Num(porNo(b + 9 * k + 3))
                End If
            Next k
        End If
        GravarContato arquivo, resultados, etapas(i), facesEscolhidas
    Next i
    n = NomesDasCondicoes(estudo, nomes)
    For k = 0 To n - 1
        For i = 0 To quantas - 1
            forcas = Conector(resultados, etapas(i), nomes(k))
            If Tamanho(forcas) >= 16 Then
                b = LBound(forcas)
                ' Resultantes de cortante, axial, momento fletor e torque.
                If Abs(forcas(b + 3)) + Abs(forcas(b + 7)) + Abs(forcas(b + 11)) + Abs(forcas(b + 15)) > 0 Then
                    Print #arquivo, "conector;" & etapas(i) & ";" & Replace(nomes(k), ";", ",") & ";" & Num(forcas(b + 3)) & ";" & _
                        Num(forcas(b + 7)) & ";" & Num(forcas(b + 11)) & ";" & Num(forcas(b + 15))
                End If
            End If
        Next i
    Next k
    Close #arquivo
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

Function NomesDasCondicoes(estudo As CosmosWorksLib.CWStudy, nomes() As String) As Long
    ' Tudo o que ha em cargas, fixacoes e conectores: so os conectores respondem ao pedido de forcas.
    Dim gerente As Object, item As Object, i As Long, n As Long, erro As Long, total As Long
    On Error Resume Next
    NomesDasCondicoes = 0
    Set gerente = estudo.LoadsAndRestraintsManager
    If gerente Is Nothing Then Exit Function
    total = gerente.Count
    If total < 1 Then Exit Function
    ReDim nomes(total - 1)
    For i = 0 To total - 1
        Set item = Nothing
        Set item = gerente.GetLoadsAndRestraints(i, erro)
        If Not item Is Nothing Then
            nomes(n) = TextoDe(item, "Name")
            If nomes(n) <> "" Then n = n + 1
        End If
        Err.Clear
    Next i
    NomesDasCondicoes = n
    Anotar "Cargas, fixacoes e conectores: " & n & " de " & total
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
