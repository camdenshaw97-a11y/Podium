// Replies: a stand-in Podium + the real connector with an approval password set.
// The point of most checks: nothing reaches Podium unless the owner pressed Send.
'use strict';
const http = require('http');
const {spawn} = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MOCK_PORT = 18911, PORT = 18912;
const base = `http://127.0.0.1:${PORT}`;
const CONV = '00000000-0000-4000-8000-000000001007', LOC = '00000000-0000-4000-8000-000000000001';
const PASSWORD = 'correct horse battery';
const salt = crypto.randomBytes(16);
const HASH = `scrypt:${salt.toString('hex')}:${crypto.scryptSync(PASSWORD, salt, 32).toString('hex')}`;
const mockState = {sent: [], answer: 200, delay: 0, closed: false, access: 'A1', refreshes: 0, readsFail: false, scope: ''};
let messages = [{uid: 'm1', body: 'Can you <b>come</b> Thursday?', createdAt: '2026-12-01T10:00:00Z', contactName: 'Dana Whitfield', items: [{sourceType: 'inbound'}]}];

const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    const json = (code, obj) => { res.writeHead(code, {'content-type': 'application/json'}); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/oauth/token') { mockState.refreshes++; return json(200, {access_token: mockState.access, refresh_token: 'R2'}); }
    if (req.headers.authorization !== `Bearer ${mockState.access}`) return json(401, {message: 'expired'});
    if (req.method === 'POST' && url.pathname === '/v4/messages') {
      if (mockState.answer === 'drop') { mockState.sent.push(JSON.parse(body)); return req.socket.destroy(); }
      if (mockState.answer !== 200) return json(mockState.answer, {message: 'no thanks'});
      mockState.sent.push(JSON.parse(body));
      return setTimeout(() => json(200, {data: {uid: 'new'}}), mockState.delay);
    }
    if (req.method !== 'GET') { mockState.sent.push({unexpected: `${req.method} ${url.pathname}`}); return json(405, {}); }
    if (mockState.readsFail) return json(503, {message: 'down'});
    if (url.pathname === `/v4/conversations/${CONV}/messages`) return json(200, {data: [...messages].reverse(), metadata: {}});
    if (url.pathname === `/v4/conversations/${CONV}`) return json(200, {data: {uid: CONV, contactName: 'Dana <i>Whitfield</i>', closed: mockState.closed, locationUid: LOC, channel: {type: 'phone', identifier: '+16195550142'}}});
    if (url.pathname === '/v4/users') return json(200, {data: []});
    return json(404, {message: 'not found'});
  });
});

