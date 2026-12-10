"""Conferência de um conjunto antes de resolver (Adendo A, P0).

Tudo o que dá para conferir sem resolver a física: identidades, referenciais, portas e graus de
liberdade das interfaces, leis das molas, dimensões das ações, casos, subfluxos versionados da
biblioteca do Montador, escopos e vínculos de parâmetros. Erro bloqueia a solução
(``incompativel``); alerta não (uma versão mais nova do subfluxo, por exemplo: a usada fica).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterable, Mapping

from app.modules.conjuntos import fisica
from app.modules.conjuntos import unidades as un
from app.schemas import conjuntos as c

#: (domínio, nome) → versões guardadas na biblioteca de conjuntos do Montador.
Biblioteca = Mapping[tuple[str, str], Iterable[int]]
Anotar = Callable[[str, str, str], None]


def conferir(conjunto: c.Conjunto, biblioteca: Biblioteca) -> c.ConferenciaDoConjunto:
    saida: list[c.Diagnostico] = []

    def erro(codigo: str, onde: str, texto: str) -> None:
        saida.append(c.Diagnostico(nivel="erro", codigo=codigo, onde=onde, texto=texto))

    def alerta(codigo: str, onde: str, texto: str) -> None:
        saida.append(c.Diagnostico(nivel="alerta", codigo=codigo, onde=onde, texto=texto))

    # Identidades: repetidas confundem a ligação entre as três representações.
    grupos = {
        "referencial": [r.id for r in conjunto.referenciais],
        "instância": [i.id for i in conjunto.instancias],
        "interface": [i.id for i in conjunto.interfaces],
        "fonte": [f.id for f in conjunto.fontes],
        "caso": [k.id for k in conjunto.casos],
        "critério": [k.id for k in conjunto.criterios],
        "parâmetro": [p.id for p in conjunto.parametros],
    }
    for tipo, ids in grupos.items():
        for id_, vezes in Counter(ids).items():
            if vezes > 1:
                erro("id_repetido", id_, f"O id {id_!r} aparece {vezes} vezes entre as {tipo}s.")

    referenciais = {r.id: r for r in conjunto.referenciais}
    if fisica.GLOBAL in referenciais:
        erro("referencial_global", fisica.GLOBAL, "O referencial 'global' é fixo e não se redefine.")
    for ref in conjunto.referenciais:
        if not fisica.ortonormais(ref.eixos):
            erro("eixos", ref.id, "Os eixos do referencial têm que ser ortonormais e de mão direita.")
        try:
            fisica.cadeia(referenciais, ref.id)
        except fisica.ErroDeReferencial as falha:
            erro("referencial", ref.id, str(falha))

    def existe_referencial(id_: str, onde: str) -> None:
        if id_ != fisica.GLOBAL and id_ not in referenciais:
            erro("referencial", onde, f"O referencial {id_!r} não existe.")

    instancias = {i.id: i for i in conjunto.instancias}
    escopos = {"global", *instancias}
    parametros = {p.id: p for p in conjunto.parametros}
    for inst in conjunto.instancias:
        for p in inst.parametros:
            if p.id in parametros:
                erro("id_repetido", p.id, f"O parâmetro {p.id!r} aparece mais de uma vez.")
            parametros[p.id] = p
    for inst in conjunto.instancias:
        existe_referencial(inst.referencial, inst.id)
        if inst.dentro_de is not None and inst.dentro_de not in instancias:
            erro("hierarquia", inst.id, f"A instância {inst.dentro_de!r} de que esta faz parte não existe.")
        for nome, ids in (("porta", [p.id for p in inst.portas]), ("região", [r.id for r in inst.regioes]),
                          ("modelo", [m.id for m in inst.modelos])):
            for id_, vezes in Counter(ids).items():
                if vezes > 1:
                    erro("id_repetido", f"{inst.id}.{id_}", f"A {nome} {id_!r} se repete na instância.")
        for porta in inst.portas:
            existe_referencial(porta.ponto.referencial, f"{inst.id}.{porta.id}")
        regioes = {r.id for r in inst.regioes}
        for regiao in inst.regioes:
            existe_referencial(regiao.posicao.referencial, f"{inst.id}.{regiao.id}")
        for modelo in inst.modelos:
            onde = f"{inst.id}.{modelo.id}"
            if modelo.regiao is not None and modelo.regiao not in regioes:
                erro("regiao", onde, f"A região {modelo.regiao!r} não existe na instância.")
            _conferir_subfluxo(modelo.subfluxo, biblioteca, onde, erro, alerta)
            for publica, parametro in modelo.entradas.items():
                if parametro not in parametros:
                    erro("parametro", onde, f"A porta {publica!r} recebe o parâmetro {parametro!r}, que não existe.")
        if inst.definicao is not None:
            _conferir_subfluxo(inst.definicao, biblioteca, inst.id, erro, alerta)

    for p in parametros.values():
        if p.escopo not in escopos:
            erro("escopo", p.id, f"O escopo {p.escopo!r} não é 'global' nem uma instância.")
        if p.de is not None and p.de not in parametros:
            erro("parametro", p.id, f"O parâmetro {p.de!r} de onde este sai não existe.")
        elif p.de is not None and not un.mesma_dimensao(parametros[p.de].dimensao, p.dimensao):
            erro("dimensao", p.id, f"{p.de} é {parametros[p.de].dimensao}, não {p.dimensao}.")
    for ciclo in _ciclos({p.id: p.de for p in parametros.values() if p.de in parametros}):
        erro("ciclo", ciclo[0], "Os parâmetros se referenciam em ciclo: " + " → ".join([*ciclo, ciclo[0]]) + ".")

    for itf in conjunto.interfaces:
        existe_referencial(itf.referencial, itf.id)
        graus = itf.graus()
        for lado in (itf.a, itf.b):
            if lado is None:
                continue
            ligada = instancias.get(lado.instancia)
            if ligada is None:
                erro("interface", itf.id, f"A instância {lado.instancia!r} não existe.")
                continue
            achada = next((p for p in ligada.portas if p.id == lado.porta), None)
            if achada is None:
                erro("interface", itf.id, f"A porta {lado.porta!r} não existe em {lado.instancia}.")
            elif not graus <= achada.graus:
                faltam = ", ".join(sorted(graus - achada.graus))
                erro("graus", itf.id, f"A porta {lado.instancia}.{lado.porta} não tem os graus {faltam}.")
        if itf.b is not None and itf.a.instancia == itf.b.instancia:
            erro("interface", itf.id, "Uma interface liga duas instâncias diferentes.")
        lei = c.LEI_DAS_MOLAS.get(itf.tipo)
        if lei is not None:
            if itf.rigidez is None:
                erro("lei", itf.id, "Uma mola precisa da rigidez (lei força–deslocamento ou momento–rotação).")
            elif not un.mesma_dimensao(itf.rigidez.dimensao, lei):
                erro("lei", itf.id, f"A rigidez desta mola é {lei}, não {itf.rigidez.dimensao}.")
            elif itf.rigidez.na_base() <= 0:
                erro("lei", itf.id, "A rigidez da mola tem que ser positiva.")
        elif itf.rigidez is not None:
            alerta("lei", itf.id, f"Uma interface {itf.tipo} não usa rigidez; o valor fica de fora.")
        if not graus:
            erro("graus", itf.id, "A interface não transfere nenhum grau de liberdade.")

    fontes = {f.id: f for f in conjunto.fontes}
    for fonte in conjunto.fontes:
        if fonte.instancia not in instancias:
            erro("fonte", fonte.id, f"A instância {fonte.instancia!r} não existe.")
        existe_referencial(fonte.ponto.referencial, fonte.id)
        existe_referencial(fonte.vetor.referencial, fonte.id)
        esperada = c.DIMENSAO_DA_FONTE[fonte.tipo]
        if not un.mesma_dimensao(fonte.vetor.dimensao, esperada):
            erro("dimensao", fonte.id, f"Uma fonte de {fonte.tipo} é {esperada}, não {fonte.vetor.dimensao}.")
        if fonte.variavel is not None:
            variavel = parametros.get(fonte.variavel)
            if variavel is None:
                erro("parametro", fonte.id, f"O parâmetro {fonte.variavel!r} que multiplica a fonte não existe.")
            elif variavel.dimensao != "puro":
                erro("dimensao", fonte.id, f"O multiplicador {variavel.id} tem que ser adimensional.")
    for caso in conjunto.casos:
        if not caso.parcelas:
            alerta("caso", caso.id, "O caso não tem nenhuma ação.")
        for parcela in caso.parcelas:
            if parcela.fonte not in fontes:
                erro("caso", caso.id, f"A fonte {parcela.fonte!r} não existe.")

    for criterio in conjunto.criterios:
        dona = instancias.get(criterio.instancia)
        if dona is None:
            erro("criterio", criterio.id, f"A instância {criterio.instancia!r} não existe.")
        elif criterio.modelo is not None and not any(m.id == criterio.modelo for m in dona.modelos):
            erro("criterio", criterio.id, f"O modelo {criterio.modelo!r} não existe em {dona.id}.")
        pedido = criterio.solicitacao
        if pedido is None:
            alerta("criterio", criterio.id, "Sem solicitação: o critério não entra na trajetória.")
            continue
        if criterio.limite is None:
            alerta("criterio", criterio.id, "Sem limite R: o critério não entra na trajetória.")
        elif not un.mesma_dimensao(criterio.limite.dimensao, c.DIMENSAO_DA_SOLICITACAO[pedido.tipo]):
            erro("dimensao", criterio.id,
                 f"O limite é {criterio.limite.dimensao}, mas {pedido.tipo} pede {c.DIMENSAO_DA_SOLICITACAO[pedido.tipo]}.")
        elif criterio.limite.na_base() <= 0:
            erro("criterio", criterio.id, "O limite R precisa ser positivo (U = S/R).")
        if pedido.tipo == c.TipoDeSolicitacao.momento_maximo:
            if pedido.interface is not None:
                erro("criterio", criterio.id, "O momento máximo é da instância: não leva interface.")
        else:
            alvo = next((i for i in conjunto.interfaces if i.id == pedido.interface), None)
            if alvo is None:
                erro("criterio", criterio.id, f"A interface {pedido.interface!r} não existe.")
            elif criterio.instancia not in (alvo.a.instancia, alvo.b.instancia if alvo.b else None):
                alerta("criterio", criterio.id, f"A interface {alvo.id} não toca {criterio.instancia}.")

    estado = c.EstadoDoResultado.incompativel if any(d.nivel == "erro" for d in saida) else c.EstadoDoResultado.valido
    return c.ConferenciaDoConjunto(estado=estado, diagnosticos=saida)


def _conferir_subfluxo(
    definicao: c.DefinicaoVersionada, biblioteca: Biblioteca, onde: str, erro: Anotar, alerta: Anotar
) -> None:
    versoes = sorted(biblioteca.get((definicao.dominio, definicao.nome), ()))
    if not versoes:
        erro("subfluxo", onde, f"O conjunto {definicao.nome!r} não está na biblioteca do Montador.")
    elif definicao.versao not in versoes:
        erro("subfluxo", onde, f"A versão {definicao.versao} de {definicao.nome!r} não existe (há {versoes}).")
    elif versoes[-1] > definicao.versao:
        alerta("subfluxo", onde, f"{definicao.nome!r} tem a versão {versoes[-1]}; o conjunto continua na {definicao.versao}.")


def _ciclos(aponta: Mapping[str, str | None]) -> list[list[str]]:
    """Ciclos num grafo em que cada nó aponta para no máximo um outro."""
    achados: list[list[str]] = []
    terminados: set[str] = set()
    for inicio in aponta:
        caminho: list[str] = []
        posicao: dict[str, int] = {}
        atual: str | None = inicio
        while atual is not None and atual not in terminados:
            if atual in posicao:
                achados.append(caminho[posicao[atual]:])
                break
            posicao[atual] = len(caminho)
            caminho.append(atual)
            atual = aponta.get(atual)
        terminados.update(caminho)
    return achados
