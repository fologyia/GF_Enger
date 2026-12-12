# Troca da VPS para contas por pessoa

## Antes da atualização

1. No Studio em uso, abra **Projetos** e exporte cada projeto com **Exportar**. Guarde os
   arquivos `.gbenger.json` fora do servidor e do repositório.
2. Confira a quantidade de arquivos e se cada um tem `formato` igual a
   `gbenger-studio/projeto/v1`. Guarde também uma cópia dos dados da instalação. Combine a
   pausa de edição depois da última exportação para que a restauração corresponda a essa
   revisão dos projetos.
3. A atualização da VPS depende do «sim» do usuário. O ativador copia os dados existentes
   antes da troca. Em uma instalação SQLite anterior às contas, também exporta os projetos
   de novo com o serviço parado, valida os pacotes na versão nova e guarda os arquivos em
   `/var/backups/gbenger/<release>/projetos/`. A regra 8 guarda o banco de estrutura antiga em
   `descartados/` e abre um banco novo.

## Depois da atualização autorizada

1. Crie a primeira conta administrativa pelo terminal da VPS. A senha é lida duas vezes sem
   eco pelo script. Use o endereço de e-mail do administrador no comando.

   ```sh
   cd /opt/gbenger/app/backend
   runuser -u gbenger -- .venv/bin/python ../scripts/criar_conta.py \
     --dados /var/lib/gbenger --email admin@example.invalid
   ```

   Esse comando aponta para o SQLite usado pelo serviço. Para uma instalação configurada
   com PostgreSQL, use um banco novo para a A3 e passe também `--postgresql`, com a mesma
   `GBENGER_DATABASE_URL` do serviço.
2. Abra o endereço HTTPS do Studio e entre com essa conta. Em **Projetos → Importar**,
   importe os arquivos exportados. Cada importação cria um projeto cujo dono é a conta
   que fez a importação, com os documentos e registros que vieram no pacote.
3. Compare a lista restaurada com a lista de exportação. Abra os documentos dependentes
   de seções e confira um memorial. Use **Configurações → Administração** para criar as
   demais contas e preencher o quadro de módulos. A política começa em **Todos**. Ative
   **Por conta** para aplicar as marcações do quadro.
4. Guarde os arquivos de projeto e a cópia do banco anterior até conferir a restauração.
   A unidade já instalada pode passar `--senha-arquivo` na troca. O argumento ainda é
   aceito pelo lançador online e o conteúdo do arquivo deixou de ser usado.
