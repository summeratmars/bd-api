import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;

/**
 * Middleware de autenticación y autorización opcional por roles.
 * Uso:
 *   auth()                -> sólo valida token
 *   auth(['admin','x'])   -> requiere rol incluido
 */
export function auth(allowedRoles = null) {
  return (req, res, next) => {
    if (!JWT_SECRET) {
      return res.status(500).json({ error: 'Config JWT faltante' });
    }
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (!token || scheme.toLowerCase() !== 'bearer') {
      return res.status(401).json({ error: 'Token requerido' });
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (!decoded.uuid_usuario && decoded.sub) {
        decoded.uuid_usuario = decoded.sub;
      }
      if (!decoded.uuid_usuario) {
        return res.status(401).json({ error: 'Token sin uuid_usuario' });
      }
      if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
        if (!decoded.rol || !allowedRoles.includes(decoded.rol)) {
          return res.status(403).json({ error: 'Acceso denegado (rol)' });
        }
      }
      req.user = decoded;
      next();
    } catch (e) {
      if (e.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expirado' });
      }
      return res.status(401).json({ error: 'Token inválido' });
    }
  };
}