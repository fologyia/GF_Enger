"""Refaz as peças da prova no OpenCASCADE 7.8.1, com a mesma regra de nomes de `nomes.mjs`.

Uso: python -I occt781.py entrada.json saida.json   (a entrada sai de `caso3.mjs`)
"""
import json
import math
import sys

from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakeVertex, BRepBuilderAPI_MakeWire
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.BRepFilletAPI import BRepFilletAPI_MakeChamfer, BRepFilletAPI_MakeFillet
from OCP.BRepGProp import BRepGProp
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.BRepTools import BRepTools
from OCP.GProp import GProp_GProps
from OCP.gp import gp_Ax2, gp_Circ, gp_Dir, gp_Pnt, gp_Vec
from OCP.ShapeFix import ShapeFix_Face
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS
from OCP.TopTools import TopTools_IndexedMapOfShape, TopTools_ListOfShape

chave = " + ".join
soma = lambda a, b, k=1: [x + k * y for x, y in zip(a, b)]
vezes = lambda a, k: [x * k for x in a]
cruz = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


class Pergunta(Exception):
    pass


def mapa(forma, tipo):
    m = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(forma, tipo, m)
    return m


def itens(m):
    return [m.FindKey(i) for i in range(1, m.Extent() + 1)]


def medir(forma):
    mf = mapa(forma, TopAbs_FACE)
    faces = [TopoDS.Face_s(f) for f in itens(mf)]
    donos = {}
    ma = mapa(forma, TopAbs_EDGE)
    for i, f in enumerate(faces):
        for e in itens(mapa(f, TopAbs_EDGE)):
            donos.setdefault(ma.FindIndex(e) - 1, []).append(i)
    arestas = [donos.get(i, []) for i in range(ma.Extent())]
    vizinhos = [sorted({b for fs in arestas if i in fs for b in fs if b != i}) for i in range(len(faces))]
    centros = []
    for f in faces:
        g = GProp_GProps()
        BRepGProp.SurfaceProperties_s(f, g)
        c = g.CentreOfMass()
        centros.append([c.X(), c.Y(), c.Z()])
    return {"forma": forma, "mapa": mf, "faces": faces, "mapa_arestas": ma, "arestas": arestas, "vizinhos": vizinhos, "centros": centros}


def fechar(op, conta, entradas, medida, eixos, fundo=None, topo=None):
    """`entradas`: (forma, origens por face, rótulo por aresta). A regra é a de `nomes.mjs`."""
    mf = medida["mapa"]
    origens = [set() for _ in range(mf.Extent())]
    achar = lambda s: mf.FindIndex(s) - 1 if s.ShapeType() == TopAbs_FACE else -1
    for forma, nomes, aresta in entradas:
        for i, f in enumerate(itens(mapa(forma, TopAbs_FACE))):
            if not nomes[i]:
                continue
            destinos = {achar(f)} | {achar(s) for s in conta.Modified(f)}
            for p in destinos - {-1}:
                origens[p].update(nomes[i])
        for i, e in enumerate(itens(mapa(forma, TopAbs_EDGE))):
            rotulo = aresta(i) if aresta else None
            if rotulo:
                for p in {achar(s) for s in conta.Generated(e)} - {-1}:
                    origens[p].add(f"{op}/{rotulo}")
    if fundo is not None:
        origens[achar(fundo)].add(f"{op}/fundo")
        origens[achar(topo)].add(f"{op}/topo")
    nomes = [sorted(o) for o in origens]
    for i in [i for i, n in enumerate(nomes) if not n]:
        da_operacao = sorted({n for n in (chave(nomes[v]) for v in medida["vizinhos"][i]) if n.startswith(f"{op}/") and "/canto(" not in n})
        nomes[i] = [f"{op}/canto({', '.join(da_operacao)})"] if len(da_operacao) >= 2 else [f"{op}/sem-explicacao"]
    return {**medida, "nomes": nomes, "eixos": eixos}


def perfil(plano, contornos, de):
    no3d = lambda x, y: soma(soma(soma(plano["o"], plano["x"], x), plano["y"], y), plano["n"], de)
    fios, meios = [], []
    for c in contornos:
        fio = BRepBuilderAPI_MakeWire()
        if "circulo" in c:
            centro = no3d(c["x"], c["y"])
            meios.append((c["circulo"], centro, c["r"]))
            fio.Add(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(*centro), gp_Dir(*plano["n"])), c["r"])).Edge())
        else:
            pontos = [no3d(x, y) for _, x, y in c["linhas"]]
            for i, (nome, *_) in enumerate(c["linhas"]):
                a, b = pontos[i], pontos[(i + 1) % len(pontos)]
                meios.append((nome, vezes(soma(a, b), 0.5), 0))
                fio.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(*a), gp_Pnt(*b)).Edge())
        fios.append(fio.Wire())
    conta = BRepBuilderAPI_MakeFace(fios[0])
    for fio in fios[1:]:
        conta.Add(fio)
    acerto = ShapeFix_Face(conta.Face())
    acerto.FixOrientation()
    face, nomes = acerto.Face(), []
    for e in itens(mapa(face, TopAbs_EDGE)):
        curva = BRepAdaptor_Curve(TopoDS.Edge_s(e))
        m = curva.Value((curva.FirstParameter() + curva.LastParameter()) / 2)
        perto = min(meios, key=lambda t: abs(math.dist((m.X(), m.Y(), m.Z()), t[1]) - t[2]))
        nomes.append(perto[0])
    return face, nomes