let pass = 0, fail = 0, log = '';
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`); };
async function rpc(method, params) {
  const res = await fetch(`${base}/mcp`, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer mcptoken'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})});
  return res.json();
}
const tool = async (name, args = {}) => { const r = await rpc('tools/call', {name, arguments: args}); return r.result ? {text: r.result.content[0].text, isError: r.result.isError} : {error: r.error}; };
const prepare = async (words = 'Yes, Thursday at 9 works.') => { const t = await tool('prepare_reply', {conversation_uid: CONV, text: words}); return (/draft_id: ([0-9a-f]{32})/.exec(t.text) || [])[1]; };
const field = (page, name) => (new RegExp(`name="${name}" value="([^"]*)"`).exec(page) || [])[1];
let cookie = '';
const get = async (p, c = cookie) => { const r = await fetch(base + p, {headers: c ? {cookie: c} : {}, redirect: 'manual'}); return {status: r.status, headers: r.headers, page: await r.text()}; };
const post = async (p, form, {c = cookie, origin = base} = {}) => { const r = await fetch(base + p, {method: 'POST', redirect: 'manual', headers: {'content-type': 'application/x-www-form-urlencoded', ...(origin ? {origin} : {}), ...(c ? {cookie: c} : {})}, body: new URLSearchParams(form)}); return {status: r.status, headers: r.headers, page: await r.text()}; };
const formOf = async id => { const {page} = await get(`/approve/${id}`); return {check: field(page, 'check'), seen: field(page, 'seen'), text: 'Yes, Thursday at 9 works.', action: 'send'}; };

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-'));
  fs.writeFileSync(path.join(dir, 'tokens.json'), JSON.stringify({access_token: 'A1', refresh_token: 'R1'}));
  const start = extra => new Promise(resolve => {
    const c = spawn('node', [path.join(__dirname, '..', 'server.js')], {env: {PATH: process.env.PATH, PORT: String(PORT), PODIUM_CLIENT_ID: 'cid', PODIUM_CLIENT_SECRET: 'csecret', PODIUM_MCP_TOKEN: 'mcptoken', SETUP_KEY: 'setupkey', PUBLIC_URL: base, STATE_DIR: dir, PODIUM_API_BASE: `http://127.0.0.1:${MOCK_PORT}/v4`, PODIUM_OAUTH_BASE: `http://127.0.0.1:${MOCK_PORT}/oauth`, ...extra}});
    c.stdout.on('data', d => { log += d; if (String(d).includes('listening')) resolve(c); });
    c.stderr.on('data', d => (log += d));
  });
  const stop = c => new Promise(r => { c.on('exit', r); c.kill(); });

  let child = await start({});
  try {
    // Off until a password is set
    check('off: no reply tools', (await rpc('tools/list', {})).result.tools.length === 5);
    check('off: prepare_reply refuses', (await tool('prepare_reply', {conversation_uid: CONV, text: 'x'})).isError);
    check('off: approval page is 404', (await get('/approve')).status === 404);
    let loc = (await fetch(`${base}/oauth/start?key=setupkey&again=1`, {redirect: 'manual'})).headers.get('location');
    check('off: sign-in asks for no write permission', !/write_/.test(loc));
    await stop(child);
    child = await start({APPROVE_HASH: HASH});
    loc = (await fetch(`${base}/oauth/start?key=setupkey&again=1`, {redirect: 'manual'})).headers.get('location');
    check('on: sign-in adds only write_messages', (loc.match(/write_\w+/g) || []).join() === 'write_messages');
    const tools = (await rpc('tools/list', {})).result.tools;
    check('on: two more tools, none that sends', tools.length === 7 && !tools.some(t => /send|approve/.test(t.name)));

    // Preparing
    let t = await tool('prepare_reply', {conversation_uid: CONV, text: ' '});
    check('empty reply refused', t.isError);
    check('over-long reply refused', (await tool('prepare_reply', {conversation_uid: CONV, text: 'x'.repeat(1501)})).isError);
    check('bad uid refused', (await tool('prepare_reply', {conversation_uid: '../users', text: 'x'})).isError);
    t = await tool('prepare_reply', {conversation_uid: CONV, text: 'Yes, Thursday at 9 works.'});
    check('draft answer says nothing was sent and links the page', /NOTHING HAS BEEN SENT/.test(t.text) && t.text.includes(`${base}/approve/`) && /\+16195550142/.test(t.text), t.text);
    let id = /draft_id: (\w+)/.exec(t.text)[1];
    check('check_reply: waiting', /Not sent/.test((await tool('check_reply', {draft_id: id})).text));

    // Without the password
    let r = await get(`/approve/${id}`);
    check('page without sign-in shows only the password box', /type="password"/.test(r.page) && !/Dana|Thursday/.test(r.page));
    check('unknown draft looks the same without sign-in', /type="password"/.test((await get(`/approve/${'0'.repeat(32)}`)).page));
    r = await post(`/approve/${id}`, {text: 'hi', action: 'send'});
    check('send without sign-in is refused', r.status === 403);
    r = await get(`/approve/${id}`, `__Host-podium_approver=${Date.now() + 1e9}.${'0'.repeat(64)}`);
    check('forged cookie refused', /type="password"/.test(r.page));
    r = await post('/approve/login', {password: 'mcptoken', next: id});
    check('the connector key is not the password', r.status === 403 && !r.headers.get('set-cookie'));
    r = await post('/approve/login', {password: PASSWORD, next: id}, {origin: 'https://evil.invalid'});
    check('sign-in from another site refused', r.status === 403 && !r.headers.get('set-cookie'));
    r = await post('/approve/login', {password: PASSWORD, next: 'https://evil.invalid'});
    check('sign-in cannot redirect elsewhere', r.status === 303 && r.headers.get('location') === '/approve');
    r = await post('/approve/login', {password: PASSWORD, next: id});
    const set = r.headers.get('set-cookie') || '';
    check('sign-in returns to the draft with a locked-down cookie', r.headers.get('location') === `/approve/${id}` && /Secure; HttpOnly; SameSite=Lax/.test(set), set);
    cookie = set.split(';')[0];

    // The page
    r = await get(`/approve/${id}`);
    check('page shows customer, number, conversation, draft', /\+16195550142/.test(r.page) && /Can you/.test(r.page) && /Yes, Thursday at 9 works\./.test(r.page));
    check('customer text is escaped', !/<b>come|<i>Whitfield/.test(r.page) && /&lt;b&gt;come/.test(r.page));
    check('page cannot be framed or cached', /frame-ancestors 'none'/.test(r.headers.get('content-security-policy')) && r.headers.get('cache-control') === 'no-store');
    check('list shows the waiting draft', (await get('/approve')).page.includes(`/approve/${id}`));
    check('looking sends nothing', mockState.sent.length === 0);

    // Refusals while signed in
    let form = await formOf(id);
    check('another site cannot press Send', (await post(`/approve/${id}`, form, {origin: 'https://evil.invalid'})).status === 403);
    check('a request without an origin cannot press Send', (await post(`/approve/${id}`, form, {origin: ''})).status === 403);
    check('a form without its check value is refused', (await post(`/approve/${id}`, {...form, check: ''})).status === 403);
    const other = await prepare('Other');
    check('a check value from another draft is refused', (await post(`/approve/${other}`, form)).status === 403);
    messages.push({uid: 'm2', body: 'Actually, cancel.', createdAt: '2026-12-01T11:00:00Z', contactName: 'Dana', items: [{sourceType: 'inbound'}]});
    r = await post(`/approve/${id}`, {...form, text: 'My edit'});
    check('new customer message stops the send, shows it, keeps the edit', r.status === 409 && /Actually, cancel/.test(r.page) && />\n?My edit</.test(r.page));
    mockState.readsFail = true;
    r = await post(`/approve/${id}`, form);
    check('unreadable conversation stops the send', r.status === 502 && /Nothing was sent/.test(r.page));
    mockState.readsFail = false;
    check('still nothing sent', mockState.sent.length === 0);

    // Sending
    form = await formOf(id);
    mockState.delay = 200;
    const both = await Promise.all([post(`/approve/${id}`, {...form, text: 'Edited: 9:30 works.\r\nSee you'}), post(`/approve/${id}`, {...form, text: 'Edited: 9:30 works.\r\nSee you'})]);
    mockState.delay = 0;
    check('double tap sends once', mockState.sent.length === 1 && both.some(b => /<h1>Sent/.test(b.page)), JSON.stringify(mockState.sent));
    check('Podium gets the edited text, this conversation, and it stays open', JSON.stringify(mockState.sent[0]) === JSON.stringify({conversationUid: CONV, locationUid: LOC, body: 'Edited: 9:30 works.\nSee you', setOpenInbox: true}), JSON.stringify(mockState.sent[0]));
    await post(`/approve/${id}`, form);
    check('a sent draft cannot be sent again', mockState.sent.length === 1);
    check('check_reply: sent', /^Sent/.test((await tool('check_reply', {draft_id: id})).text));

    // Discard
    form = await formOf(other);
    await post(`/approve/${other}`, {...form, action: 'discard'});
    await post(`/approve/${other}`, form);
    check('a discarded draft cannot be sent', mockState.sent.length === 1 && /discarded/.test((await tool('check_reply', {draft_id: other})).text));

    // Podium trouble
    id = await prepare(); form = await formOf(id); mockState.answer = 403;
    r = await post(`/approve/${id}`, form);
    check('403 says nothing was sent and mentions the sign-in', /Nothing was sent/.test(r.page) && /new sign-in/.test(r.page) && /value="send"/.test(r.page));
    mockState.answer = 200; mockState.access = 'A9'; mockState.closed = true;
    r = await post(`/approve/${id}`, form);
    check('expired token is renewed, then sent once; closed stays closed', /<h1>Sent/.test(r.page) && mockState.sent.length === 2 && !('setOpenInbox' in mockState.sent[1]), JSON.stringify(mockState.sent));
    id = await prepare(); form = await formOf(id); mockState.answer = 'drop';
    r = await post(`/approve/${id}`, form);
    check('a lost answer is reported as unclear', /Check Podium/.test(r.page) && /Unclear/.test((await tool('check_reply', {draft_id: id})).text));
    mockState.answer = 200;
    await post(`/approve/${id}`, form);
    check('and is never sent again', mockState.sent.length === 3);

    // Password guessing
    const tries = await Promise.all(Array.from({length: 14}, () => post('/approve/login', {password: 'guess'}, {c: ''})));
    check('guessing is cut off after 10 tries', tries.filter(x => x.status === 429).length >= 4, tries.map(x => x.status).join());
    check('a remembered device still works meanwhile', /Replies waiting/.test((await get('/approve')).page));

    // Restart, new password
    id = await prepare();
    await stop(child);
    const salt2 = crypto.randomBytes(16);
    child = await start({APPROVE_HASH: `scrypt:${salt2.toString('hex')}:${crypto.scryptSync('another password', salt2, 32).toString('hex')}`});
    check('a new password signs old devices out', /type="password"/.test((await get('/approve')).page));
    check('a restart forgets drafts', (await tool('check_reply', {draft_id: id})).isError);
    check('nothing but approved replies ever reached Podium', mockState.sent.length === 3 && !mockState.sent.some(s => s.unexpected));
    check('log holds no secrets or customer text', !/csecret|mcptoken|setupkey|Dana|Thursday|5550142|scrypt|correct horse/.test(log), log);
  } catch (e) { fail++; console.log('CRASH', e); }
  child.kill(); mock.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
