# Backend da v2 (referência na branch `v3`)

Cópia das migrations, Edge Functions, fixtures sintéticas e script administrativo da v2, tirados de `supabase/` na
branch `v3` para que o workflow da v3 publique só o banco novo ([V3-006](../../docs/v3/DECISOES.md)). A v2 continua
publicada a partir da `main`, onde estes arquivos seguem em `supabase/`.

Aqui servem de referência para a migração v2 → v3 (fase 4) e para os checks de segurança da v2 que ainda rodam no
`pnpm check`. Não restaure este código: a v3 reimplementa a partir de `docs/v3/REGRAS.md` e `docs/v3/BANCO.md`.
