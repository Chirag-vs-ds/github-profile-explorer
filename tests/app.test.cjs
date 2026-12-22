// Dependency-free logic/DOM-contract tests. This is not a browser layout engine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

class Element {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.style = {}; this.hidden = false; this.disabled = false; this.value = ''; this.text = ''; }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  set innerHTML(_) { throw new Error('Unsafe HTML rendering'); }
  append(...children) { for (const child of children) this.children.push(...(child.tagName === '#fragment' ? child.children : [child])); }
  replaceChildren(...children) { this.text = ''; this.children = []; this.append(...children); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  focus() { this.focused = true; }
}
function setup() {
  const nodes = {};
  for (const match of html.matchAll(/<([\w-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const node = nodes[match[2]] = new Element(match[1]);
    node.hidden = /\bhidden\b/.test(match[0]);
    node.disabled = /\bdisabled\b/.test(match[0]);
  }
  nodes.sort.value = 'updated';
  const calls = [], queue = [];
  const context = vm.createContext({ Intl, Date, Set, Object, Number, Error, AbortController, encodeURIComponent, setTimeout,
    document: { getElementById: id => nodes[id] || null, createElement: tag => new Element(tag), createDocumentFragment: () => new Element('#fragment') },
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      assert.ok(queue.length, `Unexpected request: ${url}`);
      const response = queue.shift();
      if (response instanceof Error) throw response;
      return typeof response === 'function' ? response(options) : response;
    }
  });
  vm.runInContext(source, context);
  const run = code => vm.runInContext(code, context);
  return { nodes, calls, queue, run, context, search: value => { nodes.username.value = value; return nodes['search-form'].listeners.submit({ preventDefault() {} }); } };
}
function response(data, status = 200, headers = {}) {
  return { ok: status >= 200 && status < 300, status, headers: { get: key => headers[key.toLowerCase()] ?? null }, json: async () => data };
}
const user = (login = 'example', count = 3) => ({ id: 1, login, name: 'Example', bio: null, location: null, public_repos: count, followers: 2, following: 3 });
const repo = (id, stars = id, updated = `2026-01-0${id}T00:00:00Z`) => ({ id, name: `repo${id}`, owner: { login: 'example' }, description: null, language: null, stargazers_count: stars, forks_count: 1, updated_at: updated });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('report button enables after profile load and handles missing PDF libraries', async () => {
  const app = setup(); assert.equal(app.nodes['download-report'].disabled, true);
  assert.match(html, /id="download-report"[^>]*disabled/);
  app.queue.push(response(user()), response([])); await app.search('example');
  assert.equal(app.nodes['download-report'].disabled, false);
  await app.nodes['download-report'].listeners.click();
  assert.match(app.nodes['report-status'].textContent, /PDF libraries could not be loaded/);
  assert.equal(app.nodes['download-report'].disabled, false);
});
test('report is created from a snapshot and saved with the username', async () => {
  const app = setup(), tables = [];
  let filename;
  app.context.jspdf = { jsPDF: class {
    constructor() { this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 }, getNumberOfPages: () => 1 }; }
    setFillColor() {} rect() {} setTextColor() {} setFont() {} setFontSize() {} text() {} setDrawColor() {} line() {} setPage() {} addPage() {} link() {}
    autoTable(options) { tables.push(options); this.lastAutoTable = { finalY: 200 }; }
    save(name) { filename = name; }
  } };
  app.queue.push(response(user('example', 2)), response([{ ...repo(1), language: 'Python' }, { ...repo(2), language: null }]));
  await app.search('example'); await app.nodes['download-report'].listeners.click();
  assert.equal(filename, 'example_Portfolio_Report.pdf');
  assert.ok(tables.some(table => JSON.stringify(table.body).includes('50.0%')));
  assert.ok(tables.some(table => JSON.stringify(table.body).includes('github.com/example/repo1')));
  assert.equal(app.calls.length, 2);
  assert.match(app.nodes['report-status'].textContent, /download started/);
});
test('invalid submission cancels a pending report and clears its progress message', async () => {
  const app = setup(); let timer;
  app.context.setTimeout = callback => { timer = callback; };
  app.queue.push(response(user()), response([])); await app.search('example');
  const pending = app.nodes['download-report'].listeners.click();
  assert.match(app.nodes['report-status'].textContent, /Generating/);
  await app.search('bad--name');
  assert.equal(app.nodes['report-status'].textContent, '');
  timer(); await pending;
  assert.equal(app.nodes['report-status'].textContent, '');
  assert.equal(app.nodes['download-report'].disabled, false);
});

