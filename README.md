# 🎙️ Transcritor de Áudio

Site que transcreve áudio e vídeo usando o [Whisper](https://github.com/openai/whisper) direto no navegador, via [Transformers.js](https://huggingface.co/docs/transformers.js). Nenhum arquivo é enviado para servidor.

## Recursos
- Arrastar arquivo ou gravar do microfone
- Modelos Tiny / Base / Small
- Português e outros idiomas (ou detecção automática)
- Marcação de tempo, copiar, baixar `.txt` e legenda `.srt`
- Usa a GPU (WebGPU) no Chrome/Edge quando disponível

## Publicar no GitHub Pages
1. Suba esta pasta para um repositório no GitHub.
2. Em **Settings → Pages**, escolha *Deploy from a branch*, branch `main`, pasta `/ (root)`.
3. O site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

## Rodar localmente
Precisa de um servidor (abrir o `index.html` direto não funciona por causa do Web Worker):

```
python -m http.server 8000
```
e abra http://localhost:8000
