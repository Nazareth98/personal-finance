// D-067: textos de ajuda por tela, glossário e primeiros passos. Fonte única; `**negrito**` vira <strong>.
import type { PageId } from '../DashboardApp';

export type ScreenHelp = { title: string; subtitle: string; shows: string; calc: string[]; actions: string[]; terms: string[] };

/** O glossário é a própria ajuda; não tem painel. */
export type HelpPageId = Exclude<PageId, 'glossary'>;

export const screenHelp: Record<HelpPageId, ScreenHelp> = {
  overview: {
    title: "Visão geral", subtitle: "O mês num relance.",
    shows: "O resultado do mês: quanto entrou, quanto saiu, faturas a pagar, metas em alerta e a evolução nos últimos meses.",
    calc: ["**Resultado** = receitas − despesas do mês.", "Transferências entre suas contas, pagamentos de fatura, aportes e resgates **não contam** como receita ou gasto.", "Compras no cartão entram no mês do **vencimento** da fatura.", "Nos gráficos, toque num mês para ver os valores daquele período.", "**Disponível no mês** mostra quanto ainda cabe nas metas do mês atual, a sobra do plano e os fixos que ainda não chegaram.", "Lançamentos com **categoria sugerida** já contam nas despesas; quando houver, a tela mostra quanto é sugerido e leva à Revisão para confirmar.", "**Estornos e reembolsos** recebidos abatem a despesa do mês. O que ainda falta receber de um rateio aparece como **a receber**."],
    actions: ["Trocar o mês no seletor de período.", "**O que compõe**, em cada indicador, mostra de onde vem o número: receitas e despesas por categoria, patrimônio por conta e o cálculo do resultado. Cada linha leva aos lançamentos.", "Tocar num alerta para ir direto à tela que resolve.", "Usar o botão **+** para registrar uma movimentação manual."],
    terms: ["Competência", "Resultado", "Natureza", "Sobra do mês"]
  },
  transactions: {
    title: "Transações", subtitle: "Todos os lançamentos, importados e manuais.",
    shows: "A lista completa de lançamentos de todas as contas e cartões, com busca, filtros e os totais do que está filtrado, incluindo quanto ainda está a receber.",
    calc: ["Os totais somam só o que passa nos filtros. Sugestões entram e aparecem à parte.", "Reembolso abate a despesa original e não conta como receita.", "Lançamento do banco nunca muda: correções viram decisões ou ajustes ligados a ele.", "**Ajustar valor** cria um ajuste ligado ao lançamento, na mesma categoria e mês.", "Compra parcelada lançada à mão grava só a 1ª parcela; as próximas aparecem como previstas no cartão."],
    actions: ["Buscar e filtrar por período, conta e categoria.", "Ver só **Sugeridos**, **A receber**, **Estimados** ou **Manuais**.", "Tocar num lançamento para abrir o painel: como ele conta hoje, rateio, ajustes e o histórico de decisões.", "**Dividir com alguém** para registrar quanto volta para você.", "**Revisar** no painel para trocar categoria ou o que o lançamento é e ligá-lo a um **fixo** (também nos que você criou, se forem receita ou despesa).", "**+ Nova movimentação** para algo que o banco não trouxe: despesa (parcelada e com rateio), receita ou transferência entre suas contas.", "Excluir um lançamento que você criou."],
    terms: ["Natureza", "Ajuste", "Rateio", "A receber", "Reembolso", "Sugestão", "Competência"]
  },
  accounts: {
    title: "Contas", subtitle: "Saldo de cada conta.",
    shows: "Suas contas e cartões com saldo atual, movimento do mês e o banco de origem.",
    calc: ["**Saldo** = saldo inicial + tudo que entrou − tudo que saiu.", "Contas conectadas mostram a logo do banco; manuais, o ícone do tipo."],
    actions: ["Editar nome e saldo inicial.", "Arquivar uma conta que não usa mais: o histórico continua.", "Criar uma conta manual, como carteira."],
    terms: ["Ajuste", "Natureza"]
  },
  cards: {
    title: "Cartões", subtitle: "Faturas, limite e parcelas.",
    shows: "Todos os cartões num relance: fatura atual e a situação dela, limite usado e livre e a próxima fatura prevista. Toque num cartão para ver as faturas, os lançamentos e as parcelas que ainda vão cair.",
    calc: ["Quando o banco informa a fatura, a compra fica nela. Sem isso, o app usa o **dia de fechamento e de vencimento** do cartão; se o cartão ainda não tem esses dias, a compra entra numa fatura **estimada** (marcada) até você configurar.", "A fatura leva o mês do **vencimento**: compras de 09/09 a 08/10 vencem em 15/10.", "**Pendente** = compras − estornos − pagamentos ligados.", "A linha “Total da fatura anterior” do banco é só informativa e não conta.", "Parcelas futuras aparecem como previstas até o banco trazer o lançamento. Alguns bancos mandam todas as parcelas de uma compra no dia dela: cada uma vai para a fatura do seu mês.", "**Faturas em aberto** soma o pendente da fatura atual e de faturas anteriores não pagas. Faturas dos meses seguintes, que só têm parcelas, contam no limite usado, não como fatura a pagar.", "**Limite usado** = limite − disponível, como o banco informa na última sincronização. Se o banco não mandar esse dado, o app estima somando faturas em aberto e parcelas futuras, e avisa que é estimativa.", "**Pix no crédito** para você mesmo não é gasto: só os juros cobrados entram como despesa, separados automaticamente.", "**Parcela não recebida**: uma parcela prevista cuja fatura já passou sem o banco mandar. Ela aparece para você conferir, mas não conta na fatura nem no limite."],
    actions: ["**O que compõe**, em Faturas em aberto, lista o pendente de cada fatura (compras, pago e situação); **Por cartão**, em Limite livre, mostra o disponível de cada um.", "**Configurar** o dia de fechamento e o de vencimento. O limite é preenchido pelo banco; informe à mão só se ele não vier.", "**Vincular pagamento** quando o débito na conta não foi ligado sozinho.", "**Marcar como paga** uma fatura vencida que você pagou, mas cujo pagamento não chegou do banco. Dá para desfazer.", "Abrir “Lançamentos” para ver as compras da fatura."],
    terms: ["Fatura", "Pagamento de fatura", "Limite usado", "Parcela não recebida", "Competência estimada", "Pix no crédito"]
  },
  budgets: {
    title: "Orçamentos", subtitle: "Tetos mensais por categoria.",
    shows: "Quanto você gastou em cada categoria no mês, comparado ao teto que você definiu.",
    calc: ["**Mês do cartão**: compra no cartão conta no mês da fatura. Compras feitas depois do fechamento do mês passado (por volta do dia 7) já aparecem nas metas deste mês; o card mostra quanto disso veio de antes do mês começar.", "No mês em curso, o gráfico **Despesas por categoria x receita** usa a **receita prevista** enquanto o salário não cai.", "**Plano do mês**: receita prevista (receitas fixas; sem elas, a mediana dos últimos meses) − aportes definidos nas caixinhas = **pode distribuir**. Desse valor sai, por categoria, o maior entre a meta e o que já está comprometido; o que resta é a **sobra do mês**. Se ficar negativa, o plano avisa.", "Cada meta inclui os fixos e as parcelas da categoria. Se a meta ficar abaixo do que já está comprometido, o card avisa.", "Lançamentos com categoria **sugerida** (ainda não confirmada) já contam na meta, e o card mostra quanto disso é sugerido. Reembolsos recebidos abatem o gasto.", "**Teto** é um valor fixo por mês. Na visão do ano, vale 12 vezes.", "**Folga** = teto − gasto. Negativa vira excedente.", "**Perto do teto** a partir de 80% usado.", "Compras no cartão contam no mês do vencimento da fatura.", "Na aba **Fixos**, o **previsto** é a mediana dos 3 últimos meses completos (um mês fora do normal não muda tudo) ou o valor fixo que você definir; embaixo aparece de onde veio o valor. A situação mostra se já chegou neste mês: pago, pendente ou atrasado (passou 3 dias do dia em que costuma cair)."],
    actions: ["**+ Definir meta** para uma categoria.", "No gráfico **Despesas por categoria x receita**, tocar numa faixa (ou no nome em **Ver valores**) mostra **o que compõe o valor**: fixos e de onde veio cada valor, parcelas de cartão, a meta e qual regra vale; no mês realizado, os lançamentos.", "Tocar num card para **editar ou excluir** a meta.", "Em **Gastos sem meta**, criar uma meta a partir do que já foi gasto.", "Na aba **Fixos**, tocar num fixo mostra os últimos meses e permite escolher entre mediana e **valor fixo**, ou **encerrar** um fixo que acabou (ele sai das previsões, nada é apagado)."],
    terms: ["Sobra do mês", "Teto", "Folga", "Fixo", "Valor previsto pela mediana", "Sugestão", "Competência", "Gastos sem meta"]
  },
  savings: {
    title: "Caixinhas", subtitle: "Reservas com saldo próprio.",
    shows: "Cada reserva com saldo, objetivo, prazo e quanto guardar por mês para chegar lá.",
    calc: ["**Saldo** = saldo inicial + aportes − resgates.", "Aporte e resgate **não são** receita nem gasto: o dinheiro só muda de lugar.", "Cada caixinha tem um **aporte mensal** definido por você, que entra no plano do mês em Orçamentos.", "Com data-alvo, a caixinha **chega na data** se saldo + aporte × meses restantes alcança a meta; senão, mostra quanto **faltaria** e o aporte necessário (o botão **Usar R$ X** preenche esse valor).", "Investimentos como CDB, Tesouro, LCI e LCA funcionam como caixinhas: aplicar é aporte, resgatar é resgate."],
    actions: ["Criar, editar ou arquivar uma caixinha.", "Registrar um aporte ou resgate.", "Ligar um lançamento do banco a uma caixinha quando o app não reconheceu.", "Criar uma caixinha para cada lugar onde você investe, para acompanhar quanto tem aplicado."],
    terms: ["Caixinha", "Aporte e resgate"]
  },
  categories: {
    title: "Categorias", subtitle: "Como os gastos e receitas são agrupados.",
    shows: "As categorias do app e as suas, com ícone, cor e quanto foram usadas.",
    calc: ["Categorias do sistema são protegidas: não dá para excluir.", "Cada categoria vale para receita ou para despesa, não para as duas.", "Categoria com histórico é arquivada, não apagada."],
    actions: ["Criar categoria com nome, ícone e cor.", "Reordenar, editar ou arquivar.", "Ao arquivar, escolher para qual categoria os lançamentos vão.", "**Exportar regras** baixa as correções e as palavras que o app aprendeu, para guardar uma cópia."],
    terms: ["Natureza"]
  },
  connections: {
    title: "Conexões", subtitle: "Bancos ligados pelo MeuPluggy.",
    shows: "Cada banco conectado, quando o banco atualizou os dados, a última importação e qualquer erro.",
    calc: ["Com a **atualização automática** ligada, o Pluggy avisa o app sempre que um banco atualiza, e os lançamentos chegam sozinhos. Sem ela, o app importa ao abrir, se a última tentativa tiver mais de 6 horas.", "“Sincronizar agora” busca o dado mais recente que o banco já entregou ao Pluggy; não força o banco a atualizar.", "Importar de novo não duplica lançamentos.", "Ao configurar um cartão, o app sincroniza na hora para trazer as compras dele.", "Se a instância veio da versão anterior, o card **Dados trazidos da versão anterior** mostra o que foi importado e compara os totais de cada mês e categoria."],
    actions: ["**Conectar ao Pluggy** com suas chaves (primeira vez).", "**Conectar instituição** para cada banco do MeuPluggy.", "**Ligar** a atualização automática. Se o Pluggy pedir, cadastre no painel dele o endereço, o nome e o valor que o app mostra.", "Sincronizar agora ou ver o erro de uma conexão."],
    terms: ["Atualização automática", "Reconciliado"]
  },
  review: {
    title: "Revisão", subtitle: "O que o app não conseguiu decidir sozinho.",
    shows: "Três abas. **Pendências**: o que precisa de você (vínculo antes de categoria). **Sugestões**: o que o app acha, mas quer sua confirmação. **Histórico**: o que já foi decidido.",
    calc: ["Pendência trava: sem o vínculo, o valor conta duas vezes; sem categoria, o gasto fica em “Sem categoria”.", "Sugestões já entram nos totais, marcadas como sugeridas, e não travam nada.", "Categoria sugerida com confiança média fica em Pendências para você confirmar; a alta já entra sozinha.", "Cada confirmação ensina o app para os próximos lançamentos parecidos.", "**Reembolso**: dinheiro que alguém te devolveu abate a despesa original no mês dela e não conta como receita.", "**Pix no crédito para você**: a cobrança do cartão vira transferência para você; só os juros contam como gasto."],
    actions: ["**Confirmar** a sugestão com um toque, ou **Alterar** para escolher outra.", "**Vincular** a fatura, a caixinha ou o outro lado da transferência.", "Em Sugestões, **Confirmar** vira decisão sua; **Não é** faz o app parar de sugerir aquele par (no provável fixo, vale só para aquele lançamento).", "**Revisar** um lançamento para mudar o que ele é (receita, reembolso, transferência, caixinha…) e ver o histórico de decisões.", "Em **Lançamento fixo**, ligar uma receita ou despesa a um fixo seu, **criar um fixo** a partir dela (com a opção de ligar os iguais anteriores) ou desfazer o vínculo.", "Aplicar a mesma categoria **Este e os iguais** de uma vez.", "**Alterar** o período para escolher por onde a fila começa; **Ver anteriores** mostra o que ficou antes."],
    terms: ["Revisão", "Sugestão", "Provável fixo", "Reembolso", "Natureza", "Fixo", "Reconciliado"]
  },
  reports: {
    title: "Relatórios", subtitle: "Tendência e previsão.",
    shows: "O mês atual até agora e a previsão dos próximos 12 meses pelo plano de Orçamentos: quanto deve entrar, quanto já está comprometido e se algum mês fica no vermelho.",
    calc: ["Cada mês segue o **plano de Orçamentos**, então os números batem com os de lá.", "**Receita prevista** = soma das receitas fixas. Sem receitas fixas, a mediana dos 3 últimos meses completos das categorias de receita recorrente, marcada como **estimativa**.", "**Metas e compromissos** = em cada categoria, o maior entre a meta e o que já está comprometido em fixos e parcelas de cartão daquele mês.", "**Aportes** = o aporte mensal definido em cada caixinha.", "**Mês atual** = o que já aconteceu mais o que o plano ainda espera em cada categoria até o fim do mês."],
    actions: ["Tocar num mês do gráfico para ver os valores.", "Usar as setas de **Composição** para ver de onde vem o resultado de cada mês, inclusive quanto é fixo e quanto é parcela.", "Ajustar metas em Orçamentos se algum mês ficar no vermelho."],
    terms: ["Fixo", "Sobra do mês", "Teto", "Receita recorrente", "Competência"]
  }
};

