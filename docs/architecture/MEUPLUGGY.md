# Integração MeuPluggy

## Fronteiras

- `pluggy-connect-token`: exige sessão do proprietário e devolve somente um Connect Token efêmero.
- `pluggy-sync`: exige sessão do proprietário; cria/retoma uma execução e importa o Item informado.
- `pluggy-webhook`: não usa JWT do usuário. Exige `PLUGGY_WEBHOOK_SECRET`, registra o evento e responde `202` antes do processamento em background.
- `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_WEBHOOK_SECRET` e `SUPABASE_SERVICE_ROLE_KEY` existem somente nas Edge Functions.
- O navegador lê `pluggy_connections` e `sync_runs` por RLS, sem permissão de escrita.

O webhook MeuPluggy deve ser criado pela API com `X-Pluggy-Webhook-Secret: <segredo>` em `headers`, usando o mesmo valor de `PLUGGY_WEBHOOK_SECRET` do Supabase. O endpoint também aceita HMAC-SHA256 do corpo em `x-pluggy-signature` (hex ou base64) ou Bearer para gateways compatíveis. Nunca colocar o segredo na URL.

## Persistência e idempotência

- `public.pluggy_connections`: um registro por `owner_id + item_id`, com `last_source_updated_at` vindo de `Item.lastUpdatedAt`, tentativa, sucesso e erro sanitizado.
- `public.sync_runs`: histórico e checkpoint por conta/página; apenas uma execução pode ficar ativa por conexão.
- `private.webhook_events`: inbox durável com `provider_event_id` único. Evento duplicado recebe `202` sem novo processamento.
- `private.pluggy_accounts`: vínculo entre Account do provedor e `financial_accounts`.
- `private.pluggy_transactions`: staging imutável com chave externa única.
- `public.transactions.external_key`: `pluggy:<transactionId>`, também único por proprietário.
- `private.pluggy_transactions.provider_id`: identificador opcional da instituição em conexões reguladas; complementa, mas nunca substitui, o `id` do MeuPluggy.

Importações repetidas preservam as chaves existentes sem duplicar o livro. Uma falha mantém tudo já confirmado; a próxima execução recebe trigger `resume`, percorre novamente a janela segura e ignora as chaves existentes. Incrementos reabrem três dias antes do último sucesso para capturar atrasos sem duplicar.

No staging, um replay pode preencher `providerId` que antes estava ausente sem alterar descrição, valor ou data. O contador de importados continua medindo somente novas linhas. `transactions/updated` relê os IDs informados em lotes de até 500 e atualiza metadados mutáveis. `transactions/deleted` marca staging e livro como removidos na origem; o mesmo `id` limpa essa marca ao reaparecer. Releitura por data não substitui esses eventos.

Transações usam `GET /v2/transactions`, `createdAtFrom` nos incrementos e o cursor `next` devolvido pelo Pluggy. O endpoint legado paginado `GET /transactions` não é aceito por aplicações novas. Consultas internas com listas de chaves são divididas em lotes para não exceder o tamanho seguro de URL do PostgREST.

## Semântica financeira

Valores do provedor são convertidos imediatamente para `bigint` em centavos. Categoria explícita de pagamento de fatura pode produzir efeito neutro quando compatível com conta, sinal e descrição. Categoria “transferência” ou “PIX” não prova transferência própria: débitos/créditos permanecem despesa/receita até existir evidência positiva de titularidade ou conciliação entre contas próprias.

Descrições explícitas de resgate/aporte associadas a cofrinho, caixinha ou reserva produzem `savings_withdrawal`/`savings_contribution` somente quando o sinal é compatível. Sinal ou evidência ambígua permanece receita/despesa para revisão.

No ambiente real observado, `GET /v2/transactions` entregou também as compras que compõem as faturas e elas foram preservadas no staging privado. O defeito estava na materialização: a primeira passagem podia não ter calendário completo, e os incrementos seguintes filtravam pela data da movimentação sem reler o histórico do cartão. Contas bancárias passam a usar `createdAtFrom`; contas de crédito relêem o histórico disponível para promover o staging idempotentemente após a configuração do calendário. O fluxo detalhado está em [`CARDS.md`](CARDS.md).

## Operação

Na instalação atual, Client ID e Client Secret podem ser testados e salvos pelo app no Vault; as variáveis `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` são fallback. `PLUGGY_WEBHOOK_SECRET` só é necessário para ativar o webhook, ainda adiado. Aplique todas as migrations e publique todas as funções pelo [roteiro de nova instância](NEW_INSTANCE.md), incluindo `pluggy-credentials`. O endpoint do webhook é `/functions/v1/pluggy-webhook`; `verify_jwt = false` vale somente para ele, pois sua autenticação é o segredo/HMAC específico.