test('analytics count languages, unknowns and tied leaders with loaded total as denominator', async () => {
  const app = setup();
  app.queue.push(response(user()), response([
    { ...repo(1), language: 'JavaScript' }, { ...repo(2), language: 'Python' },
    { ...repo(3), language: null }, { ...repo(4), language: ' ' }
  ]));
  await app.search('example');
  assert.match(app.nodes['analytics-top'].textContent, /languages: JavaScript, Python/);
  assert.match(app.nodes['language-list'].textContent, /JavaScript1 · 25.0%/);
  assert.match(app.nodes['language-list'].textContent, /Unknown \(no language detected\)2 · 50.0%/);
  assert.match(app.nodes['analytics-status'].textContent, /Chart unavailable/);
  assert.equal(app.calls.length, 2);
});
test('analytics chart is recreated after pagination and destroyed for a new search', async () => {
  const app = setup(), charts = [];
  app.context.Chart = class {
    constructor(canvas, config) { this.config = config; this.destroyed = false; charts.push(this); }
    destroy() { this.destroyed = true; }
  };
  app.queue.push(response(user('first', 2)), response([{ ...repo(1), language: 'JavaScript' }], 200, { link: '<next>; rel="next"' }));
  await app.search('first');
  assert.equal(charts.length, 1);
  assert.equal(charts[0].config.type, 'doughnut');
  assert.match(app.nodes['analytics-status'].textContent, /Load more/);
  app.queue.push(response([{ ...repo(2), language: 'Python' }]));
  await app.nodes['load-more'].listeners.click();
  assert.equal(charts[0].destroyed, true);
  assert.equal(charts.length, 2);
  assert.equal(charts[1].config.data.datasets[0].data.length, 2);
  assert.match(app.nodes['analytics-status'].textContent, /All available pages loaded/);
  app.queue.push(response(user('second', 0)), response([])); await app.search('second');
  assert.equal(charts[1].destroyed, true);
  assert.equal(app.nodes['analytics-chart-container'].hidden, true);
  assert.equal(app.nodes['language-list'].children.length, 0);
  assert.match(app.nodes['analytics-status'].textContent, /No fetched repositories/);
});
test('repeated searches replace chart data and ignore late repository responses', async () => {
  const app = setup(), charts = [], late = deferred();
  app.context.Chart = class {
    constructor(canvas, config) { this.config = config; this.destroyed = false; charts.push(this); }
    destroy() { this.destroyed = true; }
  };
  app.queue.push(response(user('first')), response([{ ...repo(1), language: 'Python' }]));
  await app.search('first');
  app.queue.push(response(user('slow')), () => late.promise);
  const oldSearch = app.search('slow'); await tick();
  assert.equal(charts[0].destroyed, true);
  app.queue.push(response(user('latest')), response([{ ...repo(2), language: 'JavaScript' }]));
  await app.search('latest');
  late.resolve(response([{ ...repo(3), language: 'Rust' }])); await oldSearch;
  assert.equal(charts.length, 2);
  assert.equal(charts[1].config.data.labels[0], 'JavaScript');
  assert.match(app.nodes['language-list'].textContent, /JavaScript1 · 100.0%/);
  assert.doesNotMatch(app.nodes['language-list'].textContent, /Python|Rust/);
});
test('unknown-only languages and failed initial repository loading are clear', async () => {
  const app = setup(); app.queue.push(response(user()), response([{ ...repo(1), language: null }]));
  await app.search('example');
  assert.match(app.nodes['analytics-top'].textContent, /No primary languages detected/);
  assert.match(app.nodes['language-list'].textContent, /100.0%/);
  app.queue.push(response(user('other')), response(null, 503)); await app.search('other');
  assert.match(app.nodes['analytics-status'].textContent, /could not be loaded/);
  assert.equal(app.nodes['language-list'].children.length, 0);
});
test('analytics renders language names as text even if they resemble markup', async () => {
  const app = setup(); app.queue.push(response(user()), response([{ ...repo(1), language: '<script>alert(1)</script>' }]));
  await app.search('example');
  assert.match(app.nodes['language-list'].textContent, /<script>alert\(1\)<\/script>/);
});

