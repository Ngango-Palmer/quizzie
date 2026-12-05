'use strict';
// Quizzie browser client: hash-based routing, fetch + async/await calls to the REST API.
// All server text is inserted with textContent (never innerHTML) to prevent XSS.

const view = document.getElementById('view');
const state = { user: null, quiz: null, timerId: null, lastResult: null, coachHistory: [] };

// ---------- API helper ----------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- DOM helpers ----------
function render(tplId) {
  stopTimer();
  const node = document.getElementById(tplId).content.cloneNode(true);
  view.replaceChildren(node);
  return view;
}
const $ = (root, sel) => root.querySelector(`[data-${sel}]`);
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function showError(root, err) {
  $(root, 'error').textContent = err.message;
}
function setNav() {
  document.getElementById('nav').hidden = !state.user;
  document.getElementById('who').textContent = state.user ? `Signed in as ${state.user.username}` : '';
}

// ---------- Views ----------
function authView(mode) {
  const root = render('tpl-auth');
  const isLogin = mode === 'login';
  $(root, 'title').textContent = isLogin ? 'Log in' : 'Create an account';
  $(root, 'submit').textContent = isLogin ? 'Log in' : 'Register';
  const sw = $(root, 'switch');
  sw.append(isLogin ? 'New here? ' : 'Already have an account? ');
  const a = el('a', isLogin ? 'Create an account' : 'Log in');
  a.href = isLogin ? '#/register' : '#/login';
  sw.append(a);

  $(root, 'form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const { user } = await api('POST', `/api/auth/${isLogin ? 'login' : 'register'}`, {
        username: f.get('username').trim(),
        password: f.get('password'),
      });
      state.user = user;
      setNav();
      location.hash = '#/setup';
    } catch (err) {
      showError(root, err);
    }
  });
}

async function setupView() {
  const root = render('tpl-setup');
  const form = $(root, 'form');
  const range = form.elements.count;
  range.addEventListener('input', () => { $(root, 'count-label').textContent = `(${range.value})`; });
  try {
    const { categories } = await api('GET', '/api/categories');
    const select = form.elements.category;
    for (const c of categories) {
      const opt = el('option', `${c.name} (${c.total})`);
      opt.value = c.name;
      select.append(opt);
    }
    if (!categories.length) showError(root, new Error('No questions loaded yet. Ask an admin to run the seed script.'));
  } catch (err) {
    return handleAuthError(err) || showError(root, err);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      state.quiz = await api('POST', '/api/quizzes', {
        category: form.elements.category.value,
        difficulty: form.elements.difficulty.value,
        count: Number(range.value),
      });
      state.quiz.clientStart = Date.now();
      location.hash = '#/quiz';
    } catch (err) {
      showError(root, err);
    }
  });
}

function quizView() {
  const quiz = state.quiz;
  if (!quiz) { location.hash = '#/setup'; return; }
  const root = render('tpl-quiz');
  $(root, 'title').textContent = `${quiz.category} · ${quiz.difficulty}`;
  const list = $(root, 'questions');
  quiz.questions.forEach((q, i) => {
    const li = el('li', undefined, 'question');
    const fs = document.createElement('fieldset');
    fs.append(el('legend', q.question));
    for (const choice of q.choices) {
      const label = el('label', undefined, 'choice');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = `q${q.id}`;
      input.value = choice;
      label.append(input, ` ${choice}`);
      fs.append(label);
    }
    li.append(fs);
    list.append(li);
    if (i === 0) li.querySelector('input')?.focus();
  });

  const form = $(root, 'form');

  // Update quiz progress and highlight selected answers.
  const progressText = $(root, 'progress-text');
  const progressBar = $(root, 'progress-bar');

  function updateProgress() {
    const answered = form.querySelectorAll(
      'input[type="radio"]:checked'
    ).length;

    const total = quiz.questions.length;

    progressText.textContent = `${answered} of ${total} answered`;
    progressBar.value = total ? (answered / total) * 100 : 0;

    form.querySelectorAll('.choice').forEach((choice) => {
      const selected = choice.querySelector('input').checked;
      choice.classList.toggle('selected', selected);
    });
  }

  form.addEventListener('change', updateProgress);
  updateProgress();

  let submitted = false;
  async function submit() {
    if (submitted) return;
    submitted = true;
    stopTimer();
    const answers = quiz.questions.map((q) => ({
      questionId: q.id,
      answer: form.querySelector(`input[name="q${q.id}"]:checked`)?.value ?? null,
    }));
    try {
      state.lastResult = await api('POST', `/api/quizzes/${quiz.quizId}/submit`, { answers });
      state.quiz = null;
      location.hash = '#/results';
    } catch (err) {
      submitted = false;
      showError(root, err);
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });

  // Countdown (display only: the server enforces the real limit)
  const timerEl = $(root, 'timer');
  const deadline = quiz.clientStart + quiz.timeLimitSec * 1000;
  function tick() {
    const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    timerEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    timerEl.classList.toggle('warn', left <= 30);
    if (left === 0) submit();
  }
  tick();
  state.timerId = setInterval(tick, 1000);
}

