// Request middleware for the API. Auth is async (session lookup is awaited in the store),
// so tokens are resolved per request by attachUser.
import { userFromToken } from './auth.js';

/** Reads "Authorization: Bearer <token>" and attaches req.user when valid. */
export async function attachUser(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (token) {
      req.token = token;
      req.user = await userFromToken(token);
    }
    next();
  } catch (err) { next(err); }
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to do that.' });
    next();
  };
}

// Simple wrapper so async route handlers forward errors to Express.
export function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
