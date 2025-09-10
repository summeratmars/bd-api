import { listarProductos, obtenerProducto } from '../services/dbProductos.js';

function mapNumeric(p) {
  if (!p) return p;
  p.existencia = Number(p.existencia);
  p.precio_compra = Number(p.precio_compra);
  p.precio_venta = Number(p.precio_venta);
  return p;
}

export async function listarProductosCtrl(req, res) {
  const { limit, offset, search } = req.query;
  const data = await listarProductos({
    limit: Number(limit) || 200,
    offset: Number(offset) || 0,
    search
  });
  res.json(data.map(mapNumeric));
}

export async function obtenerProductoCtrl(req, res) {
  const { uuid_producto } = req.params;
  const prod = await obtenerProducto(uuid_producto);
  if (!prod) return res.status(404).json({ error: 'No encontrado' });
  res.json(mapNumeric(prod));
}