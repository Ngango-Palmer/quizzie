'use strict';
/**
 * Compare the AI Study Coach across models (npm run eval:compare). Makes no API calls.
 *
 * Reads the official run (data/eval/coach-results.json + coach-review.csv) and every full, error-free run saved
 * by "npm run eval -- --model <id>" (data/eval/models/<id>/results.json + review.csv), then writes:
 *   data/eval/model-comparison.json      the numbers
 *   docs/evidence/model-comparison.md    tables for the report
 *   docs/evidence/model-comparison.svg   a bar chart for the report and slides
 *
 * Every run answers the same labelled questions as the same demo user, with the same prompt, tools
 * and effort, so the model is the only thing that changes. The numbers are copied from each run's
 * own summary, so they match that run's evidence exactly.
 */
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020'); // the Ajv build that understands JSON Schema draft 2020-12
const { reviewRows } = require('./lib/eval-io');

const ROOT = path.join(__dirname, '..');

// "Validate before you trust" (Lecture 4): only the fields this script reads, checked before use.
const resultsSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['model', 'runAt', 'testSetSize', 'summary', 'groups', 'items'],
  properties: {
    model: { type: 'string', minLength: 1 },
    runAt: { type: 'string' },
    testSetSize: { type: 'integer', minimum: 1 },
    partial: { type: 'boolean' },
    summary: {
      type: 'object',
      required: ['answerAccuracy', 'toolSelectionAccuracy', 'hallucinationRate', 'avgLatencyMs', 'p95LatencyMs', 'costPer100RequestsUsd'],
      additionalProperties: { type: 'number' },
    },
    groups: {
      type: 'array',
      items: { type: 'object', required: ['group', 'answerAccuracy'], properties: { group: { type: 'string' }, answerAccuracy: { type: 'number' } } },
    },
    items: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['id', 'reply', 'costUsd'],
        properties: { id: { type: 'string' }, reply: { type: 'string' }, costUsd: { type: 'number' }, error: { type: ['string', 'null'] } },
      },
    },
  },
};
const ajv = new Ajv2020({ allErrors: true });
const validateResults = ajv.compile(resultsSchema);

const pct = (k, n) => Math.round((1000 * k) / n) / 10; // same rounding as scripts/eval-coach.js
const sameText = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();

/**
 * Hallucination rate confirmed by hand: replies marked "yes" ÷ all replies. Only counted when the
 * review CSV belongs to THIS run (same ids and same replies) and every row has a verdict; else null.
 */
function confirmedRate(items, reviewFile) {
  if (!fs.existsSync(reviewFile)) return null;
  const rows = reviewRows(fs.readFileSync(reviewFile, 'utf8'));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const complete = rows.length === items.length && items.every((it) => {
    const r = byId.get(it.id);
    return r && r.manual !== '' && sameText(r.reply, it.reply);
  });
  return complete ? pct(rows.filter((r) => r.manual === 'yes').length, rows.length) : null;
}

/** The numbers we compare for one run. */
function summarize(run, source, reviewFile) {
  const s = run.summary;
  return {
    model: run.model,
    source,
    runAt: run.runAt,
    testSetSize: run.testSetSize,
    effort: run.effort ?? 'low', // the official run was made before effort was saved; it used 'low'
    answerAccuracy: s.answerAccuracy,
    toolSelectionAccuracy: s.toolSelectionAccuracy,
    autoHallucinationRate: s.hallucinationRate,
    confirmedHallucinationRate: confirmedRate(run.items, reviewFile),
    avgLatencyMs: s.avgLatencyMs,
    p95LatencyMs: s.p95LatencyMs,
    costPer100RequestsUsd: s.costPer100RequestsUsd,
    totalCostUsd: Math.round(run.items.reduce((a, it) => a + it.costUsd, 0) * 10000) / 10000,
    failedRequests: run.items.filter((it) => it.error).length,
    groups: Object.fromEntries(run.groups.map((g) => [g.group, g.answerAccuracy])),
  };
}

/** Read and validate one results file. Returns { run } or { problem }. */
function readRun(file) {
  let run;
  try {
    run = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { problem: `not valid JSON (${err.message})` };
  }
  if (!validateResults(run)) return { problem: `does not match the results schema: ${ajv.errorsText(validateResults.errors)}` };
  return { run };
}