export type GlossaryTerm = { term: string; definition: string };

export const glossary: GlossaryTerm[] = [
  { term: "A receber", definition: "Parte de uma despesa que outra pessoa vai devolver (rateio). Fica marcada até o reembolso chegar e ser ligado a ela." },
  { term: "Ajuste", definition: "Lançamento que corrige diferença ou erro sem mudar o que veio do banco. A linha “Total da fatura anterior” do cartão também é ajuste: não conta como gasto." },
  { term: "Aporte e resgate", definition: "Aporte guarda dinheiro numa caixinha; resgate tira. O dinheiro só muda de lugar: nenhum dos dois é receita ou despesa." },
  { term: "Atualização automática", definition: "Aviso que o Pluggy manda ao app sempre que um banco atualiza os dados. Com ela ligada, os lançamentos chegam sozinhos; sem ela, o app busca ao abrir." },
  { term: "Caixinha", definition: "Reserva com saldo próprio, objetivo, prazo e um aporte mensal definido por você. O aporte entra no plano do mês; com data-alvo, o app diz se chega na data ou quanto faltaria." },
  { term: "Competência", definition: "O mês a que um valor pertence. Na conta, a data do lançamento; no cartão, o mês do vencimento da fatura." },
  { term: "Competência estimada", definition: "Mês calculado pelo app para uma compra de cartão sem fatura do banco e sem ciclo configurado. Some quando você informa o fechamento e o vencimento." },
  { term: "Fatura", definition: "Conjunto das compras do cartão entre dois fechamentos. Leva o mês do vencimento: compras de 09/09 a 08/10 vencem em 15/10." },
  { term: "Fixo", definition: "Lançamento que se repete todo mês, como aluguel, conta de luz ou salário, mesmo que o valor mude. Você cria ou liga em **Revisar lançamento** (campo Lançamento fixo); os próximos iguais chegam como sugestão de fixo. O valor previsto é a mediana dos 3 últimos meses completos, ou um valor fixo que você define." },
  { term: "Folga", definition: "Quanto ainda cabe no teto do mês. Negativa vira excedente." },
  { term: "Gastos sem meta", definition: "Despesas do mês em categorias que ainda não têm teto. Dá para criar a meta direto dali." },
  { term: "Limite usado", definition: "Quanto do limite do cartão está comprometido: limite menos o disponível que o banco informa. Inclui compras parceladas que ainda vão cair." },
  { term: "Marcar como paga", definition: "Tira uma fatura vencida das pendências quando você pagou, mas o pagamento não chegou do banco. Não cria lançamento e pode ser desfeito." },
  { term: "Natureza", definition: "O efeito do lançamento: receita, despesa, transferência entre suas contas, pagamento de fatura, aporte, resgate ou ajuste." },
  { term: "Pagamento de fatura", definition: "Quita o cartão. Não é gasto novo: as compras já contaram na fatura." },
  { term: "Parcela não recebida", definition: "Parcela prevista de uma compra parcelada cuja fatura já passou sem o banco mandar. Aparece para você conferir, mas não conta na fatura nem no limite." },
  { term: "Pix no crédito", definition: "Pix pago com o limite do cartão. Se for para uma conta sua, não é gasto: só os juros cobrados pelo banco entram como despesa." },
  { term: "Provável fixo", definition: "Lançamento parecido com um fixo seu (mesma descrição, valor perto do de costume). Fica como sugestão até você confirmar ou recusar." },
  { term: "Rateio", definition: "Dividir uma despesa com alguém: você informa quanto (em reais ou em %) vai receber de volta. Só a sua parte conta como gasto quando o reembolso chega." },
  { term: "Receita recorrente", definition: "Entradas que se repetem todo mês, como salário. Sem receitas fixas cadastradas, a mediana delas nos últimos meses vira a estimativa de receita do plano." },
  { term: "Reconciliado", definition: "Quando o lado da conta e o lado do cartão (ou das duas contas) foram ligados e batem." },
  { term: "Reembolso", definition: "Dinheiro que volta por uma despesa sua (rateio, devolução de amigo, empresa). Abate o gasto original, em vez de contar como receita." },
  { term: "Resultado", definition: "Receitas menos despesas do mês. Transferências, pagamentos de fatura, aportes e resgates ficam de fora." },
  { term: "Revisão", definition: "Onde você decide o que o app não conseguiu decidir sozinho (pendências: categoria ou vínculo) e confirma ou recusa o que ele sugeriu (sugestões)." },
  { term: "Sobra do mês", definition: "O que resta da receita prevista depois dos aportes planejados e das metas (que já incluem fixos e parcelas). Negativa quer dizer que o plano do mês não fecha." },
  { term: "Sugestão", definition: "Decisão que o app propõe e ainda não foi confirmada: categoria, fixo, reembolso. Já entra nos totais, marcada à parte, até você confirmar ou recusar." },
  { term: "Teto", definition: "Valor máximo que você aceita gastar por mês numa categoria." },
  { term: "Valor previsto pela mediana", definition: "Previsão do fixo pelo valor do meio dos 3 últimos meses completos. Um mês fora do normal não muda a previsão." }
];

