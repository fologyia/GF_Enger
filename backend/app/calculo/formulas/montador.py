"""Fachada do Montador de fórmulas sobre o núcleo copiado.

Só converte e organiza: a conta é de ``core.montador`` e a sequência da tela é a de
``app.calculo.formulas.sessao`` (extraída de ``components/montador_ui.py``).
"""

from __future__ import annotations

import copy
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from functools import partial
from typing import Any, Literal, cast

from app.calculo import nucleo
from app.calculo.capacidades import REGISTRO
from app.calculo.formulas import (
    buscar,
    comparar,
    conjuntos,
    editor,
    eixo,
    explorar,
    pecas_do_studio,
    sessao,
)
from app.calculo.formulas.artigos import casos as casos_da_folha
from app.calculo.formulas.artigos import (
    faixa,
    folha,
    geral,
    painel,
    relatorio,
    relatorio_do_motor,
    salva,
)
from app.calculo.formulas.artigos.arvore import ErroDeLeitura
from app.schemas import buscas as b
from app.schemas.montador import (
    Comparacao,
    Exploracao,
    FaixaDaFolha,
    PedidoDeComparacao,
    RestauracaoDoHistorico,
)
from core import montador as mt
from core import montador_blocos as mb
from core import montador_casos as mcs
from core import montador_conjuntos as mc
from core import montador_grandezas as g
from core import montador_planilha as mp
from core import montador_registro as rg
from core import montador_word as mw
from core.montador_modelos import (
    PARTE_FLUIDOS,
    PARTE_PROCESSOS,
    PARTE_SOLIDOS,
    PARTE_TERMICA,
    Parte,
)
from core.technical_records import normalizar_registro_tecnico

#: As partes do Montador servidas pelo Studio: o mesmo motor, com os blocos, as unidades e os modelos
#: de cada domínio. Os sólidos levam também os modelos do Studio (parafuso, solda, barras), que ficam
#: fora do núcleo copiado.
PARTES: dict[str, Parte] = {
    "solidos": replace(PARTE_SOLIDOS, modelos=pecas_do_studio.modelos_do_montador(PARTE_SOLIDOS.modelos)),
    "fluidos": PARTE_FLUIDOS,
    "termico": PARTE_TERMICA,
    "processos": PARTE_PROCESSOS,
    geral.GERAL: geral.PARTE_GERAL,
}


class ErroDoMontador(ValueError):
    """Pedido que o Montador não aceita (parte, modelo ou ação desconhecidos, arquivo inválido)."""


def parte(nome: str) -> Parte:
    try:
        return PARTES[nome]
    except KeyError as erro:
        raise ErroDoMontador(f"Parte do Montador desconhecida: {nome}.") from erro


def _seletores(p: Parte) -> list[dict[str, Any]]:
    return [
        {
            "dimensao": s.dimensao,
            "rotulo": s.rotulo,
            "ajuda": s.ajuda,
            "opcoes": list(s.opcoes),
            "padrao": s.padrao,
        }
        for s in p.sistema.seletores
    ]


def _nome_da_pergunta(p: Parte, nome: str, alvo: str) -> str:
    """``_nome_da_pergunta`` (``components/montador_ui.py``, linha 386)."""
    letras = g.letras_conhecidas(p.sistema.chave)
    letra = letras.get(alvo) or letras.get(re.sub(r"_\d+$", "", alvo))
    if letra is None:
        return nome
    return f"{letra.nome} ({letra.texto})"