/** The official run plus every full comparison run that used the same test items. */
function loadRuns(root) {
  const officialFile = path.join(root, 'data/eval/coach-results.json');
  if (!fs.existsSync(officialFile)) throw new Error('No official run yet. Run "npm run eval" first.');
  const { run: official, problem } = readRun(officialFile);
  if (problem) throw new Error(`data/eval/coach-results.json ${problem}`);

  const idsOf = (run) => run.items.map((it) => it.id).sort().join(',');
  const models = [summarize(official, 'data/eval/coach-results.json', path.join(root, 'data/eval/coach-review.csv'))];
  const skipped = [];
  const modelsDir = path.join(root, 'data/eval/models');
  const dirs = fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir).sort() : [];
  for (const dir of dirs) {
    const file = path.join(modelsDir, dir, 'results.json');
    if (!fs.existsSync(file)) continue;
    const source = `data/eval/models/${dir}/results.json`;
    const { run, problem: bad } = readRun(file);
    if (bad) skipped.push({ source, reason: bad });
    else if (run.partial) skipped.push({ source, reason: 'partial run (--only), not the whole test set' });
    else if (idsOf(run) !== idsOf(official)) skipped.push({ source, reason: 'its test items are not the same as the official run' });
    else if (run.items.some((it) => it.error)) skipped.push({ source, reason: 'some requests failed with API errors, so it is not a fair measurement; re-run it' });
    else models.push(summarize(run, source, path.join(modelsDir, dir, 'review.csv')));
  }
  return { models, skipped };
}

/** Markdown for the report: one column per model. */
function toMarkdown({ models, skipped }) {
  const head = (first) => [`| ${first} | ${models.map((m) => `\`${m.model}\``).join(' | ')} |`, `|---|${models.map(() => '---|').join('')}`];
  const row = (label, cell) => `| ${label} | ${models.map(cell).join(' | ')} |`;
  const pctOrNa = (v) => (v === null || v === undefined ? 'n/a' : `${v}%`);
  const groups = [...new Set(models.flatMap((m) => Object.keys(m.groups)))];
  const lines = [
    '# AI Study Coach: model comparison', '',
    `Every model answered the same ${models[0].testSetSize} labelled questions (\`tests/eval/coach-testset.json\`) as the same demo user, `
      + 'with the same system prompt, tools and effort level, so only the model changes. Made with `npm run eval:compare` from: '
      + `${models.map((m) => `\`${m.source}\``).join(', ')}.`, '',
    ...head('Metric'),
    row('Run at (UTC)', (m) => m.runAt),
    row('Effort', (m) => m.effort),
    row('Answer accuracy', (m) => `${m.answerAccuracy}%`),
    row('Tool-selection accuracy', (m) => `${m.toolSelectionAccuracy}%`),
    row('Hallucination rate (auto-flagged)', (m) => `${m.autoHallucinationRate}%`),
    row('Hallucination rate (confirmed by hand)', (m) => pctOrNa(m.confirmedHallucinationRate)),
    row('Average latency', (m) => `${m.avgLatencyMs} ms`),
    row('p95 latency', (m) => `${m.p95LatencyMs} ms`),
    row('Cost per 100 requests', (m) => `$${m.costPer100RequestsUsd}`),
    row('Total cost of the run', (m) => `$${m.totalCostUsd}`),
    row('Failed requests (API errors)', (m) => m.failedRequests),
    '', '## Answer accuracy per group', '',
    ...head('Group'),
    ...groups.map((g) => row(g, (m) => pctOrNa(m.groups[g]))),
    '',
    '"n/a" in the confirmed row means that run\'s review CSV has not been fully checked by hand yet, '
      + 'or was checked for an older run (its replies differ from the results).',
  ];
  if (models.length === 1) {
    lines.push('', `No comparison runs exist yet${skipped.length ? ' that can be used (see Skipped runs below)' : ''}. `
      + 'Run `npm run eval -- --model claude-haiku-5-5` (or `claude-sonnet-5-5`), then `npm run eval:compare` again.');
  }
  if (skipped.length) lines.push('', '## Skipped runs', '', ...skipped.map((s) => `- \`${s.source}\`: ${s.reason}`));
  return `${lines.join('\n')}\n`;
}

// Chart colours: a colour-blind-safe set, used in this fixed order (model 1 is always blue).
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (v) => Math.round(v * 10) / 10;

/** A bar with a slightly rounded top, standing on the baseline y0. */
function barPath(x, y, w, y0) {
  const rad = Math.min(4, w / 2, y0 - y);
  return `M${r1(x)},${r1(y0)} V${r1(y + rad)} Q${r1(x)},${r1(y)} ${r1(x + rad)},${r1(y)} H${r1(x + w - rad)} Q${r1(x + w)},${r1(y)} ${r1(x + w)},${r1(y + rad)} V${r1(y0)} Z`;
}

/**
 * A self-contained grouped bar chart (no external CSS or fonts), so it can be pasted into the report:
 * one group per metric, one coloured bar per model, the value written above each bar, and a legend.
 */
