'use strict';
/**
 * Evaluation tooling tests: model prices, which request options each model gets, and the helpers
 * that keep a comparison run from overwriting the official results and the hand review.
 * No network calls: a fake client stands in for the Anthropic API.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { priceFor } = require('../src/ai/model');
const { parseArgs, outputPaths, parseCsv, reviewRows, hasManualVerdicts, safeReviewPath } = require('../scripts/lib/eval-io');
const { confirmedRate, toSvg, loadRuns } = require('../scripts/compare-models');

const ROOT = path.join(__dirname, '..');
const REVIEW_CSV = path.join(ROOT, 'data/eval/coach-review.csv');
const OFFICIAL = new Set([
  path.join(ROOT, 'data/eval/coach-results.json'),
  path.join(ROOT, 'data/eval/coach-review.csv'),
  path.join(ROOT, 'docs/evidence/coach-eval.md'),
]);

/**
 * model.js and coach.js read COACH_MODEL (and the price overrides) when they are first required.
 * This sets the env, loads them fresh, runs fn, then puts the env and the require cache back.
 */
async function withEnv(vars, fn) {
  const files = [require.resolve('../src/ai/model'), require.resolve('../src/ai/coach')];
  const savedCache = files.map((f) => require.cache[f]);
  const savedEnv = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const setEnv = (values) => {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  setEnv(vars);
  files.forEach((f) => delete require.cache[f]);
  try {
    return await fn();
  } finally {
    setEnv(savedEnv);
    files.forEach((f, i) => {
      if (savedCache[i]) require.cache[f] = savedCache[i];
      else delete require.cache[f];
    });
  }
}

/** Fake Anthropic client that records each request and answers "hi". */
function recordingClient() {
  const sent = [];
  return {
    sent,
    beta: {
      messages: {
        create: async (params) => {
          sent.push(params);
          return { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
        },
      },
    },
  };
}

test('EV01 priceFor returns each model\'s price per million tokens, and Opus prices for an unknown model', () => {
  assert.deepEqual(priceFor('claude-opus-5-5'), { input: 4, output: 20 });
  assert.deepEqual(priceFor('claude-sonnet-5-5'), { input: 2, output: 10 });
  assert.deepEqual(priceFor('claude-haiku-5-5'), { input: 0.1, output: 0.5 });
  assert.deepEqual(priceFor('some-new-model'), { input: 4, output: 20 });
});

test('EV02 the brain asks for the server-side fallback on Opus and Sonnet but not on Haiku (it has none); effort is low for all', async () => {
  const before = process.env.COACH_MODEL;
  for (const [model, hasFallback] of [['claude-opus-5-5', true], ['claude-sonnet-5-5', true], ['claude-haiku-5-5', false]]) {
    const params = await withEnv({ COACH_MODEL: model }, async () => {
      const { createBrain } = require('../src/ai/model');
      const client = recordingClient();
      const reply = await createBrain(client).complete([{ role: 'user', content: 'hello' }], []);
      assert.equal(reply.content, 'hi');
      return client.sent[0];
    });
    assert.equal(params.model, model);
    assert.deepEqual(params.output_config, { effort: 'low' });
    if (hasFallback) {
      assert.deepEqual(params.betas, ['server-side-fallback-2026-07-01']);
      assert.equal(params.fallbacks, 'default');
    } else {
      assert.equal('betas' in params, false);
      assert.equal('fallbacks' in params, false);
    }
  }
  assert.equal(process.env.COACH_MODEL, before); // env put back
});

test('EV03 the coach charges the chosen model\'s price unless the env variables override it', async () => {
  const noOverride = { COACH_PRICE_INPUT_PER_MTOK: undefined, COACH_PRICE_OUTPUT_PER_MTOK: undefined };
  const haiku = await withEnv({ COACH_MODEL: 'claude-haiku-5-5', ...noOverride }, () => require('../src/ai/coach'));
  assert.equal(haiku.MODEL, 'claude-haiku-5-5');
  assert.deepEqual([haiku.PRICE_IN, haiku.PRICE_OUT], [0.1, 0.5]);
  const opus = await withEnv({ COACH_MODEL: undefined, ...noOverride }, () => require('../src/ai/coach'));
  assert.deepEqual([opus.MODEL, opus.PRICE_IN, opus.PRICE_OUT], ['claude-opus-5-5', 4, 20]);
  const custom = await withEnv({ COACH_MODEL: 'claude-haiku-5-5', COACH_PRICE_INPUT_PER_MTOK: '7', COACH_PRICE_OUTPUT_PER_MTOK: '9' }, () => require('../src/ai/coach'));
  assert.deepEqual([custom.PRICE_IN, custom.PRICE_OUT], [7, 9]);
});

test('EV04 parseArgs reads the eval options and rejects unknown or empty ones', () => {
  assert.deepEqual(parseArgs([]), { model: null, out: null, only: null, force: false, checkLabels: false });
  assert.deepEqual(parseArgs(['--model', 'claude-haiku-5-5', '--only', 'S01, S02', '--out', 'tmp/run1', '--force']),
    { model: 'claude-haiku-5-5', out: 'tmp/run1', only: ['S01', 'S02'], force: true, checkLabels: false });
  assert.deepEqual(parseArgs(['--model=claude-sonnet-5-5', '--only=A03', '--check-labels']),
    { model: 'claude-sonnet-5-5', out: null, only: ['A03'], force: false, checkLabels: true });
  assert.throws(() => parseArgs(['--modle', 'claude-haiku-5-5']), /Unknown option --modle/);
  assert.throws(() => parseArgs(['--model']), /--model needs a value/);
  assert.throws(() => parseArgs(['--model', '--force']), /--model needs a value/);
  assert.throws(() => parseArgs(['--only', ',']), /at least one/);
  // On/off flags take no value, so "--force=false" can't quietly turn force on.
  assert.throws(() => parseArgs(['--force=false']), /--force takes no value/);
  assert.throws(() => parseArgs(['--check-labels=no']), /--check-labels takes no value/);
});

test('EV05 outputPaths gives the official files only to a full run of the default model', () => {
  const base = { defaultModel: 'claude-opus-5-5', root: ROOT };
  const official = outputPaths({ ...base, model: 'claude-opus-5-5', out: null, partial: false });
  assert.equal(official.official, true);
  assert.deepEqual(new Set([official.resultsJson, official.reviewCsv, official.evalMd]), OFFICIAL);

  const haiku = outputPaths({ ...base, model: 'claude-haiku-5-5', out: null, partial: false });
  assert.equal(haiku.resultsJson, path.join(ROOT, 'data/eval/models/claude-haiku-5-5/results.json'));
  assert.equal(haiku.reviewCsv, path.join(ROOT, 'data/eval/models/claude-haiku-5-5/review.csv'));
  assert.equal(haiku.evalMd, path.join(ROOT, 'data/eval/models/claude-haiku-5-5/eval.md'));

  const out = outputPaths({ ...base, model: 'claude-opus-5-5', out: 'data/eval', partial: false }); // --out at the official folder
  assert.equal(out.resultsJson, path.join(ROOT, 'data/eval/results.json'));

  const partial = outputPaths({ ...base, model: 'claude-opus-5-5', out: null, partial: true });
  assert.ok(partial.resultsJson.startsWith(os.tmpdir()));
  fs.rmSync(path.dirname(partial.resultsJson), { recursive: true, force: true });

  const sneaky = outputPaths({ ...base, model: '../../docs/evidence', out: null, partial: false });
  assert.ok(sneaky.resultsJson.startsWith(path.join(ROOT, 'data/eval/models') + path.sep));

  const partialOut = outputPaths({ ...base, model: 'claude-opus-5-5', out: 'docs/evidence', partial: true });
  for (const p of [haiku, out, partial, sneaky, partialOut]) {
    assert.equal(p.official, false);
    for (const file of [p.resultsJson, p.reviewCsv, p.evalMd]) assert.equal(OFFICIAL.has(file), false, file);
  }
});

test('EV06 parseCsv handles quotes, commas and line breaks inside fields (RFC 4180)', () => {
  const text = 'id,reply,notes\r\nA1,"Hello, world","He said ""hi"""\r\nA2,"line one\nline two",\n"",x,y';
  assert.deepEqual(parseCsv(text), [
    ['id', 'reply', 'notes'],
    ['A1', 'Hello, world', 'He said "hi"'],
    ['A2', 'line one\nline two', ''],
    ['', 'x', 'y'],
  ]);
  assert.deepEqual(parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]); // no empty row from the last newline
  const committed = parseCsv(fs.readFileSync(REVIEW_CSV, 'utf8'));
  assert.equal(committed.length, 33); // header + 32 questions, although many replies span several lines
  assert.ok(committed.every((row) => row.length === 8));
});

test('EV07 hasManualVerdicts sees the committed hand review but not an empty manual column', () => {
  assert.equal(hasManualVerdicts(fs.readFileSync(REVIEW_CSV, 'utf8')), true);
  const header = 'id,group,prompt,reply,auto_answer_ok,auto_hallucination_flags,manual_hallucination(yes/no),notes';
  assert.equal(hasManualVerdicts(`${header}\n"S01","Stats","How many?","You took 5, well done","true","","",""\n`), false);
  assert.equal(hasManualVerdicts(`${header}\n`), false);
  assert.equal(hasManualVerdicts(`${header}\n"S01","Stats","q","a","true",""," No ",""\n`), true);
});

test('EV08 the confirmed hallucination rate is only counted when the hand review matches the run', () => {
  // Items built from the review CSV itself, so this test doesn't depend on coach-results.json staying in sync.
  const items = reviewRows(fs.readFileSync(REVIEW_CSV, 'utf8')).map(({ id, reply }) => ({ id, reply }));
  assert.equal(items.length, 32);
  assert.equal(confirmedRate(items, REVIEW_CSV), 0); // all 32 reviewed by hand, none confirmed
  const changed = items.map((it, i) => (i === 0 ? { ...it, reply: 'A different reply' } : it));
  assert.equal(confirmedRate(changed, REVIEW_CSV), null); // old verdicts don't count for new replies
  assert.equal(confirmedRate(items.slice(1), REVIEW_CSV), null); // the review must cover every item
  assert.equal(confirmedRate(items, path.join(ROOT, 'data/eval/no-such-review.csv')), null);
  const svg = toSvg([{ model: 'a<b>&"c"', testSetSize: 32, answerAccuracy: 90, toolSelectionAccuracy: 100, autoHallucinationRate: 0 }]);
  assert.match(svg, /a&lt;b&gt;&amp;&quot;c&quot;/);
  assert.match(svg, /^<svg [^>]*width="720" height="420" viewBox="0 0 720 420"/);
  const failedSvg = toSvg([{ model: 'm', testSetSize: 32, answerAccuracy: 90, toolSelectionAccuracy: 100, autoHallucinationRate: 0, failedRequests: 2 }]);
  assert.match(failedSvg, />m \(2 failed\)</); // a run with API errors is labelled in the legend
});

test('EV09 safeReviewPath never picks a review CSV that already has hand verdicts (unless forced)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizzie-ev09-'));
  try {
    const header = 'id,reply,manual_hallucination(yes/no)\n';
    const file = path.join(dir, 'review.csv');
    assert.equal(safeReviewPath(file), file); // nothing there yet
    fs.writeFileSync(file, `${header}S01,hi,\n`);
    assert.equal(safeReviewPath(file), file); // no verdicts yet, safe to overwrite
    fs.writeFileSync(file, `${header}S01,hi,no\n`);
    assert.equal(safeReviewPath(file), path.join(dir, 'review.new.csv'));
    assert.equal(safeReviewPath(file, true), file); // --force
    fs.writeFileSync(path.join(dir, 'review.new.csv'), `${header}S01,hi,yes\n`); // someone started on the new sheet
    assert.equal(safeReviewPath(file), path.join(dir, 'review.new2.csv'));
    assert.equal(safeReviewPath(path.join(dir, 'review.new.csv')), path.join(dir, 'review.new2.csv'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EV10 compare skips comparison runs that are partial or had API errors', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quizzie-ev10-'));
  try {
    const item = (id, extra = {}) => ({ id, reply: 'ok', costUsd: 0.01, ...extra });
    const run = (model, items, extra = {}) => ({
      model, runAt: '2026-12-01T00:00:00Z', testSetSize: items.length,
      summary: { answerAccuracy: 50, toolSelectionAccuracy: 100, hallucinationRate: 0, avgLatencyMs: 1, p95LatencyMs: 1, costPer100RequestsUsd: 1 },
      groups: [{ group: 'Stats', answerAccuracy: 50 }],
      items, ...extra,
    });
    const save = (rel, data) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), JSON.stringify(data));
    };
    save('data/eval/coach-results.json', run('claude-opus-5-5', [item('S01'), item('S02')]));
    save('data/eval/models/claude-haiku-5-5/results.json', run('claude-haiku-5-5', [item('S01'), item('S02')]));
    save('data/eval/models/claude-sonnet-5-5/results.json', run('claude-sonnet-5-5', [item('S01'), item('S02', { error: 'overloaded' })]));
    save('data/eval/models/partial/results.json', run('claude-opus-5-5', [item('S01'), item('S02')], { partial: true }));

    const { models, skipped } = loadRuns(root);
    assert.deepEqual(models.map((m) => m.model), ['claude-opus-5-5', 'claude-haiku-5-5']);
    assert.equal(models[0].confirmedHallucinationRate, null); // no review CSV
    assert.deepEqual(skipped.map((s) => s.source), ['data/eval/models/claude-sonnet-5-5/results.json', 'data/eval/models/partial/results.json']);
    assert.match(skipped[0].reason, /API errors/);
    assert.match(skipped[1].reason, /partial/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
