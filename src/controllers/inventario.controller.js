import { pool } from '../config/db.js';
import { io } from '../server.js';

export async function ajusteInventario(req, res) {
  const { uuid_producto, delta, existencia_previa, nota } = req.body;

  if (!uuid_producto || !Number.isInteger(delta)) {
    return res.status(400).json({ error: 'uuid_producto y delta (entero) requeridos' });
  }
  if (existencia_previa === undefined) {
    return res.status(400).json({ error: 'existencia_previa requerida' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT existencia, precio_compra, precio_venta FROM producto_stock WHERE uuid_producto=?',
      [uuid_producto]
    );
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    const actual = rows[0];
    const existenciaNum = Number(actual.existencia);

    if (Number(existencia_previa) !== existenciaNum) {
      await conn.rollback();
      return res.status(409).json({
        error: 'Conflicto',
        existencia_actual: existenciaNum
      });
    }

    const nuevaExistencia = existenciaNum + delta;
    if (nuevaExistencia < 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Stock insuficiente' });
    }

    const [upd] = await conn.query(
      'UPDATE producto_stock SET existencia=?, fecha_actualizacion=NOW() WHERE uuid_producto=? AND existencia=?',
      [nuevaExistencia, uuid_producto, existenciaNum]
    );
    if (upd.affectedRows === 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Conflicto (retry)' });
    }

    const tipo = delta >= 0 ? 'ENTRADA' : 'SALIDA';

    await conn.query(
      `INSERT INTO movimientos_api
        (uuid_producto, tipo, delta, existencia_antes, existencia_despues,
         precio_compra, precio_venta, nota, api_usuario_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        uuid_producto,
        tipo,
        delta,
        existenciaNum,
        nuevaExistencia,
        actual.precio_compra,
        actual.precio_venta,
        nota || null,
        req.user?.sub || null
      ]
    );

    await conn.commit();

    const payload = {
      uuid_producto,
      existencia: nuevaExistencia
    };
    io.emit('stock_actualizado', payload);
    res.json({ ok: true, producto: payload });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ error: 'Error interno' });
  } finally {
    conn.release();
  }
}