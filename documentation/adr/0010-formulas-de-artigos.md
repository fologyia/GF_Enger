# ADR 0010 — Fórmulas de artigos sobre a prancheta do Montador

Estado: decidido e implementado em 20/12/2026 (digitar e colar). A leitura de print fica para a próxima rodada.

## Contexto

O usuário acha fórmulas em estudos e artigos, muitas vezes duas ou três que se completam, e não tinha
onde aplicá-las juntas nem onde guardá-las. O bloco **Fórmula própria** do Montador só aceita conta
direta e não guarda o que a fórmula verifica.

## Decisão

- **Mesmo documento, outro modo.** A folha é um documento `formula` com `modo: "artigos"`. Conta,
  desfazer, versões e gravação são as do Montador. O bloco **Em função de** continua existindo, com o
  id `fim`; o servidor o mantém e a tela não o mostra.
- **Leitor próprio.** `artigos/leitor.py` lê faixa, mínimo, máximo e desigualdade, sem `eval` nem
  `sympify`. LaTeX, MathML e equação do Word viram o mesmo texto em `artigos/entrada.py`.
- **Duas vistas do mesmo grafo.** O modo simples junta os fios de um par numa linha só na hora de
  desenhar. O que fica gravado é sempre um fio por variável.
- **Assunto e subtítulo obrigatórios** para ir à biblioteca e ao Montador, conferidos no servidor.
  Mesmo assunto e subtítulo geram versão nova.
- **Biblioteca em arquivos**, em `data_dir/formulas/`, sem tabela nova: mudar a estrutura do banco
  manda o banco inteiro para `descartados/` (regra 8).
- **Cópia na montagem.** A fórmula entra no Montador como conjunto fechado. Mudar a biblioteca não muda
  cálculo já feito.
- **Relatórios ensinados em memória.** `artigos/relatorio_do_motor.py` ensina faixa, mínimo e máximo
  aos conversores de Word e Excel do núcleo, como `nucleo.preparar()` já fazia com os catálogos. O
  arquivo do núcleo não muda. A folha tem gerador próprio (`artigos/relatorio.py`).

## Consequências

- A grandeza de cada letra é proposta pelo nome e pela conferência de unidades. A tela mostra o que foi
  suposto, e o memorial repete o aviso até alguém confirmar.
- O registro do projeto cita a fonte informada na folha, e não as referências do Montador.
- Para o Excel, `v_d` e `v_D` são o mesmo nome: a segunda letra ganha um número (`v_D__2`).
- Ficam de fora por enquanto: print e recorte de PDF, tabela e curva, somatório e integral. O print deve
  criar os blocos nesta mesma folha, pela ação `folha`/`incluir`.

## Testar faixa: do resultado para as incógnitas

A conta inversa varre cada incógnita e refina as bordas, em vez de isolar a letra com o sympy. Assim
aparecem as duas soluções de um ângulo, e o salto de uma fórmula por faixa não vira solução falsa. Sem
limites digitados, a busca vai de 1e-9 a 1e15 na unidade da tela; no ângulo, de 0 a 90°. Um intervalo
mais estreito que o passo da busca (cerca de 2% do valor, ou 0,05% dos limites digitados) pode escapar
quando a fórmula oscila muito; digitar limites menores afina a busca.

O Word e o Excel refazem o teste guardado na folha (`relatorio_da_faixa`). No Excel ele vai em números
fixos, com aviso: refazer a busca dentro da planilha exigiria macro.

## Fórmulas como módulo à parte (20/12/2026)

As fórmulas servem a qualquer assunto, inclusive fora da engenharia, e por isso saíram de Cálculo e
desenho para o módulo próprio `formulas` (`app/modules/formulas/`, `frontend/src/modules/formulas/`).
Os caminhos da API não mudaram. A folha calcula pelas rotas do Montador, que passaram a aceitar quem tem
Cálculo ou Fórmulas (`exigir_um_dos`).

- **Parte Geral** (`artigos/geral.py`): o sistema `geral` só tem número puro e entra no motor em memória,
  sem tocar no núcleo. A unidade de cada letra é um rótulo livre (R$, %, unid.), sem conversão nem
  conferência; os números saem com centavos (1.126,83), e não com 4 algarismos. Moeda é só rótulo: o
  programa não converte nem impede somar reais com dólares.
- **Enviar para:** cada versão salva guarda `areas`: `montador`, um módulo (`maquinas`, `fluidos`,
  `termica`, `estruturas`, `metalica`), `geral` ou uma área escrita à mão. A escrita com o nome de uma
  conhecida vira ela. Fórmula antiga sem o campo vai para o Montador e para a área da parte, sem reescrever
  o arquivo. A parte Geral não vai para o Montador, que não a tem.
- **Fórmulas recebidas:** cada módulo de destino tem a ferramenta `formulas_recebidas_<módulo>`; Geral e as
  áreas escritas à mão ficam em Fórmulas. A lista (`/api/v1/formulas/received`) abre para quem tem o módulo
  da área. Abrir a fórmula cria uma folha no projeto, que calcula pelo Montador: para isso a conta precisa
  de Fórmulas ou de Cálculo e desenho.
