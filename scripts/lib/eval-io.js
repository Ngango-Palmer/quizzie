'use strict';
/**
 * Small helpers for the coach evaluation scripts (scripts/eval-coach.js and scripts/compare-models.js):
 * reading the command line, choosing where results are written, and reading the hand-review CSV.
 * Kept in their own file so tests/eval-tools.test.js can test them without calling the API.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const USAGE = 'Usage: node scripts/eval-coach.js [--check-labels] [--model <id>] [--only S01,S02] [--out <folder>] [--force]';

/**
 * Read the command-line flags (process.argv.slice(2)).
 * Unknown flags are an error, so a typo like --modle can't start a paid run with the wrong settings.
 */
function parseArgs(argv) {
  const args = { model: null, out: null, only: null, force: false, checkLabels: false };
  for (let i = 0; i < argv.length; i++) {
    // Accept both "--model x" and "--model=x".
    const [flag, ...rest] = argv[i].split('=');
    const inline = rest.length ? rest.join('=') : undefined;
    const value = () => {
      const v = inline ?? argv[++i];
      if (!v || v.startsWith('--')) throw new Error(`${flag} needs a value. ${USAGE}`);
      return v;
    };
    // On/off flags take no value: "--force=false" must not quietly turn force ON.
    const onOff = () => {
      if (inline !== undefined) throw new Error(`${flag} takes no value. ${USAGE}`);
      return true;
    };
    if (flag === '--model') args.model = value();
    else if (flag === '--out') args.out = value();
    else if (flag === '--only') {
      args.only = value().split(',').map((id) => id.trim()).filter(Boolean);
      if (!args.only.length) throw new Error(`--only needs at least one test item id, e.g. --only S01,S02. ${USAGE}`);
    } else if (flag === '--force') args.force = onOff();
    else if (flag === '--check-labels') args.checkLabels = onOff();
    else throw new Error(`Unknown option ${argv[i]}. ${USAGE}`);
  }
  return args;
}

/**
 * Where a run writes its three files. Only a FULL run of the default model (no --out) writes the
 * official files that the report and the in-app Evaluation page use. Any other model goes to
 * data/eval/models/<model>/, --out goes to that folder, and a partial run (--only) goes to a new
 * temp folder, so a test run can never replace the official results or the hand review.
 */
function outputPaths({ model, defaultModel, out, partial, root }) {
  if (model === defaultModel && !out && !partial) {
    return {
      resultsJson: path.join(root, 'data/eval/coach-results.json'),
      reviewCsv: path.join(root, 'data/eval/coach-review.csv'),
      evalMd: path.join(root, 'docs/evidence/coach-eval.md'),
      official: true,
    };
  }
  let dir;
  if (out) dir = path.resolve(root, out);
  else if (partial) dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizzie-eval-partial-'));
  else dir = path.join(root, 'data/eval/models', model.replace(/[^\w.-]/g, '_').replace(/^\.+/, '_')); // safe folder name
  return {
    resultsJson: path.join(dir, 'results.json'),
    reviewCsv: path.join(dir, 'review.csv'),
    evalMd: path.join(dir, 'eval.md'),
    official: false,
  };
}

/**
 * Parse CSV text (RFC 4180) into an array of rows, each an array of strings. Handles quoted fields
 * with commas, doubled quotes ("") and line breaks inside them, and both LF and CRLF line endings.
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, ''); // Excel may add a byte-order mark
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; } // "" inside quotes is one quote
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row);
      row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); } // last line without a newline
  return rows;
}

/**
 * The rows of a review CSV as { id, reply, manual }. manual is the hand verdict from the column whose
 * header starts with "manual_hallucination", trimmed and lower-cased ('' if nobody filled it in yet).
 */
function reviewRows(csvText) {
  const [header = [], ...rows] = parseCsv(csvText);
  const names = header.map((h) => h.trim().toLowerCase());
  const col = { id: names.indexOf('id'), reply: names.indexOf('reply'), manual: names.findIndex((h) => h.startsWith('manual_hallucination')) };
  return rows
    .filter((r) => r.some((f) => f.trim() !== '')) // skip blank lines
    .map((r) => ({
      id: r[col.id] ?? '',
      reply: r[col.reply] ?? '',
      manual: col.manual === -1 ? '' : (r[col.manual] ?? '').trim().toLowerCase(),
    }));
}

/** True if a teammate has already typed at least one hand verdict into this review CSV. */
function hasManualVerdicts(csvText) {
  return reviewRows(csvText).some((r) => r.manual !== '');
}

/**
 * Where to write a new review CSV without losing anyone's hand verdicts: the first of
 * name.csv, name.new.csv, name.new2.csv, name.new3.csv ... that has no verdicts in it yet.
 * With force, always the file itself. (A file name already ending in .new.csv counts as name.csv.)
 */
function safeReviewPath(file, force = false) {
  const hasVerdicts = (f) => fs.existsSync(f) && hasManualVerdicts(fs.readFileSync(f, 'utf8'));
  if (force || !hasVerdicts(file)) return file;
  const base = file.replace(/(\.new\d*)?\.csv$/, '');
  for (let n = 1; ; n++) {
    const next = `${base}.new${n === 1 ? '' : n}.csv`;
    if (!hasVerdicts(next)) return next;
  }
}

module.exports = { parseArgs, outputPaths, parseCsv, reviewRows, hasManualVerdicts, safeReviewPath, USAGE };
