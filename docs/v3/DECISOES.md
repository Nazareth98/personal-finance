# Balanço v3 — decisões

Decisões da v3, numeradas `V3-001…`. As da v2 continuam em [`docs/brain/DECISIONS.md`](../brain/DECISIONS.md).

## V3-001 — Workflows da v3 isolados (03/12/2026)

- Na branch `v3`, os workflows só disparam por push/PR na própria `v3`: qualidade (`design-system.yml`), regressão visual
  (`visual-regression.yml`, baselines atualizados só na `v3`) e backend (`supabase-deploy.yml`). A `main` usa as
  próprias cópias, então a v2 e os forks não mudam.
- `supabase-deploy.yml` da `v3` publica somente no GitHub Environment `v3` (projeto `balanco-v3`), não lê
  `SUPABASE_ENVIRONMENTS` e não roda em forks. Enquanto não existir `supabase/migrations/*_v3_baseline.sql`, não publica
  nada (a pasta ainda tem as migrations e funções da v2).
- `fork-sync.yml` fica como está: agendamento só roda na branch padrão (`main`).
- Na virada (fase 6) o deploy volta a ser por instância.

## V3-002 — Catálogo de regras aprovado (03/12/2026)

- [`REGRAS.md`](REGRAS.md) aprovado com as 12 propostas aceitas. Ajuste na COMP-03: o vencimento da fatura informado pela
  integração é o oficial; a “maior competência do lote” só vale sem ele.
- Cada regra vira ao menos um teste com o mesmo ID na fase 2.
