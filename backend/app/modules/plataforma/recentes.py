"""Os últimos documentos da conta, para o "Continuar" da tela de entrada e das áreas."""

from collections.abc import Sequence
from typing import Any

from sqlalchemy import case, select, tuple_
from sqlalchemy.orm import Session

from app.api.v1.projetos import _visivel
from app.calculo.registros import veredito
from app.models import tabelas as t
from app.modules.liberacao import AcessoAosModulos
from app.schemas import analises, juntas, maquinas, verificacoes_metalicas
from app.schemas.modulos import AreaDeTrabalho
from app.schemas.projetos import DocumentoRecente
from app.schemas.resultados_fea import FEA_STUDY

#: Onde abre a montagem de cada parte do Montador.
_DA_PARTE = {
    "fluidos": ("fluidos", "montador_fluidos"), "termico": ("termica", "montador_termico"),
    "processos": ("termica", "montador_processos"),
}
_FOLHA = ("formulas", "formulas_de_artigos")
_MONTADOR = ("calculo", "montador_formulas")
#: Tipos que guardam o registro junto com a entrada, mesmo sem "Registrar no projeto".
_COM_REGISTRO = (
    *verificacoes_metalicas.TIPOS.values(), *maquinas.TIPOS.values(), *juntas.NOMES, *analises.TIPOS.values(),
)


def donos_dos_tipos(acesso: AcessoAosModulos) -> dict[str, tuple[str, str]]:
    """Tipo de documento → módulo e ferramenta. A seção é do módulo de engenharia, e não da biblioteca."""
    return {
        tipo: (m.id, f.id)
        for m in reversed(acesso.catalogo) if m.areas for f in reversed(m.ferramentas) for tipo in f.tipos_documento
    }


def _dono(donos: dict[str, tuple[str, str]], tipo: str, modo: str | None, parte: str | None) -> tuple[str, str] | None:
    if tipo != "formula":
        return donos.get(tipo)
    if modo == "artigos":
        return _FOLHA
    return _DA_PARTE.get(parte or "", _MONTADOR)


def vereditos_de(banco: Session, docs: Sequence[tuple[str, int]]) -> dict[tuple[str, int], tuple[bool | None, float | None]]:
    """O veredito de cada documento na versão atual: o do registro do projeto ou o gravado com ele."""
    if not docs:
        return {}
    d, r = t.Documento, t.Registro
    gravados = banco.execute(
        select(d.id, d.versao, d.conteudo["registro"]["status"].as_string(), d.conteudo["registro"]["resultados"])
        .where(d.id.in_([id_ for id_, _ in docs]), d.tipo.in_(_COM_REGISTRO))
    )
    # A análise de peças conclui no próprio estudo: o registro dela diz só que foi calculada.
    estudos = banco.execute(
        select(d.id, d.versao, d.conteudo["conclusao"].as_string(), d.conteudo["utilizacao"].as_float())
        .where(d.id.in_([id_ for id_, _ in docs]), d.tipo == FEA_STUDY)
    )
    registrados = banco.execute(
        select(r.documento_id, r.versao_documento, r.conteudo["status"].as_string(), r.conteudo["resultados"])
        .where(tuple_(r.documento_id, r.versao_documento).in_(docs)).order_by(r.criado_em, r.id)
    )
    saida: dict[tuple[str, int], tuple[bool | None, float | None]] = {}
    for id_, versao, status, resultados in gravados:
        saida[id_, versao] = veredito(status, resultados)
    for id_, versao, conclusao, uso in estudos:
        saida[id_, versao] = veredito(conclusao, {"utilizacao": uso})
    do_projeto: dict[tuple[str, int], list[tuple[bool | None, float | None]]] = {}
    for id_, versao, status, resultados in registrados:
        do_projeto.setdefault((id_, versao), []).append(veredito(status, resultados))
    # Um documento pode ter vários registros (uma peça cada): vale o pior deles.
    for chave, varios in do_projeto.items():
        julgados = [v for v in varios if v[0] is not None]
        if julgados:
            saida[chave] = min(julgados, key=lambda v: (v[0], -(v[1] or 0.0)))
    return saida


def listar(
    banco: Session, conta: t.Usuario, acesso: AcessoAosModulos, *,
    area: AreaDeTrabalho | None, projeto_id: str | None, limite: int,
) -> list[DocumentoRecente]:
    donos = donos_dos_tipos(acesso)
    areas = {m.id: m.areas for m in acesso.catalogo if acesso.motivo(m.id) is None}
    d = t.Documento

    def da_montagem(campo: str) -> Any:
        # Só a montagem é aberta: os outros tipos podem guardar arquivos grandes no conteúdo.
        return case((d.tipo == "formula", d.conteudo[campo].as_string()), else_=None)

    consulta = (
        select(d.id, d.projeto_id, d.tipo, d.nome, d.versao, d.criado_em, d.atualizado_em, t.Projeto.nome,
               da_montagem("modo"), da_montagem("parte"))
        .join(t.Projeto).where(_visivel(conta), d.tipo.in_(["formula", *donos])).order_by(d.atualizado_em.desc(), d.id)
    )
    if projeto_id:
        consulta = consulta.where(d.projeto_id == projeto_id)
    achados: list[tuple[Any, tuple[str, str]]] = []
    for linha in banco.execute(consulta):
        dono = _dono(donos, linha[2], linha[8], linha[9])
        if dono and dono[0] in areas and (area is None or area in areas[dono[0]]):
            achados.append((linha, dono))
            if len(achados) == limite:
                break
    vereditos = vereditos_de(banco, [(linha[0], linha[4]) for linha, _ in achados])
    saida = []
    for (id_, projeto, tipo, nome, versao, criado, atualizado, do_projeto, _, _), (modulo, ferramenta) in achados:
        atende, uso = vereditos.get((id_, versao), (None, None))
        saida.append(DocumentoRecente(
            id=id_, projeto_id=projeto, tipo=tipo, nome=nome, versao=versao, criado_em=criado, atualizado_em=atualizado,
            projeto=do_projeto, modulo=modulo, ferramenta=ferramenta, atende=atende, uso=uso,
        ))
    return saida