def catalogo(nome_da_parte: str, salvos: Sequence[dict[str, Any]] = ()) -> dict[str, Any]:
    """Tudo o que o editor precisa para desenhar a biblioteca e validar as ligações."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        blocos = [*mb.catalogo_para_tela(p.dominio), *mc.catalogo_de_conjuntos(p.dominio), *salvos]
        for bloco in blocos:
            definicao = mb.POR_CHAVE.get(bloco["chave"])
            bloco["opcoes"] = [
                {
                    "chave": o.chave,
                    "rotulo": o.rotulo,
                    "ajuda": o.ajuda,
                    "escolhas": list(o.lista()),
                    "padrao": o.padrao,
                }
                for o in (definicao.opcoes if definicao is not None else ())
            ]
        grupos = list(dict.fromkeys(b["grupo"] for b in blocos))
        modelos = [
            {
                "nome": m.nome,
                "dica": m.dica,
                "alvo": m.alvo,
                "pergunta": _nome_da_pergunta(p, m.nome, m.alvo),
            }
            for m in p.modelos
        ]
        return {
            "parte": nome_da_parte,
            "dominio": p.dominio,
            "titulo": p.titulo,
            "subtitulo": p.subtitulo,
            "blocos": blocos,
            "grupos": grupos,
            "modelos": modelos,
            "seletores": _seletores(p),
            "dimensoes_de_formula": {
                d: g.ROTULOS_DAS_DIMENSOES[d] for d in g.dimensoes_do_sistema(p.sistema.chave)
            },
            "lacos": list(p.lacos),
            "inicios": sorted(mb.INICIO_DE_LACO),
            "maximo_de_casos": mcs.MAXIMO_DE_CASOS,
            "aviso_da_base": p.sistema.aviso_da_base,
        }


def _estado_limpo(estado: Mapping[str, Any]) -> dict[str, Any]:
    """Cópia do estado que veio do navegador, com as unidades como tupla (como na tela)."""
    novo = copy.deepcopy(dict(estado))
    if novo.get("unidades") is not None:
        novo["unidades"] = tuple(novo["unidades"])
    return novo


#: O que a folha de fórmulas faz do jeito dela, ou não faz.
_SO_NO_MONTADOR = frozenset(
    {"modelo", "grafo", "opcao", "formula", "eixo", "catalogo", "conjunto", "abrir_com_valores"}
)


def _aplicar_na_folha(p: Parte, estado: dict[str, Any], acao: Mapping[str, Any]) -> None:
    """A prancheta de fórmulas de artigos: outro modo do mesmo documento (``modo: "artigos"``)."""
    if acao.get("operacao") == "nova":
        sessao.limpar(p, estado)
        estado["modo"] = folha.MODO
        return
    if acao["acao"] == "grafo" and isinstance(acao.get("grafo"), Mapping):
        acao = {"acao": "folha", "operacao": "desenho", "grafo": acao["grafo"]}
    elif acao["acao"] != "folha":
        raise ErroDoMontador("Numa folha de fórmulas só entram fórmulas e comparações.")
    try:
        folha.aplicar(estado, p.sistema.chave, acao)
    except folha.ErroDaFolha as erro:
        raise ErroDoMontador(str(erro)) from erro


def _aplicar_acao(p: Parte, estado: dict[str, Any], acao: Mapping[str, Any]) -> None:
    tipo = acao.get("acao")
    if tipo == "folha" or (tipo in _SO_NO_MONTADOR and folha.e_folha(estado)):
        _aplicar_na_folha(p, estado, acao)
    elif tipo == "artigo":
        try:
            salva.separar_letras(estado, str(acao.get("no") or ""), acao.get("letras") or ())
        except (folha.ErroDaFolha, ErroDeLeitura) as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "modelo":
        modelo = p.por_nome.get(str(acao.get("nome") or ""))
        if modelo is None:
            raise ErroDoMontador(f"Modelo desconhecido: {acao.get('nome')}.")
        sessao.aplicar(estado, modelo)
    elif tipo == "limpar":
        sessao.limpar(p, estado)
    elif tipo == "valor":
        # O cartão e o inspetor mandam o número na unidade da tela, como a prancheta mandava.
        sessao.valor_do_cartao(p, estado, acao)
    elif tipo == "alvo":
        sessao.trocar_alvo(estado, str(acao.get("chave") or ""))
    elif tipo == "adotado":
        alvo = estado.get("alvo")
        dimensao = (estado.get("campos") or {}).get(alvo)
        if dimensao is None:
            return
        u = sessao.unidades_do_estado(p, estado)
        valor = acao.get("valor")
        sessao.definir_adotado(
            estado,
            None if valor is None else float(valor),
            u.fator(dimensao),
            u.deslocamento(dimensao),
        )
    elif tipo == "opcao":
        # ``_ao_mudar_opcao`` (components/montador_ui.py, linha 1136).
        no_id = str(acao.get("no") or "")
        opcao = str(acao.get("chave") or "")
        no = rg.por_id(estado["grafo"]["nos"], no_id)
        bloco = mb.POR_CHAVE.get(str(no.get("tipo"))) if no is not None else None
        escolhas = next((o.lista() for o in bloco.opcoes if o.chave == opcao), ()) if bloco else ()
        if no is None or acao.get("texto") not in escolhas:
            raise ErroDoMontador("Essa escolha não existe mais neste bloco.")
        no.setdefault("opcoes", {})[opcao] = acao["texto"]
        estado["modelo_atual"] = None
    elif tipo == "unidades":
        sessao.trocar_unidades(p, estado, dict(acao.get("escolhas") or {}))
    elif tipo == "formula":
        try:
            editor.editar(estado, p.sistema.chave, acao)
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "eixo":
        try:
            eixo.editar(estado, sessao.unidades_do_estado(p, estado), acao)
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "casos":
        if p.dominio != mb.SOLIDOS or not acao.get("casos"):
            raise ErroDoMontador("Informe as alterações dos casos de carga da montagem.")
        try:
            sessao.editar_casos(p, estado, acao["casos"])
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "catalogo":
        try:
            buscar.adotar_peca(p, estado, str(acao.get("no") or ""), str(acao.get("nome") or ""))
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "conjunto":
        try:
            conjuntos.editar(estado, acao)
        except mc.ErroDeConjunto as erro:
            raise ErroDoMontador(str(erro)) from erro
    elif tipo == "grafo":
        grafo = acao.get("grafo")
        if not isinstance(grafo, Mapping):
            raise ErroDoMontador("A ação grafo precisa do desenho.")
        estado["grafo"] = conjuntos.limpar_portas(grafo)
        if not acao.get("so_posicao"):
            estado["modelo_atual"] = None
        colados = acao.get("colados")
        if isinstance(colados, Mapping):
            pendentes = dict(estado.get("colar") or {})
            feitas = set(estado.get("colagens") or ())
            for senha, pares in colados.items():
                if str(senha) not in feitas and isinstance(pares, Mapping):
                    pendentes[str(senha)] = {str(k): str(v) for k, v in pares.items()}
            estado["colar"] = pendentes
    elif tipo == "abrir_com_valores":
        nome = str(acao.get("nome") or "")
        if nome not in p.por_nome:
            raise ErroDoMontador(f"Modelo desconhecido: {nome}.")
        valor = acao.get("valor")
        sessao.abrir_com_valores(
            p, estado, nome, dict(acao.get("valores") or {}), str(acao.get("chave") or ""),
            None if valor is None else float(valor),
        )
    else:
        raise ErroDoMontador(f"Ação desconhecida: {tipo}.")


def _avaliar_estado(
    p: Parte, estado: dict[str, Any], assinatura_salva: str | None,
    restauracao: RestauracaoDoHistorico | None = None,
) -> dict[str, Any]:
    e_folha = folha.e_folha(estado)
    try:
        resultado = sessao.avaliar(
            p, estado, assinatura_salva=assinatura_salva, incluir_editores=True,
            restauracao=restauracao,
            painel=partial(painel.montar_painel, estado) if e_folha else None,
        )
    except ErroDeLeitura as erro:
        raise ErroDoMontador(str(erro)) from erro
    if e_folha:
        resultado["folha"]["recados"] = estado.pop("recados", [])
        # Cada fórmula já diz o problema dela no painel da folha.
        resultado["avisos"] = []
    resultado["editores_de_formula"] = editor.inspetores(estado["grafo"], p.sistema.chave)
    resultado["editores_de_conjunto"] = conjuntos.inspetores(estado["grafo"])
    return resultado


def avaliar(
    nome_da_parte: str,
    estado: Mapping[str, Any] | None,
    acoes: Sequence[Mapping[str, Any]] = (),
    assinatura_salva: str | None = None,
    restauracao: RestauracaoDoHistorico | None = None,
) -> dict[str, Any]:
    """Aplica as ações (na ordem) e faz a conta, como uma rodada da tela original."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = sessao.iniciar(p, _estado_limpo(estado or {}))
        for acao in acoes:
            if acao.get("acao") in ("valor", "adotado"):
                # A tela conhecia as letras da rodada anterior (``mf_campos``): idem aqui.
                sessao.campos_da_montagem(atual)
            _aplicar_acao(p, atual, acao)
            if acao.get("acao") in ("valor", "alvo") and folha.e_folha(atual):
                folha.mirar(atual)
        resultado = _avaliar_estado(p, atual, assinatura_salva, restauracao)
        return {
            "estado": _estado_para_json(atual),
            "resultado": resultado,
            "motor": nucleo.procedencia(),
        }