function resultsView() {
  const r = state.lastResult;
  if (!r) { location.hash = '#/history'; return; }
  const root = render('tpl-results');
  $(root, 'score').textContent = `${r.score} / ${r.total} correct (${r.percent}%) in ${r.elapsedSec} s`;
  const list = $(root, 'feedback');
  for (const f of r.feedback) {
    const li = el('li', undefined, f.correct ? 'right' : 'wrong');
    li.append(el('p', f.question, 'q'));
    li.append(el('p', `Your answer: ${f.yourAnswer ?? '(left blank)'} ${f.correct ? '✓' : '✗'}`));
    if (!f.correct) li.append(el('p', `Correct answer: ${f.correctAnswer}`));
    if (f.explanation) li.append(el('p', f.explanation, 'muted'));
    list.append(li);
  }
}

async function historyView() {
  const root = render('tpl-history');
  try {
    const [stats, { results }] = await Promise.all([api('GET', '/api/stats'), api('GET', '/api/results')]);
    $(root, 'overall').textContent = stats.attempts
      ? `${stats.attempts} ${stats.attempts === 1 ? 'quiz' : 'quizzes'} taken · overall average ${stats.averagePercent}%`
      : 'No quizzes yet. Start one to see your progress here.';
    const cats = $(root, 'cats').tBodies[0];
    for (const c of stats.categories) {
      const tr = document.createElement('tr');
      tr.append(el('td', c.category), el('td', c.attempts), el('td', `${c.averagePercent}%`), el('td', `${c.bestPercent}%`));
      cats.append(tr);
    }
    const rows = $(root, 'results').tBodies[0];
    for (const r of results) {
      const tr = document.createElement('tr');
      tr.append(
        el('td', new Date(r.submittedAt).toLocaleString()),
        el('td', r.category),
        el('td', r.difficulty),
        el('td', `${r.score}/${r.total} (${r.percent}%)`),
        el('td', `${r.durationSec} s`),
      );
      rows.append(tr);
    }
  } catch (err) {
    handleAuthError(err);
  }
}


// ---------- AI Study Coach ----------
const COACH_EXAMPLES = [
  "What's my weakest category?",
  'Summarize my progress.',
  'What did I get wrong recently?',
  'Make me a hard quiz on my weakest topic.',
];

