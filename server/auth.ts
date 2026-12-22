import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role, User } from '../src/shared/types';
import type { ServerConfig } from './config';
import { hashPassword, verifyPassword, type DbContext } from './db';
import { AppError } from './errors';

export interface AuthTokenPayload {
  sub: string;
  role: Role;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  user?: User;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: Role;
  created_at: string;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

export class AuthService {
  constructor(
    private readonly dbCtx: DbContext,
    private readonly config: ServerConfig
  ) {}

  private signToken(user: User): string {
    return jwt.sign({ sub: user.id, role: user.role }, this.config.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: this.config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    });
  }

  signup(input: { email: string; password: string; name: string }): { token: string; user: User } {
    const email = input.email.trim().toLowerCase();
    const existing = this.dbCtx.db
      .prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string } | undefined;
    if (existing) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }

    const id = crypto.randomUUID();
    const passwordHash = hashPassword(input.password);
    // Signup ALWAYS assigns role 'fan' regardless of client payload (INV-12).
    try {
      this.dbCtx.db
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, 'fan')`
        )
        .run(id, email, input.name.trim(), passwordHash);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE constraint failed')) {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
      }
      throw err;
    }

    const row = this.dbCtx.db
      .prepare('SELECT id, email, name, password_hash, role, created_at FROM users WHERE id = ?')
      .get(id) as unknown as UserRow;
    const user = mapUser(row);
    return { token: this.signToken(user), user };
  }

  login(input: { email: string; password: string }): { token: string; user: User } {
    const email = input.email.trim().toLowerCase();
    const row = this.dbCtx.db
      .prepare(
        'SELECT id, email, name, password_hash, role, created_at FROM users WHERE email = ? COLLATE NOCASE'
      )
      .get(email) as UserRow | undefined;

    if (!row || !verifyPassword(input.password, row.password_hash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const user = mapUser(row);
    return { token: this.signToken(user), user };
  }

  getUserById(userId: string): User | null {
    const row = this.dbCtx.db
      .prepare('SELECT id, email, name, password_hash, role, created_at FROM users WHERE id = ?')
      .get(userId) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  verifyBearer(authHeader: string | undefined): User {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    let payload: AuthTokenPayload;
    try {
      payload = jwt.verify(token, this.config.jwtSecret, {
        algorithms: ['HS256'],
      }) as AuthTokenPayload;
    } catch {
      throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session token.');
    }

    const user = this.getUserById(payload.sub);
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Account not found.');
    }
    return user;
  }

  requireAuth = (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    try {
      req.user = this.verifyBearer(req.headers.authorization);
      next();
    } catch (err) {
      next(err);
    }
  };

  requireAdmin = (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    try {
      const user = this.verifyBearer(req.headers.authorization);
      // Role is always read fresh from the database (M1-AC5, T-M1-08).
      if (user.role !== 'admin') {
        throw new AppError(403, 'FORBIDDEN', 'Admin access required.');
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
