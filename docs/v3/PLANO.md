# Balanço v3 — plano de reconstrução

Status: **plano aprovado em entrevista (03/12/2026)**, antes da fase 1. Este documento é a entrada de qualquer sessão
que trabalhe na v3. Fonte das regras de hoje: [`docs/brain/DOMAIN.md`](../brain/DOMAIN.md) e [`DECISIONS.md`](../brain/DECISIONS.md)
(D-001 a D-085). A v3 não restaura código antigo do histórico Git: reimplementa a partir das regras escritas aqui.

## 1. Por que uma v3

Os problemas de novembro de 2026 tiveram a mesma origem: **regras centrais calculadas em vários lugares, cada um do
seu jeito**.

| Sintoma visto | Causa estrutural |
| --- | --- |
| Parcelas do Itaú todas na mesma fatura; previsões duplicadas; categoria perdida por centavos | “Mesma compra parcelada” identificada por descrição + valor exato, em três lugares diferentes (sync, plano, painéis) |
| Faturas futuras somadas em “Faturas em aberto”; média diária com compras do mês anterior; “Sem receita” no dia 3 | “Em que mês o dinheiro conta” decidido separadamente por sincronização, faturas, metas, plano e gráficos |
| Limpezas por migration (`card_installments`), previsões vencidas, competência corrigida na sincronização | Projeções (parcelas previstas, faturas) **guardadas** e remendadas, em vez de calculadas |
| 13º vinculado ao salário; caixa “iguais” marcada por padrão | Regras de vínculo automático sem confirmação nem faixa de valor |
| Regra igual em TS (domínio), `apps/web/lib`, Edge Function e SQL | Sem camada de domínio única consumida por todos |
| 47 migrations com ajustes sucessivos, grants que dependiam do projeto | Esquema cresceu por remendo |

## 2. Decisões da entrevista

| Tema | Decisão |
| --- | --- |
| Base técnica | **Mantida**: React + Vite (PWA), Supabase (Postgres, RLS, Edge Functions), Vercel, MeuPluggy |
| Isolamento | Branch **`v3`**, **projeto Supabase próprio**, **ambiente de prévia Vercel** próprio. A v2 segue em `main`, intocada, até a virada |
| Uso durante a construção | Você continua na v2; a v3 só substitui quando pronta |
| Escopo para trocar | **Paridade total** com a v2 + lançamento manual + reembolso/rateio |
| Migração de dados | **Tudo o que der para importar**, convertido às regras novas; inclui o aprendizado alias ↔ categoria |
| Histórico bancário | **Tudo o que o banco der**; a Revisão continua começando na data escolhida |
| Forks | **Canal estável**: forks passam a seguir versões marcadas; a v3 sai como versão nova com migração automática e guia |
| Virada | **Troca direta**, quando a paridade estiver pronta e os testes passando (sem período em paralelo) |
| Testes | **Unitários no domínio** (regras puras); interface conferida à mão e pelos testes visuais existentes |
| Telas | **Revisar todas e redesenhar o que for sugerível**, com protótipo aprovado antes (Design System “Personal Finance”) |
| Cartão | Compra conta no **mês da fatura** em metas, gráficos e relatórios |
| Sugestão não confirmada | **Entra nos totais, marcada**: cada meta mostra quanto ainda é sugestão |
| Fixo com mesma descrição | **Sugere, você confirma**: chega como “provável fixo” na Revisão; valor fora do habitual vem destacado |
| Previsão de valor variável | **Mediana dos 3 últimos meses completos**; valor previsto manual tem prioridade |
| Horizonte de previsão | **12 meses** |
| Reembolso | **Abate da despesa**: o recebimento ligado reduz a despesa original; o que falta receber fica pendente |
| Caixinhas | **Você define o aporte mensal**; o app mostra se chega na data-alvo e quanto faltaria |

## 3. Princípios

1. **Uma regra, um lugar.** Toda regra de negócio vive em `packages/domain`, TypeScript puro, sem I/O. Web, Edge Functions e
   scripts chamam o mesmo código. SQL guarda e protege dados; não decide negócio.
2. **Fato, decisão e projeção são coisas diferentes.**
   - *Fato*: o que o banco mandou (bruto, imutável) e o que você lançou à mão.
   - *Decisão*: o que você afirmou (categoria, natureza, vínculo, fixo, reembolso). Guardada com autor e data.
   - *Projeção*: fatura, meta, plano, previsão, relatório. **Calculada** a partir de fatos + decisões; nunca editada à mão.
     Se for guardada por desempenho, é cache descartável, recriado do zero.
3. **Todo número é explicável.** A mesma função que calcula um valor devolve a composição dele (o padrão do diálogo
   “Composição da categoria” vale para qualquer KPI).
