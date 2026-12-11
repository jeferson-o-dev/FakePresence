# FakePresence

Programa pra personalizar o status do Discord (o "Jogando..." que aparece no perfil). Dá pra escolher o jogo, os textos, o tempo, o grupo, as imagens e os botões.

Ele usa o Rich Presence do Discord, o mesmo que os jogos usam. Não pede senha nem token.

## Requisitos

- Node.js 18 ou mais novo
- Discord instalado no PC (o do navegador não funciona)

Não precisa instalar mais nada.

## Como usar

1. Abre o Discord.
2. Roda o `iniciar.bat` (ou `node server.js` no terminal). Vai abrir uma página no navegador.
3. Procura o jogo na busca ou cola o Application ID de um aplicativo seu.
4. Preenche o que quiser e clica em **Iniciar / Atualizar**.
5. Pra tirar o status, clica em **Parar** ou fecha a janela.

## O que dá pra personalizar

- Jogo (nome e ícone)
- Tipo: jogando, ouvindo, assistindo ou competindo
- Duas linhas de texto
- Grupo, tipo "3 de 4"
- Tempo, subindo ou em contagem regressiva (`mm:ss`)
- Imagem grande e pequena
- Até 2 botões com link
- Presets pra salvar suas configurações

## Application ID

O nome do jogo vem do Application ID, então não dá pra digitar qualquer nome direto. Tem duas formas de conseguir um:

- Criar um aplicativo em [discord.com/developers/applications](https://discord.com/developers/applications) com o nome que quiser. O ícone dele vira a imagem grande.
- Usar o ID de um jogo real pela busca do programa. Aparece o nome e o ícone oficiais.

## Observações

- Os botões não aparecem no seu próprio perfil, só pros outros.
- O botão "Pedir para entrar" não dá pra simular.
