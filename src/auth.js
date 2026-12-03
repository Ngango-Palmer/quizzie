'use strict';
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { HttpError } = require('./errors');

const COOKIE = 'qz_session';
const SESSION_MS = 8 * 60 * 60 * 1000; // 8 hours
const USERNAME_RE = /^[A-Za-z0-9_]{3,30}$/;
const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 10;

function validateCredentials(body) {
  const { username, password } = body ?? {};
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    throw new HttpError(400, 'Username must be 3-30 characters: letters, numbers or underscore.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    throw new HttpError(400, 'Password must be 8-72 characters.');
  }
  return { username, password };
}

function authRouter({ repos, now, secureCookies }) {
  const router = express.Router();

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    repos.sessions.create(token, userId, now() + SESSION_MS);
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      maxAge: SESSION_MS,
    });
  }

  router.post('/register', async (req, res) => {
    const { username, password } = validateCredentials(req.body);
    if (repos.users.findByUsername(username)) throw new HttpError(409, 'That username is already taken.');
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const id = repos.users.create(username, hash);
    startSession(res, id);
    res.status(201).json({ user: { id, username } });
  });

  router.post('/login', async (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      throw new HttpError(400, 'Username and password are required.');
    }
    // Parameterised query: input such as "' OR 1=1 --" is treated as plain text.
    const user = repos.users.findByUsername(username);
    const ok = user && (await bcrypt.compare(password, user.password_hash));
    if (!ok) throw new HttpError(401, 'Incorrect username or password.');
    startSession(res, user.id);
    res.json({ user: { id: user.id, username: user.username } });
  });

  router.post('/logout', (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (token) repos.sessions.delete(token);
    res.clearCookie(COOKIE);
    res.status(204).end();
  });

  router.get('/me', requireAuth({ repos, now }), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}

/** Middleware: rejects the request with 401 unless it carries a valid, unexpired session cookie. */
function requireAuth({ repos, now }) {
  return (req, res, next) => {
    const token = req.cookies?.[COOKIE];
    if (!token) return next(new HttpError(401, 'Please log in.'));
    const row = repos.sessions.findUserByToken(token);
    if (!row || row.expires_at < now()) {
      if (row) repos.sessions.delete(token);
      return next(new HttpError(401, 'Your session has expired. Please log in again.'));
    }
    req.user = { id: row.id, username: row.username };
    next();
  };
}

module.exports = { authRouter, requireAuth, COOKIE };
