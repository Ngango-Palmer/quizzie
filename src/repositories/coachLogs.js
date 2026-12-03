'use strict';

/** Server log of AI coach requests: latency, tokens and tools used (no message text is stored). */
function coachLogRepository(db) {
  const insert = db.prepare(`
    INSERT INTO coach_logs (user_id, created_at, latency_ms, input_tokens, output_tokens, tools_used, ok)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const summary = db.prepare(`
    SELECT COUNT(*) AS requests, AVG(latency_ms) AS avg_latency_ms,
           SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
           SUM(CASE WHEN ok = 1 THEN 0 ELSE 1 END) AS failures
    FROM coach_logs`);

  return {
    record: ({ userId, createdAt, latencyMs, inputTokens, outputTokens, toolsUsed, ok }) =>
      insert.run(userId, createdAt, latencyMs, inputTokens, outputTokens, JSON.stringify(toolsUsed), ok ? 1 : 0),
    summary: () => summary.get(),
  };
}

module.exports = { coachLogRepository };