4. **Dinheiro em `bigint` de centavos; datas de calendário sem fuso.** Competência é `AAAA-MM`.
5. **Nada específico de pessoa ou banco no código**, exceto reconhecedores de formato por banco (ex.: “NN/MM” colado no Itaú).
6. **Funciona vazio.** Instância nova, sem cartão, sem fixo, sem receita: toda tela tem estado vazio útil.

## 4. Domínios

| Domínio | Responde | Entidades |
| --- | --- | --- |
| **Contas e Cartões** | Quais contas existem, ciclo de cada cartão | Conta, Cartão (fechamento, vencimento, limite informado) |
| **Importação** | O que o banco mandou e como vira lançamento | Item bruto, Execução de sincronização, Normalizador por banco |
| **Livro** | Quais movimentos existem e o que significam | Lançamento, Natureza, Competência, Compra parcelada, Vínculos (transferência, pagamento de fatura, estorno, reembolso, caixinha) |
| **Classificação** | Qual a categoria | Categoria, Regra/alias aprendido, Sugestão, Confirmação |
| **Compromissos** | O que se repete ou já está prometido | Fixo (com valor previsto opcional), Parcela, Plano de aporte |
| **Planejamento** | Quanto cabe por mês | Meta, Plano do mês, Sobra |
| **Projeções** | Números das telas | Fatura, Uso de meta, Previsão 12 meses, Relatórios, Composição |

Dependências só para baixo: Projeções → Planejamento → Compromissos → Classificação/Livro → Contas. Importação só
escreve fatos brutos e chama o Normalizador do Livro.

## 5. Regras centrais (as que mais quebraram)

Cada uma vira um módulo com testes no formato Dado/Quando/Então. Catálogo completo na fase 1 (`docs/v3/REGRAS.md`).

- **R1 Competência.** Uma única função `competenceOf(movimento, contexto)`: conta corrente → data efetiva; cartão → mês
  de vencimento da fatura (fatura do banco quando informada; senão pelo ciclo do cartão); parcela N de compra sem fatura →
  ciclo da data da compra + (N − 1) meses; estorno → competência da compra estornada.
- **R2 Identidade da compra parcelada.** Chave = cartão + descrição sem “NN/MM” (com ou sem espaço) + total de parcelas +
  data da compra; valor com tolerância de R$ 1,00 (1ª parcela com centavos de arredondamento). Uma compra tem N parcelas,
  cada uma *lançada* (veio do banco) ou *prevista* (calculada). Prevista nunca é guardada.
- **R3 Fatura.** Calculada: lançamentos do cartão na competência + pagamentos vinculados. “Faturas em aberto” = pendente
  das faturas até a atual; faturas futuras só com parcelas contam no limite usado, não como fatura a pagar.
- **R4 Valor previsto de fixo.** Manual > mediana dos 3 últimos meses completos > último mês com valor. Mês em curso só
  entra quando completo. Parcela vinculada a fixo conta uma vez.
- **R5 Vínculo automático de fixo.** Novo lançamento com a mesma chave vira *provável fixo* (sugestão na Revisão), com
  destaque quando o valor sai da faixa habitual (mediana ± 30%).
- **R6 Sugestão não confirmada.** Conta nos totais com marca; cada agregado expõe `confirmado` e `sugerido`.
- **R7 Reembolso.** Recebimento ligado a uma despesa reduz a despesa (e a meta) pelo valor recebido; parte não recebida
  fica *a receber*. Rateio previsto pode ser marcado antes do recebimento.
- **R8 Plano do mês.** Receita prevista (fixos de receita pela R4; sem eles, estimativa) − aportes definidos = pode
  distribuir; por categoria, maior entre meta e comprometido (fixos + parcelas); sobra = o resto. Mês em curso usa o maior
  entre recebido e previsto como base dos gráficos.
- **R9 Previsão 12 meses.** Plano de cada mês futuro + parcelas + aportes; meses passados = realizado.
- **R10 Classificação.** Mantém o aprendizado atual (normalização, aliases, pontuação 90/70, empate sem sugestão); regras e
  correções exportáveis.

## 6. Arquitetura em camadas

```
packages/domain        regras puras (R1–R10), tipos, composição/explicação — sem React, sem Supabase
packages/application   casos de uso: importar, revisar, vincular, montar telas (orquestra domínio + portas)
packages/adapters      Supabase (repositórios), Pluggy (cliente), relógio, ids — implementam as portas
packages/ui            Design System (componentes genéricos)
apps/web               telas: só chamam casos de uso e renderizam
supabase/functions     Edge Functions finas: autenticam, chamam application/domain, gravam via adapters
supabase/migrations    esquema v3 (baseline única) + migrações a partir dela
```

- Portas (interfaces) no `application`; nenhum `select` fora de `adapters`.
- Um carregador do livro por sessão (dados normalizados) alimenta todas as projeções; nada de recalcular regra na tela.