function coachView() {
  const root = render('tpl-coach');
  const chat = $(root, 'chat');
  const form = $(root, 'form');
  const input = form.elements.message;
  const send = $(root, 'send');

  function addMessage(role, text, extra = {}) {
    const li = el('li', undefined, `msg ${role}`);
    li.append(el('p', text));
    if (extra.toolCalls?.length) {
      const tools = el('p', undefined, 'tools');
      tools.append('Looked up: ');
      for (const t of extra.toolCalls) tools.append(el('span', t.name.replaceAll('_', ' ') + (t.needsApproval ? ' (needs approval)' : ''), t.isError ? 'tag err' : 'tag'));
      li.append(tools);
    }
    if (extra.pendingApproval) {
      // Human-in-the-loop gate (from the Lecture 10 reference): nothing is created until the user approves.
      const { name, args } = extra.pendingApproval;
      const row = el('p', undefined, 'approve-row');
      const ok = el('button', 'Approve and start', 'primary');
      const no = el('button', 'No thanks');
      ok.type = 'button';
      no.type = 'button';
      ok.addEventListener('click', async () => {
        ok.disabled = true;
        no.disabled = true;
        try {
          const { quiz } = await api('POST', '/api/coach/approve', { name, args });
          state.quiz = { ...quiz, clientStart: Date.now() };
          location.hash = '#/quiz';
        } catch (err) {
          ok.disabled = false;
          no.disabled = false;
          if (!handleAuthError(err)) showError(view, err);
        }
      });
      no.addEventListener('click', () => { row.replaceChildren(el('span', 'Cancelled. Nothing was created.', 'muted')); });
      row.append(ok, ' ', no);
      li.append(row);
    }
    chat.append(li);
    li.scrollIntoView({ block: 'nearest' });
  }

  for (const m of state.coachHistory) addMessage(m.role, m.content);
  if (!state.coachHistory.length) addMessage('assistant', 'Hi! Ask me about your results, or ask for a quiz.');

  const chips = $(root, 'chips');
  for (const ex of COACH_EXAMPLES) {
    const b = el('button', ex, 'chip');
    b.type = 'button';
    b.addEventListener('click', () => { input.value = ex; form.requestSubmit(); });
    chips.append(b);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    $(root, 'error').textContent = '';
    addMessage('user', message);
    input.value = '';
    send.disabled = true;
    const thinking = el('li', 'Thinking…', 'msg assistant pending');
    chat.append(thinking);
    try {
      const res = await api('POST', '/api/coach', { message, history: state.coachHistory });
      thinking.remove();
      addMessage('assistant', res.reply, res);
      $(root, 'brain').textContent = `Brain: ${res.brain}`;
      state.coachHistory.push({ role: 'user', content: message }, { role: 'assistant', content: res.reply });
      state.coachHistory = state.coachHistory.slice(-10);
    } catch (err) {
      thinking.remove();
      if (!handleAuthError(err)) showError(root, err);
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
  input.focus();
}

// ---------- Evaluation page (public) ----------
function barChart(groups) {
  // Grouped bar chart drawn as inline SVG (no chart library needed).
  const NS = 'http://www.w3.org/2000/svg';
  const W = 640; const H = 260; const pad = { l: 40, r: 10, t: 10, b: 50 };
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'bars');
  const plotH = H - pad.t - pad.b;
  const slot = (W - pad.l - pad.r) / groups.length;
  const mk = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    svg.append(n);
    return n;
  };
  for (const tick of [0, 25, 50, 75, 100]) {
    const y = pad.t + plotH * (1 - tick / 100);
    mk('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'grid' });
    mk('text', { x: pad.l - 6, y: y + 4, class: 'axis', 'text-anchor': 'end' }, `${tick}%`);
  }
  groups.forEach((g, i) => {
    const x0 = pad.l + i * slot + slot * 0.15;
    const bw = slot * 0.33;
    [['answerAccuracy', 'bar-a'], ['toolAccuracy', 'bar-b']].forEach(([key, cls], j) => {
      const h = plotH * (g[key] / 100);
      const r = mk('rect', { x: x0 + j * bw, y: pad.t + plotH - h, width: bw - 4, height: h, class: cls, rx: 3 });
      mk('title', {}, `${g.group}: ${key === 'answerAccuracy' ? 'answer' : 'tool'} accuracy ${g[key]}%`);
      r.append(svg.lastChild);
      mk('text', { x: x0 + j * bw + (bw - 4) / 2, y: pad.t + plotH - h - 4, class: 'val', 'text-anchor': 'middle' }, `${g[key]}`);
    });
    mk('text', { x: pad.l + i * slot + slot / 2, y: H - pad.b + 18, class: 'axis', 'text-anchor': 'middle' }, g.group.split(' /')[0]);
  });
  return svg;
}

async function evaluationView() {
  const root = render('tpl-evaluation');
  let data;
  try {
    data = await api('GET', '/api/evaluation');
  } catch (err) {
    $(root, 'meta').textContent = err.message;
    return;
  }
  const { offline, live } = data;
  $(root, 'live').textContent = live.requests
    ? `${live.requests} coach requests served by this server · average latency ${live.avgLatencyMs} ms · ${live.failures} failures`
    : 'No coach requests logged on this server yet.';
  if (!offline) {
    $(root, 'meta').textContent = 'The evaluation has not been run yet. Run "npm run eval" to generate results.';
    return;
  }
  $(root, 'meta').textContent = `Model ${offline.model} · ${offline.testSetSize} labelled test questions · run ${new Date(offline.runAt).toLocaleString()}`;
  const s = offline.summary;
  const sum = $(root, 'summary').tBodies[0];
  for (const [k, v] of [
    ['Answer accuracy', `${s.answerAccuracy}%`],
    ['Tool-selection accuracy', `${s.toolSelectionAccuracy}%`],
    ['Hallucination rate (auto-flagged)', `${s.hallucinationRate}%`],
    ['Average latency', `${s.avgLatencyMs} ms (p95 ${s.p95LatencyMs} ms)`],
    ['Cost per 100 requests', `$${s.costPer100RequestsUsd}`],
  ]) {
    const tr = document.createElement('tr');
    tr.append(el('td', k), el('td', v));
    sum.append(tr);
  }
  const chart = $(root, 'chart');
  chart.append(barChart(offline.groups));
  const legend = el('p', undefined, 'legend');
  legend.append(el('span', 'Answer accuracy', 'key a'), el('span', 'Tool accuracy', 'key b'));
  chart.append(legend);
  const gt = $(root, 'groups').tBodies[0];
  for (const g of offline.groups) {
    const tr = document.createElement('tr');
    tr.append(el('td', g.group), el('td', g.n), el('td', `${g.answerAccuracy}%`), el('td', `${g.toolAccuracy}%`), el('td', `${g.avgLatencyMs} ms`));
    gt.append(tr);
  }
  const fl = $(root, 'failures');
  const bad = offline.items.filter((r) => !r.answerOk || !r.toolOk || r.hallucinationFlags.length);
  if (!bad.length) fl.append(el('li', 'No failures in this run.'));
  for (const r of bad) {
    const li = document.createElement('li');
    li.append(el('strong', `${r.id} `), el('span', `"${r.prompt}" → ${r.reply}`));
    const why = [!r.answerOk && 'wrong answer', !r.toolOk && 'missing tool', ...r.hallucinationFlags].filter(Boolean).join('; ');
    li.append(el('span', ` (${why})`, 'muted'));
    fl.append(li);
  }
}

// ---------- Routing ----------
function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

function handleAuthError(err) {
  if (err.status === 401) {
    state.user = null;
    setNav();
    location.hash = '#/login';
    return true;
  }
  return false;
}

const routes = {
  '#/login': () => authView('login'),
  '#/register': () => authView('register'),
  '#/setup': setupView,
  '#/quiz': quizView,
  '#/results': resultsView,
  '#/history': historyView,
  '#/coach': coachView,
  '#/evaluation': evaluationView,
};
const PUBLIC = new Set(['#/login', '#/register']);
const OPEN = new Set(['#/evaluation']); // viewable with or without logging in

function router() {
  const hash = routes[location.hash] ? location.hash : '#/setup';
  if (!state.user && !PUBLIC.has(hash) && !OPEN.has(hash)) { location.hash = '#/login'; return; }
  if (state.user && PUBLIC.has(hash)) { location.hash = '#/setup'; return; }
  routes[hash]();
}

document.getElementById('logout').addEventListener('click', async () => {
  await api('POST', '/api/auth/logout').catch(() => {});
  state.user = null;
  state.coachHistory = [];
  setNav();
  location.hash = '#/login';
});

(async function init() {
  try {
    ({ user: state.user } = await api('GET', '/api/auth/me'));
  } catch { state.user = null; }
  setNav();
  window.addEventListener('hashchange', router);
  router();
})();
