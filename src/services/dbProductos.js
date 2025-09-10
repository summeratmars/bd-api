import { pool } from '../config/db.js';

export async function listarProductos({ limit = 200, offset = 0, search }) {
  const params = [];
  let where = '1=1';
  if (search) {
    where += ' AND (p.cbarras LIKE ? OR p.nombre_producto LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  params.push(limit, offset);

  const [rows] = await pool.query(
    `SELECT 
       p.idproducto,
       p.uuid_producto,
       p.cbarras,
       p.nombre_producto,
       ps.id_stock,
       ps.existencia,
       ps.precio_compra,
       ps.precio_venta,
       ps.fecha_actualizacion
     FROM producto p
     JOIN producto_stock ps ON ps.uuid_producto = p.uuid_producto
     WHERE ${where}
     ORDER BY p.idproducto DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows;
}

export async function obtenerProducto(uuid_producto) {
  const [rows] = await pool.query(
    `SELECT 
       p.idproducto,
       p.uuid_producto,
       p.cbarras,
       p.nombre_producto,
       ps.id_stock,
       ps.existencia,
       ps.precio_compra,
       ps.precio_venta,
       ps.fecha_actualizacion
     FROM producto p
     JOIN producto_stock ps ON ps.uuid_producto = p.uuid_producto
     WHERE p.uuid_producto=?`,
    [uuid_producto]
  );
  return rows[0] || null;
}