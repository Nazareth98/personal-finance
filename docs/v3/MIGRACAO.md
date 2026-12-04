# Balanço v3 — migração v2 → v3

Implementa a seção 8 do [plano](PLANO.md#8-migração-v2--v3) e as regras MIG-01…03 de [`REGRAS.md`](REGRAS.md).

## Como funciona

1. **Exportar da v2 (só leitura):** `scripts/migrate-v2-to-v3/export-v2.sql` roda no banco da v2 e devolve um JSON com
   o que você configurou e decidiu: perfil, contas (nome e saldo inicial), ciclo dos cartões, categorias
   personalizadas, metas, fixos, caixinhas, regras aprendidas, lançamentos manuais, categorias confirmadas, naturezas e
   vínculos do dono, fixos, faturas marcadas como pagas e os totais por mês e categoria. Decisões automáticas da v2 não
   saem (MIG-02): a v3 recalcula; vínculo automático de fixo vira “provável fixo”.
2. **Guardar na v3:** `internal_stage_v2_import(payload)` guarda o JSON em `ops.v2_imports` (só `service_role`).
3. **Sincronizar a v3** com o MeuPluggy, para os lançamentos existirem com o id externo do Pluggy.
4. **Aplicar:** `internal_apply_v2_import(dono, importação)` cria a configuração e reaplica as decisões como suas,
   casando cada lançamento pelo id externo (MIG-01). O que não casar vai para o relatório (`report`). Pode rodar de novo:
   só acrescenta o que falta e nunca passa por cima de decisão sua.
5. **Conferir:** `compareTotals` (`packages/application`) compara os totais da v2 guardados no passo 2 com os da v3 e
   lista as diferenças por mês, efeito e categoria (MIG-03), para explicar cada uma pela regra nova.

Dados reais nunca entram no repositório: o JSON vai direto de um banco para o outro.

## Sua instância

- 03/12/2026: exportação feita e guardada no `balanco-v3` (passos 1 e 2), conferida seção a seção
  com a v2 por hash. Lançamentos manuais da v2 ficaram de fora porque eram só os pares de juros do Pix (MIG-02).
  Aplicada em 03/12/2026 depois da primeira sincronização: 1 categoria sem par. Conferência dos totais pelo card
  “Dados trazidos da versão anterior” em Conexões (V3-011). Conferida em 04/12/2026: todas as diferenças explicadas
  (ver STATUS); a conferência levou à correção V3-012.

## Forks (virada, fase 6)

O mesmo par export/aplicação roda em cada instância pelo workflow da virada, com o guia no `COMECE_AQUI.md`.
