/**
 * Proxy local same-origin para Aru.
 *
 * - Sirve el frontend Vite en http://127.0.0.1:8080
 * - Reenvía /batches, /responses, /me, /review, /admin, etc. a SAM Local
 * - Evita problemas de CORS en desarrollo sin modificar el frontend
 *
 * Uso:
 *   node scripts/local/dev-proxy.mjs
 */

import http from 'node:http';
import net from 'node:net';
import { createLocalGoogleAuth, loadGoogleOAuthConfig } from './local-google-auth.mjs';

const googleAuth = createLocalGoogleAuth(loadGoogleOAuthConfig());

const PORT = Number(process.env.LOCAL_PROXY_PORT || 8080);
const FRONTEND_TARGET = new URL(process.env.FRONTEND_TARGET || 'http://127.0.0.1:5173');
const API_TARGET = new URL(process.env.API_TARGET || 'http://127.0.0.1:3000');

const API_PREFIX = '/api';

function apiPath(pathname) {
  if (pathname === API_PREFIX) return '/';
  if (pathname.startsWith(`${API_PREFIX}/`)) return pathname.slice(API_PREFIX.length);
  return null;
}

function proxyHttp(req, res) {
  const url = new URL(req.url, 'http://localhost');

  // Login real con Google para la demo local; no aplica en producción.
  if (url.pathname.startsWith('/auth/')) {
    void googleAuth.handle(req, res, url);
    return;
  }

  const forwardedApiPath = apiPath(url.pathname);
  const target = forwardedApiPath !== null ? API_TARGET : FRONTEND_TARGET;
  const headers = { ...req.headers, host: target.host };
  const upstreamPath = forwardedApiPath !== null ? `${forwardedApiPath}${url.search}` : req.url;

  if (forwardedApiPath !== null) {
    const hasSession = googleAuth.injectHeaders(req, headers);
    // En modo local-google se exige sesión. El modo local clásico envía sus
    // propias cabeceras x-local-* y sigue funcionando sin Google.
    if (googleAuth.enabled && googleAuth.requireSession && !hasSession && !req.headers['x-local-sub']) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'No autenticado.', code: 'no_autenticado' }));
      return;
    }
  }

  // SAM Local decodifica el body como UTF-8: los archivos XLSX (binarios) se
  // corrompen antes de llegar a la Lambda. Se reenvían como base64 y la API
  // los decodifica al leer el multipart.
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  const esMultipartApi = forwardedApiPath !== null && contentType.startsWith('multipart/form-data');

  const enviar = (payload) => {
    if (payload) {
      headers['x-aru-body-encoding'] = 'base64';
      headers['content-length'] = String(payload.length);
    }
    const upstream = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: upstreamPath,
        method: req.method,
        headers,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );
    upstream.on('error', (error) => {
      console.error(`proxy error -> ${target.host}: ${error.message}`);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      res.end(JSON.stringify({ error: 'proxy_local', code: 'proxy_local' }));
    });
    if (payload) {
      upstream.end(payload);
    } else {
      req.pipe(upstream);
    }
  };

  if (esMultipartApi) {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => enviar(Buffer.concat(chunks).toString('base64')));
  } else {
    enviar();
  }
}

const server = http.createServer(proxyHttp);

// HMR de Vite (WebSocket) hacia el frontend.
server.on('upgrade', (req, socket, head) => {
  const target = FRONTEND_TARGET;
  const upstream = net.connect(Number(target.port || 80), target.hostname, () => {
    const headers = Object.entries(req.headers)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\r\n');
    upstream.write(
      `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${headers}\r\n\r\n`,
    );
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Aru local: http://127.0.0.1:${PORT}`);
  console.log(`  frontend -> ${FRONTEND_TARGET.origin}`);
  console.log(`  API      -> ${API_TARGET.origin}`);
  console.log(
    `  Google   -> ${googleAuth.enabled ? 'configurado' : 'no configurado (scripts/local/google-oauth.example.json)'}`,
  );
});
