# OpsAtlas

Assistente de POPs para a linha de produção. O operador diz o que está acontecendo na estação e recebe os passos do procedimento vigente, com código, revisão e quem aprovou. Em emergência, aparece um cartão fixo e aprovado. Quando nenhum POP responde, a pergunta vai para a lista de POPs que faltam escrever, que a gerência acompanha num painel.

[![CI](https://github.com/JVCSampaio/opsatlas/actions/workflows/ci.yml/badge.svg)](https://github.com/JVCSampaio/opsatlas/actions/workflows/ci.yml)

**Demonstração sem instalar:** [jvcsampaio.github.io/opsatlas](https://jvcsampaio.github.io/opsatlas/). Ela roda inteira no navegador, com uma linha fictícia de pão de forma.

![Resposta com os passos do POP no tablet da linha](docs/screenshots/02-passos-do-pop.png)

## O problema

Numa linha de produção, o POP fica numa pasta ou num sistema que ninguém abre com a máquina parada. O operador pergunta para o colega do lado, que faz do jeito dele. Cada turno corrige o mesmo desvio de um jeito diferente, e o que o operador experiente sabe sai da fábrica junto com ele.

O OpsAtlas foi desenhado para um tablet fixo na linha: luva, farinha na tela, barulho, luz forte e pressa. Letra grande, área de toque de 56 px, alto contraste, pergunta por voz e as cores de segurança da NR-26 com a mesma função da sinalização da fábrica: vermelho para emergência, amarelo para atenção, azul para EPI obrigatório e verde para passo feito.

## O que ele faz

| Quem usa | O quê |
| --- | --- |
| Operador | Toca na estação da linha, pergunta digitando ou falando e segue os passos do POP marcando cada um como feito. Vê o EPI obrigatório, o alerta de atenção e o que fazer se não resolver. |
| Qualquer pessoa | Botão de emergência sempre visível: seis cartões (fogo, pessoa ferida, gás, choque, corpo estranho, queda de energia) com os primeiros passos, o que não fazer e os ramais. |
| Operador | Registra uma ocorrência ou uma dica que funciona e ainda não está no POP. |
| Líder ou Qualidade | Aprova ou recusa as dicas. Só uma dica aprovada passa a aparecer nas respostas, marcada como dica de operador, nunca como POP. |
| Gestor | Painel com perguntas por dia, taxa de resposta, POPs mais consultados, POPs que faltam escrever e em que estação da linha estão as lacunas. |

| Emergência | Painel do gestor |
| --- | --- |
| ![Cartão de emergência e o POP que ele indica](docs/screenshots/03-emergencia.png) | ![Painel com lacunas por estação](docs/screenshots/04-painel-do-gestor.png) |

## Regras que o sistema não quebra

- **Não inventa procedimento.** O modo padrão mostra o texto do POP aprovado, sem modelo de linguagem. Com um LLM configurado, a resposta só pode citar trechos que existem; citação inventada vira erro.
- **Emergência é conteúdo fixo.** O cartão é escolhido por palavra inteira ("prensou", "cheiro de gás") e o texto é o que a Segurança aprovou. Com cartão, o POP mostrado é o que o próprio cartão indica, e não o primeiro resultado da busca.
- **Sem POP, ele se abstém.** "Qual é o horário do refeitório?" não recebe um POP de fermentação só porque os dois falam em "horário". A tela manda parar e chamar o líder.
- **Conhecimento do operador passa por aprovação.** A dica fica pendente até alguém com nome e função aprovar.
- **A pergunta é registrada sem identificar quem perguntou.** Ele serve para achar lacunas nos POPs.

## Como a busca funciona

Cada POP é Markdown com um cabeçalho (código, estação, tipo, revisão controlada, aprovador, vigência, EPI) e as seções Quando usar, Passos, Atenção e Se não resolver. A indexação gera um trecho por seção. O título, a estação e o texto de "Quando usar" entram como evidência de todas as seções, porque o sintoma ("massa fria") está numa seção e a ação ("água da próxima batida") em outra.

A busca padrão é lexical e roda sem internet, GPU ou chave de API:

- palavras raras pesam mais que palavras comuns (IDF calculado sobre os trechos do espaço);
- se a palavra mais informativa da pergunta não existe em nenhum POP, o que casou precisa pesar mais que ela, senão a busca se abstém;
- plurais são reduzidos ("ventiladores" encontra "ventilador");
- um [glossário da linha](content/linha-pao-de-forma/glossario.json), mantido pelo líder, liga o jeito de falar do chão de fábrica ao texto do POP ("estufa" encontra "câmara de fermentação");
- a estação selecionada ganha prioridade.

Um provedor de embeddings compatível com a API OpenAI pode ser configurado ([modelos](docs/MODELS.md)).

## Resultados

Medição local de 30/11/2026 (Windows 11, Python 3.13.13), modo padrão: busca `lexical-hash-v3`, resposta extrativa, SQLite, 17 POPs. Para reproduzir: `uv run python scripts/eval_retrieval.py <conjunto>`.

| Conjunto | O que é | Resultado |
| --- | --- | --- |
| [`retrieval.json`](evals/retrieval.json) | 30 perguntas escritas como o operador fala: 22 com POP esperado, 4 que precisam se abster e 4 de emergência. Usado para calibrar o limite de evidência | 30 de 30 |
| [`holdout.json`](evals/holdout.json) | 16 perguntas escritas depois da calibração | 8 de 16 na primeira medição; 13 de 16 depois das mudanças abaixo, mas contaminado |
| [`holdout-v2.json`](evals/holdout-v2.json) | 18 perguntas escritas depois da última mudança na busca, medidas uma vez | 18 de 18 |

Latência do `POST /api/ask` medida dentro do processo, sem rede: mediana entre 7 e 10 ms.

**O que o primeiro holdout ensinou.** Dos 8 erros, 6 foram abstenções: a busca não errava o POP, mas não reconhecia o jeito de falar da linha ("peças" em vez de "porções", "estufa" em vez de "câmara"). Vieram daí a redução de plural e o glossário. Um teste com radical de 5 letras piorou o resultado (26 de 30 na calibração) e foi descartado. Como essas mudanças foram desenhadas vendo as falhas do v1, ele deixou de ser uma medida independente; o v2 foi escrito depois para isso.

**O limite desta medida.** Os POPs e as perguntas foram escritos pela mesma pessoa, e o v2 usa mais palavras literais dos POPs do que o v1. A medida que vale virá das perguntas de operadores num piloto. O painel de lacunas existe para coletá-las.

A demonstração do navegador roda a mesma busca em TypeScript sobre o índice exportado pela API. Um teste de navegador passa o conjunto de calibração pelas duas e exige 30 de 30 nas duas.

## Executar

### Sem instalar nada

Abra a [demonstração](https://jvcsampaio.github.io/opsatlas/). O que você registrar fica só no seu navegador; o botão "Apagar o que fiz aqui" volta ao estado inicial.

### Localmente

Requisitos: Python 3.12, [uv](https://docs.astral.sh/uv/getting-started/installation/) e Node.js 24.

```sh
git clone https://github.com/JVCSampaio/opsatlas.git
cd opsatlas
uv sync --frozen
uv run uvicorn opsatlas.api:create_app --factory --host 127.0.0.1 --port 8000
```

Em outro terminal:

```sh
cd opsatlas/web
npm ci
npm start
```

Abra **http://127.0.0.1:4200**. A linha de exemplo carrega sozinha na primeira visita. A API fica em **http://127.0.0.1:8000/docs**.

Para a versão estática, a mesma das Pages: `npm run demo-data && npm run start:demo` (porta 4300).

### Com Docker

```sh
docker compose up -d --build --wait
uv run python scripts/smoke.py
```

Sobe PostgreSQL, Kafka com worker de indexação, MongoDB para auditoria, Prometheus, Grafana e Tempo. Endereços, Airflow e Kubernetes: [deploy](docs/DEPLOYMENT.md).

## Testes

```sh
uv run ruff check . && uv run ruff format --check .
uv run pytest --cov=opsatlas
cd web
npm run demo-data
npx playwright install chromium
npm run test:e2e
```

Python: 48 testes, cobertura de 92%. Navegador: jornada do operador, aprovação de dica pelo líder, painel do gestor, ausência de rolagem lateral em tablet em pé e celular, e a paridade entre a busca do navegador e a da API. As capturas desta página são geradas por esses testes.

## Para usar numa fábrica

Esta versão é uma demonstração com uma linha fictícia. Para um piloto:

1. **Autorização e conteúdo.** Os POPs da unidade e os cartões de emergência precisam de aprovação da Qualidade, da Segurança do Trabalho e da brigada da unidade, com os ramais da unidade. A pasta `content/` é trocada pela da unidade; nada no código depende da linha de exemplo.
2. **Onde roda.** Na rede interna, sem enviar POP para provedor externo de IA sem aprovação de TI. O modo padrão não precisa de internet.
3. **Quem é quem.** Login por usuário (hoje uma chave de API serve a todos) e permissão de aprovação só para líder e Qualidade.
4. **Medir o piloto.** Antes e depois, numa linha: tempo até a ação correta nos desvios mais comuns, perguntas sem POP por semana e POPs escritos a partir da lista de lacunas.

Próximos passos possíveis: funcionar sem rede no tablet (PWA), editor de glossário na tela, e ligar a pergunta ao contexto da produção, como a parada que o sistema de OEE acabou de registrar (ver [pergunteoee](https://github.com/JVCSampaio/pergunteoee), que usa dados da mesma linha fictícia).

## Limites atuais

A busca percorre os trechos em Python e foi feita para bases pequenas. A chave da API não implementa autorização por usuário nem por tenant. O reconhecimento de voz depende do navegador (Chrome e Edge) e de internet. A validação de citações verifica se as fontes existem; não garante a veracidade de cada frase gerada por um LLM. As credenciais da infraestrutura de exemplo não devem ser usadas em produção.

Mais detalhes: [arquitetura](docs/ARCHITECTURE.md), [preflight do projeto](docs/PREFLIGHT.md), [idioma visual](docs/BRAND.md).

## Autor e licença

[João Vitor Sampaio](https://github.com/JVCSampaio). Licença [MIT](LICENSE). Ícones da interface: [Lucide](https://lucide.dev) (ISC). Fontes: Barlow e Barlow Condensed (OFL).
