# Design System “Personal Finance” — referência obrigatória

**Fonte visual de toda interface do Balanço:** https://claude.ai/artifact/9AweKnLszsM8TkibsYZ29E

O artifact traz o brand book (`project/README.md`), os tokens (`project/tokens.json`), as decisões de design (`project/Decisoes.md`), os padrões (`project/Componentes-e-padroes.md`) e um README e uma prévia por componente (`project/components/<Comp>/`). Este arquivo é um resumo para consultar sem sair do repositório. Se os dois divergirem, vale o artifact. Corrija este resumo no mesmo trabalho.

Os tokens técnicos ficam em `packages/tokens/src/themes.json`, e os componentes em `packages/ui`.

**Paletas (V3-003):** destaque e neutro são paletas nomeadas que o tema referencia; troque a padrão com
`pnpm palette <destaque> [neutro]` ou, em tempo de execução, com `data-palette="<destaque> <neutro>"` junto do
`data-theme`. Detalhes em [`THEMING.md`](THEMING.md#paletas-v3-003).

## Como usar

1. Antes de mexer numa tela, leia o padrão e o README do componente no artifact.
2. Monte a tela com os componentes de `packages/ui`. Não use controle solto ou nativo sem estilo.
3. Criou ou mudou um padrão? Registre aqui e no artifact.

## Escolher o componente certo

| Situação | Use |
| --- | --- |
| Escolher entre opções que precisam de descrição, data, ícone ou valor | `VisualSelect` (ícone + rótulo + `description`) |
| Lista simples de rótulos curtos | `Select` |
| 2–3 opções curtas, todas visíveis (ex.: “Só este / Todos iguais”) | `RadioGroup` |
| Ação principal da área | `Button` `primary` (uma por área) |
| Ação de apoio | `Button` `secondary` |
| Ação discreta, link de navegação interna | `Button` `ghost` |
| Configuração da tela que muda pouco (período, escopo) | linha de contexto (abaixo), nunca um card grande |
| Painel com cards de alturas diferentes (Visão geral) | `DashboardColumns` (duas colunas independentes) |
| Quanto de um total (receita) cada categoria ocupa | `IncomeShareChart` (barra de 100%) |
| Composição por série ao longo dos meses, contra uma referência | `StackedColumnChart` |
| Qualquer data | `DateField` (nunca `<input type="date">`) |
| Formulário curto | `Dialog` com ações fixas no rodapé |

## Componentes e padrões (espelho do artifact)

### Botão (`Button`)
- **Variantes:** `primary` (uma por área), `secondary` (contorno), `ghost` (ações discretas, ícones).
- **Tamanhos:** `sm` 32 px, `md` 36 px, `lg` 44 px (botão principal de formulário e login).
- **Rótulo:** só o verbo (“Salvar”). Ícone + texto em ações de página (“+ Definir meta”).
- `loading` mostra progresso sem mudar a largura.

### Campo (`Input`, `Select`, `Field`)
- Rótulo acima. Obrigatório marcado com `*` em `status-danger`, fora do `<label>`.
- Altura 44 px, recuo 12 px, raio 8, borda `border-default`, foco `border-focus`.
- Dica abaixo, em `text-secondary` 12 px. Erro com ícone de alerta e texto, ligado por `aria-describedby`.
- `startText="R$"` para dinheiro e `endText="%"` para percentuais.
- `Select` sem aparência nativa: mesma caixa do input e seta própria.
- Data alinhada à esquerda.

### Seleção visual (`VisualSelect`)
- Opções com elemento visual (ícone, logo, cor), rótulo, `description` opcional (período, data, conta), `aside` (valor) e `badge`.
- `searchable` para listas longas.
- **Categoria sempre com ícone (V3-013):** em qualquer lugar onde o nome de uma categoria aparece (lista, linha, sugestão, resumo, diálogo, tabela, tooltip), o `CategoryIdentityIcon` vem antes do nome. Texto solto de categoria, sem ícone, não existe.
- **Regra (D-081): toda escolha de algo que tem ícone usa `VisualSelect` com o ícone.** Conta → logo do banco (`InstitutionLogo`); categoria → `CategoryIdentityIcon`; caixinha, “Todas”, “Sem categoria” → `OptionTile`; lançamento → logo da conta, descrição, data · conta e valor à direita. Construtores prontos em `apps/web/src/components/visual-options.tsx`.
- Em filtros, a conta vai sem a linha de tipo (`compact`), para o campo ter 44 px como os vizinhos.
- `Select` fica para listas sem identidade visual (tipo, natureza, período, ordenação).
- Usado em: filtros de conta e categoria, nova movimentação, revisão (categoria, outro lado da transferência, fatura, caixinha), metas, caixinhas, vincular pagamento, reatribuir categoria, ícone e cor da categoria, período de revisão.

### Seletor de data (`DateField`) — D-082
- Mesma caixa do Input (44 px), texto dd/mm/aaaa digitável (barras automáticas); valor ISO `AAAA-MM-DD` sem fuso.
- Abaixo do campo: dia da semana por extenso, depois a dica; erro com ícone (“Data inválida.”, “Escolha até …”).
- Botão de calendário dentro do campo; X de limpar só com `clearable` (opcionais). `min`/`max` bloqueiam dias.
- Calendário próprio na top layer (312 px, `radius-lg`, `shadow-md`): setas + mês, D S T Q Q S S, dias de 36 px; escolhido `action-primary`, hoje com contorno, outro mês/indisponível apagados; rodapé “Hoje” + nota do limite. Escolher fecha.
- Até 680 px: folha inferior, dias de 44 px, “Hoje” / “Confirmar”.
- Teclado: Alt+↓ abre; setas, PageUp/PageDown, Home/End; Enter escolhe; Esc fecha.
- Implementação: `packages/ui/src/components/DateField.tsx` e `date-format.ts`.

### Diálogo (`Dialog`)
- Cabeçalho (título, descrição, fechar) e barra de ações fixos. Só o corpo rola.
- Ações: secundária à esquerda, primária à direita.
- Até 680 px vira folha inferior, com as ações em colunas iguais.
- Confirmação destrutiva tem diálogo próprio, com a pergunta no título e o foco em Cancelar.

### Painel de cards (`DashboardColumns`) — D-083
- Duas colunas independentes; cada uma empilha seus cards com `spacing-4`. Um card que cresce só empurra a própria coluna, sem buracos.
- Até 1100 px: uma coluna, esquerda e depois direita (ordem visual = ordem de foco).
- Nunca `columns` do CSS nem grade com células esticadas. Listas de cards do mesmo tipo (metas, caixinhas) seguem em grade.

### Gráficos de composição — D-085
- **`IncomeShareChart`:** barra única em que 100% é a receita. Cada segmento tem a **cor da categoria** (`var(--color-<colorKey>)`), depois caixinhas (`chart-income`) e sobra (listrada sobre `bg-subtle`). Acima da receita, a barra cresce e um traço `status-danger` marca os 100%. Legenda, resumo “N% da receita” e tabela com valor, colunas extras (fixos, meta) e % da receita. **Interação igual aos gráficos da Visão geral (D-058):** mouse, toque e setas focam uma faixa, as outras ficam a 35%, o `ChartTooltip` (ancorado no centro da faixa) mostra categoria, valor, % da receita e as colunas extras preenchidas, e a linha da tabela realça. Com `onSelect`, clique, Enter/Espaço na faixa em foco ou o nome na tabela (botão) abrem o detalhe; `canSelect` exclui faixas como Sobra e Caixinhas. Orçamentos usa isso para o diálogo **Composição da categoria** (regra aplicada, grupos com total: Fixos, Parcelas de cartão, Meta; no realizado, Fixos pagos e Outros lançamentos).
- **`StackedColumnChart`:** colunas empilhadas por série (até 6 + “Outras”), traço `chart-income` com a referência de cada mês e períodos previstos listrados. Setas percorrem os meses; o tooltip lista cada série com amostra de cor e valor, o total, a referência e a sobra (ou quanto passa), como o tooltip do fluxo de caixa. A tabela traz total, referência e cada série. Abaixo de 680 px, as colunas ficam mais juntas e os rótulos menores.
- Os dois usam `ChartDetails` (“Ver valores”) e nunca dependem só de cor.

### Indicador com composição (`MetricCard` + “O que compõe”) — V3-030
- `MetricCard` aceita `action` (`{ label, onClick }`): botão de texto com seta embaixo do valor, rótulo acessível “<ação>: <indicador>”. Use “O que compõe” (ou “Por cartão” quando a quebra é por item) em todo número que soma outros (GER-07).
- O diálogo segue **Composição da categoria** (D-085): total em destaque, regra em uma frase no quadro com “?”, grupos com subtotal e linhas com ícone/logo, detalhe e valor; cada linha pode ser link para os lançamentos dela. As partes somam exatamente o total do card.

### Cores do app (paleta por aparelho) — V3-005
- Menu da conta › **Cores do app**: dois `VisualSelect` (Cor de destaque, 4 opções; Tom neutro, 3), amostras pintadas pelos próprios tokens (`data-palette` + `data-theme` na amostra), “Voltar ao padrão” e “Pronto”. Aplica na hora, salva no aparelho (`pf-palette`) e o `index.html` aplica antes da primeira pintura. Cores financeiras e de categoria não mudam.

### Tabela e lista (`DataTable`, `Pagination`)
- No desktop, colunas, com valores à direita em `tabular-nums`. No celular, cards.
- “vs. anterior” nos gráficos: percentual só entre dois valores positivos; senão diferença em reais (“+R$ 997,30”); sem variação, “—”.
- Paginação “1–20 de 134”. “Por página” fica salvo por tabela.
- **Lançamentos no celular (V3-014):** lista agrupada por dia (título “Dom, 15 de nov”; “Hoje · …” no dia atual), cada
  item em três colunas fixas: ícone da categoria em círculo de 40 px, descrição (1 linha) e “categoria · marcas” (até 2
  linhas), valor à direita. Item inteiro é um botão de 64 px que abre o painel do lançamento. A conta fica no painel.
- **Conta em etapas (V3-015):** cálculo com operadores (receita − aportes = pode distribuir − metas = sobra) vira uma
  linha de cards com o operador no rótulo (“− Aportes nas caixinhas”, “= Sobra”) no desktop (3 por linha até 1100 px) e
  um extrato de duas colunas no celular, com o resultado em negrito após um divisor. Resultado negativo usa borda e
  texto `status-danger` e diz o que fazer.
- **Observações dos números (V3-016):** faixa abaixo dos KPIs, uma linha por observação (parte sugerida, a receber),
  com link à direita para onde se resolve.
- **Valor para copiar (V3-025):** `Input` só de leitura com `Button` secundário “Copiar” ao lado (não dentro do campo),
  em grade `1fr auto` alinhada pela base; aviso do segredo abaixo, em texto secundário. Foco no campo seleciona tudo.
- **Logo de marca (V3-024):** `LogoAvatar` com imagem usa o token `bg-logo` (branco nos dois temas), para marcas escuras
  aparecerem no tema escuro; o monograma continua em `bg-subtle`. Imagens locais por banco, nunca de terceiros em tempo
  de execução.
- **Item que não conta (V3-017):** caixa com borda esquerda `status-warning`, ícone de alerta, explicação e lista com
  valor à direita (ex.: parcela não recebida). Diálogo de vínculo só vem pré-selecionado quando o valor bate.

### Filtros
- Botão de ícone `filter-toggle` da altura da busca, com contagem.
- Filtros ativos como chips removíveis. Estado na URL.

### Linha de contexto (D-080)
- Mostra uma configuração que vale para a tela inteira (ex.: “Revisando a partir de **01/10/2026** · 2 pendências anteriores”).
- Formato: uma linha com borda `border-default`, raio `radius-md` e fundo `bg-surface`. Ícone em `text-secondary`, o valor em destaque (`text-primary`, 600). Ações `sm` à direita: `ghost` para navegar e `secondary` para “Alterar”.
- No celular, as ações descem para a linha de baixo, alinhadas à direita.
- Implementação: `.review-period` em `apps/web/src/styles.css`.

### Cards de meta e caixinha
- Grupos por situação, com título e contagem. Card com identidade da categoria, valor de destaque, barra de progresso e percentual.

### Fatura do cartão
- O resumo vem primeiro. Pendência de pagamento oferece “Vincular pagamento” (`primary`) e “Marcar como paga” (`secondary`), lado a lado, e empilhados no celular.
- A lista de lançamentos fica recolhida em “Lançamentos · N”.

### Navegação
- Desktop: sidebar com marca, navegação, ação primária e menu da conta no rodapé.
- Celular (≤1000 px): barra inferior, cabeçalho com título, ajuda e menu da conta, e o botão flutuante “Nova movimentação”.

### Estados de dados (`DataState`)
- Carregando (skeleton), vazio (mensagem e ação), erro (mensagem e “Tentar novamente”), sucesso. Toasts para confirmações curtas.
