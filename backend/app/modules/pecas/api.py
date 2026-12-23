"""Análise de peças: envio dos resultados do SolidWorks, verificação, campo do 3D, memorial e estudos dos projetos."""

import hashlib
import json
from base64 import b64decode
from datetime import UTC, datetime
from pathlib import Path, PurePath
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Response, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import select

from app.api.v1.projetos import _projeto, _visivel
from app.calculo.analises import calculo as analises
from app.calculo.fea import (
    VERSAO_DO_MOTOR,
    analisar,
    cena,
    desenho,
    entrada,
    leitura,
    memorial,
    modelos,
    referencia,
)
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import registros
from app.modules.pecas import arquivos as guarda
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.repositories.banco import Banco
from app.schemas import resultados_fea as s
from app.schemas.analises import PedidoAnalise
from app.schemas.projetos import ResumoDeDocumento

router = APIRouter(prefix="/part-analysis", tags=["análise de peças"])


def _receber(arquivos: list[UploadFile]) -> list[tuple[str, bytes]]:
    limite = leitura.LIMITE_DO_ENVIO
    if not arquivos or len(arquivos) > leitura.LIMITE_DE_ARQUIVOS:
        raise FalhaDaApi(422, "arquivos_fea_invalidos", "Escolha de um a 400 arquivos.")
    dados = []
    for arquivo in arquivos:
        conteudo = arquivo.file.read(limite + 1)
        limite -= len(conteudo)
        if limite < 0:
            raise FalhaDaApi(413, "arquivo_grande", "Cada envio pode ter até 20 MB. Compacte os arquivos num .zip ou envie em partes.")
        dados.append((PurePath((arquivo.filename or "resultado.csv").replace("\\", "/")).name[:260], conteudo))
    return dados


@router.post("/files")
def enviar(banco: Banco, conta: UsuarioAtual, arquivos: Annotated[list[UploadFile], File()],
           estudo: Annotated[str, Form(max_length=2_000_000)] = "{}") -> s.ArquivosEnviados:
    """Lê os arquivos e devolve o estudo com eles no lugar. O que não dá para ler volta com o motivo."""
    try:
        atual = s.EstudoFea.model_validate(json.loads(estudo))
    except (ValidationError, ValueError) as erro:
        raise FalhaDaApi(422, "dados_de_projeto_invalidos", "O estudo enviado não é válido.") from erro
    guarda.limpar(conta)
    lidos: list[s.ArquivoFea] = []
    recusados: list[s.ArquivoRecusado] = []
    for nome, dados in _executar(leitura.abrir_pacotes, _receber(arquivos)):
        try:
            # A mesma leitura serve depois para juntar ao estudo e para a prévia: cada arquivo é lido uma vez.
            meta = leitura.ler_uma_vez(hashlib.sha256(dados).hexdigest(), nome, dados).meta
            meta = meta if meta.nome == nome else meta.model_copy(update={"nome": nome})
        except leitura.ArquivoIlegivel as erro:
            recusados.append(s.ArquivoRecusado(nome=nome, motivo=str(erro)))
            continue
        guarda.guardar(conta, meta.sha256, dados)
        lidos.append(meta)
    novo, avisos = _executar(entrada.juntar, atual, lidos, guarda.carregador(banco, conta, atual))
    return s.ArquivosEnviados(estudo=novo, arquivos=lidos, recusados=recusados, avisos=avisos)


