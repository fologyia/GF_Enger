"""Os projetos de estrutura metálica na tela da área: a lista, a foto de cada um e o começo pelos arquivos da macro."""

from collections import defaultdict
from collections.abc import Iterable
from hashlib import sha256
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from sqlalchemy import select

from app.api.v1.projetos import _projeto, _visivel
from app.calculo import foto_da_estrutura, modelo, modelo_importacao
from app.dependencias_de_conta import UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules.conjuntos import memorial as conjuntos
from app.modules.liberacao import Acesso, exigir_modulo, exigir_um_dos
from app.modules.modelo.projeto_api import _ler_arquivos, _salvar
from app.modules.plataforma import documentos_projeto as dp
from app.modules.plataforma.projeto_api import _executar
from app.modules.plataforma.recentes import donos_dos_tipos, vereditos_de
from app.repositories.banco import Banco
from app.schemas import cargas, verificacoes_metalicas
from app.schemas import modelo as s
from app.schemas.portico import Portico
from app.schemas.projetos import DocumentoRecente
from core import robot

router = APIRouter(prefix="/modelo/structures", tags=["modelo estrutural"])
_DA_AREA = Depends(exigir_um_dos("modelo", "metalica", "cargas", "estruturas"))
_VERIFICACAO = s.TIPOS_RESULTADO["esforcos_modelo"]
#: Sem o modelo: a estrutura desenhada na tela Estruturas e a treliça ou o pórtico de Barras, treliças e pórticos.
_ANALISE_PLANA = verificacoes_metalicas.TIPOS["estruturas_aco"]
_PORTICOS = ("assembly", "beam", _ANALISE_PLANA)
#: Tudo o que muda a foto: do modelo, a peça e o que deixa a verificação das barras velha; do pórtico, as seções.
_NA_FOTO_DO_MODELO = {*dp.FONTES_DO_MODELO, *cargas.NOMES, _VERIFICACAO}
#: As últimas fotos, já reveladas, por projeto e versão: o navegador não guarda nada do que a API manda.
_REVELADAS: dict[tuple[str, str], bytes] = {}
_GUARDA = 300


def _marca(docs: Iterable[Any]) -> str:
    """A versão da foto, que vai no endereço dela: a imagem só é pedida e desenhada de novo quando alguma coisa muda."""
    versoes = sorted(f"{doc.id}:{doc.versao}" for doc in docs)
    return sha256("|".join([foto_da_estrutura.VERSAO, *versoes]).encode()).hexdigest()[:12]


@router.get("", dependencies=[_DA_AREA])
def listar(banco: Banco, conta: UsuarioAtual, acesso: Acesso) -> list[s.EstruturaNaLista]:
    """Os projetos com alguma coisa de estrutura, e os que ainda não têm nada, do último mexido para o primeiro."""
    p, d = t.Projeto, t.Documento
    da_area = {m.id for m in acesso.catalogo if tuple(m.areas) == ("estruturas_metalicas",)}
    donos = donos_dos_tipos(acesso)
    daqui = {tipo: dono for tipo, dono in donos.items() if dono[0] in da_area}
    de_fora = {"formula", *donos} - daqui.keys()
    # Só quem trabalha com o modelo segue a sequência, da base técnica ao memorial; o resto são cálculos avulsos.
    da_sequencia = {tipo for tipo, (modulo, _) in daqui.items() if modulo in ("modelo", "cargas")}

    docs: dict[str, list[Any]] = defaultdict(list)
    for doc in banco.execute(
        select(d.id, d.projeto_id, d.tipo, d.nome, d.versao, d.criado_em, d.atualizado_em).join(p)
        .where(_visivel(conta)).order_by(d.atualizado_em.desc(), d.id)
    ):
        docs[doc.projeto_id].append(doc)
    # Só o sinal de que há o que desenhar: o conteúdo de um modelo passa fácil de 1 MB.
    desenhaveis = {
        id_ for id_, *sinais in banco.execute(
            select(d.id, d.conteudo["modelo"]["geometria_do_modelo"]["arquivo"].as_string(),
                   d.conteudo["modelo"][robot.CAMPO]["nome"].as_string(), d.conteudo[("portico", "pecas", 0, "id")].as_string(),
                   d.conteudo[("registro", "entradas", "elementos", 0, "perfil")].as_string())
            .join(p).where(d.tipo.in_([s.TIPO_MODELO, *_PORTICOS]), _visivel(conta))) if any(sinais)
    }
    ultimos = {id_: next((doc for doc in dele if doc.tipo in daqui), None) for id_, dele in docs.items()}
    vereditos = vereditos_de(banco, [(doc.id, doc.versao) for doc in ultimos.values() if doc])
    saida = []
    for projeto in banco.scalars(select(p).where(_visivel(conta))):
        dele, ultimo = docs[projeto.id], ultimos.get(projeto.id)
        if ultimo is None and any(doc.tipo in de_fora for doc in dele):
            continue
        portico = next((doc for doc in dele if doc.tipo in _PORTICOS and doc.id in desenhaveis), None)
        if any(doc.tipo == s.TIPO_MODELO and doc.id in desenhaveis for doc in dele):
            foto = _marca(doc for doc in dele if doc.tipo in _NA_FOTO_DO_MODELO)
        else:
            foto = _marca(doc for doc in dele if doc is portico or doc.tipo == "section") if portico else ""
        aberto = None
        if ultimo:
            (modulo, ferramenta), (atende, uso) = daqui[ultimo.tipo], vereditos.get((ultimo.id, ultimo.versao), (None, None))
            aberto = DocumentoRecente(**ultimo._mapping, projeto=projeto.nome, modulo=modulo, ferramenta=ferramenta, atende=atende, uso=uso)
        saida.append(s.EstruturaNaLista(
            projeto_id=projeto.id, nome=projeto.nome, documentos=len(dele), foto=foto, ultimo=aberto,
            atualizado_em=ultimo.atualizado_em if ultimo else projeto.atualizado_em,
            na_sequencia=acesso.motivo("modelo") is None and (ultimo is None or any(doc.tipo in da_sequencia for doc in dele)),
        ))
    return sorted(saida, key=lambda e: e.atualizado_em, reverse=True)


