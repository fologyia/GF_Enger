# ADR 0008 — Cena 3D em WebGL

Estado: decidido em 11/12/2026; implementação na frente V de `documentation/plano_de_modulos.md`.

## Contexto

O original desenha o 3D com uma cena própria em Python (`core/cena_3d.py`). A cena tem barras com o
perfil, chapas, setas, cargas, reações, apoios e rótulos. Ela é projetada num `Desenho2D` pelo
algoritmo do pintor e sai em SVG na tela (`components/cena_3d_svg`) e em PNG no Word
(`core/cena_3d_png`). Como o desenho em Python é lento, existe o limite `LIMITE_DE_FACES`.

O 3D aparece em 25 páginas, quase todas de Cargas e vento, Modelo estrutural e Estrutura metálica.
O usuário pediu que todo o 3D saia do SVG e vá para WebGL, ou algo melhor, se houver.

## Decisão

- **Na tela:** todo 3D é WebGL com three.js, nunca SVG.
- **Dados:** o Núcleo entrega a `Cena` (as primitivas de `cena_3d`) em JSON.
- **Componente comum:** um componente da plataforma desenha a cena, com órbita, zoom, seleção, rótulos e setas.
- **WebGPU:** o código da cena fica pronto para o renderizador WebGPU do three.js, com volta automática ao WebGL, quando for estável nos navegadores usados.
- **Word e PDF:** continuam com a imagem de `cena_3d_png`, feita a partir da mesma `Cena`. Página e memorial mostram a mesma coisa.
- **Paridade:** compara as primitivas da cena com as do original, não os pixels.
- **2D:** o Montador de fórmulas e Estruturas ficam em 2D. O 2D (pranchetas, diagramas, `Desenho2D`) continua em SVG.

## Consequências

- O limite de faces deixa de valer na tela; no PNG do memorial, ele continua.
- O frontend ganha o three.js. O desempenho é medido com o maior modelo dos testes.
- `components/cena_3d_svg` do original não é migrado.
