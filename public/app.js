'use strict';
// Quizzie browser client: hash-based routing, fetch + async/await calls to the REST API.
// All server text is inserted with textContent (never innerHTML) to prevent XSS.

const view = document.getElementById('view');
const state = { user: null, quiz: null, timerId: null, lastResult: null };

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
};
const PUBLIC = new Set(['#/login', '#/register']);

function router() {
  const hash = routes[location.hash] ? location.hash : '#/setup';
  if (!state.user && !PUBLIC.has(hash)) { location.hash = '#/login'; return; }
  if (state.user && PUBLIC.has(hash)) { location.hash = '#/setup'; return; }
  routes[hash]();
}

document.getElementById('logout').addEventListener('click', async () => {
  await api('POST', '/api/auth/logout').catch(() => {});
  state.user = null;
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
