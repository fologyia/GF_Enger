# Prova 1: motor de desenho e nome de face

30/12/2026. PC: AMD Ryzen 7 4800H, Node 22.22.0.

**Situação: indica o occt-wasm, mas ainda não está fechada.** As provas de nomes (partes 1 a 3) rodaram antes do último ajuste de
velocidade em `peca.mjs`. Falta repeti-las com o código como está agora.

## Resultado

| Critério do plano | Medido | Passou |
|---|---|---|
| Nenhuma troca de face em silêncio | 0 em 212 faces conferidas (23 peças, 73 mudanças de cota) | Sim, antes do ajuste |
| Nenhuma pergunta quando só a medida mudou | 0. As 10 perguntas a mais foram lidas uma a uma, e em todas a forma mudou de fato | Sim, antes do ajuste |
| Mesmos nomes no OpenCASCADE 7.8.1 e no 8.0.1 | Iguais nas 96 peças | Sim, antes do ajuste |
| STEP com furo novo e trocado por revisão | Furo novo: 10 de 10 faces certas. Revisão: sempre pergunta | Sim, antes do ajuste |
| 50 operações refeitas em até 1 s | 0,70 s com nomes (pior: 0,72 s) | Sim, depois do ajuste |

## O que foi comparado

- **occt-wasm 5.31.0** (OpenCASCADE 8.0.1): é o motor por baixo do brepjs. A camada do brepjs **não foi testada**. Ela pede Node 24, e
  o que a prova precisava o occt-wasm já entrega sozinho.
- **replicad 1.2.2**: é o motor por baixo do Whittle. Do Whittle foi usado só o método de reconhecer a face (`refs.ts`), sem mudança.

## 1. Nome de face quando a cota muda

| | Certas | Perguntou, e era o certo | Perguntou porque a forma mudou | Perguntou à toa | Trocou calado |
|---|---|---|---|---|---|
| Nosso nome pela origem | 189 | 13 | 10 | 0 | **0** |
| Aparência, como no Whittle | 144 | 7 | 9 | 38 | **14** |

- Os casos obrigatórios 1 (corte coplanar) e 2 (filete que muda o vértice) estão aí dentro, junto com os dois primeiros exemplos em
  que o artigo da Universidade de Washington derrubou o Onshape. O terceiro exemplo dele, a escolha de regiões do esboço, ficou de
  fora: a prova não tem escolha de regiões.
- Exemplo de troca calada pela aparência: com o passo dos furos de 25 para 40 mm, a carga do segundo furo foi para outro furo.
- **Limites da comparação.** A aparência foi medida no occt-wasm, e não dentro do aplicativo Whittle. Em faces curvas a direção pode
  ser calculada de outro jeito lá, e os números do aplicativo podem ser diferentes.
- **Limite do juiz.** Quem decide se "a forma mudou" na contagem automática são os nossos próprios nomes. Por isso as 10 perguntas
  foram conferidas à mão. Uma rodada com cotas sorteadas e um juiz independente ainda não foi feita.

## 2. Duas versões do OpenCASCADE

A referência é gravada na peça feita no 7.8.1 (Python) e procurada na peça refeita no 8.0.1 (WebAssembly).

- Os nomes saíram iguais nas 96 peças, e nenhuma face trocou.
- **Defeito encontrado e corrigido:** no tubo com furo atravessado, a troca de versão fazia perguntar sem nenhuma cota ter mudado. O
  centro da face difere até 0,000007 mm entre as versões, e a regra tratava isso como ordem. Agora o eixo com maior folga decide, e
  folga abaixo de 0,001 mm é ruído.

## 3. STEP importado

- Reabrir o mesmo arquivo dá as faces na mesma ordem.
- Trocar o arquivo por uma revisão **nunca** resolve sozinho, porque o nome leva a identidade do conteúdo.
- A proposta de pares, para a pessoa confirmar, acertou 59 de 60 em seis revisões. Na que faltou não houve proposta. Nenhuma errada.
- Só foi testado um suporte simples, feito aqui. Falta um STEP do SolidWorks.

## 4. Tempo

Peça de 50 operações e 90 faces, com o mesmo volume nos dois motores.

| | Mediana |
|---|---|
| occt-wasm, com nomes, refazer tudo | 0,70 s |
| occt-wasm, da 26ª operação em diante | 0,50 s |
| occt-wasm, malha para a tela | 0,12 s |
| replicad, sem nomes, refazer tudo | 1,03 s |

A primeira medição deu 1,36 s e reprovava. O ajuste foi calcular o centro da face só quando ele decide algo e conferir a validade uma
vez, no fim. Se a peça sair inválida, ela é refeita conferindo cada operação, para apontar a culpada. Esse segundo caminho ainda não tem
teste próprio.

## Indicação

Usar o **occt-wasm direto, com a nossa árvore e a nossa tela**: já entrega o histórico das operações e foi o mais rápido. O Whittle
continua como referência de tela, sem entrar código dele. O replicad também dá acesso ao histórico do OpenCASCADE, então serve de
reserva.

O arquivo `occt-wasm.wasm` tem licença LGPL-2.1, segundo o próprio projeto. Fica separado e trocável, como no plano.

## Para repetir

Nesta pasta:

```powershell
pnpm install --ignore-workspace --ignore-scripts
```

```powershell
uv venv --python 3.12 .venv
```

```powershell
uv pip install --python .venv/Scripts/python.exe "cadquery-ocp-novtk==7.8.1.1.post1"
```

Depois, `node prova.mjs`, `node caso3.mjs`, `node caso4.mjs` e `node tempo.mjs`. A coluna do Whittle só aparece com a variável `WHITTLE`
apontando para uma cópia do repositório dele, que não é guardada aqui.
