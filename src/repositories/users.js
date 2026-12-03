'use strict';

function userRepository(db) {
  const byName = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?');
  const insert = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
  const count = db.prepare('SELECT COUNT(*) AS n FROM users');

  return {
    /** Case-insensitive lookup (the column is COLLATE NOCASE). Returns undefined if absent. */
    findByUsername: (username) => byName.get(username),
    create: (username, passwordHash) => Number(insert.run(username, passwordHash).lastInsertRowid),
    count: () => count.get().n,
  };
}

module.exports = { userRepository };
