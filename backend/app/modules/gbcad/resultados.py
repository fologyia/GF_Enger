"""O último resultado de cada peça: guardado no projeto, com o estudo que o gerou, e lido pelas contas da Análise de peças."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculo.fea import cena, memorial
from app.calculo.gbcad import parecer, resultado
from app.models import tabelas as t
from app.modules.gbcad import arquivos
from app.modules.plataforma import documentos_projeto as dp
from app.repositories import banco as repositorio
from app.schemas import gbcad as s
from app.schemas import resultados_fea as fea


def chave(peca: s.PecaGbCad) -> str:
    """Muda com tudo o que muda a conta; nome, fy, coeficiente e textos do memorial ficam de fora."""
    dados: dict[str, Any] = peca.model_dump(mode="json", include={"operacoes", "estudo"})
    estudo = dados["estudo"]
    for item in (*dados["operacoes"], *estudo["apoios"], *estudo["cargas"]):
        item.pop("nome")
    material = estudo.pop("material")
    del estudo["verificacao"]
    estudo["rigidez"] = [material["E_MPa"], material["nu"], material["densidade_kg_m3"] if peca.estudo.peso_proprio != "nao" else None]
    return hashlib.sha256(json.dumps(dados, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def documento(banco: Session, peca: t.Documento) -> t.Documento | None:
    return banco.scalars(select(t.Documento).where(
        t.Documento.projeto_id == peca.projeto_id, t.Documento.tipo == s.GBCAD_RESULT,
        t.Documento.conteudo["peca"].as_string() == peca.id)).first()


def guardar(peca_id: str, versao: int, peca: s.PecaGbCad, programas: dict[str, str], pasta: Path, pico_mb: float) -> None:
    """Chamada pela fila, fora de qualquer pedido da tela. O resultado novo toma o lugar do anterior."""
    resumo = s.ResumoDaSimulacao.model_validate_json((pasta / "resumo.json").read_text(encoding="utf-8")).model_copy(update={"memoria_MB": pico_mb})
    with Session(repositorio.motor(), expire_on_commit=False) as banco:
        doc = banco.get(t.Documento, peca_id)
        if doc is None:  # apagada durante a conta
            return
        anterior = documento(banco, doc)
        dp.salvar(banco, doc.projeto, s.GBCAD_RESULT, anterior, anterior.versao if anterior else 0, {
            "peca": peca_id, "versao_da_peca": versao, "chave": chave(peca), "em": datetime.now(UTC).isoformat(),
            "estudo": peca.estudo.model_dump(mode="json"), "resumo": resumo.model_dump(mode="json"), "programas": programas,
            **{nome: arquivos.por(banco, doc.projeto, arquivo, (pasta / arquivo).read_bytes())
               for nome, arquivo in (("campo", "campo.npz"), ("casca", "casca.stl"))}})
        banco.flush()
        arquivos.soltar(banco, doc.projeto)
        banco.commit()


class Aberto:
    """Um resultado guardado, pronto para as contas da Análise de peças."""

    def __init__(self, banco: Session, peca: t.Documento, doc: t.Documento) -> None:
        c, agora = doc.conteudo, s.PecaGbCad.model_validate(peca.conteudo["peca"])
        self._banco, self._projeto = banco, peca.projeto
        self.atual = c["chave"] == chave(agora)
        # Igual em tudo o que entra na conta: vale o estudo de agora, com o fy, o coeficiente e os textos novos.
        self.estudo = agora.estudo if self.atual else s.EstudoGbCad.model_validate(c["estudo"])
        self.resumo = s.ResumoDaSimulacao.model_validate(c["resumo"])
        self.versao_da_peca, self.em, self.programas = int(c["versao_da_peca"]), datetime.fromisoformat(c["em"]), dict(c["programas"])
        self.na_bancada = resultado.para_a_bancada(peca.nome, self.versao_da_peca, self.estudo, self.resumo, c["campo"], c["casca"], self.programas)

    def _carregar(self, sha: str) -> tuple[str, bytes]:
        dados = arquivos.ler(self._banco, self._projeto, sha)
        return ("campo.npz" if dados[:2] == b"PK" else "casca.stl"), dados

    def _analisar(self) -> fea.ResultadoFea:
        return parecer.analisar(self.na_bancada, self.resumo, self._carregar)

    def vista(self) -> s.ResultadoDaSimulacao:
        r = self._analisar()
        rodada = r.rodadas[0]
        fy, pico = self.estudo.material.fy_MPa, self.resumo.tensao_maxima_MPa
        return s.ResultadoDaSimulacao(
            atual=self.atual, versao_da_peca=self.versao_da_peca, em=self.em, resumo=self.resumo, estudo=self.estudo,
            conclusao=rodada.conclusao, texto=rodada.resumo, fator_de_seguranca=fy / pico if fy and pico > 0 else None,
            itens=[s.ItemDoParecer(titulo=v.titulo, status=v.status, texto=" ".join(x for x in (f"{v.substituicao}." if v.substituicao else "", v.texto) if x),
                                   utilizacao=v.utilizacao, obrigatoria=v.obrigatoria) for v in rodada.verificacoes if v.status != "NOT_APPLICABLE"],
            hipoteses=r.hipoteses, programas=self.programas)

    def campo(self, grandeza: s.GrandezaDaPeca) -> fea.CampoNaPeca:
        return cena.montar(fea.PedidoDeCampo(estudo=self.na_bancada, rodada="gbcad", grandeza=grandeza), self._carregar)

    def word(self) -> bytes:
        return memorial.word(self.na_bancada, self._analisar(), self._carregar)
