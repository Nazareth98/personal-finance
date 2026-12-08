# Balanço v3 — esquema do banco

Status: **aprovado em 03/12/2026**, com as duas propostas do fim. Implementado em
`supabase/migrations/20270101000000_v3_baseline.sql` e testado por `pnpm db:test` (Postgres local descartável, também no
CI): RLS, permissões, imutabilidade, forma das decisões e RPC. Implementa a seção 7 do [plano](PLANO.md#7-banco-de-dados-v3) e guarda
o que as regras de [`REGRAS.md`](REGRAS.md) precisam.

## Princípios

- **O banco guarda e protege; não decide negócio.** Natureza inicial, competência, faturas, parcelas previstas, metas,
  plano e previsão são calculados pelo domínio (`@personal-finance/domain/v3`). Nenhuma coluna guarda um número que dá
  para calcular (some `card_installments`, faturas guardadas, `competence`, `reporting`, overrides).
- **Fato, decisão e configuração separados** em esquemas próprios: `raw`, `ledger`, `config`, `ops`. Segredos em
  `private` + Vault.
- **O app só vê `public`:** views (com `security_invoker`, então a RLS das tabelas vale) para ler e funções (RPC) para
  escrever. Nenhuma escrita direta do navegador nas tabelas.
- **Segurança uniforme:** toda tabela de usuário tem `owner_id`, RLS `owner_id = auth.uid()`, grants explícitos para
  `authenticated` (só leitura nas views) e `service_role` (Edge Functions). RPC de escrita é `security definer` e começa
  por `private.require_owner()`.
- **Integridade:** chaves estrangeiras com `on delete` explícito, `check` em tipos e valores, unicidade por
  `(owner_id, chave natural)`, dinheiro em `bigint` de centavos, datas como `date`. SQL só em ASCII (D-069).
- **Funciona em qualquer instância:** nada de dado pessoal; a migration roda em banco vazio. As categorias do sistema são
  as mesmas para todos.

## `config` — o que você configura

| Tabela | Colunas principais | Regras |
| --- | --- | --- |
| `profiles` | `id` (= usuário do Auth), `email`, `holder_name`, `review_start_date`, `created_at` | Um único proprietário por instância: o primeiro usuário criado no Auth vira o dono sozinho (sem SQL manual). Nome do titular para LIV-02; início da Revisão (REV-04) |
| `connections` | `id`, `owner_id`, `provider` (`pluggy`), `item_id`, `connector_id`, `institution_name`, `status`, `last_source_updated_at`, `last_attempt_at`, `last_success_at`, `last_error`, `full_backfill_at` | Uma por banco conectado; única por `(owner_id, item_id)` |
| `accounts` | `id`, `owner_id`, `connection_id` (vazio = manual), `name`, `kind` (`checking`, `savings`, `investment`, `credit_card`), `bank_id`, `opening_balance_cents`, `archived_at` | CON-01, CON-02, CON-05. Arquivar, nunca apagar com histórico |
| `cards` | `account_id` (chave, 1:1 com conta de cartão), `owner_id`, `closing_day`, `due_day`, `cycle_source` (`provider`/`owner`), `limit_cents`, `available_cents`, `limit_updated_at` | CON-03 (o ciclo que você corrige não é sobrescrito), CON-04. Dias de 1 a 31, os dois juntos ou nenhum (COMP-05) |
| `categories` | `id` (texto), `owner_id` (vazio = do sistema), `name`, `applicability` (`income`/`expense`/`neutral`), `recurring_income`, `icon_key`, `color_key`, `sort_order`, `archived_at` | Do sistema: as 23 da v2, protegidas. `recurring_income` marca Salário e Outras receitas recorrentes (PLA-01) |
| `budgets` | `owner_id`, `category_id`, `monthly_limit_cents` (> 0) | MET-01; uma por categoria |
| `fixed_items` | `id`, `owner_id`, `name`, `nature` (`income`/`expense`), `category_id`, `match_key`, `expected_cents`, `ended_at` | FIX-01, FIX-04, FIX-09 |
| `savings_boxes` | `id`, `owner_id`, `name`, `opening_balance_cents` (≥ 0), `target_cents`, `target_date`, `monthly_contribution_cents`, `archived_at` | CAI-01, CAI-03 (aporte definido é novo) |
| `classification_rules` | `id`, `owner_id`, `category_id`, `kind` (`merchant`/`alias`/`token`/`account`/`nature`), `value`, `weight_bp` (1–10000), `origin` (`feedback`/`manual`), `enabled` | CLA-02, CLA-03; alias único por descrição normalizada |

## `raw` — o que o banco mandou (IMP-01)

| Tabela | Colunas principais | Regras |
| --- | --- | --- |
| `provider_accounts` | `id`, `owner_id`, `connection_id`, `external_id`, `account_id`, `payload` (jsonb inteiro), `first_seen_at`, `last_seen_at` | Única por `(owner_id, external_id)`; liga a conta do provedor à conta do app |
| `provider_items` | `id`, `owner_id`, `provider_account_id`, `external_id`, `payload` (jsonb inteiro), `first_seen_at`, `last_seen_at`, `deleted_at` | Única por `(owner_id, external_id)` (GER-04). Guarda tudo, inclusive de cartão sem ciclo. Só o `service_role` escreve |
| `provider_bills` | `id`, `owner_id`, `provider_account_id`, `external_id`, `due_date`, `payload` | Faturas que o provedor informar (COMP-03: vencimento oficial) |

Se o provedor mudar um item (pendente → lançado), o `payload` é atualizado pelo backend e o fato normalizado é refeito;
as decisões continuam ligadas pelo id.

## `ledger` — fatos e decisões

| Tabela | Colunas principais | Regras |
| --- | --- | --- |
| `facts` | `id`, `owner_id`, `account_id`, `source` (`pluggy`/`manual`), `provider_item_id` (vazio no manual), `description`, `amount_cents` (≠ 0), `date`, `occurred_at`, `provider_category`, `operation_type`, `merchant`, `bill_external_id`, `bill_due_date`, `installment_number`, `installment_total`, `original_fact_id` | O fato do livro, já normalizado pelo domínio (IMP-02, IMP-05 sinal, IMP-07). Importado: o app não altera (gatilho); manual: você edita e apaga |
| `decisions` | `id`, `owner_id`, `fact_id`, `kind`, `author` (`owner`/`auto`), `reason`, `created_at` + colunas tipadas por tipo (abaixo) | Nunca editada: corrigir é gravar outra; desfazer apaga só a sua última daquele tipo e a anterior volta a valer. Vigente = a mais recente do dono, senão a do app (GER-02, GER-03) |
| `statement_marks` | `owner_id`, `card_account_id`, `competence` (texto `AAAA-MM`), `settled_at` | FAT-07: “marcada como paga”; desfazer apaga a marca |

Colunas de `decisions` por `kind` (as que não se aplicam ficam vazias; um `check` garante a combinação):

| `kind` | Colunas | Regra |
| --- | --- | --- |
| `nature` | `nature`, `counterpart_fact_id`, `outside_app`, `awaiting_counterpart`, `statement_card_account_id` + `statement_competence`, `savings_box_id`, `linked_to_fact_id`, `split_transfer_cents` + `split_category_id` | LIV-01…06, FAT-05, CAI-02, REE-01 |
| `category` | `category_id`, `confidence_bp`, `explanation` (jsonb: descrição normalizada, evidências, versão) | CLA-02…06, SUG-03 |
| `fixed` | `fixed_item_id` (vazio = “não é fixo”) | FIX-01…03 |
| `receivable` | `receivable_cents` ou `receivable_bp` (vazio = sem rateio) | REE-03 |
| `same_as` | `same_as_fact_id` (vazio = “não é o mesmo”) | LIV-08 |

Chaves estrangeiras das decisões: apagar uma caixinha, fixo ou lançamento manual apaga as decisões que apontam para ele, e
o lançamento volta para a Revisão. Categoria em uso não se exclui (arquive); todas as referências entre tabelas do dono
usam chave composta com `owner_id`, então nada aponta para dado de outra instância.

## `ops` — execução

| Tabela | Colunas principais | Regras |
| --- | --- | --- |
| `sync_runs` | `id`, `owner_id`, `connection_id`, `trigger` (`initial`/`manual`/`webhook`/`resume`/`open`), `status`, `checkpoint`, `items_received`, `facts_created`, `facts_updated`, `skipped`, `error_code`, `error_message`, `started_at`, `finished_at` | Uma execução por vez por conexão (índice único parcial em `running`) |
| `webhook_events` | `id`, `provider_event_id` (único), `event_type`, `item_id`, `payload`, `status`, `attempt_count`, `last_error`, `received_at`, `processed_at` | Só `service_role` |

## `private` — segredos

| Tabela | Colunas | Regras |
| --- | --- | --- |
| `pluggy_credentials` | `owner_id`, `client_id`, `secret_id` (Vault), `tested_at` | Como na v2 (D-064): o segredo nunca volta ao navegador |
| `webhook_config` | `owner_id`, `secret_hash` (SHA-256), `mode` (`api`/`manual`), `pluggy_webhook_id`, `created_at` | V3-025: o segredo do webhook nunca é guardado, só a impressão digital |

## `public` — o que o app enxerga

**Views de leitura** (paginadas pelo app): `profile`, `connections`, `accounts`, `cards`, `categories`, `budgets`,
`fixed_items`, `savings_boxes`, `classification_rules`, `facts`, `decisions`, `statement_marks`, `sync_runs` (sem
detalhes internos de erro) e `pluggy_credentials_status` (configurado, 4 últimos caracteres, data do teste).

**Funções de escrita (RPC)**, todas só do dono:

- Decisões: `record_decisions(lote)` (várias de uma vez, para “este e os iguais”), `undo_decision(id)`.
- Lançamento manual: `create_manual_fact`, `update_manual_fact`, `delete_manual_fact`.
- Configuração: contas (criar manual, renomear, saldo inicial, arquivar), `set_card_cycle`, categorias (criar, editar,
  ordenar, arquivar com reatribuição, excluir sem dependências), metas, fixos, caixinhas, regras de classificação,
  `set_holder_name`, `set_review_start`, `set_statement_settled`/`unset_statement_settled`.
- Exportação: `export_classification_rules()` (CLA-06).

Sincronização, normalização e decisões automáticas rodam nas Edge Functions com `service_role`, chamando o domínio v3.

## O que deixa de existir (em relação à v2)

`card_installments`, `card_statements`, `card_statement_entries` (calculados), `transaction_semantic_overrides`,
`transaction_classifications`, `transaction_links`, `fixed_item_links`, `savings_movements`, `classification_feedback`,
`transaction_review_history` (tudo vira linha de `decisions`), `transactions.competence`/`reporting` (calculados) e as
funções SQL que decidiam negócio (`internal_match_*`, gatilhos de vínculo).

## Decidido na aprovação

1. **Item que o provedor apaga ou troca:** `deleted_at` no bruto esconde o fato (view `public.facts`) e as decisões
   ficam; se o item voltar, ele reaparece com elas.
2. **Auditoria:** a própria tabela `decisions` é o histórico; sem tabela extra.
