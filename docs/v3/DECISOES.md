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

## V3-003 — Paletas trocáveis (03/12/2026)

- Cores de marca saem do tema e viram paletas nomeadas em `themes.json`: destaque (`azul`, `indigo`, `violeta`,
  `verde-azulado`) e neutro (`ardosia`, `zinco`, `pedra`). O tema referencia `{accent.*}`/`{neutral.*}`; o resto
  (receita/despesa, status, cores das categorias) continua fixo.
- Padrão inalterado (azul + ardósia): o CSS raiz é idêntico ao anterior, sem mudança visual.
- `pnpm palette` troca a padrão e atualiza os arquivos que não leem CSS (ícones, manifesto, offline, `DESIGN.md`);
  `data-palette` troca em tempo de execução. A validação de contraste roda em todas as 12 combinações.
- Base para um seletor de paleta no app (por instância/aparelho), se aprovado na fase 5. Detalhes em
  [`THEMING.md`](../design-system/THEMING.md#paletas-v3-003).

## V3-004 — Domínio v3 ao lado da v2 até as telas migrarem (03/12/2026)

- O domínio da v3 vive em `packages/domain/src/v3/` e é importado por `@personal-finance/domain/v3`. O da v2 continua em
  `packages/domain/src/*.ts` enquanto as telas da `v3` ainda usam a v2 (a prévia da `v3` continua abrindo); cada tela
  que migrar na fase 5 passa a usar só o v3, e o código v2 sai quando a última migrar.
- Cada regra aprovada tem ao menos um teste com o ID no nome; `pnpm rules:check` (no `pnpm check`) falha se faltar.
  Ficam para depois: IMP-01 (fase 3, adapter) e MIG-01…03 (fase 4, migração).
- Implementação: fatos + decisões → `buildLedger` (lançamentos efetivos); regras automáticas de vínculo só propõem
  decisões `auto` (`withProposals`), nunca sobre as do dono; competência por uma função só (`competences`);
  parcelas previstas, faturas, metas, plano e previsão são calculados, e todo total devolve a composição.

## V3-005 — Seletor de paleta por aparelho (03/12/2026)

- Na fase 5, o menu da conta ganha a escolha de paleta (destaque e neutro de V3-003) ao lado de “Tema escuro”, salva
  no aparelho como o tema (`localStorage`), aplicada com `data-palette` antes da primeira pintura. Protótipo antes,
  como as outras telas.

## V3-006 — Backend da v2 fora de `supabase/` na branch `v3` (03/12/2026)

- Migrations, Edge Functions, fixtures e script administrativo da v2 foram movidos para `legacy/v2/supabase/` na
  `v3`. Assim, quando a baseline existir, o workflow publica no `balanco-v3` só o banco e as funções da v3, sem recriar
  o esquema da v2 nem publicar funções que esperam tabelas antigas.
- A `main` não muda: a v2 continua publicando de `supabase/`. Os checks da v2 leem os arquivos no novo caminho.
- Esquema proposto em [`BANCO.md`](BANCO.md), para aprovação antes de virar migration.

## V3-007 — Baseline do banco v3 (03/12/2026)

- Esquema de [`BANCO.md`](BANCO.md) aprovado e escrito em `supabase/migrations/20270101000000_v3_baseline.sql`.
- O primeiro usuário criado no Auth vira o proprietário sozinho (gatilho em `auth.users`); instância que já tem
  exatamente um usuário o adota na migration. O passo de SQL manual do guia de instância nova sai na virada (fase 6).
- Desfazer uma decisão apaga só a sua última daquele tipo; a anterior volta a valer. Decisões nunca são editadas.
- `pnpm db:test` aplica a baseline num Postgres descartável (com um stub mínimo do Supabase) e roda os testes de RLS,
  permissões, imutabilidade e RPC; o workflow de qualidade da `v3` roda com um Postgres 17 de serviço.

## V3-008 — Sincronização da v3: caso de uso, funções internas e Edge Functions (03/12/2026)

- `packages/application`: caso de uso `synchronizeConnection` (portas do provedor e do banco) e `computeAutoDecisions`
  (vínculos LIV-02/04/05/06, FAT-05, categoria IMP-06/CLA-02, provável fixo FIX-03), testados com fakes em memória.
- Normalizador do Pluggy no domínio (`provider.ts`, IMP-01). Funções internas `internal_*` (migration
  `20270102000000_v3_sync`) gravam bruto, fato e decisões automáticas; só `service_role` executa.
- Os adapters que só rodam nas Edge Functions ficam em `supabase/functions/_shared` (cliente Pluggy e banco); os da web
  entram na fase 5. Funções: `pluggy-credentials`, `pluggy-connect-token`, `pluggy-sync`. Cada uma confere o
  proprietário no código (`verify_jwt = false`, compatível com as chaves novas do Supabase).
- Webhook do Pluggy fica para depois: na v2 a integração operacional também estava adiada (D-061); a sincronização ao
  abrir o app cobre o uso. `pnpm functions:check` (Deno) entra no CI da `v3`.

## V3-009 — Migração v2 → v3 por exportação + aplicação no banco (03/12/2026)

- A v2 exporta um JSON (só leitura) com configuração e decisões do dono; a v3 guarda (`ops.v2_imports`) e aplica
  depois da primeira sincronização, casando lançamentos pelo id externo do Pluggy. O bruto não é copiado: a
  sincronização completa da v3 traz o histórico com o payload inteiro do provedor.
- Aplicação idempotente com de-para (`ops.v2_import_map`) para fixos, caixinhas, contas e lançamentos manuais.
- Conferência (MIG-03) no `packages/application` (`compareTotals`). Com isso as 96 regras do catálogo têm teste.
- Guia em [`MIGRACAO.md`](MIGRACAO.md).

## V3-010 — Telas mínimas da fase 5 e livro provisório (03/12/2026)

- Login (dono = quem tem linha em `profile`) e Conexões (chaves, conectar banco, sincronizar) passam a usar a v3.
  Conexões também mostra quantos itens brutos chegaram (TELAS §10).
- Até cada tela migrar para o domínio v3, a web usa um livro provisório (`apps/web/src/ledger/v3-transition-ledger.ts`)
  que lê perfil, contas e categorias e devolve o resto vazio; ações de telas ainda não migradas falham com
  `not_in_v3_yet`. O adapter da v2 (`supabase-ledger.ts`) fica só como referência até a última tela migrar.
- Cada tela substitui o livro provisório pela leitura do snapshot v3 + projeções do domínio, na ordem de TELAS.md.

## V3-011 — Conferência da migração na tela Conexões (03/12/2026)

- A conferência (MIG-03) roda no navegador do dono: `v2_import_report()` entrega a última importação aplicada e o
  app lê o livro v3 pelas views (`apps/web/src/ledger/v3-snapshot.ts`, mesmo formato de `internal_ledger_snapshot`)
  e compara pelo domínio. Nenhuma chave de serviço sai do backend e os forks recebem o mesmo relatório na virada.
- O card “Dados trazidos da versão anterior” só aparece em instância com importação. O primeiro mês da v3 fica fora
  da comparação porque o banco devolve o histórico a partir de um dia no meio dele.
- O carregador do livro v3 é o mesmo que as telas da fase 5 vão usar no lugar do livro provisório (V3-010).

## V3-012 — Transferência própria só com o nome do titular (04/12/2026)

- A conferência da migração mostrou Pix de pessoas diferentes, com o mesmo valor em dias próximos, anulados como
  transferência própria. Decidido com o dono: proximidade de valor não é evidência. LIV-02 e LIV-05 exigem o nome do
  titular em pelo menos um dos lados; Pix com outras pessoas continua receita ou despesa.
- Nome do titular: primeiro nome e qualquer sobrenome (os bancos cortam a descrição); no Pix no crédito vale também o
  nome na cobrança do cartão. Categoria dada pelo dono não bloqueia vínculo: na v2 muitos lançamentos categorizados
  foram depois neutralizados (Pix pago com cartão, Pix para si), e só a decisão de natureza do dono bloqueia (GER-03).
- Vínculos automáticos de transferência (LIV-02/04/05/06) que a regra atual não propõe mais voltam à natureza inicial
  na próxima sincronização, com nova decisão `auto` (motivo `…:retirada`); o histórico fica.

## V3-013 — Revisão v3 aprovada (04/12/2026)

- Protótipo aprovado: https://claude.ai/artifact/PAsyy7yFEdsWWefr1Mfwkm (desktop, celular e diálogo).
- **Sugestões numa aba própria**, separada de Pendências: pendência trava, sugestão não (já entra nos totais, marcada).
  Grupos: provável fixo (fora do habitual destacado), Pix no crédito para você, reembolso, “é o mesmo lançamento?” e
  estorno sem compra ligada.
- **Recusar** uma sugestão para de sugerir aquele par (REV-05); no provável fixo vale só para aquele lançamento.
- Categoria sugerida (70–89%) continua em Pendências → Categorizar, como na v2.
- O diálogo “Revisar lançamento” ganha **Reembolso de uma despesa** (com “Como fica”) e o histórico de decisões.
- **Ícone da categoria sempre junto do nome**, em qualquer lugar do sistema (padrão do Design System).
- Testes de ponta a ponta com login (`test:auth`) passam a simular o banco v3 e cobrem login, Conexões e a Revisão.
  Os testes das telas ainda não migradas (Contas, Orçamentos, Caixinhas, Categorias, Cartões, Relatórios,
  Transações) saíram da `v3` e voltam junto com cada tela; a `main` mantém os da v2.

## V3-014 — Transações e Nova movimentação (04/12/2026)

- Protótipo aprovado: https://claude.ai/artifact/27RvXHaq4v4VrPnmchY78m.
- Detalhe do lançamento em **painel lateral** (gaveta do Design System, D-039): como conta hoje, rateio, histórico de
  decisões e ações (revisar, dividir com alguém, ajustar valor, excluir manual).
- Compra parcelada lançada à mão grava **só a 1ª parcela** (número e total); as demais são previstas como as do banco
  (PAR-02). Quando o banco mandar, a Revisão pergunta “é o mesmo?” (LIV-08).
- **Ajuste** sai da Nova movimentação e vai para o detalhe (“Ajustar valor”). LIV-07 muda: o ajuste conta como o
  original (mesma natureza, categoria e competência), em vez de neutro, para que corrigir uma despesa mude o total.
- Nova movimentação grava fatos e decisões numa só transação (`create_manual_entries`): transferência cria os dois
  lados já ligados (ou “conta fora do app”); rateio vira valor a receber (REE-03).
- Celular (04/12/2026): Transações segue o padrão de filtros do Design System (D-041): busca e período à vista, conta e
  categoria atrás do botão de filtros, ativos como chips; filtros rápidos numa faixa que rola de lado; cada lançamento
  mostra descrição, marcas e “data · conta · categoria” numa linha (o tipo aparece só nos neutros).
- Celular, revisado com o dono (04/12/2026): lista de Transações **agrupada por dia** (opção B do protótipo), com ícone
  da categoria, descrição, “categoria · marcas” e valor alinhado à direita; a conta fica no painel. Padrão registrado no
  Design System.

## V3-015 — Orçamentos e Caixinhas (04/12/2026)

- Protótipo aprovado: https://claude.ai/artifact/Mgu9LykNYXUKZzQWX7KwJ5.
- Plano do mês em **linha de passos** no desktop (receita prevista − aportes = pode distribuir − metas e compromissos =
  sobra) e em extrato no celular; plano que não fecha em vermelho, com o que fazer.
- Metas por situação com “inclui sugerido” e “reembolso já abatido” (MET-02), ritmo diário e comprometido (MET-05).
- Fixos com o valor previsto e a **origem** (mediana de quais meses, manual), situação no mês; diálogo do fixo mostra
  os últimos meses e deixa escolher mediana ou valor fixo, e encerrar.
- Caixinhas por situação: **Chega na data**, **Faltariam** (inclui as com data e sem aporte definido, mostrando o
  necessário) e **Sem data**. Diálogo com **aporte mensal**, projeção ao vivo e atalho “Usar R$ X” (o necessário).

## V3-016 — Visão geral e Relatórios (04/12/2026)

- Implementadas sem protótipo novo, a pedido do dono (“pode seguir, depois reviso todas”): mesma estrutura da v2,
  números do livro v3.
- Visão geral: KPIs com comparação ao mês anterior (VIS-01); faixa de observações quando há **categoria sugerida**
  nas despesas (leva à Revisão) e **a receber** de rateios (leva a Transações); “Precisa de atenção” com pendências e
  sugestões da Revisão; Disponível no mês (VIS-02) pelo mesmo plano de Orçamentos; compromissos de cartão com parcelas
  previstas válidas (PAR-04/06).
- Relatórios: **12 meses** à frente (PRE-01), card “mês atual até agora” com realizado + restante (PRE-03), receita
  marcada como estimativa quando vier da mediana. Modelo em `packages/application/src/overview.ts`.

## V3-017 — Cartões (04/12/2026)

- Sem protótipo novo (mesma autorização da V3-016): estrutura da v2, faturas calculadas pelo livro v3.
- **Parcela não recebida** (PAR-04) no detalhe da fatura e no bloco do cartão, sem contar no limite nem na fatura;
  compras com **competência estimada** (COMP-05) marcadas, com convite a configurar o ciclo.
- Ciclo e limite por `set_card_cycle`; “Marcar como paga” por `set_statement_settled` (FAT-07); “Vincular pagamento”
  grava a decisão de natureza `card_payment` ligada à fatura (FAT-01). O diálogo só vem com um débito escolhido quando o
  valor bate com o pendente. Modelo em `packages/application/src/cards.ts`.

## V3-018 — Ajustes pequenos: Categorias, Contas, Primeiros passos, ajuda e glossário (04/12/2026)

- Categorias e Contas voltam a gravar (criar, editar, reordenar, arquivar, excluir) pelas RPCs v3; arquivar com
  substituta grava decisões de categoria do dono para os lançamentos que estavam nela (nada é reescrito).
- Categorias mostram uso do mês e metas pelo livro v3 e ganham **Exportar regras** (CLA-06, JSON).
- Primeiros passos com o livro v3: novo passo **Marcar seus fixos**; caixinhas contam quando há aporte mensal.
- Glossário com A receber, Competência estimada, Parcela não recebida, Provável fixo, Rateio, Reembolso, Sugestão e
  Valor previsto pela mediana; Caixinha, Fixo, Receita recorrente e Revisão revistos. `COMECE_AQUI.md` atualizado.

## V3-019 — Despesas por categoria x receita volta, e Fixos no celular (04/12/2026)

- O gráfico horizontal da v2 (D-085) volta em Orçamentos › Plano e metas, pelo livro v3: mês (realizado, em andamento ou
  previsto pelo plano) e 12 meses (6 realizados + 6 previstos, PRE-04); toque numa faixa mostra o que compõe o valor
  com a regra (VIS-03/GER-07). Sugerido entra marcado; reembolso abate. Modelo em
  `packages/application/src/category-income.ts`.
- Fixos no celular deixam a tabela em cartões (valor solto no meio) e usam o item de lista de Transações (V3-014):
  ícone, nome, “categoria · situação”, origem do previsto, e à direita o previsto com o último valor.

## V3-020 — Parcelas duplicadas: mesma compra pela sequência de faturas (06/12/2026)

- **Sintoma:** no cartão, a parcela lançada aparecia junto com uma “prevista” de mesmo número, e parcelas já pagas
  viravam “não recebidas”.
- **Causa:** o PAR-01 só reconhecia a mesma compra por data (todas com a data da compra, ou espaçadas mês a mês ±3
  dias). Itaú, Caixa e Nubank mudam o padrão no meio: a 1ª (ou as primeiras) vem com a data da compra e as seguintes com
  a data do fechamento. A compra se partia em duas; a parte antiga projetava de novo as parcelas que a parte nova já tinha.
- **Correção (domínio, sem migration):** além da data, a parcela N entra na compra quando cai exatamente (N − K)
  faturas depois da parcela K já agrupada. Conferido nos dados de uma instância real: 20 duplicadas e 18 “não
  recebidas” falsas somem; cartões que mandam todas as parcelas com a mesma data não mudam.

## V3-021 — Trava contra parcela prevista repetida (06/12/2026)

- Rede de segurança além do PAR-01 (V3-020): ao calcular previstas, uma parcela com o mesmo cartão, descrição sem
  “NN/MM”, total e número aparece uma vez só, se estiver a até uma fatura de distância. A lançada vence a prevista; entre
  previstas de partes de uma compra partida, fica a da parte com a maior parcela lançada.
- Cobre compra partida por parcela fora de ordem, valor diferente ou fatura estimada errada. Não cobre descrição diferente
  entre parcelas. A distância de uma fatura mantém separadas duas compras iguais feitas em meses diferentes.
- Conferido nos dados de uma instância real com o agrupamento antigo: só a trava já zera as repetidas; sobra apenas a
  parcela que o banco de fato não mandou, como “não recebida”.

## V3-022 — Contas, logos e desempenho antes da virada (06/12/2026)

- **Contas** passa a ler o livro v3: saldo = saldo inicial + lançamentos (CON-01), entradas e saídas do mês, fatura que o
  detalhe do cartão abre e limite. O snapshot da web agora traz nome e saldo inicial das contas (também corrige o
  “Patrimônio em contas” da Visão geral, que ignorava o saldo inicial).
- **Logos dos bancos** voltam: a instituição de cada conta vem da conexão v3 (D-052).
- **Desempenho:** livro, livro com reembolsos e entrada do plano ficam em cache por snapshot; o índice de reembolsos
  deixa de varrer o livro por despesa. Com 4 mil lançamentos: Visão geral 660 → 88 ms, Orçamentos 154 → 5 ms,
  Relatórios 142 → 10 ms.

## V3-023 — Virada A: banco novo por pessoa (06/12/2026)

- Decisão do dono: cada fork cria um Supabase novo; o da v2 fica intacto como cópia de segurança.
- `supabase-deploy.yml` volta a publicar por instância na `main` (D-065) e ganha a **trava**: banco da v2 não recebe
  nada. A `v3` continua publicando só no environment `v3` do projeto original.
- Dados pelo workflow `virada-v3.yml` (automático, só contagens no log). App mostra “Atualização pendente” enquanto o
  banco for da v2. Webhook fica para depois da virada (decisão do dono).
- Guia para quem usa: `docs/VIRADA_V3.md`; `COMECE_AQUI.md` e `NEW_INSTANCE.md` passam a instalar a v3.

## V3-024 — Logo do banco por tabela local (06/12/2026)

- Pelo MeuPluggy, toda conexão é do conector “MeuPluggy”: a logo por conector (D-052) mostraria a mesma imagem em todas
  as contas. A V3-022 caía nisso; corrigido.
- O banco de cada conta já vem do `bank_id` que a sincronização grava pelo nome da conta (`knownBanks`). A logo é um
  arquivo local por banco em `apps/web/src/assets/banks/<id>.svg|png|webp`, empacotado pelo Vite: funciona offline e
  não chama terceiros. Sem arquivo, monograma com o nome do banco (não o nome do cartão).
- As imagens entram como arquivos no repositório (este ambiente não tem acesso aos sites dos bancos). Banco novo:
  acrescentar em `knownBanks` e o arquivo.
- 07/12/2026: imagens dos 11 bancos de `knownBanks` incluídas (ícones públicos dos conectores no Pluggy, conferidos).
  Token novo `bg-logo` (branco nos dois temas): fundo do `LogoAvatar` quando há imagem, para C6, XP e BTG aparecerem no
  tema escuro. O monograma continua em `bg-subtle`.

## V3-025 — Webhook do Pluggy: atualização automática (08/12/2026)

- Antes da virada, a pedido do dono. Na v2 o webhook nunca chegou a ser ligado (exigia secret configurado à mão).
- **Ligar pelo app** (Conexões › Atualização automática): a função `pluggy-webhook-setup` gera um segredo por instância,
  guarda só o SHA-256 e tenta criar o webhook `all` pela API do Pluggy. A documentação do Pluggy diz que criar pela API
  exige “API management” liberado pelo suporte; sem ele (`403`), o card mostra endereço, nome e valor do cabeçalho para
  cadastrar no painel do Pluggy. O valor aparece uma vez; “Gerar novo segredo” troca e invalida o anterior.
- **Receber** (`pluggy-webhook`, sem JWT): segredo errado → 401 (o Pluggy não repete); `clientId` de outra aplicação
  ignorado; um registro por `eventId`; resposta em seguida (limite de 10 s do Pluggy) e processamento depois pela mesma
  sincronização do app, com os dados lidos da API (o aviso é só sinal). Avisos de uma mesma atualização não disparam
  duas sincronizações (2 min); `transactions/deleted` tira os lançamentos pelos ids (regra IMP-08).
- Nenhum secret novo no Supabase, no GitHub ou na Vercel: forks ligam pelo app. A sincronização ao abrir (D-061)
  continua como reserva.

## V3-026 — Débito automático agendado não quita a fatura de novo (11/12/2026)

- **Sintoma (instância original):** fatura de dezembro do cartão Itaú com dois pagamentos de mesmo valor: o pagamento
  feito em 11/12 e o débito automático de 15/12, que o banco manda como pendente (agendado) até cancelar.
- **Causa:** o FAT-05 avaliava todos os débitos da mesma sincronização contra o mesmo pendente; os dois viam a fatura
  em aberto com exatamente esse valor e os dois eram ligados.
- **Correção (sem migration):** pagamentos avaliados em ordem de data, consumindo pendente e linha de evidência; débito
  que repete um pagamento já ligado vira pagamento de fatura sem fatura (`FAT-05:ja-paga`), fora dos gastos e na
  Revisão com a explicação; vínculo automático gêmeo já gravado sai na próxima sincronização. Conferido nos dados reais:
  só esse débito muda; meses com pagamentos parciais e faturas do começo do histórico ficam como estão.

## V3-027 — Pagamento da fatura da Caixa visto no cartão é neutro (11/12/2026)

- A Caixa registra no cartão o pagamento do boleto da fatura como “AUT. PGTO. BOLETO REGISTRADO”. O IMP-05 só
  reconhecia o espelho quando a descrição começava por “pagamento/pagto/pgto”; com o “AUT.” antes, a linha virava
  estorno e aparecia em Sugestões (“Estorno sem compra ligada”), e “Deixar assim” abateria gastos sem motivo.
- Agora “aut” antes de “pgto/pagto/pagamento” também é espelho (neutro). Regra por banco, sem dado de pessoa; como a
  natureza inicial é recalculada a cada leitura, lançamentos já importados se corrigem sem migration.

## V3-028 — Logo do banco em toda conta mostrada (11/12/2026)

- O livro v3 publica as instituições num contexto único; `InstitutionLogo` lê dele sem precisar receber a lista.
- Conexões mostram o banco de verdade (o mais comum entre as contas da conexão), não o MeuPluggy; sem banco
  conhecido, fica o monograma. Movimentos da caixinha mostram a logo da conta de origem.

## V3-029 — Fixo no Revisar lançamento e auditoria das telas (11/12/2026)

- O Revisar lançamento ganha **Lançamento fixo** (receita ou despesa): “Não é fixo”, um fixo ativo (o de mesma
  descrição primeiro, com selo “Sugerido”) ou “Criar fixo” com nome. Ao escolher, oferece ligar os iguais anteriores
  sem fixo (FIX-02, desmarcado). Criar grava o fixo (`save_fixed_item` sem id devolve o id) e as decisões numa recarga.
  Voltar para “Não é fixo” grava `fixed_item_id = null` (desfaz e recusa a sugestão só deste lançamento).
- Lançamentos manuais de receita ou despesa também abrem o Revisar (categoria e fixo); transferências e ajustes não.
- Auditoria contra `TELAS.md`: faltavam o campo de fixo (acima), o **seletor de paleta** do menu da conta (V3-005) e a
  **composição ao tocar nos indicadores** (GER-07) na Visão geral e no resumo de Cartões (hoje só há o texto do “i”).
  Os dois últimos ficam pendentes no `STATUS.md`.

## V3-030 — Indicadores abrem a composição e seletor de paleta (11/12/2026)

- GER-07 nas telas: os indicadores da Visão geral (patrimônio por conta, receitas e despesas por categoria com o
  sugerido marcado, resultado como receitas − despesas) e de Cartões (faturas em aberto por fatura, limite livre por
  cartão) ganham “O que compõe”. `overviewBreakdown` usa os mesmos lançamentos e regras dos totais; o teste garante que
  as partes somam o total. `MetricCard` ganhou `action` (padrão registrado no Design System).
- V3-005 feito: menu da conta › Cores do app, salvo no aparelho e aplicado antes da primeira pintura. Implementado
  direto com componentes existentes (`VisualSelect`, `Dialog`), sem protótipo à parte, a pedido do dono.
- Com isso, o inventário de `TELAS.md` fica completo.

## V3-031 — Agendamento cancelado pelo banco sai sozinho (20/12/2026)

- **Sintoma (instância original):** débito automático da fatura agendado pelo banco continuou nos gastos depois de a
  fatura ser paga antes do vencimento e o banco cancelar o agendamento (o V3-026 só o deixava fora da fatura).
- **Causa:** a busca de conta é incremental por data de criação (3 dias antes do último sucesso); um pendente criado
  antes disso nunca mais volta, nem atualizado nem apagado, e o aviso `transactions/deleted` não chegou.
- **Correção (IMP-09):** ao fim de cada conta, os pendentes guardados que a busca não trouxe são pedidos pelo id
  (`/v2/transactions?ids=`); o que voltar é atualizado, o que sumiu sai (como no IMP-08). Função de leitura nova
  `internal_open_pending_items`; sem mudança de dados nem de tela. Falha no pedido não apaga nada.

## V3-032 — Atualização automática volta a funcionar pelo MeuPluggy (24/12/2026)

- **Sintoma (instância original):** depois de alguns dias, nenhuma conexão sincronizava sozinha; os avisos chegavam,
  mas ficavam como `conexao_desconhecida`.
- **Causa:** o Pluggy passou a avisar `item/updated` com o `itemId` do banco dentro do MeuPluggy, e não com o item
  “MeuPluggy” que a conexão guarda. O `lastUpdatedAt` de cada conexão bate no minuto com um desses avisos.
- **Correção (IMP-10):** aviso de sincronizar com item que nenhuma conexão guarda sincroniza todas as conexões do dono
  (o aviso já passou pelo segredo e pelo `clientId`; a instância tem um único dono). Função de leitura nova
  `internal_owner_connections`; sem mudança de dados nem de tela.