def _estado_para_json(estado: Mapping[str, Any]) -> dict[str, Any]:
    """O estado que volta para o navegador (e é salvo no documento do Studio)."""
    chaves = (*sessao.CHAVES_DA_MONTAGEM, "unidades", "titulo", "letras_por_no", "colagens", "modo")
    saida = {k: copy.deepcopy(estado.get(k)) for k in chaves if k in estado}
    unidades = saida.get("unidades")
    if unidades is not None:
        saida["unidades"] = list(unidades)
    return saida


def exportar_relatorio(
    nome_da_parte: str, estado: Mapping[str, Any], formato: Literal["docx", "xlsx"],
    identificacao: Mapping[str, str] | None = None, faixa_testada: FaixaDaFolha | None = None,
) -> bytes:
    """Executa os geradores originais sobre a montagem apresentada pelo Studio.

    ``faixa_testada`` é o que a folha de fórmulas guardou da aba Testar faixa.
    """
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = _estado_limpo(estado)
        if "grafo" not in atual:
            raise ErroDoMontador("Abra uma montagem antes de baixar o relatório.")
        grafo, base, conta, alvo, _avisos = sessao.preparar_conta(p, atual)
        resposta, falha = sessao.resolver(p, atual, base, conta, alvo)
        if folha.e_folha(atual):
            # Na folha, a fórmula completa vai mesmo que falte valor em outra que não depende dela.
            if not painel.tem_conta(atual, base, resposta, sessao.unidades_do_estado(p, atual)):
                raise ErroDoMontador("Preencha os valores de uma fórmula para baixar o memorial.")
            gerar = relatorio.gerar_word if formato == "docx" else relatorio.gerar_planilha
            return gerar(
                atual, base, resposta,
                sessao.unidades_do_estado(p, atual), identificacao or {}, p.sistema.chave,
                None if faixa_testada is None else faixa_testada.model_dump(),
            )
        if falha:
            raise ErroDoMontador(falha)
        if resposta is None or resposta.montagem is None or resposta.valor is None or resposta.faltam:
            raise ErroDoMontador("Preencha todos os valores da montagem para baixar o relatório.")
        u = sessao.unidades_do_estado(p, atual)
        titulo = str(atual.get("titulo") or atual.get("modelo_atual") or p.titulo)
        origens: dict[str, str] = atual["origens"]
        relatorio_do_motor.nova_planilha()
        if formato == "xlsx":
            # O gerador escreve título e origem em células comuns. Preserve-os como texto.
            titulo = f"'{titulo}" if titulo.startswith("=") else titulo
            origens = {k: f"'{v}" if v.startswith("=") else v for k, v in origens.items()}
            return cast(bytes, mp.gerar_planilha(titulo, resposta.montagem, resposta, u, origens))
        valores = atual["valores"]
        faces, _luzes = sessao.faces(
            grafo, atual["grafo"], base, resposta, valores, alvo, u, sessao.numeros_de(valores, resposta),
        )
        return cast(bytes, mw.gerar_word(
            titulo, atual["grafo"], resposta, u, valores, origens, faces,
            rg.texto_da_resposta(resposta, u), sessao.hipoteses(p, base),
        ))