_PASTA_DAS_MACROS = Path(__file__).resolve().parents[3] / "macros_solidworks"
_MODELO_DE_FORCAS = """Dados do estudo do SolidWorks Simulation
Nome do modelo: escreva o nome do modelo como aparece nos CSVs
Nome do estudo: escreva o nome do estudo como aparece nos CSVs

# Forcas em N, momentos em N.m, posicoes em mm e propriedades do material em Pa.
# Cada linha abaixo e um exemplo. Tire o "# " do inicio das que for usar e troque os numeros.
# Estudo sem etapas: use a etapa 1. O que nao souber fica vazio.
#
# material;nome;E;Poisson;fy;fu;Et
# material;ASTM A572 Gr. 50;2,05E+11;0,29;3,45E+08;4,5E+08;
#
# malha;nos;elementos;tamanho do elemento;unidade do tamanho (0 = mm, 1 = cm, 2 = m)
# malha;10000;6000;5;0
#
# reacao;etapa;tempo;Fx;Fy;Fz;F;Mx;My;Mz;M
# reacao;1;1;0;0;10000;10000;0;0;0;0
#
# conector;etapa;nome;cortante;axial;fletor;torque
# conector;1;Pino-1;5000;0;20;0
#
# contato;etapa;nome da face;Fx;Fy;Fz;normal;atrito
# contato;1;Face 1;0;0;8000;8000;400
#
# peca;nome da peca como no CSV;material;modelo do material (0 = elastico linear, 4 = plasticidade);E;Poisson;fy;fu;Et;nos
# peca;Chave-1;AISI 1020;4;2,05E+11;0,29;3,5E+08;4,2E+08;8E+08;
#
# carga;nome;tipo (torque, forca, forca normal ou pressao);valor em N, N.m ou Pa;dx;dy;dz;px;py;pz;pecas;curva tempo:fator
# carga;Torque-1;torque;23000;0;0;-1;46,6;-0,6;1057,5;Porca-1;0:0 1:1 2:0 3:1 4:0
"""


@router.get("/tools/{qual}", response_class=Response,
            responses={200: {"content": {"application/octet-stream": {}}}})
