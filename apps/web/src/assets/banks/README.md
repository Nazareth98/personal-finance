# Logos dos bancos (V3-024)

Um arquivo por banco da tabela `knownBanks` (`packages/domain/src/v3/importing.ts`), com o **id do banco** no nome:
`201.svg` (Itaú), `212.svg` (Nubank), `219.svg` (Caixa) etc. Aceita `.svg`, `.png` ou `.webp`, quadrado, de
preferência 64 × 64 px ou maior.

O app usa a imagem local pelo `bank_id` que a sincronização grava em cada conta (reconhecido pelo nome da conta, já
que pelo MeuPluggy toda conexão é do conector “MeuPluggy”). Sem arquivo, aparece o monograma com o nome do banco.
Banco novo: acrescente em `knownBanks` e coloque o arquivo aqui.

## Origem

Os ícones atuais (`201` a `226`) são os ícones públicos dos conectores de cada banco no Pluggy
(`cdn.pluggy.ai/assets/connector-icons/<id>.svg`), baixados uma vez em 07/12/2026 e conferidos: SVG puro, sem script nem
referência externa. São marcas dos bancos, usadas só para identificar a conta. O avatar mostra a imagem sobre o token
`bg-logo` (branco nos dois temas), para marcas escuras aparecerem no tema escuro.
