# ADR 0009 — Idioma da tela: pt-BR e inglês

Estado: decidido em 11/12/2026; implementação nas frentes L1 e L2 de
`documentation/plano_de_modulos.md`.

## Contexto

O usuário quer o programa também em inglês, só na tela. Os memoriais Word e PDF ficam em pt-BR por
enquanto. O núcleo copiado gera os textos em pt-BR (rótulos dos campos, nomes de blocos, nomes das
verificações, memoriais).

## Decisão

- **Idiomas:** pt-BR é o padrão; inglês é a opção.
- **Escolha do idioma:** por conta, com o idioma do navegador como reserva.
- **Textos da tela:** ficam em catálogos (`i18next`) desde a primeira tela de cada frente. Os títulos do catálogo de módulos vêm nos dois idiomas.
- **Mensagens da API:** a API devolve código mais mensagem em pt-BR, e a tela traduz pelo código.
- **Word e PDF:** ficam em pt-BR por enquanto.

## Consequências

- **Limite registrado:** os textos que vêm do núcleo aparecem em pt-BR também na tela em inglês, até haver um glossário por chave (evolução).
- **Regra 5 do CONTINUACAO:** passa a dizer pt-BR e inglês na tela, com memoriais em pt-BR.