def ferramenta(qual: Literal["macro", "forces-template"]) -> Response:
    """A macro de exportação e a planilha para preencher as forças à mão."""
    if qual == "macro":
        nome, dados = "exportar_resultados_fea.bas", (_PASTA_DAS_MACROS / "exportar_resultados_fea.bas").read_bytes()
        dados = dados.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")  # o editor do VBA espera fim de linha do Windows
    else:
        nome, dados = "modelo_de_forcas.csv", _MODELO_DE_FORCAS.replace("\n", "\r\n").encode("cp1252")
    return Response(dados, media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{nome}"'})


@router.get("/reference")
def casos_de_referencia(conta: UsuarioAtual) -> s.VerificacaoDoPrograma:
    """Os casos com resposta exata, rodados pela versão que está no ar."""
    del conta
    return referencia.verificar_programa()


@router.post("/preview")
def analisar_estudo(pedido: s.PedidoFea, banco: Banco, conta: UsuarioAtual) -> s.PreviaFea:
    carregar = guarda.carregador(banco, conta, pedido.estudo)
    resultado = _executar(analisar, pedido.estudo, carregar)
    arquivos = []
    for sha, nome in entrada.referencias(pedido.estudo).items():
        meta = leitura.ler_uma_vez(sha, *carregar(sha)).meta
        arquivos.append(meta.model_copy(update={"nome": nome or meta.nome}))
    return s.PreviaFea(resultado=resultado, arquivos=arquivos)


@router.post("/field")
def campo_na_peca(pedido: s.PedidoDeCampo, banco: Banco, conta: UsuarioAtual) -> s.CampoNaPeca:
    return _executar(cena.montar, pedido, guarda.carregador(banco, conta, pedido.estudo))


@router.get("/studies")
def estudos(banco: Banco, conta: UsuarioAtual) -> list[s.EstudoNaLista]:
    """Os estudos de todos os projetos que a conta enxerga, do último mexido para o primeiro."""
    d, c = t.Documento, t.Documento.conteudo
    # Só o que a lista mostra: o conteúdo inteiro leva a figura e a lista de arquivos de cada estudo.
    linhas = banco.execute(
        select(d, t.Projeto.nome, c["conclusao"].as_string(), c["resumo"].as_string(), c["utilizacao"].as_float(),
               c["revisao_do_estudo"].as_integer(), c["motor_versao"].as_string(), c["origem"].as_string(),
               c["aceite"]["em"].as_string(), c["registro"]["entradas"]["Modelo e estudo"].as_string(),
               c["estudo"]["material"]["nome"].as_string(), c["registro"]["figura_studio_legenda"].as_string())
        .join(t.Projeto).where(d.tipo == s.FEA_STUDY, _visivel(conta)).order_by(d.atualizado_em.desc(), d.id)
    ).all()
    origens = {linha[7] for linha in linhas}
    return [
        s.EstudoNaLista(
            documento=ResumoDeDocumento.model_validate(doc), projeto=projeto, modelo=modelo or "", material=material or "",
            conclusao=conclusao or "", resumo=resumo or "", utilizacao=uso, revisao=revisao or 0, aceito=bool(aceito),
            desatualizado=motor != VERSAO_DO_MOTOR, substituido=doc.id in origens, figura=bool(figura))
        for doc, projeto, conclusao, resumo, uso, revisao, motor, _, aceito, modelo, material, figura in linhas
    ]


@router.get("/projects/{projeto_id}/{doc_id}/picture", response_class=Response,
            responses={200: {"content": {"image/jpeg": {}}}})
def figura(projeto_id: str, doc_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    """A peça com o ponto crítico, como foi gravada com o estudo, em tamanho de lista."""
    doc = dp.encontrar(_projeto(banco, projeto_id, conta), doc_id, s.FEA_STUDY)
    gravada = (doc.conteudo.get("registro") or {}).get("figura_studio")
    if not gravada:
        raise FalhaDaApi(404, "estudo_sem_figura", "Este estudo não tem figura da peça.")
    return Response(_executar(desenho.miniatura, b64decode(gravada)), media_type="image/jpeg",
                    headers={"Cache-Control": "private, max-age=86400"})


def _aceite(doc: t.Documento) -> s.Aceite | None:
    bruto = doc.conteudo.get("aceite")
    return s.Aceite.model_validate(bruto) if bruto else None


def _vista(doc: t.Documento, substituido: bool = False) -> s.FeaGravado:
    c = doc.conteudo
    return s.FeaGravado(
        documento=ResumoDeDocumento.model_validate(doc), estudo=s.EstudoFea.model_validate(c["estudo"]),
        conclusao=str(c.get("conclusao", "")), resumo=str(c.get("resumo", "")),
        desatualizado=c.get("motor_versao") != VERSAO_DO_MOTOR,
        revisao=int(c.get("revisao_do_estudo", 0)), origem=str(c.get("origem", "")), aceite=_aceite(doc), substituido=substituido,
    )


FATIGUE_CHECK = "fatigue_check"
BOLTED_JOINT = "bolted_joint"


def _fadigas(banco: Banco, projeto: t.Projeto, doc: t.Documento) -> list[s.FadigaDoEstudo]:
    """As Análises de fadiga gravadas que partiram de alguma versão deste estudo, com o resultado refeito."""
    versoes = {r.id: r.versao_documento for r in registros.listar(banco, projeto.id) if r.documento_id == doc.id}
    saida = []
    for d in dp.todos_do_tipo(banco, projeto.id, FATIGUE_CHECK):
        if (origem := d.conteudo.get("origem")) not in versoes:
            continue
        try:
            c = analises.executar("analise_fadiga", PedidoAnalise.model_validate({"entrada": d.conteudo.get("entrada", {}), "origem": origem}))
        except (ValueError, ValidationError):
            continue
        fator = c.dados.get("fator_seguranca")
        saida.append(s.FadigaDoEstudo(
            documento_id=d.id, versao=d.versao, nome=d.nome, versao_do_estudo=versoes[origem], status=c.resultado.status,
            sigma_a_MPa=float(c.dados["sigma_a"]), sigma_m_MPa=float(c.dados["sigma_m"]),
            fator=float(fator) if isinstance(fator, (int, float)) and abs(fator) < 1e12 else None, vida=c.resultado.resumo))
    return saida


def _juntas(banco: Banco, projeto: t.Projeto, doc: t.Documento) -> list[s.JuntaDoEstudo]:
    saida = []
    for d in dp.todos_do_tipo(banco, projeto.id, BOLTED_JOINT):
        cargas = [c for c in d.conteudo.get("junta", {}).get("cargas", []) if (c.get("origem") or {}).get("documento_id") == doc.id]
        if not cargas:
            continue
        versoes = [v for c in cargas if isinstance(v := c["origem"].get("versao"), int)]
        saida.append(s.JuntaDoEstudo(
            documento_id=d.id, versao=d.versao, nome=d.nome, conclusao=str(d.conteudo.get("conclusao", "")),
            versao_do_estudo=max(versoes) if versoes else None,
            conectores=sorted({str(c["origem"].get("elemento", "")) for c in cargas} - {""})))
    return saida


@router.get("/projects/{projeto_id}/{doc_id}/links")
def ligacoes(projeto_id: str, doc_id: str, banco: Banco, conta: UsuarioAtual) -> s.LigacoesDoEstudo:
    """As análises de fadiga e as juntas aparafusadas feitas a partir deste estudo."""
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.FEA_STUDY)
    return s.LigacoesDoEstudo(fadiga=_executar(_fadigas, banco, projeto, doc), juntas=_executar(_juntas, banco, projeto, doc))


def _conferir_fadiga(banco: Banco, projeto: t.Projeto, doc: t.Documento, estudo: s.EstudoFea) -> None:
    """No aceite, a Análise de fadiga ligada precisa existir na mesma versão e ter partido deste estudo."""
    lig = estudo.escopo.fadiga_ligada
    if lig is None or "fadiga" not in estudo.escopo.modos:
        return
    if not any(f.documento_id == lig.documento_id and f.versao == lig.versao for f in _fadigas(banco, projeto, doc)):
        raise FalhaDaApi(409, "fadiga_desatualizada", "A Análise de fadiga ligada ao estudo mudou, foi apagada ou não partiu dele. "
                                                     "Use o resultado atual no parecer e aceite de novo.")


@router.get("/projects/{projeto_id}")
def documentos(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> list[s.FeaGravado]:
    projeto = _projeto(banco, projeto_id, conta)
    docs = dp.todos_do_tipo(banco, projeto.id, s.FEA_STUDY)
    origens = {str(d.conteudo.get("origem", "")) for d in docs}
    return [_vista(doc, doc.id in origens) for doc in docs]


def _travado(doc: t.Documento | None) -> None:
    if doc is not None and doc.conteudo.get("aceite"):
        raise FalhaDaApi(409, "estudo_aceito", "Este estudo foi aceito e está travado. Para mudar, crie uma revisão nova.")


def _salvar(banco: Banco, conta: t.Usuario, projeto: t.Projeto, pedido: s.GuardarFea,
            doc: t.Documento | None = None, *, revisao: int = 0, origem: str = "") -> s.FeaGravado:
    dp.conferir_versao(doc, pedido.versao)
    _travado(doc)
    estudo = pedido.estudo.model_copy(update={"nome": pedido.nome.strip()})
    carregar = guarda.carregador(banco, conta, estudo)
    resultado = _executar(analisar, estudo, carregar)
    guarda.guardar_no_projeto(banco, projeto, estudo, carregar)
    if doc is not None:
        revisao, origem = int(doc.conteudo.get("revisao_do_estudo", 0)), str(doc.conteudo.get("origem", ""))
    conteudo = {
        "estudo": estudo.model_dump(mode="json"), "conclusao": resultado.conclusao, "resumo": resultado.resumo,
        "utilizacao": resultado.utilizacao, "motor_versao": VERSAO_DO_MOTOR, "hash_entrada": resultado.hash_entrada,
        "registro": _executar(memorial.registro, estudo, resultado, carregar),
        "revisao_do_estudo": revisao, "origem": origem,
    }
    salvo = dp.salvar(banco, projeto, s.FEA_STUDY, doc, pedido.versao, conteudo, motivo=s.NOMES[s.FEA_STUDY], nome=estudo.nome)
    banco.commit()
    return _vista(salvo)


@router.post("/projects/{projeto_id}", status_code=status.HTTP_201_CREATED)
def criar(projeto_id: str, pedido: s.GuardarFea, banco: Banco, conta: UsuarioAtual) -> s.FeaGravado:
    return _salvar(banco, conta, _projeto(banco, projeto_id, conta), pedido.model_copy(update={"versao": 0}))


@router.put("/projects/{projeto_id}/{doc_id}")
def atualizar(projeto_id: str, doc_id: str, pedido: s.GuardarFea, banco: Banco, conta: UsuarioAtual) -> s.FeaGravado:
    projeto = _projeto(banco, projeto_id, conta)
    return _salvar(banco, conta, projeto, pedido, dp.encontrar(projeto, doc_id, s.FEA_STUDY))


def _anteriores(banco: Banco, projeto: t.Projeto, doc: t.Documento) -> list[s.RevisaoAnterior]:
    """A cadeia de revisões de origem, da mais antiga à mais nova."""
    por_id = {d.id: d for d in dp.todos_do_tipo(banco, projeto.id, s.FEA_STUDY)}
    saida: list[s.RevisaoAnterior] = []
    atual = por_id.get(str(doc.conteudo.get("origem", "")))
    while atual is not None and len(saida) < 100:
        saida.insert(0, s.RevisaoAnterior(revisao=int(atual.conteudo.get("revisao_do_estudo", 0)), documento=atual.id,
                                          conclusao=str(atual.conteudo.get("conclusao", "")), aceite=_aceite(atual)))
        atual = por_id.get(str(atual.conteudo.get("origem", "")))
    return saida


@router.post("/projects/{projeto_id}/{doc_id}/accept")
def aceitar(projeto_id: str, doc_id: str, pedido: s.PedidoDeAceite, banco: Banco, conta: UsuarioAtual) -> s.FeaGravado:
    """Aceita o estudo como está gravado: refaz o parecer, emite o memorial, guarda o Word e trava o estudo."""
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.FEA_STUDY)
    dp.conferir_versao(doc, pedido.versao)
    _travado(doc)
    estudo = s.EstudoFea.model_validate(doc.conteudo["estudo"])
    carregar = guarda.carregador(banco, conta, estudo)
    resultado = _executar(analisar, estudo, carregar)
    if doc.conteudo.get("motor_versao") != VERSAO_DO_MOTOR or resultado.hash_entrada != doc.conteudo.get("hash_entrada"):
        raise FalhaDaApi(409, "estudo_desatualizado", "O programa mudou desde a gravação. Atualize o estudo e aceite de novo.")
    _conferir_fadiga(banco, projeto, doc, estudo)
    if resultado.conclusao not in ("APROVADO", "REPROVADO"):
        raise FalhaDaApi(422, "parecer_aberto", f"O parecer está {resultado.conclusao}. Só um parecer fechado, aprovado ou "
                                                "reprovado, pode ser aceito.")
    revisao = int(doc.conteudo.get("revisao_do_estudo", 0))
    aceite = s.Aceite(nome=pedido.nome.strip(), funcao=pedido.funcao.strip(), registro=pedido.registro.strip(),
                      observacao=pedido.observacao.strip(), conta=conta.id, em=datetime.now(UTC).replace(microsecond=0),
                      conclusao=resultado.conclusao, resumo=resultado.resumo, revisao_das_regras=resultado.revisao_das_regras,
                      versao_do_motor=VERSAO_DO_MOTOR, hash_entrada=resultado.hash_entrada, memorial_sha256="0" * 64,
                      memorial_nome=f"{(estudo.nome or 'estudo').strip()} - Rev. {revisao}.docx")
    word = _executar(memorial.word, estudo, resultado, carregar, aceite=aceite, revisao=revisao,
                     anteriores=_anteriores(banco, projeto, doc))
    aceite.memorial_sha256 = hashlib.sha256(word).hexdigest()
    guarda.guardar_memorial(banco, projeto, aceite.memorial_sha256, aceite.memorial_nome, word)
    conteudo = {**doc.conteudo, "aceite": aceite.model_dump(mode="json")}
    salvo = dp.salvar(banco, projeto, s.FEA_STUDY, doc, pedido.versao, conteudo, motivo="Aceite técnico", nome=doc.nome)
    banco.commit()
    return _vista(salvo)


@router.post("/projects/{projeto_id}/{doc_id}/revision", status_code=status.HTTP_201_CREATED)
def nova_revisao(projeto_id: str, doc_id: str, pedido: s.PedidoDeRevisao, banco: Banco, conta: UsuarioAtual) -> s.FeaGravado:
    """Um estudo novo, com os mesmos dados, que aponta para este. O de origem fica como está."""
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.FEA_STUDY)
    dp.conferir_versao(doc, pedido.versao)
    if any(d.conteudo.get("origem") == doc.id for d in dp.todos_do_tipo(banco, projeto.id, s.FEA_STUDY)):
        raise FalhaDaApi(409, "revisao_existente", "Este estudo já tem uma revisão mais nova. Abra a mais nova.")
    estudo = s.EstudoFea.model_validate(doc.conteudo["estudo"])
    revisao = int(doc.conteudo.get("revisao_do_estudo", 0)) + 1
    return _salvar(banco, conta, projeto, s.GuardarFea(estudo=estudo, versao=0, nome=doc.nome), revisao=revisao, origem=doc.id)


