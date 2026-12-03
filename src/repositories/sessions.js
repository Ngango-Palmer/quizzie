'use strict';

function sessionRepository(db) {
  const insert = db.prepare('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)');
  const byToken = db.prepare(`
    SELECT u.id, u.username, s.expires_at
    FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`);
  const del = db.prepare('DELETE FROM auth_sessions WHERE token = ?');

  return {
    create: (token, userId, expiresAt) => insert.run(token, userId, expiresAt),
    /** Returns { id, username, expires_at } for a token, or undefined. */
    findUserByToken: (token) => byToken.get(token),
    delete: (token) => del.run(token),
  };
}

module.exports = { sessionRepository };
