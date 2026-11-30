-- Parcelas do Itau chegam com o "NN/MM" colado ao nome ("LOJA*X01/10"). A chave do grupo de parcelas so tirava
-- o "NN/MM" precedido de espaco, entao cada parcela virava um grupo proprio e projetava as seguintes de novo:
-- previsoes duplicadas nas faturas futuras. O codigo novo agrupa certo; aqui saem as linhas com a chave antiga
-- (descricao terminando em NN/MM antes de ":total:valor"). A proxima sincronizacao recria parcelas e previsoes,
-- porque o cartao sempre busca o historico inteiro. card_installments e derivada: nada digitado pelo usuario se perde.
delete from public.card_installments
where purchase_group_key ~ '[0-9]{1,3}[[:space:]]*/[[:space:]]*[0-9]{1,3}:[0-9]+:[0-9]+$';