## 7. Banco de dados v3

Baseline única (`20270101000000_v3_baseline.sql`), escrita do zero, com:

- **Esquemas**: `raw` (bruto do provedor, imutável), `ledger` (lançamentos, decisões, vínculos), `config` (contas,
  cartões, categorias, metas, fixos, caixinhas, regras), `ops` (execuções, webhooks, auditoria). `public` só expõe views e
  RPCs que o app usa.
- **Integridade**: chaves estrangeiras com `on delete` explícito, `check` em naturezas e valores, unicidade por
  `(owner_id, chave natural)`, nenhuma coluna “derivada” que possa divergir.
- **Segurança uniforme**: RLS `owner_id = auth.uid()` em todas as tabelas de usuário; RPCs `security definer` com
  `require_owner()`; grants explícitos (`authenticated`, `service_role`); funções e migrations só em ASCII.
- **Decisões como linhas**: categoria, natureza, vínculo e fixo de um lançamento são registros com autor (`owner` | `auto`),
  confiança e data — o histórico da Revisão sai daí.
- **Sem tabelas de projeção** (sem `card_installments` previstas, sem faturas guardadas além do que o banco informa).

## 8. Migração v2 → v3

Script idempotente (`scripts/migrate-v2-to-v3`) que lê a v2 e escreve na v3:

1. **Configuração**: perfil, contas, cartões, categorias (incluindo personalizadas), metas, caixinhas e movimentos, fixos
   (com valor previsto), período da Revisão.
2. **Aprendizado**: `classification_rules`, `classification_feedback`, overrides semânticos → regras/aliases v3.
3. **Bruto**: itens do Pluggy da v2 copiados para `raw`; depois **sincronização completa** pela v3 para trazer o máximo
   de histórico e reconciliar.
4. **Decisões**: categorias confirmadas, naturezas, vínculos (transferência, fatura, caixinha, fixo) reaplicados por id
   externo do Pluggy; o que não casar vai para um relatório de pendências.
5. **Conferência**: totais por mês e por categoria da v2 x v3 num relatório gerado pelo script (diferenças esperadas
   explicadas pela regra nova).

Durante a construção, o script roda contra uma **cópia** dos seus dados no projeto Supabase da v3, quantas vezes for
preciso. Dados reais nunca entram no repositório.

## 9. Isolamento e entrega

| Peça | v2 (hoje) | v3 (construção) |
| --- | --- | --- |
| Código | `main` | branch `v3` (não fundir antes da virada) |
| Banco | projeto Supabase atual | projeto Supabase novo (`balanco-v3`) |
| Site | produção Vercel | prévia Vercel da branch `v3`, com variáveis próprias |
| Workflows | publicam `main` | workflows da v3 só disparam na branch `v3` e apontam para o projeto v3 |
| Forks | sincronizam `main` | antes da virada, `main` passa a publicar **versões marcadas** (`v2.x`); forks seguem a última marcada |

Virada: marcar `v3.0.0` → forks atualizam pelo canal estável → workflow da v3 aplica a baseline e roda a migração de
dados de cada instância → guia de virada no `COMECE_AQUI.md`.

## 10. Fases

| Fase | Entrega | Pronto quando |
| --- | --- | --- |
| **0. Preparação** | Branch `v3`, projeto Supabase e prévia Vercel; workflows isolados; canal estável dos forks na v2 | Prévia abre vazia; push na `v3` não toca a v2 |
| **1. Regras** | `REGRAS.md` com o catálogo Dado/Quando/Então (extraído da v2 + decisões acima); inventário de telas | Você revisa e aprova as regras |
| **2. Domínio** | `packages/domain` v3 com R1–R10 e testes unitários | Todas as regras com teste passando |
| **3. Banco e importação** | Baseline v3, adapters, Edge Functions, normalizador por banco | Sincronização completa da sua cópia sem erro |
| **4. Migração** | Script v2 → v3 com relatório de conferência | Relatório sem diferença inexplicada |
| **5. Telas** | Revisão tela a tela: protótipo do que mudar → aprovação → implementação | Paridade total + manual + reembolso |
| **6. Virada** | `v3.0.0`, guia, migração dos forks | Sua instância e a da sua namorada na v3 |

## 11. Como trabalhar

- Fases 2 a 6 no **Claude Code**, na branch `v3`, com Node 22 e `pnpm check` local. Cada sessão começa por este arquivo e
  por `docs/v3/STATUS.md` (criado na fase 0).
- A v2 só recebe correção de erro durante a construção; funcionalidade nova vai direto para a v3.
- Toda mudança de tela segue o Design System “Personal Finance” e passa por protótipo.
- Decisões novas da v3 numeradas `V3-001…` em `docs/v3/DECISOES.md`.
