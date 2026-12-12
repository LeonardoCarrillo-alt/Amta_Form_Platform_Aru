/**
 * Puente de login real con Google para la demo local (sin Cognito ni AWS).
 *
 * - Redirige a Google OAuth (`/auth/google`).
 * - Recibe el callback, intercambia el `code` y valida el ID token con Google.
 * - Crea una sesión local (cookie HttpOnly) y expone `/auth/session`.
 * - Inyecta `x-local-sub` y `x-local-groups` hacia SAM Local.
 *
 * Solo se usa en `scripts/local`. En producción el login lo hace Cognito.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_PATH = path.join(DIR, 'google-oauth.local.json');
const SESSION_COOKIE = 'aru_local_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

function normalizeList(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

export function loadGoogleOAuthConfig(configPath = process.env.ARU_GOOGLE_OAUTH_CONFIG || DEFAULT_CONFIG_PATH) {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn(`No se pudo leer ${configPath}: ${error.message}`);
    }
  }

  return {
    clientId: process.env.GOOGLE_CLIENT_ID || file.clientId || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || file.clientSecret || '',
    redirectUri: process.env.ARU_GOOGLE_REDIRECT_URI || file.redirectUri || '',
    admins: normalizeList(process.env.ARU_LOCAL_ADMINS || file.admins),
    reviewers: normalizeList(process.env.ARU_LOCAL_REVIEWERS || file.reviewers),
    requireSession: file.requireSession !== false,
    configPath,
  };
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

export function createLocalGoogleAuth(config, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const sessions = new Map();
  const states = new Map();
  const enabled = Boolean(config.clientId && config.clientSecret);

  function prune() {
    const now = Date.now();
    for (const [key, value] of sessions) if (value.expiresAt < now) sessions.delete(key);
    for (const [key, value] of states) if (value.expiresAt < now) states.delete(key);
  }

  function sessionFor(req) {
    const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const session = id ? sessions.get(id) : undefined;
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      sessions.delete(id);
      return null;
    }
    return session;
  }

  function groupsFor(email) {
    const isAdmin = config.admins.includes(email);
    const isReviewer = isAdmin || config.reviewers.includes(email);
    return [
      'Collaborators',
      ...(isReviewer ? ['Reviewers'] : []),
      ...(isAdmin ? ['Admins'] : []),
    ];
  }

  function cors(req, res) {
    const origin = req.headers.origin;
    if (origin === 'http://127.0.0.1:5173' || origin === 'http://localhost:5173') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
  }

  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  function redirect(res, location) {
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
    res.end();
  }

  function redirectError(res, motivo) {
    redirect(res, `/?auth=error&motivo=${encodeURIComponent(motivo)}`);
  }

  async function exchangeCode(code, redirectUri) {
    const response = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`token ${response.status}: ${detail.slice(0, 200)}`);
    }
    return response.json();
  }

  async function verifyIdToken(idToken) {
    const response = await fetchImpl(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
    );
    if (!response.ok) throw new Error(`tokeninfo ${response.status}`);
    const info = await response.json();
    if (info.aud !== config.clientId) throw new Error('audiencia inválida');
    if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
      throw new Error('emisor inválido');
    }
    if (String(info.email_verified) !== 'true') throw new Error('correo no verificado');
    if (!info.sub) throw new Error('token sin sub');
    return info;
  }

  function handleSession(req, res) {
    const session = sessionFor(req);
    if (!session) return json(res, 200, { signedIn: false, groups: [] });
    return json(res, 200, {
      signedIn: true,
      user: { sub: session.sub, email: session.email, name: session.name },
      groups: session.groups,
    });
  }

  async function handleCallback(req, res, url) {
    const state = url.searchParams.get('state') || '';
    const entry = states.get(state);
    states.delete(state);
    if (!entry || entry.expiresAt < Date.now()) return redirectError(res, 'state_invalido');
    if (url.searchParams.get('error')) return redirectError(res, url.searchParams.get('error'));
    const code = url.searchParams.get('code');
    if (!code) return redirectError(res, 'sin_code');

    try {
      const tokens = await exchangeCode(code, entry.redirectUri);
      const info = await verifyIdToken(tokens.id_token);
      const email = String(info.email || '').toLowerCase();
      const id = crypto.randomUUID();
      sessions.set(id, {
        sub: String(info.sub),
        email,
        name: String(info.name || ''),
        groups: groupsFor(email),
        expiresAt: Date.now() + SESSION_TTL_MS,
      });
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
      );
      return redirect(res, '/');
    } catch (error) {
      console.error(`Google OAuth: ${error.message}`);
      return redirectError(res, 'intercambio');
    }
  }

  async function handle(req, res, url) {
    cors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      });
      return res.end();
    }

    prune();
    const pathname = url.pathname;

    if (pathname === '/auth/session' && req.method === 'GET') return handleSession(req, res);

    if (pathname === '/auth/logout' && req.method === 'POST') {
      const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (id) sessions.delete(id);
      res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
      return json(res, 200, { ok: true });
    }

    if (pathname === '/auth/google' && req.method === 'GET') {
      if (!enabled) {
        return json(res, 503, {
          error: 'Google OAuth no está configurado en local.',
          code: 'google_no_configurado',
        });
      }
      const state = crypto.randomUUID();
      const redirectUri = config.redirectUri || `http://${req.headers.host}/auth/google/callback`;
      states.set(state, { redirectUri, expiresAt: Date.now() + STATE_TTL_MS });
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', config.clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid email profile');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('prompt', 'select_account');
      return redirect(res, authUrl.toString());
    }

    if (pathname === '/auth/google/callback' && req.method === 'GET') {
      return handleCallback(req, res, url);
    }

    return json(res, 404, { error: 'Ruta no encontrada.', code: 'ruta_no_encontrada' });
  }

  function injectHeaders(req, headers) {
    const session = sessionFor(req);
    if (!session) return false;
    headers['x-local-sub'] = session.sub;
    headers['x-local-groups'] = session.groups.join(',');
    return true;
  }

  return {
    enabled,
    requireSession: config.requireSession,
    handle,
    injectHeaders,
    sessionFor,
  };
}
