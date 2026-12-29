# financeiro-pro

Calculadora financeira que trabalha só com os números informados na chamada: juros simples e compostos, parcelamento Price e SAC com tabela de amortização, desconto, margem e markup com preço sugerido, ponto de equilíbrio, DRE simples e formatação em BRL. Não busca taxa de mercado, não é cotação e não recomenda crédito ou investimento.

Base: `https://financeiro-pro-api.diffstore264.workers.dev`

## Rotas

- `GET /health` — status e versão
- `GET /api/juros` — juros simples ou compostos (`principal`, `taxa`, `periodos`, `tipo`)
- `GET /api/parcelamento` — Price ou SAC (`valor`, `parcelas`, `taxa`, `sistema`)
- `GET /api/desconto` — desconto percentual ou em valor
- `GET /api/margem` — margem, markup e preço sugerido
- `GET /api/ponto-equilibrio` — unidades e receita para empatar
- `GET /api/dre` — DRE simples a partir de receita, deduções, custos, despesas e impostos
- `GET /api/formatar` — formata valor em BRL
- `GET /api/docs` e `GET /openapi.json` — rotas e OpenAPI

## Uso

Leitura pública, sem chave. Escrita e exclusão respondem 405. Cota de 60 requisições por minuto por IP, além do binding RATE_LIMITER de 300 por 60 segundos.

## Código

Código vivo do worker `financeiro-pro-api` (conta Cloudflare diffstore264), gravado em 2026-12-28. Versão `fe9e2550-9368-49cc-a612-6775eccc549d`, deployment `3afc1a4b-dcd8-4f1f-9ced-a52b84016c11`. Arquivo: `worker.js`. Binding: RATE_LIMITER (ratelimit).
