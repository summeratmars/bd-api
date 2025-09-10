import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { safeQuery } from '../config/db.js';

const JWT_SECRET = process.env.JWT_SECRET;
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);
const ENABLE_AUTH_DEBUG = process.env.AUTH_DEBUG === '1';

function dbg(...a) {
  if (ENABLE_AUTH_DEBUG) console.log('[AUTH]', ...a);
}

function mapTipoToRol(idtipo) {
  switch (Number(idtipo)) {
    case 1: return 'admin';
    case 2: return 'vendedor';
    case 3: return 'cajero';
    default: return 'user';
  }
}

function detectPasswordFormat(stored) {
  if (!stored) return 'unknown';
  if (stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$2y$')) return 'bcrypt';
  if (/^[a-f0-9]{32}$/i.test(stored)) return 'md5';
  return 'plain';
}

async function upgradeToBcryptIfNeeded(userRow, providedPassword) {
  const format = detectPasswordFormat(userRow.password);
  if (format === 'bcrypt') return;
  try {
    const newHash = await bcrypt.hash(providedPassword, BCRYPT_ROUNDS);
    await safeQuery(
      'UPDATE usuario SET password=?, f_update=NOW() WHERE uuid_usuario=?',
      [newHash, userRow.uuid_usuario],
      { label: 'upgradeToBcrypt' }
    );
    dbg('Password migrado a bcrypt para', userRow.uuid_usuario);
  } catch (e) {
    console.warn('[AUTH] No se pudo migrar password:', e.message);
  }
}

export async function login(req, res) {
  const debugInfo = {};
  try {
    dbg('>>> Inicio login');
    if (!JWT_SECRET) {
      return res.status(500).json({ error: 'Config faltante JWT_SECRET' });
    }

    if (!req.body) {
      debugInfo.bodyType = typeof req.body;
      return res.status(400).json({
        error: 'Cuerpo (body) vacío o sin parsear',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    let { username, password } = req.body || {};
    debugInfo.rawBodyKeys = Object.keys(req.body || {});
    debugInfo.incoming = { username, passwordLen: password ? String(password).length : 0 };

    if (!username || !password) {
      return res.status(400).json({
        error: 'Usuario y password requeridos',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    username = String(username).trim();
    password = String(password);

    debugInfo.normalized = { username, passwordLen: password.length };

    // Bloque aislado de DB
    let rows;
    try {
      rows = await safeQuery(
        'SELECT uuid_usuario, username, password, idtipo_usuario, is_active FROM usuario WHERE username=? LIMIT 1',
        [username],
        { label: 'auth_login_select' }
      );
    } catch (dbErr) {
      console.error('[AUTH][DB] Error consulta:', dbErr);
      return res.status(500).json({
        error: 'Error DB',
        ...(ENABLE_AUTH_DEBUG ? {
          detail: dbErr.message,
          code: dbErr.code,
          errno: dbErr.errno,
          sqlState: dbErr.sqlState,
          debug: debugInfo
        } : {})
      });
    }

    debugInfo.rowsLength = rows.length;

    if (!rows.length) {
      dbg('Usuario no encontrado:', username);
      return res.status(401).json({
        error: 'Credenciales inválidas',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    const user = rows[0];
    debugInfo.userRow = {
      uuid_usuario: user.uuid_usuario,
      idtipo_usuario: user.idtipo_usuario,
      is_active: user.is_active,
      passLen: user.password ? user.password.length : null
    };

    if (Number(user.is_active) !== 1) {
      return res.status(403).json({
        error: 'Usuario inactivo',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    const stored = user.password;
    const format = detectPasswordFormat(stored);
    debugInfo.passFormat = format;

    let ok = false;
    if (format === 'bcrypt') {
      try {
        ok = await bcrypt.compare(password, stored);
      } catch (e) {
        console.error('[AUTH] Error bcrypt.compare:', e);
        return res.status(500).json({
          error: 'Error comparando password',
          ...(ENABLE_AUTH_DEBUG ? { detail: e.message, debug: debugInfo } : {})
        });
      }
    } else if (format === 'md5') {
      const md5 = crypto.createHash('md5').update(password, 'utf8').digest('hex');
      ok = (md5 === stored.toLowerCase());
    } else if (format === 'plain') {
      ok = (password === stored);
    } else {
      return res.status(500).json({
        error: 'Formato de password desconocido',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    debugInfo.passwordMatch = ok;

    if (!ok) {
      return res.status(401).json({
        error: 'Credenciales inválidas',
        ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
      });
    }

    if (format !== 'bcrypt') {
      upgradeToBcryptIfNeeded(user, password).catch(() => {});
    }

    const rol = mapTipoToRol(user.idtipo_usuario);
    const payload = {
      sub: user.uuid_usuario,
      uuid_usuario: user.uuid_usuario,
      username: user.username,
      rol
    };

    let token;
    try {
      token = jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });
    } catch (jwtErr) {
      console.error('[AUTH] jwt.sign error:', jwtErr);
      return res.status(500).json({
        error: 'Error token',
        ...(ENABLE_AUTH_DEBUG ? { detail: jwtErr.message, debug: debugInfo } : {})
      });
    }

    dbg('Login OK', { uuid: user.uuid_usuario, rol });

    return res.json({
      ok: true,
      token,
      usuario: {
        uuid_usuario: user.uuid_usuario,
        username: user.username,
        rol
      },
      ...(ENABLE_AUTH_DEBUG ? { debug: debugInfo } : {})
    });

  } catch (e) {
    console.error('[AUTH][login] Excepción:', e);
    return res.status(500).json({
      error: 'Error interno',
      ...(ENABLE_AUTH_DEBUG ? { detail: e.message, stack: e.stack, debug: debugInfo } : {})
    });
  }
}

export function debugToken(req, res) {
  try {
    const h = req.headers.authorization || '';
    const [, raw] = h.split(' ');
    if (!raw) return res.status(400).json({ error: 'Falta token' });
    const decoded = jwt.decode(raw, { complete: true });
    res.json({ decoded });
  } catch (e) {
    res.status(400).json({ error: 'Token inválido' });
  }
}