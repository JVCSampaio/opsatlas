# Idioma visual

O OpsAtlas não tem guia de marca externo. Estes são os elementos que só ele usa, decididos no [preflight](PREFLIGHT.md). Toda tela nova sai daqui.

## Os elementos

| Elemento | Como aparece |
| --- | --- |
| A linha como mapa | As estações na ordem em que o pão passa, ligadas por uma linha fina, como uma esteira. É a navegação do operador e, no painel, o mapa de onde faltam POPs. |
| Pictogramas das estações | Cada estação desenhada como a sua máquina (masseira, divisora, forno túnel, espiral de resfriamento, fatiadora), em traço de 1,5 px num grid de 40 px. Ficam em `web/src/app/art.ts`. |
| Farinha e crosta | Fundo `--paper` cor de farinha; a cor da marca `--crust` é a crosta do pão e marca a seleção e o que é do operador (dica). |
| Cores de segurança | Seguem a NR-26 e só aparecem com essa função: vermelho emergência, amarelo atenção, azul EPI obrigatório, verde feito ou liberado. Nunca como decoração. |
| Tipografia de placa | Barlow Condensed nos títulos, códigos de POP e números; Barlow no texto. Servidas localmente para funcionar sem internet. |
| A marca | Um losango dentro de outro: o "você está aqui" de um atlas. |

## Onde gastar e onde economizar

| Superfície | Tratamento | Por quê |
| --- | --- | --- |
| Cartão do POP | O maior objeto da tela, passos com número grande e toque para marcar feito | É o que o operador veio buscar |
| Cartão de emergência | Sóbrio: vermelho, passos, ramais, o que não fazer. Nada além | Pressa e risco |
| Mapa da linha | Vivo: pictogramas, seleção com cor e marca embaixo do nome | Navegação e identidade |
| Painel | Números grandes, gráfico com a paleta validada, lacunas em lista | Decisão da gerência |

## Regras

- Alvos de toque de 56 px no mínimo (luva).
- Seleção sempre com cor e uma segunda pista (marca embaixo, círculo preenchido, check).
- Traços de 1 px; os mais grossos têm o motivo escrito no CSS.
- Gráficos usam `--series-answered` e `--series-gap`, validados contra daltonismo.
- Nada de texto explicando a interface: o estado aparece no próprio objeto.
