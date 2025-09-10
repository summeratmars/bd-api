import { pool } from '../config/db.js';
import { io } from '../server.js';

let running = false;

export function startCambiosWorker(intervalMs = 1500) {
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const [rows] = await pool.query(
        'SELECT id, uuid_producto, existencia_nueva FROM cambios_inventario_api WHERE procesado=0 ORDER BY id ASC LIMIT 100'
      );
      if (!rows.length) { running = false; return; }
      const ids = rows.map(r => r.id);
      for (const r of rows) {
        io.emit('stock_actualizado', {
          uuid_producto: r.uuid_producto,
          existencia: r.existencia_nueva
        });
      }
      await pool.query(
        `UPDATE cambios_inventario_api SET procesado=1 WHERE id IN (${ids.map(()=>'?').join(',')})`,
        ids
      );
    } catch (e) {
      console.error('Worker cambios error', e);
    } finally {
      running = false;
    }
  }, intervalMs);
}