“Sincronizar agora” busca o dado mais recente disponível no MeuPluggy. Não promete iniciar nova coleta na instituição. Erros persistem sem descrição, valor, token ou identificador bancário em logs apresentados ao usuário. A tela distingue a última atualização da fonte no MeuPluggy, a tentativa local de importação e o último sucesso local.

## Período inicial de revisão

Implementado no código em 23/11/2026 (D-079); migration publicada na instância principal em 24/11/2026. A importação continua completa: `pluggy-sync` recebe somente `itemId` ou `connectionId`. Incrementos bancários usam `createdAtFrom`, cartões releem o histórico; a preferência não entra nessas consultas.

Em **Revisão → Alterar período**, o proprietário escolhe todo o histórico, mês atual, últimos 3/6 meses (incluindo o atual) ou data personalizada. Os atalhos começam no primeiro dia do mês e viram uma data fixa ao salvar, sem limite final. Não existe filtro temporário de intervalo fechado nesta entrega.

- `profiles.review_start_date`: data inclusiva, nula = todo o histórico. Leitura pela policy existente; escrita somente nessa coluna por grant e RLS do proprietário. Identidade e autorização permanecem administrativas. A migration rejeita datas fora de 0001–9999 e infinitas; o cliente valida o calendário sem normalizar dias inválidos.
- Contas usam a data do lançamento; cartões usam o mês inteiro da competência/vencimento da fatura, inclusive compras antigas que a compõem.
- Fila, histórico de revisão e contadores da navegação/Visão geral usam a mesma regra. **Ver histórico anterior** abre o complemento via `scope=earlier` na URL e informa a contagem de pendências anteriores. Isso não altera a preferência nem confirma itens.
- Alterar a data apenas muda o foco. Confirmações, vínculos, importação, relatórios, saldos, faturas e previsão não são alterados. Novidades retroativas anteriores ao início aparecem no histórico anterior. Conexões novas usam a preferência do mesmo perfil.
- A preferência é lida ao carregar o livro e vale nos próximos acessos em qualquer aparelho. Não há transmissão em tempo real entre abas já abertas. Erro de leitura do perfil bloqueia o carregamento com retry; falha na gravação mantém o diálogo e a preferência anterior, sem toast de sucesso.

**Publicação:** aplicar `20261123225503_review_start_date.sql` antes de publicar o frontend. Não é necessário reimportar dados nem republicar Edge Functions para este recurso.

**Corte real de importação, fora desta entrega:** a API v2 oferece `dateFrom`/`dateTo`, mas `createdAtFrom` representa a chegada ao Pluggy e não pode ser combinado com `dateFrom`. Novidades podem ter datas antigas. Limitar armazenamento exigiria contrato próprio por conexão, backfill idempotente e tratamento de faturas/vínculos incompletos. Fontes: [parâmetros](https://docs.pluggy.ai/en/reference/basic-concepts) e [ciclo das transações](https://docs.pluggy.ai/en/docs/products/transactions).

## Implementação futura

### Webhook

> **v3 (V3-025), vigente:** a função `pluggy-webhook` confere o cabeçalho `X-Webhook-Secret` contra o hash guardado em
> `private.webhook_config` (gerado pelo app em Conexões › Atualização automática, função `pluggy-webhook-setup`), ignora
> `clientId` de outra aplicação, registra em `ops.webhook_events` uma vez por `eventId`, responde `202` e processa depois
> (regra IMP-08). Criar o webhook pela API do Pluggy exige “API management” no time; sem ele (`403`), o app mostra o que
> cadastrar no painel do Pluggy. Não há mais `PLUGGY_WEBHOOK_SECRET`. Aviso com `itemId` que nenhuma conexão guarda
> (o banco dentro do MeuPluggy) sincroniza todas as conexões (IMP-10). O texto abaixo descreve a v2.


A sincronização manual permanece, e o app dispara a mesma sincronização ao abrir quando a última tentativa passou de 6 h (D-061; registrada como `manual`). Em incremento futuro, configurar o mesmo `PLUGGY_WEBHOOK_SECRET` no Supabase e em `X-Pluggy-Webhook-Secret` no webhook criado pela API MeuPluggy, registrar `transactions/created`, `transactions/updated` e `transactions/deleted` e validar entrega, autenticação e retentativas. O código e a inbox durável já estão preparados; sem o secret, a função responde `503 webhook_not_configured`.
