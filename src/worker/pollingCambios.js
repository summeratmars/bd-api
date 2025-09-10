import { pool } from '../config/db.js';
import { io } from '../server.js';

let lastTs = new Date(0);
let lastId = 0;
let running = false;

export function startPolling(intervalMs = 1500) {
  const loop = async () => {
    if (running) return;
    running = true;
    try {
      const [rows] = await pool.query(
        `SELECT id_stock, uuid_producto, existencia, fecha_actualizacion
         FROM producto_stock
         WHERE (fecha_actualizacion > ?)
            OR (fecha_actualizacion = ? AND id_stock > ?)
         ORDER BY fecha_actualizacion ASC, id_stock ASC
         LIMIT 300`,
        [lastTs, lastTs, lastId]
      );
      if (rows.length) {
        for (const r of rows) {
          io.emit('stock_actualizado', {
            uuid_producto: r.uuid_producto,
            existencia: r.existencia
          });
        }
        const ult = rows[rows.length - 1];
        lastTs = ult.fecha_actualizacion;
        lastId = ult.id_stock;
      }
    } catch (e) {
      console.error('Polling error', e);
    } finally {
      running = false;
      setTimeout(loop, intervalMs);
    }
  };
  loop();
}