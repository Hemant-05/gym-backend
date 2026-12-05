import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from './env.js';

export type Role = 'owner' | 'receptionist';
export type AuthUser = { id: string; gymId: string; role: Role; name: string };

export function signToken(user: AuthUser): string {
  return jwt.sign(user, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'], issuer: 'gym-manager-api', audience: 'gym-manager-app' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication is required.' });
    return;
  }
  try {
    const token = header.slice('Bearer '.length);
    const claims = jwt.verify(token, env.JWT_SECRET, { issuer: 'gym-manager-api', audience: 'gym-manager-app' });
    if (typeof claims !== 'object' || !claims.id || !claims.gymId || (claims.role !== 'owner' && claims.role !== 'receptionist')) {
      throw new Error('Invalid token claims');
    }
    req.user = { id: claims.id, gymId: claims.gymId, role: claims.role, name: claims.name ?? '' };
    next();
  } catch {
    res.status(401).json({ error: 'Your session is invalid or has expired. Please sign in again.' });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication is required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}
