# Balanço v3 — inventário de telas

Status: **aprovado em 03/12/2026**. Lista o que a v2 tem hoje, as regras ([`REGRAS.md`](REGRAS.md)) que cada tela usa e o
que a v3 muda nela. Serve de roteiro para a fase 5: cada tela marcada para redesenho passa por protótipo no Design
System “Personal Finance” antes de ser implementada (paridade total + lançamento manual + reembolso/rateio).

Legenda de redesenho: **Manter** (paridade, só troca a fonte dos números), **Ajustar** (blocos novos ou alterados,
protótipo pequeno), **Redesenhar** (fluxo novo ou muito mudado, protótipo completo).

## Estrutura geral (shell)

| Peça | Hoje (v2) | v3 | Redesenho |
| --- | --- | --- | --- |
| Login | E-mail e senha, recuperação por e-mail, sem cadastro público | Igual | Manter |
| Carregamento | Splash da marca enquanto o livro carrega | Um carregador do livro por sessão alimenta todas as telas (PLANO §6) | Manter |
| Navegação | Sidebar recolhível; no celular, barra inferior + “Mais” | Igual; contador da Revisão passa a separar pendências e sugestões (REV-03) | Manter |
| Menu da conta | Nome do titular, tema, ocultar valores, sair | + escolha de paleta salva no aparelho ([V3-005](DECISOES.md#v3-005--seletor-de-paleta-por-aparelho-03122026)) | Ajustar |
| Ajuda | “Ajuda desta tela” (?) em todas as telas, glossário, InfoTips | Textos reescritos pelas regras novas; cada número com “o que compõe” (GER-07) | Ajustar |
| Primeiros passos | 7 passos na Visão geral, marcados pelos dados | Incluir “defina o aporte das caixinhas” e “marque seus fixos” | Ajustar |
| Sincronizar ao abrir | Aviso “Atualizando contas…” se passou de 6 h | Igual | Manter |
| Nova movimentação (+) | Diálogo de lançamento manual | Vira o lançamento manual completo: parcelado no cartão, rateio, transferência com outro lado (LIV-08, REE-03) | Redesenhar |
| PWA | Instalável, offline sem dados financeiros | Igual | Manter |

## Telas

### 1. Visão geral

- **Mostra:** seletor de mês; KPIs (receitas, despesas, resultado, patrimônio em contas, faturas em aberto) com
  “vs. anterior”; Disponível no mês (sobra do plano, cabe nas metas, fixos a pagar/receber); metas em alerta; gráficos
  receitas x despesas por mês, resultado acumulado, compromissos de cartão por mês; Primeiros passos.
- **Regras:** COMP-*, GER-05, FAT-04, VIS-01, VIS-02, PLA-*, MET-03, SUG-01.
- **v3 muda:** totais com parte sugerida marcada (SUG-01); “a receber” de reembolsos (REE-03); cada KPI abre a
  composição (GER-07).
- **Redesenho:** Ajustar. **Feito em 04/12/2026 (V3-016).**

### 2. Transações

- **Mostra:** lista de todos os lançamentos com busca, filtros (período, conta, categoria, natureza), totais do filtro,
  paginação, selo “Fixo”, data e hora; detalhe do lançamento; “Marcar como fixo” (pelo Revisar, V3-029); nova movimentação.
- **Regras:** IMP-02, IMP-07, LIV-01, COMP-*, FIX-01.
- **v3 muda:** filtros por “sugerido”, “a receber” e “estimado” (COMP-05); detalhe mostra o histórico de decisões
  (fato x decisões, autor e data); ações de reembolso/rateio e de juntar manual com importado (LIV-08).
- **Redesenho:** Redesenhar (detalhe do lançamento). **Feito em 04/12/2026 (V3-014).**

### 3. Revisão

- **Mostra:** “Revisar a partir de” (linha + diálogo); fila com motivo (vínculo antes de categoria); confirmar
  sugestão com um toque; ordenar; filtro de fixos; histórico de decisões; formulário de revisão (categoria, natureza,
  vínculo de transferência/fatura/caixinha, lançamento fixo, aplicar aos iguais, vincular anteriores).
- **Regras:** REV-*, CLA-03, CLA-04, LIV-02…06, FAT-05, CAI-02, FIX-02, FIX-03.
- **v3 muda:** sugestões como itens próprios (provável fixo com valor fora da faixa destacado, provável duplicado
  manual, reembolso sugerido), sem bloquear o pendente (REV-03); divisão de Pix no crédito como decisão visível
  (LIV-05); vínculo opcional de estorno (LIV-06).
- **Redesenho:** Redesenhar (é onde entram quase todas as decisões novas). **Feito em 04/12/2026 (V3-013).**

### 4. Contas

- **Mostra:** resumo; uma linha/card por conta e cartão com logo do banco, saldo, movimento do mês, limite comprometido;
  nova conta manual, editar, arquivar.
- **Regras:** CON-01, CON-02, CON-04, CON-05.
- **v3 muda:** nada de regra visível.
- **Redesenho:** Manter.

### 5. Cartões

- **Mostra:** resumo (faturas em aberto, próximo vencimento, limite livre); bloco por cartão com fatura atual e
  situação, limite usado/livre (banco ou estimativa), próxima fatura; detalhe com abas de fatura, lançamentos
  recolhidos, parcelas previstas, vincular pagamento, marcar como paga, configurar ciclo.
- **Regras:** CON-03, CON-04, COMP-02…05, PAR-*, FAT-*.
- **v3 muda:** “parcela não recebida” na fatura (PAR-04); compras com competência estimada quando falta ciclo, em vez de
  ficarem de fora (COMP-05); vencimento oficial da integração (COMP-03); estorno de parcelada cancelando previstas
  (PAR-06).
- **Redesenho:** Ajustar. **Feito em 04/12/2026 (V3-017).**

### 6. Orçamentos

- **Mostra:** abas **Plano e metas** (cards do plano: receita prevista, − aportes, = pode distribuir, − metas, = sobra;
  gráfico “Despesas por categoria x receita” mês e 12 meses com composição; metas agrupadas por situação com
  comprometido e ritmo; gastos sem meta) e **Fixos** (totais, tabela com último valor, previsto, situação; editar,
  valor previsto, encerrar); diálogo de meta (média de 3 meses, comprometido, sobra com a meta).
- **Regras:** MET-*, PLA-*, FIX-04…09, PRE-04, SUG-01, REE-*, CAI-04.
- **v3 muda:** previsto do fixo pela mediana com a origem explicada (FIX-04); uso das metas com sugestões marcadas e
  reembolsos abatidos (MET-02); estimativa de receita pela mediana (PLA-01); aportes definidos nas caixinhas (CAI-04).
- **Redesenho:** Ajustar. **Feito em 04/12/2026 (V3-015).**

### 7. Caixinhas

- **Mostra:** resumo (saldo, metas, movimentos); caixinhas agrupadas por situação (atrasada, no ritmo, sem data,
  concluída) com progresso e quanto guardar por mês; criar/editar/arquivar; aporte e resgate; gaveta de movimentos.
- **Regras:** CAI-01…04.
- **v3 muda:** campo “aporte mensal” definido por você; situação passa a ser “chega na data” ou “faltariam R$ X”
  (CAI-03), não mais a média de 3 meses.
- **Redesenho:** Ajustar. **Feito em 04/12/2026 (V3-015).**

### 8. Categorias

- **Mostra:** busca; categorias do sistema (protegidas) e personalizadas com ícone, cor, aplicação e uso; criar,
  editar, reordenar, arquivar com reatribuição, excluir sem dependências.
- **Regras:** LIV-01 (aplicação x efeito), CLA-05.
- **v3 muda:** exportar regras e correções aprendidas (CLA-06); ver os aliases da categoria.
- **Redesenho:** Ajustar (pequeno). **Feito em 04/12/2026 (V3-018).**

### 9. Relatórios

- **Mostra:** previsão de 6 meses pelo plano (receita, metas e compromissos, aportes, resultado) com gráfico e
  composição mês a mês.
- **Regras:** PRE-*, PLA-*.
- **v3 muda:** 12 meses à frente (PRE-01); mês atual com realizado + restante previsto (PRE-03); receita marcada como
  estimativa quando for o caso.
- **Redesenho:** Ajustar. **Feito em 04/12/2026 (V3-016).**

### 10. Conexões

- **Mostra:** chaves do Pluggy (card “Conectar ao Pluggy”); conectar instituição; por banco: atualização da fonte,
  última importação, erro; sincronizar agora.
- **Regras:** GER-04, IMP-01.
- **v3 muda:** execução mostra quantos itens brutos chegaram e quantos viraram lançamentos; relatório de pendências da
  migração (MIG-01) aparece aqui na virada.
- **Redesenho:** Manter (com um bloco de migração na fase 6).

### 11. Como funciona (glossário)

- **Mostra:** glossário pesquisável com âncora por termo.
- **v3 muda:** termos novos (Reembolso, Rateio, A receber, Sugestão, Provável fixo, Competência estimada, Valor
  previsto pela mediana) e revisão dos existentes (Fixo, Receita recorrente, Caixinha).
- **Redesenho:** Manter (conteúdo). **Feito em 04/12/2026 (V3-018).**

## Diálogos e formulários

| Diálogo | Tela | v3 |
| --- | --- | --- |
| Nova movimentação | Global | Redesenhar (manual completo, LIV-08, REE-03) |
| Revisão do lançamento | Revisão | Redesenhar |
| Revisar a partir de | Revisão | Manter |
| Fixo (editar, valor previsto, encerrar) | Orçamentos | Ajustar (mostrar base da mediana) |
| Meta | Orçamentos | Ajustar (sugerido x confirmado) |
| Composição da categoria | Orçamentos | Generalizar para qualquer número (GER-07) |
| Configurar cartão | Cartões | Manter |
| Vincular pagamento | Cartões | Manter |
| Caixinha | Caixinhas | Ajustar (aporte mensal) |
| Aporte/resgate e movimentos | Caixinhas | Manter |
| Conta | Contas | Manter |
| Categoria, arquivar/excluir | Categorias | Manter |
| Nome do titular | Menu da conta | Manter |
| Chaves do Pluggy | Conexões | Manter |
| Reembolso/rateio | Transações, Revisão | Novo |
| Histórico de decisões do lançamento | Transações | Novo |

## Ordem proposta para a fase 5

1. Revisão (concentra as decisões novas e alimenta todas as outras).
2. Nova movimentação + detalhe do lançamento em Transações (manual, reembolso/rateio, histórico).
3. Orçamentos e Caixinhas (plano, fixos pela mediana, aporte definido).
4. Visão geral e Relatórios (sugeridos marcados, 12 meses, composição em todo número).
5. Cartões (parcela não recebida, competência estimada).
6. Ajustes pequenos: Categorias, Primeiros passos, ajuda e glossário.
