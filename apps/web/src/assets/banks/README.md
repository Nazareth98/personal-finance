# Logos dos bancos (V3-024)

Um arquivo por banco da tabela `knownBanks` (`packages/domain/src/v3/importing.ts`), com o **id do banco** no nome:
`201.svg` (Itaú), `212.svg` (Nubank), `219.svg` (Caixa) etc. Aceita `.svg`, `.png` ou `.webp`, quadrado, de
preferência 64 × 64 px ou maior.

O app usa a imagem local pelo `bank_id` que a sincronização grava em cada conta (reconhecido pelo nome da conta, já
que pelo MeuPluggy toda conexão é do conector “MeuPluggy”). Sem arquivo, aparece o monograma com o nome do banco.
Banco novo: acrescente em `knownBanks` e coloque o arquivo aqui.