def extrudar(o, plano):
    de = o.get("de") or 0
    face, nomes = perfil(plano, o["esboco"], de)
    conta = BRepPrimAPI_MakePrism(face, gp_Vec(*vezes(plano["n"], o["ate"] - de)))
    medida = medir(conta.Shape())
    return fechar(o["id"], conta, [(face, [[]], lambda i: f"lado({nomes[i]})")], medida, {o["id"]: [plano["n"], plano["x"], plano["y"]]},
                  conta.FirstShape(), conta.LastShape())


def achar_arestas(peca, refs):
    saida = []
    for i, r in enumerate(refs):
        par, n = sorted(r["entre"]), r.get("n", 1)
        achadas = [e for e, fs in enumerate(peca["arestas"]) if len(fs) == 2 and sorted(chave(peca["nomes"][f]) for f in fs) == par]
        if len(achadas) != n:
            raise Pergunta(f"pergunta: esperava {n} aresta(s) entre {r['entre'][0]} e {r['entre'][1]} e achei {len(achadas)}")
        saida += [(e, f"a{i}") for e in achadas]
    return saida


def plano_de(peca, p):
    if "sobre" not in p:
        return {**p, "y": cruz(p["n"], p["x"])}
    achadas = [i for i, n in enumerate(peca["nomes"]) if chave(n) == p["sobre"]]
    if len(achadas) != 1:
        raise Pergunta(f"pergunta: o plano do esboço ({p['sobre']}) tem {len(achadas)} face(s)")
    face = peca["faces"][achadas[0]]
    d = BRepAdaptor_Surface(face).Plane().Axis().Direction()
    s = -1 if face.Orientation() == TopAbs_REVERSED else 1
    n = [s * d.X(), s * d.Y(), s * d.Z()]
    return {"o": vezes(n, sum(a * b for a, b in zip(peca["centros"][achadas[0]], n))), "x": p["x"], "n": n, "y": cruz(n, p["x"])}


def lista(forma):
    saida = TopTools_ListOfShape()
    saida.Append(forma)
    return saida


def montar(operacoes):
    peca, falhas = None, []
    for o in operacoes:
        try:
            if o["tipo"] in ("filete", "chanfro"):
                escolhidas = achar_arestas(peca, o["arestas"])
                rotulos, atual = dict(escolhidas), peca
                conta = (BRepFilletAPI_MakeFillet if o["tipo"] == "filete" else BRepFilletAPI_MakeChamfer)(peca["forma"])
                for e, _ in escolhidas:
                    conta.Add(o["raio"], TopoDS.Edge_s(peca["mapa_arestas"].FindKey(e + 1)))
                conta.Build()
                entradas = [(peca["forma"], peca["nomes"], lambda i: rotulos.get(i) or
                             f"prolongado({' & '.join(sorted(chave(atual['nomes'][f]) for f in atual['arestas'][i]))})")]
                eixos = peca["eixos"]
            else:
                ferramenta = extrudar(o, plano_de(peca, o.get("plano") or {"o": [0, 0, 0], "x": [1, 0, 0], "n": [0, 0, 1]}))
                if peca is None:
                    peca = ferramenta
                    continue
                conta = BRepAlgoAPI_Cut() if o.get("corta") else BRepAlgoAPI_Fuse()
                conta.SetArguments(lista(peca["forma"]))
                conta.SetTools(lista(ferramenta["forma"]))
                conta.Build()
                conta.SimplifyResult(True, True, 1e-9)
                entradas = [(peca["forma"], peca["nomes"], None), (ferramenta["forma"], ferramenta["nomes"], None)]
                eixos = {**peca["eixos"], **ferramenta["eixos"]}
            forma = conta.Shape()
            if not BRepCheck_Analyzer(forma).IsValid():
                raise ValueError("a operação gerou uma peça inválida")
            peca = fechar(o["id"], conta, entradas, medir(forma), eixos)
        except Exception as e:  # a operação que falha fica marcada, e a peça segue do último estado bom
            falhas.append({"op": o["id"], "motivo": str(e)})
            if peca is None:
                raise
    return peca, falhas


def na_face(peca, ponto):
    p = BRepBuilderAPI_MakeVertex(gp_Pnt(*ponto)).Vertex()
    return [i for i, f in enumerate(peca["faces"]) if BRepExtrema_DistShapeShape(p, f).Value() < 1e-6]


entrada, saida = sys.argv[1:3]
resultado = []
for item in json.load(open(entrada, encoding="utf-8")):
    peca, falhas = montar(item["ops"])
    resultado.append({"nomes": peca["nomes"], "vizinhos": peca["vizinhos"], "centros": peca["centros"], "eixos": peca["eixos"], "falhas": falhas,
                      "alvos": {nome: na_face(peca, p) for nome, p in item["pontos"].items() if p}})
json.dump(resultado, open(saida, "w", encoding="utf-8"), ensure_ascii=False)
print(len(resultado), "peças no OpenCASCADE 7.8.1")