/** Âncora estável de um termo (para `#glossary?termo=…`). */
export function termSlug(term: string): string {
  return term.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Divide `**negrito**` em partes para renderizar sem HTML cru. */
export function richParts(text: string): { text: string; strong: boolean }[] {
  return text.split('**').map((part, index) => ({ text: part, strong: index % 2 === 1 })).filter(part => part.text);
}

/** D-067: o que cada escolha de natureza quer dizer, mostrado abaixo do campo enquanto a pessoa decide. */
export const natureHints: Record<string, string> = {
  income: 'Dinheiro que entrou e é seu: salário, venda, reembolso.',
  expense: 'Dinheiro gasto com algo: compra, conta, serviço.',
  own_transfer: 'Você só moveu dinheiro entre suas próprias contas. Não é receita nem gasto.',
  card_payment: 'Você pagou a fatura do cartão. As compras já contaram na fatura, então isto não é gasto de novo.',
  savings_contribution: 'Você guardou dinheiro numa caixinha. Não é gasto: o dinheiro continua seu.',
  savings_withdrawal: 'Você tirou dinheiro de uma caixinha. Não é receita: o dinheiro já era seu.',
  adjustment: 'Corrige uma diferença sem mudar o que veio do banco.',
  transfer: 'Você só moveu dinheiro entre suas próprias contas. Não é receita nem gasto.',
  adjustment_expense: 'Corrige um gasto que ficou registrado a mais ou a menos.',
  adjustment_income: 'Corrige uma receita que ficou registrada a mais ou a menos.'
};