function toSvg(models) {
  const metrics = [['Answer accuracy', 'answerAccuracy'], ['Tool accuracy', 'toolSelectionAccuracy'], ['Auto-flag rate', 'autoHallucinationRate'],
    ['Confirmed hallucinations', 'confirmedHallucinationRate']];
  const W = 720;
  const H = 420;
  const left = 56;
  const right = 20;
  const bottom = 50;
  const top = 76 + Math.ceil(models.length / 3) * 20; // room for the title and the legend rows
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const groupW = plotW / metrics.length;
  const barW = Math.min(64, (groupW * 0.75) / models.length);
  const y = (v) => top + plotH - (v / 100) * plotH;
  const color = (j) => COLORS[j] ?? '#666666';

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    `<text x="${W / 2}" y="26" text-anchor="middle" font-size="18" font-weight="bold" fill="#191919">Quizzie Study Coach: model comparison (${models[0].testSetSize} questions)</text>`,
    `<text x="${W / 2}" y="46" text-anchor="middle" font-size="12" fill="#666666">Accuracy: higher is better. Flags and hallucinations: lower is better (each flag is checked by hand).</text>`,
  ];
  models.forEach((m, j) => { // legend
    const lx = left + (j % 3) * 215;
    const ly = 70 + Math.floor(j / 3) * 20;
    out.push(`<rect x="${lx}" y="${ly - 11}" width="12" height="12" rx="2" fill="${color(j)}"/>`,
      `<text x="${lx + 18}" y="${ly}" font-size="13" fill="#191919">${xmlEsc(m.model)}${m.failedRequests ? ` (${m.failedRequests} failed)` : ''}</text>`);
  });
  for (const v of [0, 25, 50, 75, 100]) { // gridlines and y-axis labels
    out.push(`<line x1="${left}" y1="${r1(y(v))}" x2="${W - right}" y2="${r1(y(v))}" stroke="${v === 0 ? '#c2c2c2' : '#e7e7e7'}" stroke-width="1"/>`,
      `<text x="${left - 8}" y="${r1(y(v) + 4)}" text-anchor="end" font-size="11" fill="#666666">${v}%</text>`);
  }
  metrics.forEach(([label, key], i) => {
    const x0 = left + i * groupW + (groupW - barW * models.length) / 2;
    models.forEach((m, j) => {
      const v = m[key];
      const x = x0 + j * barW;
      if (v === null) { // not checked by hand yet: no bar, just say so
        out.push(`<text x="${r1(x + barW / 2)}" y="${r1(y(0) - 6)}" text-anchor="middle" font-size="12" fill="#666666">n/a</text>`);
        return;
      }
      // 2px gap between neighbouring bars; <title> shows a tooltip when hovered in a browser.
      if (v > 0) out.push(`<path d="${barPath(x + 1, y(v), barW - 2, y(0))}" fill="${color(j)}"><title>${xmlEsc(m.model)}: ${label} ${v}%</title></path>`);
      out.push(`<text x="${r1(x + barW / 2)}" y="${r1(y(v) - 6)}" text-anchor="middle" font-size="12" fill="#191919">${v}%</text>`);
    });
    out.push(`<text x="${r1(left + i * groupW + groupW / 2)}" y="${H - bottom + 24}" text-anchor="middle" font-size="13" fill="#191919">${label}</text>`);
  });
  out.push('</svg>');
  return `${out.join('\n')}\n`;
}

function main() {
  const { models, skipped } = loadRuns(ROOT);
  for (const s of skipped) console.warn(`⚠ Skipped ${s.source}: ${s.reason}`);
  // Comparison runs with API errors are skipped above; the official run can't be, so warn about it instead.
  for (const m of models.filter((x) => x.failedRequests > 0)) {
    console.warn(`⚠ ${m.model} had ${m.failedRequests} failed request(s); its accuracy, latency and cost are not a fair measurement. Re-run it.`);
  }

  const comparison = { testSetSize: models[0].testSetSize, officialModel: models[0].model, models, skipped };
  fs.writeFileSync(path.join(ROOT, 'data/eval/model-comparison.json'), `${JSON.stringify(comparison, null, 2)}\n`);
  fs.mkdirSync(path.join(ROOT, 'docs/evidence'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/evidence/model-comparison.md'), toMarkdown({ models, skipped }));
  fs.writeFileSync(path.join(ROOT, 'docs/evidence/model-comparison.svg'), toSvg(models));

  for (const m of models) {
    const confirmed = m.confirmedHallucinationRate === null ? 'n/a' : `${m.confirmedHallucinationRate}%`;
    console.log(`${m.model}: answer ${m.answerAccuracy}% · tools ${m.toolSelectionAccuracy}% · auto-flag ${m.autoHallucinationRate}% · confirmed ${confirmed} · avg ${m.avgLatencyMs} ms · $${m.costPer100RequestsUsd}/100 requests`);
  }
  if (models.length === 1) console.log(`No ${skipped.length ? 'usable ' : ''}comparison runs yet. Run "npm run eval -- --model claude-haiku-5-5" first.`);
  console.log('Wrote data/eval/model-comparison.json, docs/evidence/model-comparison.md and docs/evidence/model-comparison.svg');
}

if (require.main === module) main();

module.exports = { loadRuns, confirmedRate, toMarkdown, toSvg };
