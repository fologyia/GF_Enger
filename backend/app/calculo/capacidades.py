"""Catálogo interno dos cálculos disponíveis no Studio."""

from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from app.schemas import (
    analise_desenho,
    analises,
    bibliotecas,
    buscas,
    cargas,
    conjuntos,
    fluidos,
    juntas,
    maquinas,
    metalica,
    modelo,
    montador,
    padrao_metalica,
    portico,
    resultados_fea,
    secoes,
    tanques,
    termica,
    verificacoes_metalicas,
    vigas,
)
from core import contencao_lateral


@dataclass(frozen=True)
class Campo:
    nome: str
    tipo: type[Any]
    # Modelos compostos declaram aqui suas unidades físicas ou de exibição.
    unidade: str | None


@dataclass(frozen=True)
class Capacidade:
    id: str
    versao: str
    metodo: str
    normas: tuple[str, ...]
    entradas: tuple[Campo, ...]
    saidas: tuple[Campo, ...]
    modulos: tuple[str, ...]


REGISTRO = MappingProxyType({
    capacidade.id: capacidade
    for capacidade in (
        *(Capacidade(
            "analises." + chave, "1.0", analises.NOMES[tipo], (),
            (Campo("entrada", analises.PedidoAnalise, None),),
            (Campo("resultado", analises.ResultadoAnalise, None),), ("analises",),
        ) for chave, tipo in analises.TIPOS.items()),
        *(Capacidade(
            f"maquinas.{chave}", "1.0", metodo, normas,
            (Campo("entrada", maquinas.PedidoMaquina, unidades),),
            (Campo("resultado", maquinas.ResultadoMaquina, unidades),), ("maquinas",),
        ) for chave, metodo, normas, unidades in (
            ("calcular_peca", "Modelos paramétricos do catálogo de peças", (), None),
            ("ajuste", "Tolerâncias e afastamentos do furo e do eixo", ("ABNT NBR 6158", "ISO 286"), "mm, µm"),
            ("aperto", "Pressão de contato e montagem por interferência pelo modelo de Lamé",
             ("ABNT NBR 6158",), "mm, µm, MPa, N·m, °C"),
            ("cadeia_de_cotas", "Acúmulo de tolerâncias no pior caso e estatístico por raiz da soma dos quadrados",
             ("ABNT NBR 6158",), "mm"),
        )),
        *(Capacidade(
            f"metalica.{ferramenta}", "1.0", verificacoes_metalicas.NOMES[tipo], (),
            (Campo("entrada", verificacoes_metalicas.PedidoDaVerificacaoMetalica, "mm, kN, kN·m"),),
            (Campo("resultado", verificacoes_metalicas.ResultadoDaVerificacaoMetalica, None),), ("metalica",),
        ) for ferramenta, tipo in verificacoes_metalicas.TIPOS.items()),
        *(Capacidade(
            f"modelo.{chave}", "1.0", metodo, (),
            (Campo("opcoes", modelo.Opcoes, None),), (Campo("consulta", modelo.ConsultaModelo, unidades),), ("modelo",),
        ) for chave, metodo, unidades in (
            ("esforcos", "Envoltória e verificações de barras com os casos importados", "kN, kN·m"),
            ("reacoes", "Ações nas bases com a convenção de sinal e os eixos selecionados", "kN, kN·m"),
            ("pilares", "Verificação de pilares e comprimentos de flambagem", "m, kN, kN·m"),
            ("sensores", "Extremos dos sensores por estado-limite e caso", "unidades dos sensores"),
            ("vista", "Varredura dos perfis ao longo dos eixos das barras", "m"),
            ("materiais", "Quantidade, massa e área da lista de corte", "kg, m, m²"),
        )),
        Capacidade(
            "metalica.viga_de_piso", "1.0",
            "Viga biapoiada: combinações ELU, flexão com FLT, FLM e FLA, cortante, flechas, vibração "
            "(Anexo L) e forças localizadas na alma",
            ("ABNT NBR 8800",), (Campo("pedido", metalica.EntradaDaVigaDePiso, "m, kN/m², kN/m, kN, mm"),),
            (Campo("resultado", metalica.ResultadoDaVigaDePiso, "kN·m, kN, mm, Hz"),), ("metalica",),
        ),
        Capacidade(
            "metalica.contencao_lateral", "1.0",
            "Força e rigidez mínimas das contenções laterais de pilares e vigas (translação e torção)",
            ("ABNT NBR 8800:2025",), (Campo("pedido", contencao_lateral.EntradaContencao, "mm, kN, kN·m"),),
            (Campo("resultado", padrao_metalica.ResultadoPadrao, "kN, kN/mm, kN·m/rad"),), ("metalica",),
        ),
        Capacidade(
            "metalica.flambagem_colunas", "1.0",
            "Barra inteira comprimida e fletida: todos os modos de flambagem, flambagem local, flexão em "
            "x e y, interação N + Mx + My, travamentos, barra composta, mão-francesa e critério Anglo",
            ("ABNT NBR 8800:2008", "ABNT NBR 8800:2025", "AISC 360-16"),
            (Campo("pedido", metalica.EntradaDaColuna, "mm, MPa, kN, kN·m"),),
            (Campo("resultado", metalica.ResultadoDaColuna, "kN, kN·m, mm"),), ("metalica",),
        ),
        Capacidade(
            "maquinas.juntas_aparafusadas", "1.0",
            "Junta aparafusada (Shigley, cap. 8): rigidez dos membros por troncos de cone, pré-carga e torque, "
            "tração com separação, grupo excêntrico no plano, cisalhamento e esmagamento, fadiga e "
            "dimensionamento inverso; nada incompleto ou fora do domínio é aprovado",
            ("Shigley, Mechanical Engineering Design, cap. 8",),
            (Campo("pedido", juntas.PedidoJunta, "N, mm, MPa, N·mm"),),
            (Campo("resultado", juntas.ResultadoDaJunta, "N, mm, MPa, N·mm"),), ("maquinas",),
        ),
        Capacidade(
            "analises.resultados_solidworks", "1.0",
            "Resultados do SolidWorks Simulation: escoamento com FS na análise linear; deformação plástica e carga "
            "de verificação na não linear; coerência do material, cobertura e pico localizado",
            ("EN 1993-1-5, Anexo C (por analogia)",),
            (Campo("pedido", resultados_fea.PedidoFea, "mm, MPa, %"),),
            (Campo("resultado", resultados_fea.ResultadoFea, "mm, MPa, %"),), ("analises",),
        ),
        Capacidade(
            "fluidos.rede_de_tubos", "1.0",
            "Rede de tubos com ramais e malhas: Darcy-Weisbach e Colebrook, continuidade nos nós e Newton "
            "(Todini e Pilati, 1988); pressões e velocidades contra os limites",
            (), (Campo("pedido", fluidos.EntradaDaRede, "m, mm, L/s, m/s"),),
            (Campo("resultado", fluidos.ResultadoDaRede, "L/s, m/s, m, kPa"),), ("fluidos",),
        ),
        Capacidade(
            "termica.circuito_fechado", "1.0",
            "Circuito fechado com ramais em paralelo: hidráulica (bomba, perdas, vaso de expansão), "
            "temperaturas em regime e o circuito no tempo, da partida a frio",
            (), (Campo("pedido", termica.EntradaDoCircuito, "m, mm, kW, °C, bar"),),
            (Campo("resultado", termica.ResultadoDoCircuito, "m³/h, bar, °C, kW"),), ("termica",),
        ),
        Capacidade(
            "termica.calor_no_tempo", "1.0",
            "Temperatura no tempo numa parede, tubo, cilindro ou esfera (uma dimensão, conferida com a "
            "solução exata em série)",
            (), (Campo("pedido", termica.EntradaDaPeca, "mm, °C, W/(m²·K), s"),),
            (Campo("resultado", termica.ResultadoDoCalor, "°C, s, kJ"),), ("termica",),
        ),
        Capacidade(
            "termica.calor_na_secao", "1.0",
            "Temperatura no tempo numa seção desenhada (duas dimensões, diferenças finitas)",
            (), (Campo("pedido", termica.EntradaDaSecaoNoTempo, "mm, °C, W/(m²·K), s"),),
            (Campo("resultado", termica.ResultadoDoCalor, "°C, s"),), ("termica",),
        ),
        Capacidade(
            "fluidos.tanque_nivel", "1.0", "Nível de um tanque no tempo (enchendo ou esvaziando por orifício, tubo ou bomba)",
            (), (Campo("pedido", tanques.EntradaDoNivel, "m, L/s, s"),),
            (Campo("resultado", tanques.ResultadoDeTanques, "m, L/s, s"),), ("fluidos",),
        ),
        Capacidade(
            "fluidos.vasos_comunicantes", "1.0", "Dois tanques ligados por um tubo até os níveis se igualarem",
            (), (Campo("pedido", tanques.EntradaDoNivel, "m, L/s, s"),),
            (Campo("resultado", tanques.ResultadoDeTanques, "m, L/s, s"),), ("fluidos",),
        ),
        Capacidade(
            "fluidos.tanque_termico", "1.0", "Temperatura de um tanque no tempo (aquecimento, perda pela parede e vazão que passa)",
            (), (Campo("pedido", tanques.EntradaTermica, "m³, kW, W/K, °C, s"),),
            (Campo("resultado", tanques.ResultadoDeTanques, "m³, kW, W/K, °C, s"),), ("fluidos",),
        ),
        Capacidade(
            "fluidos.partida_da_linha", "1.0", "Partida de uma linha: a água acelerando quando a válvula abre ou a bomba liga (coluna rígida)",
            (), (Campo("pedido", tanques.EntradaDaPartida, "m, mm, L/s, s"),),
            (Campo("resultado", tanques.ResultadoDeTanques, "m, mm, L/s, s"),), ("fluidos",),
        ),
        Capacidade(
            "fluidos.tubo_aquecendo", "1.0", "Água quente chegando num tubo frio: a parede e a água no tempo",
            (), (Campo("pedido", tanques.EntradaDoTubo, "m, mm, L/s, °C, s"),),
            (Campo("resultado", tanques.ResultadoDeTanques, "m, mm, L/s, °C, s"),), ("fluidos",),
        ),
        Capacidade(
            "fluidos.rede_no_tempo", "1.0",
            "A mesma rede ao longo do dia: padrão de consumo por hora e tanques de nível variável",
            (), (Campo("pedido", fluidos.EntradaDaRede, "h, min, m²"),),
            (Campo("resultado", fluidos.ResultadoDoDia, "m, m/s"),), ("fluidos",),
        ),
        Capacidade(
            "cargas.esqueleto", "1.0", "Áreas e larguras de influência por grade ou chapas do modelo",
            ("ABNT NBR 8800",), (Campo("pedido", cargas.Entrada, "m, kN"),),
            (Campo("resultado", cargas.Resultado, "kN, kN/m"),), ("cargas",),
        ),
        Capacidade(
            "cargas.vento_aberto", "1.0", "Reticulados planos e barras expostas ao vento",
            ("ABNT NBR 6123:2023",), (Campo("pedido", cargas.Entrada, "m, m/s"),),
            (Campo("resultado", cargas.Resultado, "kN, kN·m"),), ("cargas",),
        ),
        Capacidade(
            "cargas.vento_edificio", "1.0", "Pressões nas zonas, arrasto, atrito, torção e pórtico plano",
            ("ABNT NBR 6123:2023",), (Campo("pedido", cargas.Entrada, "m, m/s"),),
            (Campo("resultado", cargas.Resultado, "kN/m², kN, mm"),), ("cargas",),
        ),
        Capacidade(
            "cargas.plano", "1.0", "Catálogo de ações e combinações por estado limite",
            ("ABNT NBR 8800", "ABNT NBR 8681"), (Campo("pedido", cargas.Entrada, "unidade da ação"),),
            (Campo("resultado", cargas.Resultado, "fatores adimensionais"),), ("cargas",),
        ),
        Capacidade(
            "cargas.casos", "1.0", "Superposição linear por cenário e envelope por componente",
            (), (Campo("pedido", cargas.Entrada, "kN, kN·m, bar, °C"),),
            (Campo("resultado", cargas.Resultado, "kN, kN·m, bar, °C"),), ("cargas",),
        ),
        Capacidade(
            "plataforma.converter_unidades", "1.0", "Conversão dimensional, com termo afim em temperatura",
            (), (Campo("pedido", bibliotecas.PedidoDeConversao, "unidade de origem"),),
            (Campo("conversao", bibliotecas.ConversaoDeUnidade, "unidade de destino"),), ("plataforma",),
        ),
        Capacidade(
            "plataforma.deslocamento_topo", "1.0", "Limite geométrico do deslocamento horizontal do topo",
            ("ABNT NBR 8800", "Anglo American AA-BR-DPST-DR-0001, quando aplicável"),
            (Campo("base", dict[str, Any], None), Campo("altura_m", float, "m"), Campo("pisos", int, "1")),
            (Campo("deslocamento_mm", float, "mm"),), ("plataforma",),
        ),
        Capacidade(
            "plataforma.calculo_externo", "1.0", "Registro dos dados informados pelo responsável",
            (), (Campo("entradas", list[dict[str, str]], None),),
            (Campo("resultados", list[dict[str, str]], None),), ("plataforma",),
        ),
        Capacidade(
            "montador.avaliar", "1.0", "Solução do grafo de equações e verificação por caso de carga",
            (),
            (Campo("pedido", montador.PedidoDeAvaliacao, "unidade de cada grandeza"),),
            (Campo("avaliacao", montador.Avaliacao, "unidade de cada grandeza"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.formulas_de_artigos", "1.0",
            "Fórmulas digitadas ou coladas, ligadas pela variável, com faixa, mínimo, máximo e unidade fixa",
            (),
            (Campo("pedido", montador.PedidoDeAvaliacao, "unidade de cada grandeza"),),
            (Campo("avaliacao", montador.Avaliacao, "unidade de cada grandeza"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.eixo", "1.0", "Seções críticas calculadas por trecho, entalhe e carregamento",
            (),
            (
                Campo("trechos", list[montador.TrechoDeEixo], "unidade de comprimento do Montador"),
                Campo("elementos", list[montador.ElementoDeEixo], "unidade de comprimento e massa do Montador"),
            ),
            (Campo("secoes", list[dict[str, Any]], "unidade de cada grandeza"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.explorar", "1.0", "Sensibilidade, curvas de uso e varredura paramétrica",
            (),
            (Campo("pedido", montador.PedidoDeExploracao, "unidade de cada grandeza"),),
            (Campo("exploracao", montador.Exploracao, "unidade de cada eixo; uso adimensional"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.comparar", "1.0", "Avaliação de duas montagens nas mesmas unidades",
            (),
            (Campo("pedido", montador.PedidoDeComparacao, "unidades selecionadas"),),
            (Campo("comparacao", montador.Comparacao, "unidades selecionadas"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.buscar_faixas", "1.0", "Busca em grade nas faixas das grandezas selecionadas",
            (),
            (Campo("pedido", buscas.PedidoDeFaixas, "unidade de cada grandeza"),),
            (Campo("resultado", buscas.ResultadoDeFaixas, "unidade de cada grandeza; uso adimensional"),),
            ("calculo",),
        ),
        Capacidade(
            "montador.buscar_catalogo", "1.0", "Teste dos candidatos das famílias de catálogo selecionadas",
            (),
            (Campo("pedido", buscas.PedidoDeCatalogo, "unidade de cada grandeza"),),
            (Campo("resultado", buscas.ResultadoDeCatalogo, "kg/m; uso adimensional"),),
            ("calculo",),
        ),
        Capacidade(
            "desenho.analisar", "1.0", "Medidas calibradas do desenho e avaliação das marcas pelo Montador",
            (),
            (Campo("pedido", analise_desenho.PedidoDeAnalise, "base N, mm, rad; coordenadas conforme o fundo"),),
            (Campo("marcas", list[analise_desenho.MarcaAnalisada], "unidade de cada grandeza"),),
            ("calculo",),
        ),
        Capacidade(
            "desenho.limite", "1.0", "Limite de uma medida vinculada a uma marca de análise",
            (),
            (Campo("pedido", analise_desenho.PedidoDeLimiteDoEsboco, "mm; base N, mm, rad na marca"),),
            (Campo("limite", analise_desenho.LimiteDoEsboco, "mm"),),
            ("calculo",),
        ),
        Capacidade(
            "secao.propriedades", "1.0", "Integrais de contorno pelo teorema de Green e malha da seção",
            (),
            (Campo("pedido", secoes.PedidoDeSecao, "mm"),),
            (Campo("propriedades", secoes.SecaoAvaliada, "mm, cm², cm³, cm⁴, cm⁶, kg/m conforme o campo"),),
            ("plataforma",),
        ),
        Capacidade(
            "secao.tensoes", "1.0", "Campos de tensão por malha, verificações e avaliações em pontos",
            ("ABNT NBR 8800, 5.4.3 (quando aplicável à verificação de cisalhamento)",),
            (Campo("pedido", secoes.PedidoDeTensoes, "mm, kN, kN·m, MPa"),),
            (Campo("tensoes", secoes.TensoesDaSecao, "MPa; coordenadas em mm"),),
            ("plataforma",),
        ),
        Capacidade(
            "secao.testar", "1.0", "Varredura paramétrica de contornos, regras e configurações",
            (),
            (Campo("pedido", secoes.PedidoDeTeste, "mm"),),
            (Campo("resultado", dict[str, Any], "unidade de cada propriedade da seção"),),
            ("plataforma",),
        ),
        Capacidade(
            "secao.varrer", "1.0", "Avaliação das propriedades ao longo da faixa de uma letra",
            (),
            (Campo("pedido", secoes.PedidoDeVarredura, "mm"),),
            (Campo("resultado", dict[str, Any], "unidade de cada propriedade da seção"),),
            ("plataforma",),
        ),
        Capacidade(
            "estruturas.secao_do_catalogo", "1.0", "Propriedades do perfil e módulo resistente pela fibra extrema",
            (),
            (Campo("nome", str, None),),
            (Campo("propriedades", portico.SecaoDaPeca, "mm², mm³, mm⁴"),),
            ("estruturas",),
        ),
        Capacidade(
            "estruturas.portico", "1.0", "Rigidez direta de pórtico plano e envoltória por combinação",
            (),
            (Campo("portico", portico.Portico, "unidade de cada campo; inclui mm, kN e kN·m"),),
            (Campo("resultado", portico.ResultadoDoPortico, "N, N·mm, mm, rad"),),
            ("estruturas",),
        ),
        Capacidade(
            "estruturas.viga", "1.0", "Rigidez direta de Euler–Bernoulli e esforços analíticos por trecho",
            (),
            (Campo("modelo", vigas.ModeloDaViga, "unidade de cada campo; inclui m, kN, kN·m"),),
            (
                Campo("resultado", vigas.ResultadoDaViga, "unidade de cada campo"),
                Campo("secao", vigas.SecaoNaViga, "kN, kN·m, mm, MPa"),
            ),
            ("estruturas",),
        ),
        Capacidade(
            "estruturas.conjunto", "1.0", "Equilíbrio ou rigidez linear de corpos rígidos e solução por trajetória",
            (),
            (Campo("pedido", conjuntos.PedidoDeSolucao, "unidades declaradas no modelo"),),
            (Campo("resultado", conjuntos.ResultadoDoConjunto, "base N, mm, rad"),),
            ("estruturas",),
        ),
    )
})
