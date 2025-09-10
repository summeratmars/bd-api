// Archivo compatibilidad para no romper imports antiguos.
// Re-exporta tanto default como named.
export { pool as default, pool } from '../config/db.js';