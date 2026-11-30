# Configuração de modelos

O modo padrão, `extractive`, mostra um trecho do documento. Não chama um LLM.

Para gerar respostas, copie `.env.example` para `.env` e configure um servidor compatível com a API OpenAI:

```dotenv
OPSATLAS_LLM_MODE=llm
OPSATLAS_LLM_BASE_URL=http://127.0.0.1:8081/v1
OPSATLAS_LLM_MODEL=identificador-do-modelo
OPSATLAS_LLM_API_KEY=
OPSATLAS_EMBEDDING_MODEL=identificador-do-modelo-de-embeddings
```

O modelo de embeddings é opcional. Reinicie a API e o worker após a mudança. Dentro do Docker, use `http://host.docker.internal:8081/v1` para acessar um servidor na máquina local.

## Contrato do provedor

O chat usa `/chat/completions` com saída JSON. São esperados os campos `answer`, `citation_ids` e `abstained`. O prompt pede uma resposta em português. Saída inválida ou fonte inexistente resulta em HTTP 502.

Os embeddings usam `/embeddings`. A aplicação verifica índices do lote, quantidade de vetores, dimensões e valores finitos. A chave do provedor deve ficar no ambiente, fora do repositório.

Sem modelo de embeddings, `lexical-hash-v3` usa características de palavras, ignora palavras funcionais (artigos, preposições) e reduz plurais. A busca exige evidência: a parte da pergunta que casou, ponderada pela raridade das palavras, precisa passar de 35%, e a palavra mais informativa da pergunta, se não existir em nenhum documento, não pode pesar mais que tudo o que casou. Isso evita resultados por colisão do hash, por "da" e "the" ou por palavras comuns como "horário".

O glossário da linha (`content/<linha>/glossario.json`) liga termos do chão de fábrica aos termos dos POPs. Ele vale para a busca lexical; com embeddings, o modelo cuida dos sinônimos.

| Perfil | Mudança |
| --- | --- |
| `lexical-hash-v1` | Versão inicial |
| `lexical-hash-v2` | Lista de palavras funcionais do português |
| `lexical-hash-v3` | Um trecho por seção do POP, título, estação e sintoma como evidência, plural reduzido |

## Reindexação

Ao trocar o modelo de embeddings ou a versão do perfil lexical, reindexe os documentos. O projeto não mistura vetores de perfis diferentes. Na demonstração, pode-se recriar a base ou enviar uma revisão com conteúdo alterado. Para uma base real, é necessário um processo de reindexação em lote.

A contagem de tokens vem do campo `usage` informado pelo provedor. O modo extrativo não gera tokens de LLM.