@router.get("/{projeto_id}/picture", response_class=Response, dependencies=[_DA_AREA], responses={200: {"content": {"image/jpeg": {}}}})
def foto(projeto_id: str, banco: Banco, conta: UsuarioAtual) -> Response:
    """O 3D do modelo do projeto ou, sem ele, do último pórtico desenhado."""
    projeto = _projeto(banco, projeto_id, conta)
    chave = projeto.id, _marca(doc for doc in projeto.documentos if doc.tipo in {*_NA_FOTO_DO_MODELO, *_PORTICOS, "section"})
    if (pronta := _REVELADAS.get(chave)) is None:
        pronta = _REVELADAS[chave] = _revelar(projeto)
        for velha in list(_REVELADAS)[:-_GUARDA]:
            _REVELADAS.pop(velha, None)
    return Response(pronta, media_type="image/jpeg")


def _portico(doc: t.Documento) -> Portico | None:
    if doc.tipo != _ANALISE_PLANA:
        return conjuntos.de_conteudo(doc.conteudo)[0]
    # A entrada do pedido traz só o que se mudou; a do registro, tudo o que entrou na conta.
    entrada = doc.conteudo["registro"]["entradas"]
    return foto_da_estrutura.da_analise_plana(entrada) if "elementos" in entrada else None


def _revelar(projeto: t.Projeto) -> bytes:
    verificacao = dp.do_tipo(projeto, _VERIFICACAO)
    # A verificação de um modelo que já mudou não pinta as barras.
    em_dia = verificacao is not None and not dp.fonte_de_modelo_desatualizada(verificacao)
    achada = _executar(foto_da_estrutura.do_modelo, dp.mapa(projeto, incluir_modelo=True), em_dia)
    for doc in sorted(projeto.documentos, key=lambda doc: doc.atualizado_em, reverse=True):
        if achada is None and doc.tipo in _PORTICOS and (portico := _portico(doc)):
            achada = _executar(foto_da_estrutura.do_portico, portico, conjuntos.fontes(projeto.documentos))
    if achada is None:
        raise FalhaDaApi(404, "projeto_sem_estrutura", "Este projeto ainda não tem estrutura para mostrar.")
    return foto_da_estrutura.revelar(achada)


@router.post("", status_code=status.HTTP_201_CREATED, dependencies=[Depends(exigir_modulo("modelo"))])
def comecar(
    banco: Banco, conta: UsuarioAtual, arquivos: Annotated[list[UploadFile], File()],
    nome: Annotated[str, Form(min_length=1, max_length=200)],
) -> s.VistaModelo:
    """O projeto nasce com a peça da macro dentro; se os arquivos não servirem, nada é criado."""
    dados = _ler_arquivos(arquivos)
    projeto = t.Projeto(dono_id=conta.id, nome=nome)
    banco.add(projeto)
    banco.flush()
    vazio = dp.mapa(projeto, incluir_modelo=True)
    novos, avisos = _executar(modelo_importacao.importar_solidworks, vazio, dados)
    recebido = _executar(modelo.resumo, {**vazio, **novos})
    if not recebido["geometria"] and not recebido["materiais"]:
        raise FalhaDaApi(422, "sem_estrutura", "Estes arquivos são resultados de um estudo. Para começar um projeto, solte a "
                         "lista de corte e o esqueleto; os resultados entram depois, em Rodar no SolidWorks.")
    vista = _salvar(banco, projeto, None, 0, novos, {"solidworks": ", ".join(n for n, _ in dados)})
    vista.avisos = avisos
    return vista
