# Virada para a v3

A versão 3 do Balanço usa um **banco de dados novo**. Você cria um cofre novo no Supabase, aponta o app para ele e
traz o que já tinha configurado e decidido. O cofre antigo **fica intacto**: nada é apagado, e ele serve de cópia de
segurança.

Reserve cerca de **uma hora**, de preferência no computador. Há uma pausa no meio para os bancos sincronizarem.
Se outra pessoa instalou o app para você, faça junto com ela.

Enquanto a virada não termina, o app mostra **“Atualização pendente”**. É esperado.

## O que vem junto e o que você refaz

- **Vem junto:** nome do titular, contas manuais e saldos iniciais, dia de fechamento e vencimento dos cartões,
  categorias personalizadas, metas, fixos, caixinhas, regras aprendidas, categorias que você confirmou, correções de
  tipo de lançamento, pagamentos de fatura ligados e faturas marcadas como pagas.
- **Você refaz:** o login (mesmo e-mail), as chaves do Pluggy, a conexão de cada banco e a atualização automática. Os lançamentos chegam de novo
  dos bancos, com o histórico completo.
- **Fica diferente de propósito:** algumas contas mudam porque as regras da v3 são mais corretas. Em **Conexões** ›
  **Dados trazidos da versão anterior**, o app mostra mês a mês o que mudou e por quê.

## 1. Supabase: o cofre novo (~10 min)

1. Em [supabase.com/dashboard](https://supabase.com/dashboard), abra o projeto **antigo** e anote o **Project ID**
   (⚙ **Project Settings** › **General**). Você vai precisar dele no passo 2.
2. Volte para a lista de projetos e clique em **New project**:
   - **Project name**: `minhas-financas-v3`
   - **Database Password**: **Generate a password**, copie e guarde.
   - **Region**: South America (São Paulo)

   Clique em **Create new project** e espere uns 2 minutos.
3. Anote o **Project ID** do projeto novo e a **Publishable key** (⚙ **Project Settings** › **API Keys**, começa com
   `sb_publishable_`).

O plano gratuito do Supabase permite dois projetos ativos, então o antigo e o novo cabem juntos.

## 2. GitHub: apontar para o cofre novo (~10 min)

Na **sua cópia** do projeto, **Settings** › **Environments** › `producao`:

1. Em **Environment variables**, **Add environment variable**:
   - `V2_SUPABASE_PROJECT_REF` = o Project ID do projeto **antigo** (passo 1.1)
2. Edite a variável `SUPABASE_PROJECT_REF` e troque pelo Project ID do projeto **novo**.
3. Em **Environment secrets**, edite `SUPABASE_DB_PASSWORD` e troque pela senha do banco **novo**.

O `SUPABASE_ACCESS_TOKEN` continua o mesmo, desde que ele tenha acesso aos dois projetos. Se o antigo estiver em outra
conta ou organização do Supabase (o passo 7 avisa: “O token não tem acesso ao banco ANTIGO”), gere um Access Token na
conta dona do projeto antigo (sua foto › **Account preferences** › **Access Tokens**) e salve como secret
`V2_SUPABASE_ACCESS_TOKEN` no mesmo environment.

## 3. Publicar a v3 no cofre novo (~5 min)

**Actions** › **Supabase — publicar backend** › **Run workflow**, na branch `main`. Abra a execução e confira o job
**deploy (producao)** verde. Se aparecer “Este banco ainda é da versão 2”, a troca do passo 2 não foi salva: confira
`SUPABASE_PROJECT_REF`.

## 4. Seu login no cofre novo (~10 min)

No projeto **novo** do Supabase:

1. **Authentication** › **Sign In / Providers**: mantenha e-mail/senha ligado, desligue **Allow new users to sign up** e
   o login anônimo e salve. Se houver “Minimum password length”, coloque 12.
2. **Authentication** › **Users** › **Add user** › **Create new user**: o seu e-mail, uma senha com 12 caracteres ou
   mais, marque **Auto Confirm User**. Abra o usuário e copie o **User UID**.
3. **SQL Editor** › **+ New query**, cole trocando os dois valores e clique em **Run**:

   ```sql
   insert into config.profiles (id, email)
   values ('COLE_O_USER_UID', 'SEU_EMAIL');
   ```

   A resposta esperada é “Success. No rows returned”.

## 5. Vercel: o app no cofre novo (~10 min)

1. No projeto da Vercel, **Settings** › **Environment Variables**, edite as duas variáveis com os dados do projeto
   **novo**:
   - `VITE_SUPABASE_URL` = `https://PROJECT_ID_NOVO.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = a Publishable key nova
2. **Deployments** › no deploy mais recente, **⋯** › **Redeploy**. Espere uns 3 minutos.
3. No Supabase **novo**, **Authentication** › **URL Configuration**: cole o endereço do app (com `https://`) em
   **Site URL** e em **Redirect URLs**.

## 6. Entrar e reconectar os bancos (~15 min + espera)

1. Abra o app e entre com o e-mail e a senha do passo 4.
2. **Conexões** › **Conectar ao Pluggy**: cole o **Client ID** e o **Client Secret** do
   [painel do Pluggy](https://dashboard.pluggy.ai) (os mesmos de antes) › **Testar e salvar**.
3. **Conectar instituição** para cada banco.
4. Espere a primeira sincronização de todos os bancos terminar (a tela de Conexões mostra cada um).
5. No card **Atualização automática**, toque em **Ligar** e, se aparecer o passo a passo, cadastre o webhook no
   [painel do Pluggy](https://dashboard.pluggy.ai) (aplicação › **Webhooks**) com o endereço, o evento **all** e o
   cabeçalho que o card mostra.

## 7. Trazer os dados da v2 (~5 min)

**Actions** › **Virada para a v3 — trazer os dados** › **Run workflow**, com o environment `producao` e o modo
`trazer`. Ao terminar, o resumo da execução mostra quantas coisas vieram.

Se algum banco terminou de sincronizar só depois, rode de novo com o modo `completar`. Ele nunca passa por cima do que
você já decidiu na v3, mas recria regra, meta ou categoria da v2 que você tenha apagado nesse meio-tempo.

Se der ✗ vermelho, a mensagem diz qual passo falta (login, sincronização ou variável).

## 8. Conferir

- **Conexões** › **Dados trazidos da versão anterior**: diferenças mês a mês e o motivo de cada uma.
- **Visão geral**, **Orçamentos** e **Cartões**: os números devem bater com o que você esperava.
- **Revisão**: a v3 separa **Pendências** (o que só você pode decidir) de **Sugestões** (o que o app propõe).

Depois de uma ou duas semanas usando a v3 sem problema, você pode pausar o projeto antigo no Supabase. Não apague antes
disso.

## Travei

Abra uma dúvida em **Issues** do projeto original descrevendo o passo e a mensagem de erro, sem dados bancários, CPF,
e-mail, senhas, chaves ou capturas de dados reais.
