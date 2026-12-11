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
  aprovado. **Fase 1 concluída.**
- 03/12/2026: paletas trocáveis no Design System ([V3-003](DECISOES.md#v3-003--paletas-trocáveis-03122026)).
- 03/12/2026: **fase 2 concluída** ([V3-004](DECISOES.md#v3-004--domínio-v3-ao-lado-da-v2-até-as-telas-migrarem-03122026)):
  `packages/domain/src/v3` com R1–R10; 92 de 96 regras com teste (`pnpm rules:check`); IMP-01 fica para a fase 3 e
  MIG-01…03 para a fase 4. Seletor de paleta por aparelho decidido para a fase 5 (V3-005).
- 03/12/2026: environment `v3` configurado no GitHub (a conferir na primeira publicação).
- 03/12/2026: **fase 3 iniciada** — backend da v2 movido para `legacy/v2/` ([V3-006](DECISOES.md)); esquema aprovado em
  [`BANCO.md`](BANCO.md); baseline escrita e testada localmente (`pnpm db:test`, também no CI) e **publicada no
  `balanco-v3`** pelo workflow em 03/12/2026 (environment `v3` confirmado): migration `20270101000000_v3_baseline`,
  18 tabelas com RLS, 23 categorias. Avisos do Supabase esperados: tabelas só do backend sem política e RPC do dono
  executáveis por `authenticated` (todas exigem o proprietário). Depois:
  normalizador, caso de uso, funções internas e Edge Functions escritos e testados ([V3-008](DECISOES.md)),
  **publicados no `balanco-v3`** em 03/12/2026 (migration `v3_sync`; funções `pluggy-credentials`,
  `pluggy-connect-token`, `pluggy-sync` ativas). Falta da fase 3: primeira sincronização real — **decidido esperar as
  telas mínimas da fase 5** (usuário, chaves do MeuPluggy e conexão pelo app) — e o webhook.
- 03/12/2026: **fase 4 em andamento** ([V3-009](DECISOES.md), [`MIGRACAO.md`](MIGRACAO.md)): exportação da v2 e
  aplicação na v3 escritas e testadas (`pnpm db:test`); 96 de 96 regras com teste. Exportação da sua instância guardada no `balanco-v3`
  e conferida seção a seção com a v2 (hash idêntico). Falta: aplicar e conferir (MIG-03) depois do usuário dono e da
  primeira sincronização (fase 5).
- 03/12/2026: **fase 5 iniciada** ([V3-010](DECISOES.md)): login e Conexões ligados ao `balanco-v3`; demais telas
  abrem vazias (livro provisório) até migrarem. Dono criado e três bancos sincronizados (2.051 lançamentos, sem erro).
  Migração aplicada: 1.021 categorias, 112 naturezas/vínculos e 86 fixos; 1 categoria sem par (compra que o banco não
  devolve mais). Conferência de totais (MIG-03) no card de Conexões ([V3-011](DECISOES.md)). Próximo: ler a
  conferência, explicar as diferenças e seguir para o protótipo da Revisão.
- 04/12/2026: conferência lida (26 diferenças). Corrigido LIV-02/LIV-05 ([V3-012](DECISOES.md)): Pix de pessoas
  diferentes não são mais anulados por proximidade de valor. Na sua instância: 6 Pix de pagamento da fatura PJ
  marcados como transferência para fora do app e a regra que os jogava em Outros gastos apagada.
- 04/12/2026: **fase 4 concluída** — conferência final sem diferença inexplicada: Pix da fatura PJ fora dos gastos
  (decisão do dono), 3 compras de cartão em outro mês (vencimento oficial, COMP-03), parcela 4/10 não enviada pelo
  banco (PAR-04), consignado de R$ 330 como receita extraordinária e centavos de juros do Pix no crédito.
- 04/12/2026: **Revisão v3 implementada** ([V3-013](DECISOES.md), protótipo aprovado): lê o livro v3 (snapshot pelas
  views), abas Pendências/Sugestões/Histórico, recusa que para de sugerir (REV-05), diálogo com reembolso e histórico de
  decisões, ícone da categoria em todo lugar. Modelo em `packages/application/src/review.ts` (testado); tela em
  `apps/web/src/v3/`.
- 04/12/2026: **Transações e Nova movimentação v3** ([V3-014](DECISOES.md), protótipo aprovado): lista com marcas
  (sugerido, a receber, estimado, manual, parcela, ajuste), filtros rápidos e totais com sugerido e a receber; painel
  lateral com histórico de decisões, rateio, “Ajustar valor” (LIV-07 muda) e exclusão de manual; Nova movimentação
  grava fatos e decisões numa transação (`create_manual_entries`, migration `v3_manual_entries`). Próximo (TELAS):
  Orçamentos e Caixinhas (plano, fixos pela mediana, aporte definido).
- 04/12/2026: **Orçamentos e Caixinhas v3** ([V3-015](DECISOES.md), protótipo aprovado): plano do mês em linha de 5
  passos no computador e em extrato no celular, metas por situação com sugerido e reembolso, fixos com previsto pela
  mediana e a origem explicada, caixinhas em “chega na data” x “faltariam R$ X” com atalho “Usar R$ X”, aporte e
  resgate manuais ligados à caixinha. Modelo em `packages/application/src/budgets.ts`. Próximo (TELAS): Visão geral e
  Relatórios.
- 04/12/2026: **Visão geral e Relatórios v3** ([V3-016](DECISOES.md)): números do livro v3 com sugerido e a receber
  destacados, atenção com a Revisão v3, previsão de 12 meses e mês atual em realizado + restante. Próximo: Cartões.
- 04/12/2026: **Cartões v3** ([V3-017](DECISOES.md)): faturas do livro v3, parcela não recebida, competência estimada,
  ciclo, marcar como paga e vincular pagamento. Próximo: ajustes pequenos (Categorias, Primeiros passos, ajuda, glossário).
- 04/12/2026: **Ajustes pequenos** ([V3-018](DECISOES.md)): Categorias e Contas gravando pela v3, exportar regras,
  Primeiros passos com fixos e aporte, glossário com os termos novos. **Fase 5 (telas) concluída**, aguardando a
  revisão do dono de todas as telas. Pendente: webhook (adiado) e a fase 6 (virada).
- 06/12/2026: **Fase 6 em andamento — virada A** ([V3-023](DECISOES.md)): Contas, logos e desempenho corrigidos
  ([V3-022](DECISOES.md)); trava no workflow de publicação, tela “Atualização pendente”, workflow `virada-v3.yml` e
  guia `VIRADA_V3.md`. Falta: ensaio na instância original (roteiro em [ENSAIO_VIRADA](ENSAIO_VIRADA.md)), tag `v2-final`, ajustes da instância original e o merge
  (checklist em [MIGRACAO](MIGRACAO.md#antes-do-merge-na-main-quem-mantém-o-projeto)). 
- 08/12/2026: **Webhook do Pluggy** ([V3-025](DECISOES.md)) antes da virada: liga em Conexões › Atualização
  automática; sem “API management” no Pluggy, o card guia o cadastro no painel. Falta ligar na sua instância e ver o
  primeiro aviso chegar.
- 11/12/2026: **Fixo no Revisar lançamento** ([V3-029](DECISOES.md)): ligar, criar (com os iguais anteriores) e desfazer;
  manuais de receita/despesa também abrem o Revisar. Auditoria contra `TELAS.md` achou duas faltas, resolvidas em
  [V3-030](DECISOES.md): “O que compõe” nos indicadores (Visão geral e Cartões) e Cores do app. Inventário completo.
- Correções da v2 continuam na `main`; funcionalidade nova só na `v3`.