def registrar(
    nome_da_parte: str, estado: Mapping[str, Any], titulo: str,
    identificacao: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """Refaz a conta da versão gravada e usa o mesmo registro do Montador original."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = _estado_limpo(estado)
        _grafo, base, conta, alvo, _avisos = sessao.preparar_conta(p, atual)
        resposta, falha = sessao.resolver(p, atual, base, conta, alvo)
        u = sessao.unidades_do_estado(p, atual)
        if folha.e_folha(atual):
            if not painel.tem_conta(atual, base, resposta, u):
                raise ErroDoMontador("Preencha os valores de uma fórmula para registrar.")
            registro = relatorio.registro_tecnico(
                atual, base, resposta, u, identificacao or {}, p.dominio, p.modulo_id, titulo,
            )
            capacidade = REGISTRO["montador.formulas_de_artigos"]
            registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
            return cast(dict[str, Any], normalizar_registro_tecnico(registro))
        if falha:
            raise ErroDoMontador(falha)
        if resposta is None or resposta.valor is None or resposta.faltam:
            raise ErroDoMontador("Preencha todos os valores da montagem para registrar.")
        doc = rg.documento(
            p.dominio, atual["grafo"], atual["valores"], atual["origens"],
            alvo, atual.get("adotado"), atual["unidades"], atual.get("casos"),
        )
        registro = rg.registro_tecnico(
            modulo=p.titulo, modulo_id=p.modulo_id, dominio=p.dominio, titulo=titulo,
            resposta=resposta, montagem=resposta.montagem or base, doc=doc, u=u,
        )
        capacidade = REGISTRO["montador.avaliar"]
        registro.update(capacidade_id=capacidade.id, metodo_versao=capacidade.versao)
        return cast(dict[str, Any], normalizar_registro_tecnico(registro))


def ler_arquivo(nome_da_parte: str, conteudo: bytes) -> dict[str, Any]:
    """Abre um arquivo ``mecanica-toolkit/montagem/v1`` salvo pelo programa antigo ou pelo Studio."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        try:
            doc = rg.ler_documento(conteudo, p.dominio, p.sistema)
        except rg.ErroDeArquivo as erro:
            raise ErroDoMontador(str(erro)) from erro
        vazio = {
            "unidades": tuple(s.padrao for s in p.sistema.seletores),
            "grafo": {"nos": [], "fios": []},
        }
        estado = sessao.iniciar(p, vazio)
        assinatura = sessao.abrir_documento(estado, doc)
        resultado = _avaliar_estado(p, estado, assinatura)
        resultado["avisos"] = [
            *({"tipo": "alerta", "texto": texto} for texto in doc.get("avisos", ())),
            *resultado["avisos"],
        ]
        return {
            "estado": _estado_para_json(estado),
            "resultado": resultado,
            "motor": nucleo.procedencia(),
            "assinatura_salva": assinatura,
        }


def exportar_arquivo(nome_da_parte: str, estado: Mapping[str, Any]) -> bytes:
    """O mesmo arquivo que o botão "Salvar" do programa antigo gera."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = sessao.iniciar(p, _estado_limpo(estado))
        resultado = sessao.avaliar(p, atual)
        return bytes(rg.em_json(resultado["documento"]))


def explorar_resposta(
    nome_da_parte: str, estado: Mapping[str, Any], letra: str | None
) -> Exploracao:
    """Calcula uma análise independente da montagem salva, só quando solicitada."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = _estado_limpo(estado)
        _, _, conta, alvo, _ = sessao.preparar_conta(p, atual)
        if alvo is None or not conta.condicoes:
            return Exploracao()
        try:
            resposta = mt.isolar(conta, alvo, atual["valores"], atual.get("adotado"))
            valores = {k: v for k, v in atual["valores"].items() if v is not None}
            return explorar.dados(conta, resposta, valores, sessao.unidades_do_estado(p, atual), letra)
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro


def letras_repetidas(nome_da_parte: str, estado: Mapping[str, Any], no: str) -> list[str]:
    """O que a fórmula salva recém-posta na montagem tem em comum com o resto dela."""
    with nucleo.TRAVA:
        nucleo.preparar()
        parte(nome_da_parte)
        return salva.letras_repetidas(_estado_limpo(estado), no)


def calcular_casos(
    nome_da_parte: str, estado: Mapping[str, Any],
    pedidos: Sequence[Mapping[str, tuple[float, str]]],
) -> dict[str, Any]:
    """A tabela de casos e as curvas de uma folha de fórmulas."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = _estado_limpo(estado)
        if not folha.e_folha(atual):
            raise ErroDoMontador("Abra uma folha de fórmulas para fazer isso.")
        _grafo, base, conta, alvo, _avisos = sessao.preparar_conta(p, atual)

        def resolver(valores: dict[str, float]) -> float | None:
            resposta, _ = sessao.resolver(p, {**atual, "valores": valores}, base, conta, alvo)
            return None if resposta is None or resposta.faltam else resposta.valor

        try:
            return casos_da_folha.calcular(
                atual, base, sessao.unidades_do_estado(p, atual), p.sistema.chave, pedidos, resolver,
            )
        except (folha.ErroDaFolha, ErroDeLeitura) as erro:
            raise ErroDoMontador(str(erro)) from erro


def testar_faixa(
    nome_da_parte: str, estado: Mapping[str, Any], no: str,
    minimo: tuple[float, str] | None, maximo: tuple[float, str] | None,
    incognitas: Sequence[faixa.Pedida], par: tuple[str, str] | None,
) -> dict[str, Any]:
    """Quanto as incógnitas podem valer para o resultado cair na faixa pedida."""
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(nome_da_parte)
        atual = _estado_limpo(estado)
        if not folha.e_folha(atual):
            raise ErroDoMontador("Abra uma folha de fórmulas para fazer isso.")
        _grafo, base, conta, alvo, _avisos = sessao.preparar_conta(p, atual)
        resposta, _ = sessao.resolver(p, atual, base, conta, alvo)
        quadro = painel.Painel(atual, base, resposta, sessao.unidades_do_estado(p, atual))
        try:
            return faixa.testar(quadro, p.sistema.chave, no, minimo, maximo, incognitas, par)
        except (folha.ErroDaFolha, ErroDeLeitura) as erro:
            raise ErroDoMontador(str(erro)) from erro


def comparar_montagens(pedido: PedidoDeComparacao) -> Comparacao:
    with nucleo.TRAVA:
        nucleo.preparar()
        p = parte(pedido.parte)
        u = g.Unidades(p.sistema, tuple(g.unidades_lidas(p.sistema, pedido.unidades)))
        return comparar.comparar(pedido.a, pedido.b, u)


def opcoes_de_busca(pedido: b.PedidoDeOpcoes) -> b.OpcoesDeBusca:
    with nucleo.TRAVA:
        nucleo.preparar()
        try:
            return buscar.opcoes(parte(pedido.parte), _estado_limpo(pedido.estado), pedido.letras)
        except ValueError as erro:
            raise ErroDoMontador(str(erro)) from erro


def executar_busca(pedido: b.PedidoDeBusca, progresso: Callable[[str], None]) -> b.ResultadoDaBusca:
    # Só o processo isolado chama esta função. O motor da API continua livre.
    nucleo.preparar()
    return buscar.executar(parte(pedido.parte), pedido, _estado_limpo(pedido.estado), progresso)


def pode_ligar(saida: Mapping[str, Any], entrada: Mapping[str, Any]) -> bool:
    """A regra de ligação do núcleo (``montador_conjuntos._liga``), para o teste de paridade."""
    return bool(mc._liga(saida, entrada))
