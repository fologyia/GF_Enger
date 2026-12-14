# Padrão visual das páginas e páginas a melhorar

Pedido do usuário em 14/12/2026, sobre o programa publicado na VPS.

## Pedidos

1. Todas as páginas com a mesma qualidade visual, padronizadas. A referência é o Montador; o
   exemplo do problema foi a página Vigas de piso.
2. "Nova montagem" deve perguntar o tipo (mecânica, fluidos, térmica ou processos).
3. Páginas migradas de forma pobre são refeitas aos poucos. Manter a lista abaixo.
4. Onde há desenho, poder digitar os valores no próprio desenho, com o desenho ocupando bem a
   página.

## O padrão

Página de cálculo (formulário com resultado):

- cabeçalho com o título, o texto de apresentação e a barra do item (escolher, nome, novo, gravar);
- duas colunas quando há largura: à esquerda os dados, em cartões; à direita o resultado, com as
  métricas, o desenho grande e as tabelas. Cada coluna rola sozinha, para o desenho não sair da
  vista enquanto se muda um dado;
- em tela estreita, uma coluna só;
- no desenho, os valores que são dados de entrada são clicáveis e se editam ali mesmo.

Componentes: `frontend/src/modules/plataforma/PaginaDeCalculo.tsx` (colunas) e
`frontend/src/components/DesenhoEditavel.tsx` (valores no desenho).

## Situação por página

| Página | Duas colunas | Valores no desenho |
|---|---|---|
| Vigas de piso | feito | feito |
| Flambagem de colunas | falta | falta |
| Verificações de ligações, bases, fadiga e incêndio (`CentroDaVerificacao`) | falta | sem desenho |
| Contenção lateral e demais do molde `PaginaPadrao` (branch `codex/completar-estrutura-metalica`, ainda fora do `main`) | falta | falta |
| Fluidos: Rede de tubos; Tanques e linhas | falta | falta |
| Térmica: Circuito fechado; Calor no tempo | falta | falta |
| Elementos de máquinas; Análises avançadas | falta | falta |
| Cargas e vento; Modelo estrutural; Base técnica | falta | falta |

Os cartões brancos (`Bloco` e `Metrica` de `modules/metalica/comum.tsx`) já valem para as páginas
da Estrutura metálica; as dos outros módulos ainda usam as próprias peças.

## Páginas pobres, a refazer

### Vento em estruturas abertas (CV-002), o exemplo do usuário

Hoje é um formulário genérico (`frontend/src/modules/cargas`). A página do programa antigo
(`app_pages/vento_estrutura_aberta.py`) tem, e a do Studio precisa ter:

- escolha entre "Pórticos regulares (grade)" e "Viga a viga, pilar a pilar";
- o quadro "O que esta página não faz";
- identificação (obra, TAG, responsável, data) e estrutura, com perfis em lista;
- métricas: vento em X e em Y, momento na base em X e em Y, q no topo;
- abas de resultado: desenhos, forças por nível, forças nos nós, cargas nas barras, coeficientes;
- desenho 3D da estrutura com a força de cada pórtico (no Studio, em WebGL: ADR 0008).

### A levantar

As demais páginas de `frontend/src/modules/cargas` e `modelo` ainda precisam ser comparadas com as
do programa antigo, uma a uma.