test('live GitHub profiles feed analytics without extra requests', { skip: process.env.LIVE_GITHUB_TESTS !== '1' }, async () => {
  for (const username of ['octocat', 'torvalds']) {
    const app = setup(); let requests = 0;
    app.context.fetch = async (url, options) => { requests++; return fetch(url, options); };
    await app.search(username);
    assert.equal(app.nodes.error.hidden, true, `${username}: ${app.nodes.error.textContent}`);
    assert.equal(app.nodes['repo-error'].hidden, true, `${username}: ${app.nodes['repo-error'].textContent}`);
    assert.equal(requests, 2);
    const total = app.run('state.repos.length');
    assert.ok(total > 0, `${username} has loaded repositories`);
    assert.match(app.nodes['analytics-status'].textContent, new RegExp(`Based on ${total} fetched`));
    const counts = app.run('calculateLanguageDistribution(state.repos).reduce((sum, entry) => sum + entry.count, 0)');
    assert.equal(counts, total);
    assert.ok(app.nodes['language-list'].children.length > 0);
  }
});
test('live profile with more than 100 repositories updates analytics after next page', { skip: process.env.LIVE_GITHUB_TESTS !== '1' }, async () => {
  const app = setup(); let requests = 0;
  app.context.fetch = async (url, options) => { requests++; return fetch(url, options); };
  await app.search('sindresorhus');
  assert.equal(app.nodes.error.hidden, true, app.nodes.error.textContent);
  assert.equal(app.nodes['repo-error'].hidden, true, app.nodes['repo-error'].textContent);
  assert.equal(app.run('state.repos.length'), 100);
  assert.equal(app.nodes['load-more'].hidden, false);
  await app.nodes['load-more'].listeners.click();
  assert.equal(app.nodes['repo-error'].hidden, true, app.nodes['repo-error'].textContent);
  const count = app.run('state.repos.length');
  assert.ok(count > 100);
  assert.equal(app.run('new Set(state.repos.map(repo => repo.id)).size'), count);
  assert.equal(app.run('calculateLanguageDistribution(state.repos).reduce((sum, entry) => sum + entry.count, 0)'), count);
  assert.match(app.nodes['analytics-status'].textContent, new RegExp(`Based on ${count} fetched`));
  assert.equal(requests, 3);
});
test('live zero-repository profile and nonexistent username show correct states', { skip: process.env.LIVE_GITHUB_TESTS !== '1' }, async () => {
  const app = setup();
  app.context.fetch = (url, options) => fetch(url, options);
  await app.search('ghost');
  assert.equal(app.nodes.error.hidden, true, app.nodes.error.textContent);
  assert.equal(app.run('state.repos.length'), 0);
  assert.equal(app.nodes['repo-empty'].hidden, false);
  assert.match(app.nodes['analytics-status'].textContent, /No fetched repositories/);
  await app.search('profile-explorer-test-404-938472019');
  assert.match(app.nodes.error.textContent, /couldn’t be found/);
  assert.equal(app.nodes.loading.hidden, true);
});

