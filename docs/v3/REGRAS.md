# Balanço v3 — catálogo de regras

Status: **aprovado em 03/12/2026 (fase 1)**, com as 12 perguntas respondidas (tabela no fim). Agora, cada regra vira pelo menos um teste unitário em `packages/domain` (fase 2), com o mesmo ID no nome
do teste.

## Como ler

- Cada regra tem um ID (`COMP-03`), a origem e o formato **Dado / Quando / Então**.
- Origem: **[v2]** mantida como está hoje; **[muda]** a v2 faz diferente e a v3 aplica uma decisão do
  [plano](PLANO.md#2-decisões-da-entrevista); **[nova]** não existe na v2.
- Onde a v2 decide hoje: `packages/domain` (TS), `apps/web/src/lib` (telas), `supabase/functions/_shared` (sincronização; na `v3`, em `legacy/v2/`)
  e funções SQL (`internal_match_*`, gatilhos). Na v3 tudo isso vira uma só implementação no domínio (princípio 1).
- Itens marcados **✔** eram perguntas, decididas na aprovação de 03/12/2026.

## Convenções

| Termo | Significado |
| --- | --- |
| Valor | `bigint` em centavos. Saída de dinheiro é negativa, entrada é positiva, no sinal do banco. Zero não existe como lançamento |
| Data | Data de calendário `AAAA-MM-DD`, sem fuso. “Hoje” é a data em `America/Sao_Paulo` |
| Competência | Mês `AAAA-MM` em que o dinheiro conta em metas, gráficos e relatórios |
| Mês completo | Competência anterior à competência de hoje |
| Fato | O que o banco mandou (bruto, imutável) ou o que você lançou à mão |
| Decisão | O que você (`owner`) ou o app (`auto`) afirmou sobre um fato: natureza, categoria, vínculo, fixo, reembolso |
| Projeção | Fatura, meta, plano, previsão, relatório: sempre calculada de fatos + decisões; nunca guardada como verdade |
| Sugestão | Decisão `auto` ainda não confirmada por você |

---

## 1. Invariantes gerais

**GER-01 Dinheiro exato** [v2] — Dado qualquer cálculo; quando somar, dividir ou comparar valores; então tudo é
`bigint` em centavos. Divisões arredondam explicitamente (para baixo, salvo quando a regra disser outra coisa).

**GER-02 Fato imutável** [v2] — Dado um lançamento importado; quando você corrige natureza, categoria ou vínculo; então o
fato não muda: a correção é uma decisão separada, com autor e data, e pode ser desfeita.

**GER-03 Decisão do dono vence** [v2] — Dado um fato com decisão `owner`; quando uma regra automática roda de novo
(sincronização, migração, nova regra); então ela não sobrescreve nem apaga a decisão do dono.

**GER-04 Idempotência** [v2] — Dado um item do provedor com id externo; quando chega de novo em qualquer sincronização;
então não gera outro fato (chave única por dono + id externo) e as decisões continuam ligadas a ele.

**GER-05 Neutros não inflam** [v2] — Dado um movimento de transferência própria, pagamento de fatura, aporte, resgate ou
ajuste; quando se calculam receita, despesa, metas ou plano; então ele não soma em nenhum dos lados.

**GER-06 Valor desconhecido não é zero** [v2] — Dado um número que não pode ser calculado (sem histórico, sem limite do
banco); quando exibido ou somado; então aparece como “sem valor” e fica fora das somas, nunca como R$ 0,00.

**GER-07 Todo número é explicável** [nova] — Dado qualquer total de tela (KPI, fatura, meta, plano, previsão); quando
calculado; então a mesma função devolve a composição: as parcelas que o formam, cada uma com origem (lançamento,
fixo, parcela, meta, sugestão) e o motivo da regra aplicada.

**GER-08 Funciona vazio** [v2] — Dado uma instância sem contas, sem cartão, sem fixo ou sem receita; quando qualquer
projeção é calculada; então devolve um resultado vazio válido (sem erro, sem divisão por zero).

---

## 2. Contas e cartões

**CON-01 Tipo da conta** [v2] — Dado uma conta do provedor; quando o tipo/subtipo contém `CREDIT`; então é cartão; com
`SAVING`, poupança; com `INVEST`, investimento; senão, conta corrente.

**CON-02 Banco da conta** [v2] — Dado uma conta vinda de um agregador (MeuPluggy); quando o nome da conta contém a palavra
própria de exatamente um banco conhecido (ou um apelido dele, ex.: “Nu Pagamentos” → Nubank); então a conta é desse
banco. Mais de um banco possível → nenhum (sem chute). Cartão sem banco no nome herda o banco da conta que paga a fatura
dele.

**CON-03 Ciclo do cartão** [v2] — Dado um cartão; quando o provedor informa dia de fechamento e de vencimento; então o
ciclo é esse e pode ser corrigido por você (sua correção vence, GER-03). Dias de 1 a 31; em mês mais curto vale o último
dia.

**CON-04 Limite** [v2] — Dado um cartão; quando o banco informa limite e disponível; então limite usado = limite −
disponível (fonte: banco). Sem isso, usado = pendente das faturas até a atual + parcelas previstas (fonte: estimativa,
marcada na tela).

**CON-05 Saldo da conta** [v2] — Dado uma conta que não é cartão; quando se calcula o saldo; então saldo = saldo inicial +
soma de todos os fatos da conta (inclusive neutros, que mudam o saldo mas não receita/despesa).

---

## 3. Importação e natureza inicial

**IMP-01 Bruto antes de tudo** [muda] — Dado um item do provedor; quando importado; então é guardado inteiro no esquema
bruto (com fatura, parcela, id de parcelamento, compra original, categoria do provedor), mesmo se o cartão ainda não
tiver ciclo. A v2 descartava compras de cartão sem ciclo; na v3 a competência é calculada depois (COMP-05).

**IMP-02 Descrição** [v2] — Dado a descrição do provedor; quando normalizada para exibição; então espaços repetidos
viram um, corta em 120 caracteres; vazia vira “Lançamento importado”.

**IMP-03 Natureza inicial em conta** [v2] — Dado um fato de conta (não cartão); quando chega sem decisão;
então, em ordem:
1. texto (categoria do provedor + tipo de operação + descrição) com “pagamento de fatura/cartão” ou “credit card
   payment” → pagamento de fatura (pendente de vínculo, FAT-05);
2. entrada com “valor recebido de investimento(s)” → resgate;
3. entrada com palavra de caixinha/investimento (cofrinho, caixinha, reserva, RDB, CDB, LCI, LCA, Tesouro,
   investimento) e “resgate” → resgate;
4. saída com palavra de caixinha/investimento e “aporte/aplicação/depósito” → aporte;
5. senão, entrada = receita, saída = despesa.

**IMP-04 “Transferência” do provedor não é transferência própria** [v2] — Dado um Pix/TED que o provedor rotula como
transferência; quando não há evidência de titularidade (LIV-02); então continua receita ou despesa pelo sinal.

**IMP-05 Natureza inicial no cartão** [v2] — Dado um fato de cartão; quando chega; então, em ordem:
1. “total da fatura anterior”, “saldo (da) fatura anterior”, “saldo anterior da fatura” → ajuste neutro fora da fatura;
2. crédito que começa com “pagamento/pagto/pgto”, ou reconhecido como pagamento de fatura → ajuste neutro (espelho do
   pagamento; quem quita é o débito na conta). “PAG*LOJA” não é espelho;
3. outro crédito → estorno;
4. débito → despesa.
✔ O espelho do pagamento também vem com prefixo de autorização: “AUT. PGTO. BOLETO REGISTRADO” (Caixa) é neutro,
não estorno (V3-027).

**IMP-06 Reconhecedores por banco** [v2] — Dado um formato próprio de um banco (salário do Itaú, Pix no crédito do
Itaú/Nubank, “Transferência recebida/enviada | NOME” do Nubank); quando reconhecido; então vira uma decisão `auto`
com o motivo. Reconhecedores ficam numa lista por banco no domínio; nada de nome de pessoa no código.

**IMP-07 Hora** [v2] — Dado um item com hora válida; quando importado; então guarda o instante (UTC) para ordenar e
exibir em horário de Brasília; sem hora, só a data.

**IMP-08 Aviso do provedor (webhook)** [nova] — Dado um aviso do Pluggy com o segredo certo no cabeçalho e o `clientId`
da instância; quando chega; então é registrado uma vez por `eventId` e respondido na hora. `item/updated`,
`transactions/created` e `transactions/updated` sincronizam a conexão do `itemId` pela API (o aviso é só um sinal),
salvo se ela acabou de sincronizar (2 min); `transactions/deleted` tira os lançamentos pelos ids; os demais só ficam
registrados. Segredo errado ou ausente: recusa (401), sem nova tentativa do Pluggy.

**IMP-09 Pendente cancelado sai** [nova] — Dado um lançamento pendente guardado (débito agendado, compra em aberto) que
a busca da sincronização não trouxe; quando a sincronização termina a conta; então ele é pedido ao provedor pelo id: se
voltar, é atualizado (por exemplo, pendente que virou lançado); se o provedor não o tem mais, sai como no IMP-08 e volta
sozinho se reaparecer. Falha nessa conferência não apaga nada.

**IMP-10 Aviso com o item do banco no MeuPluggy** [nova] — Dado um aviso válido do IMP-08 cujo `itemId` nenhuma conexão
guarda (pelo MeuPluggy, o Pluggy pode avisar com o item do banco dentro do MeuPluggy, não com o item “MeuPluggy” da
conexão); quando chega; então sincroniza todas as conexões do dono, cada uma respeitando os 2 min do IMP-08, e
`transactions/deleted` tira os lançamentos pelos ids do mesmo jeito. Sem nenhuma conexão, fica só registrado.

---

## 4. Competência (R1)

**COMP-01 Conta corrente** [v2] — Dado um fato de conta (não cartão); então a competência é o mês da data do fato.

**COMP-02 Cartão pelo ciclo** [v2] — Dado uma compra no cartão sem fatura informada; quando a data é até o dia de
fechamento; então fecha naquele mês, senão no seguinte; a competência é o mês do vencimento dessa fatura (mês seguinte
ao fechamento quando o vencimento é no mesmo dia ou antes do fechamento).
Exemplo: fechamento 8, vencimento 15; compra em 09/09 → fecha em 08/10 → competência 2026-10.

**COMP-03 Cartão pela fatura do banco** [v2] — Dado uma compra com fatura informada pelo banco; então a competência é a
dessa fatura (o vencimento informado; sem vencimento, a maior competência pelo ciclo entre as compras da mesma fatura).
✔ Quando a integração informar o vencimento da fatura, ele é o oficial; a “maior competência do lote” só vale sem ele.

**COMP-04 Parcela sem fatura** [v2] — Dado a parcela N de uma compra parcelada sem fatura informada; quando o banco
manda várias parcelas da mesma compra juntas com a data da compra; então a competência é a do ciclo da data da compra
+ (N − 1) meses. Parcelas que chegam com datas já espaçadas mês a mês ficam pela própria data.

**COMP-05 Cartão sem ciclo** [muda] — Dado uma compra num cartão sem ciclo e sem fatura do banco; então a competência é o
mês da compra + 1, marcada como **estimada**; quando o ciclo for configurado, tudo é recalculado sem nova sincronização.

**COMP-06 Estorno** [muda] — Dado um estorno ligado à compra estornada; então a competência é a da compra. Sem compra
identificada, a competência pelo ciclo da própria data. (A v2 usava sempre a data do estorno.)

**COMP-07 Lançamento manual** [nova] — Dado um lançamento manual; então segue COMP-01/02 pela conta escolhida.

**COMP-08 Uma só função** [muda] — Dado qualquer tela, sincronização ou script que precise da competência; então chama a
mesma função do domínio; nenhuma outra camada recalcula ou guarda competência como verdade.

---

## 5. Compra parcelada (R2)

**PAR-01 Identidade da compra** [muda] — Dado parcelas de cartão; então pertencem à mesma compra quando têm mesmo cartão +
mesma descrição sem “NN/MM” final (colado ou com espaço, sem diferenciar maiúsculas) + mesmo total de parcelas + mesma
data da compra, e valores a até R$ 1,00 de diferença (a 1ª parcela costuma ter centavos de arredondamento).
O id de parcelamento do provedor não é usado (o Itaú muda a cada parcela).
✔ Data da compra: quando as parcelas chegam com datas espaçadas mês a mês, data da compra = data da parcela −
(N − 1) meses, com tolerância de ±3 dias.
✔ Sequência de faturas (V3-020): também é a mesma compra quando a parcela N cai exatamente (N − K) faturas depois da
parcela K já agrupada. Cobre bancos que mudam a data no meio da compra (1ª com a data da compra, seguintes com a data
do fechamento). Com a 1ª parcela presente, a data dela é a data da compra.

**PAR-02 Parcelas lançadas e previstas** [muda] — Dado uma compra de N parcelas com a parcela K lançada; então as parcelas
K+1…N que o banco ainda não mandou são **previstas**, cada uma na competência da anterior + 1 mês, com o valor da
última parcela lançada. Previstas são calculadas a cada leitura; nunca guardadas (some o `card_installments`).

**PAR-03 Prevista vira lançada** [muda] — Dado uma parcela prevista; quando chega a parcela real da mesma compra e número
(PAR-01); então a prevista deixa de existir, sem limpeza: ela simplesmente não é mais calculada.
✔ Trava (V3-021): uma parcela (mesmo cartão, descrição sem “NN/MM”, total e número) aparece uma vez só, a até uma fatura
de distância. A lançada vence a prevista; entre previstas de uma compra partida, fica a da parte mais adiantada.

**PAR-04 Prevista vencida** [v2] — Dado uma parcela prevista cuja fatura já passou e o banco não mandou; então ela não
conta em nada (nem limite, nem plano) e aparece como “parcela não recebida” na fatura, para conferência.

**PAR-05 Categoria da compra** [v2] — Dado uma compra parcelada; quando qualquer parcela lançada tem categoria; então as
parcelas previstas herdam essa categoria (a mais recente decidida).

**PAR-06 Estorno de parcelada** ✔ [nova] — Dado um estorno ligado a uma compra parcelada; quando o valor do
estorno cobre as parcelas restantes, elas deixam de ser previstas (compra cancelada); estorno menor abate só a parcela
da competência dele.

---

## 6. Fatura (R3)

**FAT-01 Composição** [muda] — Dado um cartão e uma competência; então a fatura = compras − estornos − pagamentos
vinculados daquela competência, calculada. Só se guarda o que o banco informa (id e vencimento da fatura) e a decisão
“marcada como paga”.

**FAT-02 Datas** [v2] — Dado um ciclo e uma competência; então fechamento e vencimento saem do ciclo (CON-03), salvo
vencimento informado pelo banco.

**FAT-03 Situação** [v2] — Dado uma fatura; então: **paga** quando o pendente é zero e houve compras, ou quando foi marcada
como paga; **parcial** quando há pagamento e ainda pendente; **aberta** nos outros casos. Em relação a hoje: aberta
(antes do fechamento, “fecha em N dias”), fechada (até o vencimento), vencida (depois), paga.

**FAT-04 Faturas em aberto** [v2] — Dado os cartões; então “Faturas em aberto” = soma do pendente das faturas com
competência até a atual (a competência de uma compra feita hoje). Faturas futuras, só com parcelas, contam no limite
usado (CON-04), nunca como fatura a pagar.

**FAT-05 Pagamento automático** [v2] — Dado um débito de conta (não cartão) sem decisão do dono, cuja descrição tem
“boleto”, “fatura” ou “cartão”; quando existe fatura de cartão do **mesmo banco** (mesma conexão) com vencimento entre
3 dias antes e 40 dias depois do pagamento e com evidência — pendente igual ao valor pago, ou linha neutra do cartão
(IMP-05) de mesmo valor entre 20 dias antes e 5 dias depois —; então vira pagamento dessa fatura, escolhendo a de
vencimento mais próximo. Empate ou nenhuma evidência → fica na Revisão para você escolher.
✔ Um pagamento por fatura (V3-026): em ordem de data, cada pagamento ligado consome o pendente da fatura e a linha
neutra do cartão que serviu de evidência. Débito de fatura igual a outro pagamento já ligado, até 10 dias depois (o
débito automático agendado depois de você pagar), fica como pagamento de fatura **sem fatura**: não conta como gasto,
vai para a Revisão e some quando o banco cancelar. Vínculo automático que repete assim um pagamento de mesmo valor da
mesma fatura sai (fica o mais antigo); fatura paga a mais sem esse gêmeo não muda.

**FAT-06 Pagamento não é despesa** [v2] — Dado um pagamento de fatura; então é neutro (GER-05); a despesa são as compras.

**FAT-07 Marcar como paga** [v2] — Dado uma fatura vencida cujo pagamento não chegou (conta fora do app, lacuna do
provedor); quando você marca como paga; então sai das pendências sem criar lançamento; dá para desfazer.

**FAT-08 Fatura inicial do detalhe** [v2] — Dado o detalhe de um cartão; então abre na fatura pendente mais antiga até a
atual; sem pendência, na atual; senão, na última até a atual.

---

## 7. Livro: naturezas e vínculos

**LIV-01 Naturezas** [v2] — receita, despesa, estorno, transferência própria, pagamento de fatura, aporte, resgate,
ajuste — e na v3 **reembolso** (REE-01). Efeito: receita → receita; despesa, estorno e reembolso → despesa (estorno e
reembolso abatem); as demais → neutro. Categoria só é aceita se combinar com o efeito.

**LIV-02 Transferência própria** [muda, V3-012] — Dado um Pix/transferência; quando há evidência positiva de
titularidade — nome e um sobrenome do titular (configurado no app; partículas como “da” não contam) na descrição de
pelo menos um dos lados —; então: com o
outro lado numa conta própria conectada (mesmo valor com sinal oposto, outra conta não cartão, até 3 dias), os dois
viram transferência própria vinculada; sem o par, o lado com o nome vira neutro “aguardando o outro lado” e é pareado
quando ele chegar. Mesmo valor em datas próximas sem o nome **não** é evidência: Pix com outras pessoas continua receita
ou despesa. Só o sobrenome não basta. Nunca sobre decisão de natureza do dono, caixinha ou fatura. Vínculo
automático que a regra atual não sustenta mais volta à natureza inicial na próxima sincronização.

**LIV-03 Transferência manual** [v2] — Dado um lançamento que você marca como transferência própria; então exige escolher
o outro lado, ou declarar “conta fora do app” (neutro sem par).

**LIV-04 Pix pago com cartão** [v2] — Dado, na mesma conta, a saída “Pix enviado com cartão” e a entrada “crédito
liberado para Pix” (ou “valor adicionado na conta por cartão de crédito”) de mesmo valor em até 1 dia; então as duas
são neutras; o gasto é a cobrança no cartão.

**LIV-05 Pix no crédito para si mesmo** [muda] — Dado LIV-04 com o destino sendo conta do titular (LIV-02: nome do
titular na saída, na cobrança do cartão ou na chegada em outra conta própria) e a cobrança
do cartão no mesmo dia (até 1 dia) entre 100% e 150% do valor recebido; então a cobrança vira transferência própria
pelo valor recebido e a diferença é despesa “Juros do Pix no crédito” (Tarifas e juros). Na v3 isso é **uma decisão de
divisão** sobre a cobrança, não dois lançamentos sintéticos como na v2.

**LIV-06 Estorno** [v2] — Dado um estorno de cartão com compra original informada pelo banco; então fica ligado a ela
automaticamente; sem ela, pode ser ligado na Revisão (opcional).

**LIV-07 Ajuste** [muda, V3-014] — Dado uma correção de valor (juros, diferença, erro) feita no detalhe do lançamento;
então é um lançamento manual separado, ligado ao original, com a natureza e a categoria dele, na mesma data e conta:
soma (ou abate) na mesma categoria e competência. O importado não muda.

**LIV-08 Lançamento manual** [nova] — Dado um lançamento que você cria (conta, data, valor, natureza, categoria);
então é fato `manual` com as mesmas regras do importado. ✔ Anti-duplicidade: quando chega do banco um fato na
mesma conta, valor a até R$ 1,00 e data a até 3 dias de um manual ainda não reconciliado, a Revisão pergunta “é o
mesmo?”; confirmado, o manual fica substituído pelo importado (decisões passam para o importado).

---

## 8. Caixinhas

**CAI-01 Saldo** [v2] — Dado uma caixinha; então saldo = saldo inicial + aportes − resgates vinculados; nunca negativo
(se ficaria, o vínculo é recusado).

**CAI-02 Vínculo** [v2] — Dado um aporte/resgate; quando o extrato não identifica a caixinha; então você escolhe na
Revisão; o app não inventa vínculo. Investimentos (RDB, CDB etc.) são caixinhas.

**CAI-03 Aporte definido** [muda] — Dado uma caixinha com meta e data-alvo; quando você define o aporte mensal; então:
projeção na data-alvo = saldo + aporte × meses até o alvo (incluindo o atual); “chega” se a projeção ≥ meta; senão
“faltariam R$ X” (meta − projeção) e o aporte necessário = falta ÷ meses, arredondado para cima. Sem aporte definido,
mostra só o necessário. (A v2 derivava o aporte do necessário e julgava pela média de 3 meses.)

**CAI-04 Aporte no plano** [muda] — Dado o plano de um mês até a data-alvo; então entra o aporte **definido** de cada
caixinha (CAI-03), não o necessário.

---

## 9. Classificação (R10)

**CLA-01 Normalização** [v2] — Dado uma descrição; então: sem acentos, minúsculas, números de 3+ dígitos removidos,
pontuação vira espaço, espaços únicos. Tokens: palavras de 2+ letras fora da lista de palavras vazias.

**CLA-02 Evidências e pontuação** [v2] — Dado as regras do dono (estabelecimento, alias = descrição normalizada inteira,
token, conta, natureza), cada uma com peso; então a pontuação de uma categoria = soma dos pesos que casam (máx. 100%).
≥ 90% → automática; 70–89% → sugerida; < 70% → sem categoria. Empate no topo → sem categoria.

**CLA-03 Aprendizado** [v2] — Dado que você confirma a categoria de um lançamento; então nasce (ou é reforçado) um alias
com peso 90% para aquela descrição; os iguais ainda não confirmados recebem a categoria como automática.

**CLA-04 Aplicar aos iguais** [v2] — Dado a confirmação com “Este e os iguais (N)”; então todos os iguais (mesma descrição
normalizada) ficam confirmados; os já confirmados em outra categoria só mudam se você marcar.

**CLA-05 Compatibilidade** [v2] — Dado uma sugestão cuja categoria não combina com o efeito do lançamento (LIV-01); então é
descartada, sem derrubar a sincronização.

**CLA-06 Explicação** [v2] — Dado uma classificação; então guarda descrição normalizada, evidências e versão do
classificador, para reproduzir o resultado. Regras e correções são exportáveis [nova].

---

## 10. Sugestões não confirmadas (R6)

**SUG-01 Entram, marcadas** [muda] — Dado uma decisão `auto` não confirmada (categoria sugerida 70–89%, provável fixo,
vínculo automático); quando um total é calculado; então ela **entra** no total e o agregado expõe `confirmado` e
`sugerido` separados. (A v2 deixava fora das metas tudo que não fosse automático ou confirmado.)

**SUG-02 Sem categoria** [v2] — Dado uma despesa sem categoria; então entra na faixa “Sem categoria” (nunca some dos
totais) e aponta para a Revisão.

**SUG-03 Automática ≥ 90%** ✔ — categoria automática (≥ 90%) conta como confirmada nos totais (não é marcada
como sugestão), como na v2; ela continua corrigível.

---

## 11. Revisão

**REV-01 O que entra** [v2] — Dado os fatos importados; então entram na Revisão todos, exceto estornos e ajustes
automáticos; lançamentos manuais não entram.

**REV-02 Pendente** [v2] — Dado um lançamento; então está pendente quando falta categoria (receita/despesa sem categoria
automática ou confirmada) ou falta vínculo (transferência sem par, pagamento sem fatura, aporte/resgate sem caixinha).
Vínculo aparece antes de categoria (sem ele o valor conta duas vezes).

**REV-03 Sugestões na fila** [nova] — Dado um provável fixo (FIX-03), um provável manual duplicado (LIV-08), um
reembolso sugerido (REE-05), a divisão automática do Pix no crédito (LIV-05) ou um estorno sem compra ligada (LIV-06);
então aparece na aba **Sugestões**, separada das pendências, para confirmar ou recusar (REV-05). ✔ não bloqueia o “pendente” (o
lançamento pode estar resolvido com uma sugestão aberta).

**REV-05 Recusar sugestão** [nova, V3-013] — Dado uma sugestão da fila (REV-03, LIV-05, LIV-06); quando você recusa
(“Não é”, “São diferentes”, “Deixar assim”); então vira decisão sua sobre aquele lançamento e o app não sugere de novo o
mesmo par: o reembolso para aquela despesa, o “é o mesmo?” para aquele manual, a divisão do Pix no crédito, o vínculo do
estorno. Provável fixo é exceção: a recusa vale só para aquele lançamento; o próximo igual volta a ser sugerido (o 13º
recusado não impede o salário do mês seguinte).

**REV-04 Período** [v2] — Dado “Revisar a partir de” salvo; então conta: data do lançamento ≥ início; cartão: competência ≥
mês do início (compras anteriores que compõem a fatura entram). Data futura é recusada. Nada fora do período é
apagado ou deixa de ser importado.

---

## 12. Fixos (R4, R5)

**FIX-01 O que é** [v2] — Fixo é o lançamento que se repete (aluguel, luz, salário), receita ou despesa, com nome,
categoria, chave (descrição normalizada) e valor previsto manual opcional. Nasce na Revisão (“Criar fixo”).

**FIX-02 Vincular anteriores** [v2] — Dado a criação de um fixo; então o app oferece os iguais anteriores (mesma chave e
mesmo sinal), desmarcados, mostrando valores e datas.

**FIX-03 Provável fixo** [muda] — Dado um fixo ativo e um lançamento novo com a mesma chave e efeito; então o vínculo
chega como **sugestão** (“provável fixo”) na Revisão, não vinculado direto como na v2. Se o valor sai da faixa
habitual (mediana dos últimos 3 meses completos ± 30%), a sugestão vem destacada. Pela SUG-01, já entra marcada nos
totais.

**FIX-04 Valor previsto** [muda] — Dado um fixo e uma competência atual ou futura; então: valor manual, se houver;
senão a **mediana** dos 3 últimos meses completos com valor (cada mês = soma dos lançamentos vinculados nele); com
menos de 3 meses, a mediana dos que houver (com 2, a média, arredondada para baixo); sem mês completo, o último mês com
valor (inclusive o atual). Mês passado: o que de fato caiu. (A v2 usava o último mês completo.)

**FIX-05 Mês em curso** [v2] — Dado o mês atual; então ele só vira base de valor quando estiver completo (já é passado).
Durante o mês, o realizado aparece ao lado do previsto.

**FIX-06 Situação no mês** [v2] — Dado um fixo e uma competência; então: **feito** (há vínculo), **parcial** (caiu menos
vezes do que no último mês completo, ex.: salário em duas partes), **atrasado** (hoje passou do dia habitual + 3; dia
habitual = menor dia com vínculo no último mês), **pendente** (os demais). Já lançado para mês seguinte (cartão) →
feito.

**FIX-07 Fixo no cartão** [v2] — Dado um fixo pago no cartão; então conta na competência da fatura (COMP-02).

**FIX-08 Parcela que é fixo** [v2] — Dado uma compra parcelada vinculada a um fixo; então conta uma vez só (como fixo),
nunca também como parcela.

**FIX-09 Encerrar** [v2] — Dado um fixo encerrado; então sai das previsões; histórico e vínculos ficam.

---

## 13. Reembolso e rateio (R7)

**REE-01 Reembolso** [nova] — Dado um recebimento que você liga a uma despesa (ou o app sugere); então ele vira
**reembolso**: abate a despesa original (e o uso da meta da categoria dela) pelo valor recebido, não é receita.

**REE-02 Competência do abatimento** ✔ [nova] — O abatimento conta na competência da despesa (como estorno,
COMP-06), mesmo se o dinheiro chegar meses depois. 

**REE-03 Rateio previsto** [nova] — Dado uma despesa marcada como rateada (valor ou percentual a receber, de uma ou mais
pessoas); então o que falta receber fica **a receber**, visível na despesa e num total “a receber”. ✔ o
previsto não abate a meta antes de chegar (só o recebido abate).

**REE-04 Vários recebimentos** [nova] — Dado vários recebimentos ligados à mesma despesa; então abatem somados; o que
passar do valor da despesa vira receita.

**REE-05 Sugestão** [nova] — Dado um recebimento cujo valor bate com o “a receber” de uma despesa rateada (até R$ 1,00) nos
60 dias seguintes; então o vínculo é sugerido na Revisão.

---

## 14. Metas

**MET-01 Teto mensal** [v2] — Dado uma meta da categoria; então é um teto em reais por mês; na visão anual, 12×; não
acumula de um mês para o outro; não depende da receita.

**MET-02 Uso** [muda] — Dado uma meta e um período; então uso = despesas da categoria na competência, já abatidos
estornos e reembolsos recebidos, **incluindo sugestões marcadas** (SUG-01).

**MET-03 Situação** [v2] — Dado o uso; então: **estourada** acima do teto; **perto** a partir de 80%; **dentro** abaixo.
Ordem na tela: estourada, perto, dentro.

**MET-04 Ritmo** [v2] — Dado o mês atual com meta não estourada; então “pode gastar R$ X por dia” = restante ÷ dias que
faltam (incluindo hoje). Sem média diária do passado (compras de cartão do mês anterior distorcem).

**MET-05 Comprometido** [v2] — Dado uma meta; então mostra quanto já está comprometido (fixos + parcelas da competência)
e avisa quando o teto fica abaixo disso (sem bloquear).

**MET-06 Gastos sem meta** [v2] — Dado despesas em categorias sem meta; então aparecem listadas à parte, com total.

---

## 15. Plano do mês (R8)

**PLA-01 Receita prevista** [muda] — Dado uma competência atual ou futura; então receita prevista = soma dos fixos de
receita ativos pelo valor previsto (FIX-04). Sem nenhum fixo de receita com valor, é **estimativa** (marcada).
✔ Estimativa: mediana dos 3 últimos meses completos das receitas recorrentes confirmadas (salário e
outras receitas recorrentes), no lugar da média de 6 meses da v2. Receita extraordinária nunca entra.

**PLA-02 Pode distribuir** [v2] — Pode distribuir = receita prevista − aportes definidos (CAI-04).

**PLA-03 Comprometido por categoria** [v2] — Comprometido = fixos de despesa da categoria (FIX-04) + parcelas lançadas e
previstas da competência (sem as que são fixo, FIX-08).

**PLA-04 Planejado** [v2] — Por categoria com meta, o maior entre meta e comprometido; mais o comprometido das categorias
sem meta (inclusive “Sem categoria”).

**PLA-05 Sobra** [v2] — Sobra = pode distribuir − planejado. Negativa → “o plano não fecha”, com o valor.

**PLA-06 Base do mês em curso** [v2] — Dado o mês atual nos gráficos de despesa x receita; então a receita usada é o maior
entre o recebido e o previsto (o salário pode não ter caído).

**PLA-07 Meses passados** [v2] — Dado uma competência passada; então gráficos e relatórios usam o realizado (receitas,
despesas por categoria, aportes − resgates); o plano não se aplica.

---

## 16. Previsão de 12 meses (R9)

**PRE-01 Horizonte** [muda] — Dado hoje; então a previsão cobre os 12 meses seguintes ao atual (a v2 cobria 6). Começa
pelo calendário, nunca pelo último lançamento.

**PRE-02 Cada mês futuro** [v2] — Dado um mês futuro; então receita, planejado, fixos, parcelas e aportes vêm do plano
daquele mês (PLA-01…05); resultado = sobra.

**PRE-03 Mês atual** ✔ [nova] — O mês atual mostra o realizado até hoje e, por categoria, o restante previsto
(planejado − realizado, quando positivo), para que o mês não pareça “sobrar” antes de os gastos acontecerem.

**PRE-04 Gráfico de 12 meses** ✔ — O gráfico “Despesas por categoria x receita” mantém 6 meses realizados + 6
previstos; Relatórios mostram os 12 meses previstos.

---

## 17. Visão geral e relatórios

**VIS-01 Comparação com o mês anterior** [v2] — Dado dois meses; então o percentual só aparece entre dois valores
positivos; nos demais casos, a diferença em reais. Patrimônio considera só contas que não são cartão.

**VIS-02 Disponível no mês** [v2] — Dado o mês atual; então mostra a sobra do plano, quanto ainda cabe nas metas e os
fixos a pagar/receber; avisa quando o plano não fecha.

**VIS-03 Composição** [muda] — Dado uma faixa de qualquer gráfico de categoria; então abre a composição (GER-07):
no previsto, fixos, parcelas e meta com a regra que decidiu o valor; no realizado, os lançamentos.

---

## 18. Migração v2 → v3 (regras de conversão)

**MIG-01 Decisões do dono** [nova] — Dado uma decisão confirmada na v2 (categoria, natureza, vínculo, fixo, fatura paga);
então é reaplicada na v3 como decisão `owner`, casada pelo id externo do provedor; o que não casar vai para o relatório
de pendências.

**MIG-02 Decisões automáticas** [nova] — Dado uma decisão automática da v2 (overrides `auto_*`, vínculo de fixo
`auto_similar`, parcelas previstas, competências corrigidas); então **não** é copiada: a v3 recalcula pelas regras novas.
✔ vínculos de fixo `auto_similar` da v2 viram “provável fixo” (FIX-03) para você confirmar de uma vez.

**MIG-03 Conferência** [nova] — Dado a migração concluída; então o relatório compara, por mês e por categoria, totais da v2
e da v3, e cada diferença aponta a regra que a explica (ex.: COMP-06, FIX-04, SUG-01).

---

## Perguntas decididas (03/12/2026)

| # | Regra | Decisão |
| --- | --- | --- |
| 1 | COMP-03 | Vencimento informado pela integração é o oficial; sem ele, a regra do lote |
| 2 | PAR-01 | Data da compra = data da parcela − (N − 1) meses quando as datas vêm espaçadas (±3 dias) |
| 3 | PAR-06 | Estorno que cobre as parcelas restantes cancela as previstas |
| 4 | LIV-08 | Manual e importado parecidos → “é o mesmo?” na Revisão |
| 5 | SUG-03 | Automática (≥ 90%) conta como confirmada, sem marca |
| 6 | REV-03 | Sugestões abertas não deixam o lançamento pendente |
| 7 | REE-02 | Abatimento do reembolso na competência da despesa |
| 8 | REE-03 | Rateio previsto não abate a meta antes de chegar |
| 9 | PLA-01 | Estimativa de receita: mediana de 3 meses completos (em vez da média de 6) |
| 10 | PRE-03 | Mês atual: realizado + restante previsto por categoria |
| 11 | PRE-04 | Gráfico de categorias fica 6 + 6; Relatórios com 12 |
| 12 | MIG-02 | Fixos `auto_similar` da v2 chegam como prováveis fixos |
