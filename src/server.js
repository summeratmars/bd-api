import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { pool } from './config/db.js'; // Ajusta si tu export es distinto

// Rutas
import authRoutes from './routes/auth.routes.js';
import productosRoutes from './routes/productos.routes.js';
import inventarioRoutes from './routes/inventario.routes.js';
import productoAdminRoutes from './routes/producto-admin.routes.js';

// (Opcional) si instalaste: npm i express-list-endpoints
// import listEndpoints from 'express-list-endpoints';

const app = express();

/**
 * Middlewares base
 */
app.use(cors({ origin: (origin, cb) => cb(null, true) }));
app.use(express.json());

// Log simple (no duplicamos lectura de body para no interferir)
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

/**
 * Montaje de rutas con prefijos claros
 * IMPORTANTE: producto-admin SOLO se monta una vez con su prefijo.
 */
app.use('/auth', authRoutes);
app.use('/productos', productosRoutes);
app.use('/inventario', inventarioRoutes);
app.use('/producto-admin', productoAdminRoutes);

/**
 * Healthcheck DB
 */
app.get('/health', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT 1 AS ok');
    res.json({ status: 'ok', db: rows[0].ok });
  } catch (e) {
    console.error('Health error:', e);
    res.status(500).json({ status: 'error', error: e.message });
  }
});

/**
 * Ping simple
 */
app.get('/ping', (req, res) => res.json({ pong: true }));

/**
 * (Opcional) listado de endpoints para depurar
 */
// try {
//   const endpoints = listEndpoints(app);
//   console.log('Rutas registradas:');
//   endpoints.forEach(r => {
//     console.log(r.methods.join(','), r.path);
//   });
// } catch { /* ignorar si no instalado */ }

/**
 * Socket.io
 */
const httpServer = createServer(app);

export const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST', 'DELETE', 'PATCH'] }
});

io.on('connection', socket => {
  console.log('Cliente socket conectado:', socket.id);
  socket.on('disconnect', () => console.log('Cliente socket desconectado:', socket.id));
});

/**
 * Arranque
 */
const PORT = Number(process.env.PORT) || 3000;
httpServer.listen(PORT, () => {
  console.log(`Servidor escuchando en puerto ${PORT}`);
  console.log('ALLOW_HARD_DELETE =', process.env.ALLOW_HARD_DELETE);
});