test('HTML IDs are unique and all JavaScript UI references exist', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  const app = setup();
  assert.equal(app.run('Object.values(ui).every(Boolean)'), true);
});
test('empty, whitespace, URLs, punctuation, Unicode and invalid hyphens send no requests', async () => {
  const app = setup();
  for (const input of ['', '   ', '-name', 'name-', 'bad--name', 'a_b', 'a.b', 'a b', 'https://github.com/a', '<script>', 'é', 'a'.repeat(40)]) {
    await app.search(input);
    assert.equal(app.nodes.error.hidden, false, input);
    assert.equal(app.nodes.username.attributes['aria-invalid'], 'true');
  }
  assert.equal(app.calls.length, 0);
});
test('valid usernames, trimming, case and length boundaries', async () => {
  for (const name of ['a', '9', 'A-B', 'a'.repeat(39), ' octocat ']) {
    const app = setup(); app.queue.push(response(user(name.trim(), 0)), response([]));
    await app.search(name);
    assert.equal(app.nodes.error.hidden, true);
    assert.equal(app.calls[0].url, `https://api.github.com/users/${name.trim()}`);
    assert.match(app.calls[1].url, /per_page=100&page=1$/);
    assert.equal(app.nodes.results.hidden, false);
  }
});
test('profile fallbacks and zero-repository empty state', async () => {
  const app = setup(); app.queue.push(response({ ...user('example', 0), name: null }), response([]));
  await app.search('example');
  assert.match(app.nodes.profile.textContent, /No bio provided/);
  assert.match(app.nodes.profile.textContent, /Location not shared/);
  assert.equal(app.nodes['repo-empty'].hidden, false);
  assert.equal(app.nodes['load-more'].hidden, true);
  assert.match(app.nodes['repo-summary'].textContent, /0 of 0/);
});
for (const [label, result, message] of [
  ['missing user', response(null, 404), /found/],
  ['network failure', new Error('offline'), /internet connection/],
  ['server failure', response(null, 503), /503/],
  ['access denied', response(null, 403), /refused/],
  ['primary rate limit', response(null, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000000000' }), /rate limit.*after/],
  ['HTTP 429', response(null, 429), /rate limit/],
  ['invalid JSON', { ...response(null), json: async () => { throw new SyntaxError('bad JSON'); } }, /unreadable/]
]) test(label + ' clears loading and displays an error', async () => {
  const app = setup(); app.queue.push(result); await app.search('example');
  assert.match(app.nodes.error.textContent, message);
  assert.equal(app.nodes.loading.hidden, true);
  assert.equal(app.nodes.results.hidden, true);
  assert.equal(app.nodes.welcome.hidden, false);
});
test('secondary rate limit honors Retry-After instead of unrelated quota reset', async () => {
  const app = setup(); app.queue.push(response(null, 403, { 'retry-after': '120', 'x-ratelimit-reset': '2000000000' }));
  await app.search('example');
  assert.match(app.nodes.error.textContent, /120 seconds/);
});
test('profile and repository loading states, retry and cleanup', async () => {
  const app = setup(), profile = deferred(), repositories = deferred();
  app.queue.push(() => profile.promise, () => repositories.promise);
  const pending = app.search('example');
  assert.equal(app.nodes.loading.hidden, false);
  profile.resolve(response(user())); await tick();
  assert.equal(app.nodes.loading.hidden, true);
  assert.equal(app.nodes.results.hidden, false);
  assert.equal(app.nodes['repo-list'].attributes['aria-busy'], 'true');
  repositories.resolve(response(null, 503)); await pending;
  assert.match(app.nodes['repo-error'].textContent, /503/);
  assert.equal(app.nodes['load-more'].disabled, false);
  assert.equal(app.nodes['repo-list'].attributes['aria-busy'], 'false');
  app.queue.push(response([repo(1)])); await app.nodes['load-more'].listeners.click();
  assert.equal(app.nodes['repo-error'].hidden, true);
  assert.match(app.calls[2].url, /page=1$/);
});
test('pagination deduplicates and retries the same page without losing cards', async () => {
  const app = setup();
  app.queue.push(response(user()), response([repo(1), repo(2)], 200, { link: '<next>; rel="next"' }));
  await app.search('example');
  assert.equal(app.nodes['load-more'].hidden, false);
  app.queue.push(new Error('offline')); await app.nodes['load-more'].listeners.click();
  assert.equal(app.nodes['repo-list'].children.length, 2);
  app.queue.push(response([repo(2), repo(3)])); await app.nodes['load-more'].listeners.click();
  assert.equal(app.nodes['repo-list'].children.length, 3);
  assert.match(app.calls[2].url, /page=2$/); assert.match(app.calls[3].url, /page=2$/);
  assert.equal(app.nodes['load-more'].hidden, true);
});
test('stars and updated sorting are descending with stable name tie-breaks', async () => {
  const app = setup(); app.queue.push(response(user()), response([repo(1, 9), repo(3, 4), repo(2, 9)]));
  await app.search('example');
  const names = () => app.nodes['repo-list'].children.map(card => card.children[0].textContent.slice(0, 5));
  assert.deepEqual(names(), ['repo3', 'repo2', 'repo1']);
  app.nodes.sort.value = 'stars'; app.nodes.sort.listeners.change();
  assert.deepEqual(names(), ['repo1', 'repo2', 'repo3']);
  assert.equal(app.run('state.repos[0].id'), 1);
});
test('new search aborts old profile request and ignores a late result', async () => {
  const app = setup(), old = deferred(); app.queue.push(() => old.promise);
  const first = app.search('old');
  app.queue.push(response(user('new')), response([repo(1)])); await app.search('new');
  assert.equal(app.calls[0].signal.aborted, true);
  old.resolve(response(user('old'))); await first;
  assert.equal(app.run('state.user.login'), 'new');
  assert.equal(app.nodes.loading.hidden, true);
});
test('new search ignores late repository results and resets pagination', async () => {
  const app = setup(), old = deferred(); app.queue.push(response(user('old')), () => old.promise);
  const first = app.search('old'); await tick();
  app.queue.push(response(user('new', 0)), response([])); await app.search('new');
  old.resolve(response([repo(1)], 200, { link: '<next>; rel="next"' })); await first;
  assert.equal(app.run('state.user.login'), 'new');
  assert.equal(app.nodes['repo-list'].children.length, 0);
  assert.equal(app.nodes['load-more'].hidden, true);
});
test('invalid submission cancels pending search and cannot show stale results', async () => {
  const app = setup(), old = deferred(); app.queue.push(() => old.promise);
  const first = app.search('example'); await app.search('bad--name');
  assert.equal(app.calls[0].signal.aborted, true);
  assert.equal(app.nodes.loading.hidden, true);
  old.resolve(response(user())); await first;
  assert.equal(app.nodes.results.hidden, true);
  assert.equal(app.nodes.error.hidden, false);
});
test('abort while parsing JSON remains an AbortError', async () => {
  const app = setup(); const aborted = Object.assign(new Error('aborted'), { name: 'AbortError' });
  app.queue.push({ ...response(null), json: async () => { throw aborted; } });
  await assert.rejects(app.run('fetchGitHub("/users/example")'), { name: 'AbortError' });
});
test('invalid input during repository loading permits a clean retry', async () => {
  const app = setup(), old = deferred();
  app.queue.push(response(user()), () => old.promise);
  const first = app.search('example'); await tick();
  await app.search('');
  assert.equal(app.calls[1].signal.aborted, true);
  assert.equal(app.nodes['load-more'].disabled, false);
  assert.equal(app.nodes['repo-list'].attributes['aria-busy'], 'false');
  app.queue.push(response([repo(2)])); await app.nodes['load-more'].listeners.click();
  assert.equal(app.calls[2].signal.aborted, false);
  old.resolve(response([repo(1)])); await first;
  assert.match(app.nodes['repo-list'].textContent, /^repo2/);
  assert.equal(app.nodes['repo-list'].children.length, 1);
});
test('repeated success, failure and recovery clear stale UI', async () => {
  const app = setup();
  app.queue.push(response(user()), response([repo(1)])); await app.search('example');
  app.queue.push(response(null, 404)); await app.search('missing');
  assert.equal(app.nodes.results.hidden, true);
  app.queue.push(response(user('recovered', 0)), response([])); await app.search('recovered');
  assert.equal(app.nodes.error.hidden, true);
  assert.equal(app.nodes.results.hidden, false);
  assert.equal(app.nodes['repo-list'].children.length, 0);
  assert.equal(app.nodes['search-label'].textContent, 'Explore');
  assert.doesNotMatch(source, /ui\["search-button"\]\.textContent\s*=/);
  assert.doesNotMatch(html, /maxlength=/);
});
test('Retry-After HTTP date and malformed header fallback', async () => {
  const app = setup();
  app.queue.push(response(null, 429, { 'retry-after': 'Wed, 01 Jan 2031 00:00:00 GMT' }));
  await app.search('example'); assert.match(app.nodes.error.textContent, /after/);
  app.queue.push(response(null, 429, { 'retry-after': 'invalid', 'x-ratelimit-reset': 'invalid' }));
  await app.search('example'); assert.match(app.nodes.error.textContent, /few minutes/);
  assert.doesNotMatch(app.nodes.error.textContent, /Invalid Date|NaN/);
});
test('API text remains literal and external links use safe origins and rel', async () => {
  const app = setup(), payload = '<img src=x onerror=alert(1)>';
  app.queue.push(response({ ...user(), name: payload, bio: payload, location: payload, html_url: 'javascript:alert(1)' }),
    response([{ ...repo(1), name: payload, description: payload, language: payload, html_url: 'javascript:alert(1)' }]));
  await app.search('example');
  assert.match(app.nodes.profile.textContent, /<img src=x/);
  assert.match(app.nodes['repo-list'].textContent, /<img src=x/);
  function inspect(node) {
    if (node.tagName === 'a') { assert.equal(new URL(node.href).origin, 'https://github.com'); assert.equal(node.rel, 'noopener noreferrer'); }
    for (const child of node.children) inspect(child);
  }
  inspect(app.nodes.profile); inspect(app.nodes['repo-list']);
  assert.doesNotMatch(source, /\.innerHTML\s*=|eval\s*\(|document\.write\s*\(/);
});