@router.get("/projects/{projeto_id}/{doc_id}/memorial", response_class=Response,
            responses={200: {"content": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document": {}}}})
def memorial_aceito(projeto_id: str, doc_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    """O Word emitido no aceite, byte a byte: não é gerado de novo."""
    projeto = _projeto(banco, projeto_id, conta)
    aceite = _aceite(dp.encontrar(projeto, doc_id, s.FEA_STUDY))
    if aceite is None:
        raise FalhaDaApi(404, "estudo_sem_aceite", "Este estudo ainda não foi aceito.")
    dados = guarda.memorial(banco, projeto, aceite.memorial_sha256)
    nome = aceite.memorial_nome.encode("ascii", "replace").decode().replace('"', "'")
    return Response(dados, media_type=_MIME["docx"], headers={"Content-Disposition": f'attachment; filename="{nome}"'})


@router.delete("/projects/{projeto_id}/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar(projeto_id: str, doc_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> None:
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.FEA_STUDY)
    dp.conferir_versao(doc, versao)
    if doc.conteudo.get("aceite"):
        raise FalhaDaApi(409, "estudo_aceito", "Um estudo aceito fica guardado como registro e não pode ser excluído.")
    banco.delete(doc)
    banco.flush()
    guarda.soltar_do_projeto(banco, projeto)
    banco.commit()


_MIME = {"csv": "text/csv", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


@router.post("/report/{formato}", response_class=Response,
             responses={200: {"content": {mime: {} for mime in _MIME.values()}}})
def emitir(formato: Literal["csv", "docx"], pedido: s.PedidoFea, banco: Banco, conta: UsuarioAtual) -> Response:
    carregar = guarda.carregador(banco, conta, pedido.estudo)

    def gerar() -> bytes:
        resultado = analisar(pedido.estudo, carregar)
        return (memorial.word(pedido.estudo, resultado, carregar) if formato == "docx"
                else memorial.csv_do_resultado(resultado))

    return Response(_executar(gerar), media_type=_MIME[formato],
                    headers={"Content-Disposition": f'attachment; filename="resultados_solidworks.{formato}"'})


# --------------------------------------------------------------------------- modelos de escopo


def _modelo(doc: t.Documento, projeto: t.Projeto) -> s.ModeloGravado:
    return s.ModeloGravado(id=doc.id, origem="projeto", projeto=projeto.nome, projeto_id=projeto.id, versao=doc.versao,
                           modelo=s.ModeloDeEscopo.model_validate(doc.conteudo["modelo"]))


@router.get("/templates")
def listar_modelos(banco: Banco, conta: UsuarioAtual) -> list[s.ModeloGravado]:
    """Os do programa e os gravados em qualquer projeto que a conta enxerga."""
    proprios = [_modelo(doc, doc.projeto) for doc in guarda.modelos_da_conta(banco, conta)]
    return [*(s.ModeloGravado(id=k, origem="programa", modelo=m) for k, m in modelos.DO_PROGRAMA.items()),
            *sorted(proprios, key=lambda x: (x.modelo.nome.lower(), x.modelo.revisao))]


@router.post("/projects/{projeto_id}/templates", status_code=status.HTTP_201_CREATED)
def gravar_modelo(projeto_id: str, pedido: s.ModeloDeEscopo, banco: Banco, conta: UsuarioAtual) -> s.ModeloGravado:
    projeto = _projeto(banco, projeto_id, conta)
    modelo = pedido.model_copy(update={"projeto": pedido.projeto.model_copy(update={"pares": []})})
    nome = f"{modelo.nome.strip()} {modelo.revisao.strip()}".strip()
    doc = dp.salvar(banco, projeto, s.FEA_TEMPLATE, None, 0, {"modelo": modelo.model_dump(mode="json")}, nome=nome[:180])
    banco.commit()
    return _modelo(doc, projeto)


@router.delete("/projects/{projeto_id}/templates/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def apagar_modelo(projeto_id: str, doc_id: str, versao: int, banco: Banco, conta: UsuarioAtual) -> None:
    """Apagar o modelo não muda os estudos: cada um guarda o modelo como estava ao ser aplicado."""
    projeto = _projeto(banco, projeto_id, conta)
    doc = dp.encontrar(projeto, doc_id, s.FEA_TEMPLATE)
    dp.conferir_versao(doc, versao)
    banco.delete(doc)
    banco.commit()
