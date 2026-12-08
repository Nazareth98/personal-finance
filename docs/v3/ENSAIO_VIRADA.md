# Ensaio da virada (antes do merge na `main`)

Objetivo: provar, na instância original, que o workflow **Virada para a v3 — trazer os dados** lê o banco da v2 e grava
no da v3 pela API do Supabase, **sem mudar nada**: modo `conferir` (exporta e guarda; não aplica). A aplicação em si
já foi provada na fase 4, quando a sua instância foi migrada.

Tempo: ~10 minutos. Nada aqui toca o banco da v2 além de leitura.

## Quem faz o quê

### 1. Você: cadastrar o banco antigo (GitHub, ~2 min)

No repositório original: **Settings** › **Environments** › `v3` › **Environment variables** › **Add environment
variable**:

- `V2_SUPABASE_PROJECT_REF` = Project ID do projeto Supabase **da v2** (⚙ **Project Settings** › **General** no projeto
  antigo).

O secret `SUPABASE_ACCESS_TOKEN` do environment `v3` precisa enxergar os dois projetos (mesma conta Supabase). Se o da
v2 estiver em outra conta, adicione também o secret `V2_SUPABASE_ACCESS_TOKEN` com um token dela.

### 2. Claude: rodar o ensaio (~5 min)

Peça numa sessão: “rode o ensaio da virada”. Como o botão **Run workflow** só aparece para workflows que já estão na
`main`, o ensaio usa um gatilho **temporário** na `v3`:

1. Acrescentar ao `virada-v3.yml` um `push` na branch `v3` (só quando o próprio arquivo muda e só no repositório
   original), com environment `v3` e modo `conferir` fixos para esse gatilho.
2. Fazer o push e acompanhar a execução.
3. Remover o gatilho temporário no commit seguinte.

### 3. O que conferir na execução

- **Conferir os dois bancos**: verde (o antigo é v2, o novo é v3, um único dono).
- **Exportar da v2 (só leitura)**: verde, com o tamanho em bytes no log (esperado: algumas centenas de KB no máximo).
- **Guardar e aplicar na v3**: aviso “Modo conferir: exportado e guardado, nada aplicado”.
- **Resumo**: “Virada para a v3 (conferir)” com `conferido_sem_aplicar = 1`.
- Em nenhum passo o log mostra nomes, descrições ou valores.

### 4. Se algo falhar

| Mensagem | Causa provável |
| --- | --- |
| Faltando no environment: V2_SUPABASE_PROJECT_REF | Passo 1 não salvo, ou salvo no environment errado |
| O token não tem acesso ao banco ANTIGO (HTTP 401/403) | O token do environment não enxerga o projeto da v2: gere um na conta dona dele e salve como secret `V2_SUPABASE_ACCESS_TOKEN` |
| O banco antigo não é da versão 2 | `V2_SUPABASE_PROJECT_REF` aponta para o projeto da v3 |
| A consulta falhou (HTTP 413 ou tempo esgotado) | Exportação grande demais para uma chamada: dividir a exportação (ajuste no workflow) |

O registro guardado pelo modo `conferir` fica em `ops.v2_imports` sem `applied_at`; não aparece no app e pode ficar.

## Depois do ensaio

Segue o checklist “Antes do merge na `main`” em [`MIGRACAO.md`](MIGRACAO.md#antes-do-merge-na-main-quem-mantém-o-projeto).
