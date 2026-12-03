# Balanço v3 — status

- 03/12/2026: plano aprovado em entrevista ([`PLANO.md`](PLANO.md)). Branch `v3` criada.
- 03/12/2026: **infraestrutura isolada pronta**
  - Supabase: projeto `balanco-v3` (ref `lgswyztrjimulyijxknt`, us-east-1), vazio. O da v2 (`personal-finance`) não é tocado.
  - Vercel: projeto `balanco-v3` com produção na branch `v3` e variáveis do Supabase v3 — https://balanco-v3.vercel.app/
  - Builds cruzados bloqueados: `balanco-v3` em “Only build production”; projeto da v2 ignora a branch `v3`
    (`[ "$VERCEL_GIT_COMMIT_REF" = "v3" ]`).
- 03/12/2026: **workflows da v3 isolados** ([V3-001](DECISOES.md#v3-001--workflows-da-v3-isolados-03122026)).
  Falta no GitHub (manual, Settings → Environments): criar o environment `v3` com “Deployment branches” = `v3`,
  variável `SUPABASE_PROJECT_REF` e secrets `SUPABASE_ACCESS_TOKEN` e `SUPABASE_DB_PASSWORD` do projeto `balanco-v3`.
  Até a baseline existir o deploy não publica nada, então isso pode esperar a fase 3.
- Canal estável dos forks (`main` publicando versões `v2.x`): trabalho na `main`, antes da virada (fase 6).
- 03/12/2026: **regras aprovadas** — [`REGRAS.md`](REGRAS.md), com as 12 perguntas decididas. [`TELAS.md`](TELAS.md) (inventário de telas)
  escrito, para sua revisão. Depois: fase 2 (`packages/domain` v3 com um teste por regra).
- 03/12/2026: paletas trocáveis no Design System ([V3-003](DECISOES.md#v3-003--paletas-trocáveis-03122026)).
- Correções da v2 continuam na `main`; funcionalidade nova só na `v3`.
