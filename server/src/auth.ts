import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { ENV } from './env.js';
import { col } from './db.js';
import { randomUUID } from 'node:crypto';

export interface AuthedRequest extends Request {
  user?: { id: string; email: string };
}

export function signToken(payload: { id: string; email: string }) {
  return jwt.sign(payload, ENV.JWT_SECRET, { expiresIn: '30d' });
}

export function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'missing token' });
  }
  try {
    const decoded = jwt.verify(header.slice(7), ENV.JWT_SECRET) as { id: string; email: string };
    req.user = { id: decoded.id, email: decoded.email };
    next();
  } catch {
    return res.status(401).json({ error: 'invalid token' });
  }
}

export async function createUser(email: string, password: string, name: string) {
  const id = randomUUID();
  const hash = bcrypt.hashSync(password, 10);
  await col.users().insertOne({
    _id: id,
    email: email.toLowerCase(),
    password_hash: hash,
    name,
    created_at: Date.now(),
  });
  return { id, email: email.toLowerCase(), name };
}

export async function findUserByEmail(email: string) {
  return col.users().findOne({ email: email.toLowerCase() });
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compareSync(password, hash);
}
