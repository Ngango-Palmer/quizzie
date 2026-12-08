'use strict';

function questionRepository(db) {
  const summary = db.prepare(`
    SELECT category, difficulty, COUNT(*) AS n
    FROM questions GROUP BY category, difficulty ORDER BY category`);
  const idsAny = db.prepare('SELECT id FROM questions WHERE category = ? ORDER BY id');
  const idsByDiff = db.prepare('SELECT id FROM questions WHERE category = ? AND difficulty = ? ORDER BY id');
  const byId = db.prepare('SELECT * FROM questions WHERE id = ?');
  const count = db.prepare('SELECT COUNT(*) AS n FROM questions');
  const insert = db.prepare(`
    INSERT OR IGNORE INTO questions
      (category, difficulty, type, question, correct_answer, incorrect_answers, explanation)
    VALUES (@category, @difficulty, @type, @question, @correct_answer, @incorrect_answers, @explanation)`);
  const allText = db.prepare('SELECT id, question, correct_answer, incorrect_answers FROM questions');
  // OR IGNORE: if the cleaned text already exists as another row, leave this row as it is.
  const updateText = db.prepare(
    'UPDATE OR IGNORE questions SET question = ?, correct_answer = ?, incorrect_answers = ? WHERE id = ?');

  return {
    /** [{ name, easy, medium, hard, total }] */
    categories() {
      const byCat = new Map();
      for (const r of summary.all()) {
        if (!byCat.has(r.category)) byCat.set(r.category, { name: r.category, easy: 0, medium: 0, hard: 0, total: 0 });
        const c = byCat.get(r.category);
        c[r.difficulty] = r.n;
        c.total += r.n;
      }
      return [...byCat.values()];
    },
    /** Question ids for a category, optionally filtered by difficulty ('any' = all). */
    idsFor: (category, difficulty) => (difficulty === 'any'
      ? idsAny.all(category)
      : idsByDiff.all(category, difficulty)).map((r) => r.id),
    /** Full question row with incorrect_answers parsed into an array. */
    getById(id) {
      const q = byId.get(id);
      return q && { ...q, incorrect_answers: JSON.parse(q.incorrect_answers) };
    },
    count: () => count.get().n,
    /** Insert OpenTDB-shaped questions; duplicates are skipped. Returns rows inserted. */
    insertMany: db.transaction((rows) => {
      let n = 0;
      for (const q of rows) {
        n += insert.run({
          category: q.category,
          difficulty: q.difficulty,
          type: q.type,
          question: q.question,
          correct_answer: q.correct_answer,
          incorrect_answers: JSON.stringify(q.incorrect_answers),
          explanation: q.explanation ?? null,
        }).changes;
      }
      return n;
    }),
    /**
     * Clean rows saved by an older copy of data/questions.json: trim the text and apply any
     * hand-corrected question texts ({ oldText: newText }) IN PLACE. The ids stay the same, so
     * quiz history that points at these questions still works, and the next insertMany finds
     * the cleaned questions already there instead of adding second copies. Returns rows changed.
     */
    tidyStoredText: db.transaction((renamed = {}) => {
      let n = 0;
      for (const row of allText.all()) {
        const trimmed = row.question.trim();
        const question = renamed[trimmed] ?? trimmed;
        const correct = row.correct_answer.trim();
        const incorrect = JSON.stringify(JSON.parse(row.incorrect_answers).map((a) => a.trim()));
        if (question === row.question && correct === row.correct_answer && incorrect === row.incorrect_answers) continue;
        n += updateText.run(question, correct, incorrect, row.id).changes;
      }
      return n;
    }),
  };
}

module.exports = { questionRepository };
