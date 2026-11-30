# Arquitetura

## Fluxo de uma consulta

1. A interface envia a pergunta e a estação selecionada para a API.
2. A API verifica se a pergunta aciona um cartão de emergência (palavras inteiras, cartões fixos em `content/<linha>/emergencias.json`).
3. A API busca trechos nos POPs do tenant, com prioridade para a estação.
4. O modo extrativo retorna o trecho mais relevante e o POP estruturado (passos, atenção, se não resolver, EPI, revisão, aprovador). No modo LLM, os trechos são enviados ao provedor de chat. Com cartão de emergência, o POP retornado é o que o cartão indica.
5. A pergunta é gravada em `queries` sem identificar quem perguntou, com a estação, o POP mostrado e se houve resposta. É a fonte do painel de lacunas.
6. A operação é registrada na auditoria.

## Conteúdo de uma linha

`content/<linha>/` tem `linha.json` (estações, perguntas comuns), `emergencias.json`, `glossario.json` e `pops/*.md`. O botão de exemplos e a primeira visita carregam esses POPs pelo mesmo caminho de um documento enviado pela API, com revisão, outbox e indexação. Trocar a linha é trocar a pasta (`OPSATLAS_CONTENT_DIR`).

## Contribuições

O operador registra `dica` ou `ocorrencia` em `contributions`. Uma dica aprovada vira um documento `dicas/<id>` com tipo `dica`, origem `operador` e o nome de quem aprovou; só então entra na busca. Recusa e aprovação exigem nome e ficam na auditoria. Ocorrência é marcada como tratada.

## Demonstração estática

`scripts/export_demo.py` sobe a API num SQLite temporário, carrega a linha e exporta POPs estruturados, trechos com os vetores calculados pela API, a semana simulada e as constantes da busca para `web/public/demo/data.json`. O build `pages` do Angular troca o backend HTTP por um que roda a mesma busca em TypeScript (`web/src/app/engine.ts`) e guarda o que a pessoa faz no `localStorage`. Um teste de navegador compara as duas buscas no conjunto de avaliação.

O contexto do modelo é limitado a quatro trechos e 6.000 caracteres. Sem trechos relevantes, a API não chama o modelo.

## Indexação com Kafka

O documento, a revisão e o evento de indexação são gravados na mesma transação SQL. A tabela de eventos pendentes é a outbox. O worker publica o evento no Kafka e o marca como enviado após a confirmação do broker.

O consumidor indexa o documento e confirma o offset após o commit SQL. A entrega pode repetir; o consumidor ignora revisões já indexadas ou substituídas. No PostgreSQL, o bloqueio da linha impede indexações simultâneas da mesma revisão.

Ao atualizar um documento, seus trechos antigos deixam de aparecer na busca até que a nova revisão seja indexada. O SQLite é usado apenas na demonstração com um processo; ele não tem as mesmas garantias de bloqueio do PostgreSQL.

## Auditoria

O registro original fica no SQL. O worker copia os eventos para o MongoDB usando o UUID do evento como `_id`. Se a cópia repetir, o upsert não cria outro registro.

A auditoria guarda modo de resposta, fontes, latência e contagem de tokens. O texto das perguntas e das respostas não é gravado nela.

## Busca e respostas

Sem modelo de embeddings, a aplicação usa contagem de palavras com feature hashing. Isso não é um modelo semântico. Com um provedor de embeddings, usa os vetores retornados pelo modelo. A pontuação combina sobreposição de palavras e similaridade por cosseno.

O adapter de chat valida o JSON e os identificadores citados. Uma fonte inexistente causa erro HTTP 502. A existência de uma fonte não comprova que o modelo interpretou corretamente seu conteúdo.

## Observabilidade

O Prometheus recebe contadores de requisições, respostas sem informação e tokens, além de histogramas de latência. O Grafana tem um dashboard com essas métricas. Os traces da API, busca e geração são enviados ao Tempo por OpenTelemetry.

Os logs incluem identificador da requisição, rota, status e duração. Não incluem chaves de API ou conteúdo dos documentos.

## Escopo da infraestrutura

Docker Compose executa a aplicação, bancos, Kafka, observabilidade e, opcionalmente, Airflow. O overlay Kubernetes executa API, interface, worker e os serviços de dados em instâncias únicas para desenvolvimento.

A inicialização do banco usa `create_all`. Para produção, faltam migrações versionadas, autorização por usuário e tenant, limites de requisições, políticas de rede, backups e fila para eventos que falham repetidamente. A busca também precisa de um índice adequado quando a base crescer.
