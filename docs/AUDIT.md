# Audit: web/src

Auditoria `visant-killer` da interface do assistente de POPs, 30/11/2026. Nível: T2 (rota com estados), com regiões T3: o cartão de emergência e a aprovação de dicas são superfícies de confiança.

## Surfaces

| File | Surface (A/B/C) | Business variable it moves | Craft (shine/alive/sober) | Brand moment / quiet on purpose | Notes |
|---|---|---|---|---|---|
| src/index.html | B | tempo até a ação correta num desvio da linha | shine | a linha desenhada como mapa: estações na ordem do pão, cada uma com o pictograma da sua máquina | shell, mapa da linha e cartão do POP |
| src/app/cards.ts (cartão do POP) | B | passos do POP seguidos até o fim, marcados um a um | shine | código do POP como etiqueta de placa, passos com número grande e check verde | objeto principal, todos os estados |
| src/app/cards.ts (emergência) | C | segundos até a primeira ação certa numa emergência | sober | quieto de propósito: vermelho NR-26, passos, ramais, o que não fazer | conteúdo fixo, nunca gerado |
| src/app/work-views.ts | B | dicas e ocorrências registradas e revisadas por semana | alive | tipo como etiqueta (dica em crosta, ocorrência em amarelo) | aprovação exige nome |
| src/app/insights-view.ts | B | POPs escritos a partir da lista de lacunas | alive | o mapa da linha volta como mapa de lacunas por estação | gráfico com paleta validada |

## Screen seen

| Route / state | Width | Data | What happened |
|---|---|---|---|
| Linha, biblioteca | 1280, 800, 390 | 17 POPs, semana simulada | nove estações cabem em 800 px; sem rolagem lateral |
| Linha, POP-FOR-001 com 2 passos marcados | 1280, 800 | idem | passos, EPI, atenção, se não resolver; progresso 2 de 5 |
| Linha, emergência "prensou a mão" | 1280, 390 | idem | cartão de ferimento + POP-GER-001; sem "também pode ajudar" |
| Linha, pergunta sem POP | 1280 | idem | abstenção, atalho para registrar ocorrência com a pergunta |
| Emergência (botão), lista e cartão de gás | 1280, 390 | idem | seis cartões; cartão com ramais e link para o POP |
| Registrar, Revisar, Painel | 1280, 800, 390 | idem | fila com 3 exemplos; painel com 73% respondidas |
| Servidor fora, primeiro uso | 1280 | nenhum | antes: painel de emergência vazio e "Failed to fetch". Depois: passos básicos e erro em português |
| Servidor fora, depois de um uso | 1280 | linha em cache | seis cartões disponíveis |
| Build das Pages em `/opsatlas/` | 1280 | demo exportada | busca, emergência e fontes locais sem requisição falhando |

## Not checked

- Tablet e celular reais: só Chromium com viewport; toque com luva não foi testado.
- Reconhecimento de voz: depende do navegador e de microfone; não testado em aparelho.
- Tema escuro: não existe por decisão (claro de alto contraste, ver BRAND.md).
- `refine-scan` não lê templates Angular (0 arquivos); o gráfico foi conferido com o validador de paleta da skill dataviz e no olho.
- axe-core não instalado: contraste e tamanho de alvo medidos pelos tokens (56 px), não pela ferramenta.

## Before and after

A tela anterior era um painel administrativo genérico (barra lateral, quatro cartões de número, "Como funciona"), com 73 cores soltas e fontes do Google carregadas pela internet. A nova foi desenhada para o operador; a comparação está nas capturas `docs/screenshots/` e no histórico do git. Perdas aceitas: a barra lateral e os cartões de número saíram da tela do operador e foram para o painel do gestor; o cadastro de documento pela tela saiu (POP entra pela API ou pela pasta de conteúdo, com revisão).

## Findings

Gate: impeccable, token, copy e noise sem achados; stroke-scan com 0 traços sem motivo escrito (8 exceções documentadas no CSS: faixas NR-26, foco de 3 px, marca de seleção, anel do contador, pulso do microfone).

Confirmados e corrigidos nesta auditoria:

1. `web/src/app/state.ts` start(): com a API fora, a linha não carregava e o botão de emergência abria um painel sem cartões. Agora a última linha carregada fica no aparelho e o painel nunca abre vazio (`web/src/app/cards.ts`, bloco sem cartões).
2. `web/src/app/state.ts` fail(): erro de rede aparecia em inglês ("Failed to fetch"). Agora: "Sem conexão com o servidor. Os cartões de emergência continuam no botão vermelho."
3. `web/src/app/cards.ts` EmergencySheet e `web/src/app/app.ts` gaveta: o foco ficava atrás do modal. Agora entra ao abrir e volta para quem abriu ao fechar.
4. `web/src/app/line-view.ts` campo de pergunta: o microfone estava dentro do `<label>` e o campo era anunciado como "Pergunta Perguntar falando".
5. `web/src/app/line-view.ts` resposta: a barra de progresso animava a partir do valor do POP anterior. Agora cada POP cria o seu cartão.
6. `web/src/app/insights-view.ts`: com erro, o painel ficava em "Carregando" para sempre.
7. `content/linha-pao-de-forma/linha.json`: "acontecendo na forno". A preposição de cada estação agora vem dos dados.

Propostas, não aplicadas (decisão do dono):

| # | Proposta | Por quê |
|---|---|---|
| P1 | Login por perfil (operador, líder, gestor) e esconder Revisar e Painel do operador | hoje as quatro abas aparecem para todos; numa fábrica, só líder aprova |
| P2 | PWA com cache dos POPs, não só dos cartões | a rede Wi-Fi de chão de fábrica cai; hoje a busca precisa do servidor |
| P3 | Teste com operadores num tablet, com luva | o tamanho de 56 px é regra de manual, não medida na linha |

## Devil's advocate

- **F7, teste da troca:** com outro logo, a tela ainda seria deste produto? Sim: o mapa da linha com as máquinas desenhadas e a etiqueta de POP com revisão são do assunto, não de um kit.
- **Essa tela deveria existir?** A pergunta que mata é "o operador vai largar a máquina para digitar?". Por isso a resposta vem por estação com perguntas comuns em um toque, a voz e o botão de emergência sem digitação. O piloto precisa medir isso.
- **Mecanismo:** atenção hierárquica (o cartão do POP é o maior objeto; emergência acima de tudo) e default como decisão (a estação selecionada filtra perguntas e biblioteca).

## Score

Gate 4/4 limpo. Julgamento: 7 defeitos confirmados, todos corrigidos e verificados na tela; 3 propostas para o dono. Nota da auditoria: 88/100. O que falta para 95+: P1 e P3.
