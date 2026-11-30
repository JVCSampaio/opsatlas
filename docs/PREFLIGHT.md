# Preflight: assistente de POPs para linha de produção (30/11/2026)

**A aposta:** um operador resolve um desvio de linha seguindo o POP vigente, sem depender de encontrar o líder.
**Variável:** tempo até a ação correta num desvio; perguntas sem POP que responda viram lista de POPs a escrever.
**O que não fazer:** o assistente nunca inventa procedimento. Emergência mostra um cartão aprovado, nunca texto gerado. Nada de nome, logo ou POP de empresa no repositório público.
**Formato de entrega:** link que abre sem instalar (demo estática no GitHub Pages, roda no navegador com POPs fictícios) e a versão completa com API.

## Respostas do dono

| Pergunta | Resposta |
|---|---|
| Onde construir | Evoluir o OpsAtlas (motor de busca com fonte e abstenção já medido) |
| Dados e marca | Repositório público genérico: linha fictícia de pão de forma, POPs escritos para a demo. Versão com os POPs da empresa só internamente, depois de autorização |
| Dispositivo | Tablet fixo na linha: luva, farinha, barulho, luz forte, pressa |
| Direção da tela | A. Linha como mapa: estações no topo, pergunta grande, emergência sempre visível, resposta em passos com código e revisão do POP |
| Visual | Claro, alto contraste, tipografia condensada de sinalização, cores de segurança com função (NR-26) |
| Escopo da primeira entrega | Emergência + consulta, contribuição do operador com aprovação, painel do gestor, busca por voz |

## Checagens

| Check | Status |
|---|---|
| Fonte de verdade da marca | Atenção: O produto é o OpsAtlas; não há guia de marca. O idioma visual está em [BRAND.md](BRAND.md) e foi decidido aqui |
| Fontes carregáveis | OK: Barlow e Barlow Condensed, servidas localmente (`@fontsource`), funcionam sem internet na fábrica |
| Resolução de fotos | OK: Sem fotos: estações desenhadas em SVG |
| Arquivos de marca | OK: Marca do OpsAtlas em SVG no próprio código |
| Números com fonte | Atenção: Todo número do painel vem do banco. O histórico gerado pelo botão de exemplos é marcado como simulado na tela |

**Caminho crítico para uso na fábrica:** autorização da empresa para usar os POPs dela, revisão dos cartões de emergência pela Segurança do Trabalho e pela brigada da unidade, e decisão de TI sobre onde hospedar (rede interna, sem enviar POP para provedor externo de IA sem aprovação).

## Cicatrizes

- Cartão de emergência é conteúdo fixo e aprovado. A busca pode sugerir um cartão, mas nunca escreve o texto dele.
- Pergunta sem POP que responda não pode virar resposta parecida: abstém e manda chamar o líder. É isso que alimenta a lista de lacunas.
