# Balanço v3 — status

- 03/12/2026: plano aprovado em entrevista ([`PLANO.md`](PLANO.md)). Branch `v3` criada.
- 03/12/2026: **infraestrutura isolada pronta**
  - Supabase: projeto `balanco-v3` (ref `lgswyztrjimulyijxknt`, us-east-1), vazio. O da v2 (`personal-finance`) não é tocado.
  - Vercel: projeto `balanco-v3` com produção na branch `v3` e variáveis do Supabase v3 — https://balanco-v3.vercel.app/
  - Builds cruzados bloqueados: `balanco-v3` em “Only build production”; projeto da v2 ignora a branch `v3`
    (`[ "$VERCEL_GIT_COMMIT_REF" = "v3" ]`).
- Falta da **fase 0**: workflows da v3 (deploy Supabase e checks) disparando só na branch `v3`, com secrets próprios
  (`SUPABASE_PROJECT_REF_V3` etc.); canal estável dos forks na v2 (antes da virada).
- Próximo: **fase 1**, `REGRAS.md` (catálogo Dado/Quando/Então) para aprovação. Trabalho no Claude Code, na branch `v3`.
