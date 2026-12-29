// Servidor estático mínimo: câmera e AudioWorklet exigem http://localhost, não file://
const http = require('http'), fs = require('fs'), path = require('path');
const { exec } = require('child_process');

const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 5188;
const URL_ = `http://localhost:${PORT}`;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const openBrowser = () => process.argv.includes('--open') && exec(`start "" "${URL_}"`);

http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400).end(); return; }
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('404'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size, 'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}).on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`A porta ${PORT} já está em uso; provavelmente o instrumento já está aberto.`);
  openBrowser();
}).listen(PORT, 'localhost', () => {
  console.log(`Cordas no ar: ${URL_}  (feche esta janela para parar)`);
  openBrowser();
});
