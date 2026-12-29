# Cordas no ar

Instrumento musical tocado no ar, na frente da câmera. Funciona no navegador do PC e do celular.

**Tocar agora: https://emanuellucas10.github.io/cordas-no-ar/**

| Gesto | O que faz |
| --- | --- |
| Pinça com as duas mãos | Cria uma corda; solte e ela fica no ar |
| Dedo cruza a corda | Toca; mais rápido = mais forte e brilhante |
| Pinça na ponta | Estica a corda: longa = grave, curta = aguda |
| Juntar as pontas e soltar | Apaga a corda |
| Encostar as palmas | Reinicia, apagando todas as cordas |
| Inclinar a mão aberta | Abre o eco |
| Fechar o punho | Abafa o som enquanto estiver fechado |

No teclado: Backspace apaga a última corda, C limpa tudo, F abre em tela cheia, A abre os ajustes.

Nos **Ajustes**: seis escalas, cinco timbres, afinações prontas, batida com ajuste dos toques ao ritmo, nota contínua e modo leve para aparelhos lentos. O site pode ser instalado como app e funciona sem internet depois do primeiro uso.

A imagem da câmera é processada no próprio aparelho e não é enviada para lugar nenhum.

## Como funciona

- **Mãos:** MediaPipe Hand Landmarker, 21 pontos por mão (`public/hands.js`)
- **Cordas e toques:** o comprimento escolhe uma de 24 notas, de C2 a G6, na escala C, D, E♭, G, A♭ (`public/strings.js`, `public/music.js`)
- **Som:** sem samples; cada corda é sintetizada com Karplus-Strong num AudioWorklet (`public/ks-worklet.js`)
- **Sino:** a exceção ao Karplus-Strong; usa síntese aditiva, no mesmo worklet
- **Batida, eco e reverberação:** `public/audio.js`, também sem samples
- **Uso offline:** `public/sw.js`. Ao atualizar o MediaPipe, mude o nome do cache `MODEL`
- **Imagem:** Canvas 2D (`public/draw.js`)

## Rodar no computador

Com o [Node.js](https://nodejs.org) instalado, abra `Iniciar.bat` no Windows ou rode `node server.js` e acesse http://localhost:5188. Não há dependências para instalar.

Cada push na `main` publica a pasta `public/` no GitHub Pages.

## Créditos

Ideia original: vídeo de yurii17k. `public/vendor/` contém o MediaPipe, do Google, sob a licença Apache 2.0.
