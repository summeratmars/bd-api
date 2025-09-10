import mysql from 'mysql2/promise';

// Fallback performance: evita ReferenceError si algo raro pasa
let perf = globalThis.performance;
if (!perf || typeof perf.now !== 'function') {
  try {
    const { performance } = await import('node:perf_hooks');
    perf = performance;
  } catch {
    perf = { now: () => Date.now() };
  }
}

/**
 * ============================================================================
 * CONFIGURACIÓN DEL POOL
 * ============================================================================
 */
const {
  DB_HOST = 'localhost',
  DB_PORT = '3306',
  DB_USER,
  DB_PASSWORD,
  DB_NAME,
  DB_CONN_LIMIT,
  DB_TIMEZONE = 'Z',
  DB_LOG_QUERIES,
  DB_LOG_SLOW_MS,
  DB_STRICT_ENV,
  DB_CONNECT_TIMEOUT = '10000',    // ms
  DB_ACQUIRE_TIMEOUT = '10000',    // ms (mysql2 no usa acquireTimeout igual que mysql, pero lo dejamos)
  DB_CONN_IDLE_VALIDATE = '0'      // si '1', validamos conexiones antes de usarlas
} = process.env;

const missing = [];
if (!DB_USER) missing.push('DB_USER');
if (!DB_PASSWORD) missing.push('DB_PASSWORD');
if (!DB_NAME) missing.push('DB_NAME');

if (missing.length) {
  const msg = `Variables de entorno faltantes: ${missing.join(', ')}`;
  if (DB_STRICT_ENV === '1') {
    throw new Error(msg);
  } else {
    console.warn('[DB][WARN]', msg);
  }
}

const poolConfig = {
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: DB_CONN_LIMIT ? Number(DB_CONN_LIMIT) : 10,
  queueLimit: 0,
  dateStrings: true,
  timezone: DB_TIMEZONE,
  connectTimeout: Number(DB_CONNECT_TIMEOUT)
};

export const pool = mysql.createPool(poolConfig);

/**
 * Clasifica errores comunes de MySQL/MariaDB para debugging.
 */
function classifyDbError(err) {
  if (!err || !err.code) return 'unknown';
  switch (err.code) {
    case 'ER_BAD_FIELD_ERROR': return 'bad_field';
    case 'ER_NO_SUCH_TABLE': return 'no_table';
    case 'ER_PARSE_ERROR': return 'syntax';
    case 'PROTOCOL_CONNECTION_LOST': return 'connection_lost';
    case 'ER_LOCK_DEADLOCK': return 'deadlock';
    case 'ER_LOCK_WAIT_TIMEOUT': return 'lock_timeout';
    default: return err.code.toLowerCase();
  }
}

/**
 * safeQuery:
 *  - Log condicional.
 *  - Detección de query lenta.
 *  - Opción de timeout manual (cancelarlo si excede ms).
 */
export async function safeQuery(sql, params = [], options = {}) {
  const {
    timeoutMs,         // Número: si se define, se fuerza timeout manual.
    label              // Texto adicional para logs
  } = options;

  const start = perf.now();
  let timer;
  let finished = false;

  // Validación básica
  if (typeof sql !== 'string') {
    throw new Error('safeQuery: sql debe ser string');
  }

  if (DB_LOG_QUERIES === '1') {
    console.log('[SQL] =>', label ? `[${label}]` : '', sql, params && params.length ? params : '');
  }

  try {
    // Validar conexión si se pidió
    if (DB_CONN_IDLE_VALIDATE === '1') {
      // Simple ping (crea/usa conexión)
      await pool.query('SELECT 1');
    }

    let queryPromise = pool.query(sql, params);

    if (timeoutMs) {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (!finished) {
            reject(new Error(`safeQuery timeout (${timeoutMs} ms) en: ${sql.slice(0, 80)}...`));
          }
        }, timeoutMs);
      });
      queryPromise = Promise.race([queryPromise, timeoutPromise]);
    }

    const [rows] = await queryPromise;
    finished = true;

    const duration = perf.now() - start;
    const slowThreshold = DB_LOG_SLOW_MS ? Number(DB_LOG_SLOW_MS) : null;

    if (slowThreshold && duration >= slowThreshold) {
      console.warn(`[SQL][SLOW] ${duration.toFixed(1)} ms`, sql.slice(0, 120));
    }

    if (DB_LOG_QUERIES === '1') {
      console.log(`[SQL][OK] (${duration.toFixed(1)} ms) filas=${Array.isArray(rows) ? rows.length : 'n/a'}`);
    }

    return rows;
  } catch (err) {
    const duration = perf.now() - start;
    const category = classifyDbError(err);
    console.error('[SQL][ERR]', category, err.message, `(${duration.toFixed(1)} ms)`, sql.slice(0, 140));
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Obtiene una conexión cruda del pool.
 */
export async function getConnection() {
  return pool.getConnection();
}

/**
 * Ejecuta un callback en una transacción. Auto commit/rollback.
 */
export async function withTransaction(fn, { isolation } = {}) {
  const conn = await pool.getConnection();
  try {
    if (isolation) {
      await conn.query(`SET TRANSACTION ISOLATION LEVEL ${isolation}`);
    }
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Health check simple para endpoints /healthz
 */
export async function healthCheck() {
  try {
    const [r] = await pool.query('SELECT 1 AS ok');
    return {
      ok: r && r[0] && r[0].ok === 1,
      time: new Date().toISOString()
    };
  } catch (err) {
    return {
      ok: false,
      error: err.message
    };
  }
}

// Test inicial
(async () => {
  try {
    const [r] = await pool.query('SELECT 1 AS ok');
    console.log(`[DB] Conexión OK (SELECT 1 = ${r[0].ok}) host=${DB_HOST} db=${DB_NAME} limit=${poolConfig.connectionLimit}`);
  } catch (e) {
    console.error('[DB] Error inicializando conexión:', e.message);
  }
})();

let shuttingDown = false;
async function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    console.log('\n[DB] Cerrando pool...');
    await pool.end();
    console.log('[DB] Pool cerrado correctamente.');
    process.exit(0);
  } catch (e) {
    console.error('[DB] Error cerrando pool:', e.message);
    process.exit(1);
  }
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);