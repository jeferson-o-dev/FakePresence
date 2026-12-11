# FakePresence

Programa pra personalizar o status do Discord (aquele "Jogando..." que aparece no perfil). Dá pra escolher o jogo, o texto, o tempo, o grupo, as imagens e os botões.

Ele usa o Rich Presence do Discord, o mesmo que os jogos usam. Não pede senha nem token.

O que precisa:
Node.js 18 ou mais novo e o Discord instalado no PC (o do navegador não funciona). Não precisa instalar mais nada.

Como usar:
1. Abre o Discord.
2. Roda o iniciar.bat (ou "node server.js" no terminal). Vai abrir uma página no navegador.
3. Procura o jogo na busca e clica nele, ou cola o Application ID de um aplicativo seu.
4. Preenche o que quiser e clica em Iniciar / Atualizar.
5. Pra tirar o status é só clicar em Parar ou fechar a janela do programa.

Campos:
- Application ID: define qual jogo aparece (nome e ícone)
- Tipo: jogando, ouvindo, assistindo ou competindo
- Linha 1 e linha 2: os textos embaixo do nome do jogo
- Grupo: mostra tipo "3 de 4" do lado da linha 2
- Tempo: cronômetro subindo ou contagem regressiva, no formato mm:ss ou h:mm:ss
- Imagens: nome de uma imagem do aplicativo ou link direto (https)
- Botões: até 2, com texto e link
- Presets: salva configurações pra usar depois

Como funciona:
O Discord abre um canal local no PC (named pipe, discord-ipc-0 até 9). O programa conecta nele, diz qual Application ID está usando e manda o status em JSON. O server.js também abre uma página local em 127.0.0.1:3737, que é a interface. O tempo é calculado como "agora menos o valor que você colocou", por isso o cronômetro volta pro valor inicial toda vez que clica em Atualizar.

Sobre o Application ID:
O nome do jogo vem dele, não dá pra digitar qualquer nome. Tem duas formas de conseguir um:
- criar um aplicativo em discord.com/developers/applications com o nome que quiser. O ícone do aplicativo vira a imagem grande, e dá pra mandar outras em Rich Presence > Art Assets
- usar um jogo da lista pública do Discord pela busca do programa. Aparece o nome e o ícone oficiais, e imagens extras só funcionam por link

Observações:
- os botões não aparecem no seu próprio perfil, só pros outros
- o botão "Pedir para entrar" não dá pra simular
- usar o ID de um jogo real mostra uma atividade que você não tá fazendo. O Discord não bloqueia, mas não é um uso previsto e pode parar de funcionar

Arquivos:
- server.js: conexão com o Discord e servidor local
- index.html: a interface
- presets.json: presets salvos
- iniciar.bat: atalho pra iniciar no Windows
