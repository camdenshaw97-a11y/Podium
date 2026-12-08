// End-to-end test: a stand-in Podium API + the real connector as a child process.
'use strict';
const http = require('http');
const {spawn} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MOCK_PORT = 18901, PORT = 18902;
const state = {writes: 0, nonGet: [], access: 'A1', refresh: 'R1', tokenCalls: [], authHeaders: new Set(), usersForbidden: false, calls: 0};
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = Date.now();
const convs = [];
for (let i = 0; i < 230; i++) {
  convs.push({uid: U(1000 + i), closed: i % 3 === 0, contactName: i === 7 ? 'Dana Whitfield' : i === 205 ? 'Marcus Oyelaran' : `Customer ${i}`,
    channel: {type: 'phone', identifier: i === 7 ? '+16195550142' : `+1619555${String(1000 + i)}`},
    locationUid: U(1), assignedUserUid: i % 2 ? U(51) : null, assigneeUids: [], createdAt: new Date(now - 90 * 86400000).toISOString(),
    updatedAt: new Date(now - i * 3600000).toISOString(), lastItemAt: new Date(now - i * 3600000).toISOString()});
}
const msgs = [
  {uid: U(3), body: 'Can you come Thursday instead?', createdAt: new Date(now - 3600000).toISOString(), contactName: 'Dana Whitfield', senderUid: null, items: [{type: 'text', body: 'Can you come Thursday instead?', sourceType: 'inbound'}]},
  {uid: U(2), body: 'Yes, Thursday at 9 works.', createdAt: new Date(now - 1800000).toISOString(), contactName: 'Dana Whitfield', senderUid: U(51), items: [{type: 'text', body: 'Yes, Thursday at 9 works.', sourceType: 'outbound', deliveryStatus: 'sent'}]},
  {uid: U(4), body: '', createdAt: new Date(now - 900000).toISOString(), contactName: 'Dana Whitfield', senderUid: null, items: [{type: 'attachment', attachmentUrl: 'https://x.invalid/a.jpg', attachmentContentType: 'image/jpeg', sourceType: 'inbound'}]},
  {uid: U(5), body: 'Reminder sent', createdAt: new Date(now - 600000).toISOString(), contactName: 'Dana Whitfield', senderUid: U(51), failureReason: 'Attempted to send SMS to a landline.', items: [{type: 'text', body: 'Reminder sent', sourceType: 'outbound'}]},
];
function page(list, url) {
  const limit = Math.min(100, Number(url.searchParams.get('limit') || 10));
  const start = Number(url.searchParams.get('cursor') || 0);
  const slice = list.slice(start, start + limit);
  return {data: slice, metadata: {nextCursor: start + limit < list.length ? String(start + limit) : null}};
}
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    const json = (code, obj) => { res.writeHead(code, {'content-type': 'application/json'}); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      const b = JSON.parse(body); state.tokenCalls.push(b.grant_type);
      if (b.client_id !== 'cid' || b.client_secret !== 'csecret') return json(401, {error: 'invalid_client'});
      if (b.grant_type === 'authorization_code' && b.code === 'CODE1' && b.redirect_uri === `http://127.0.0.1:${PORT}/oauth/callback`) return json(200, {access_token: state.access, refresh_token: state.refresh});
      if (b.grant_type === 'refresh_token' && b.refresh_token === state.refresh) { state.access = `A${state.tokenCalls.length + 1}`; state.refresh = `R${state.tokenCalls.length + 1}`; return json(200, {access_token: state.access, refresh_token: state.refresh}); }
      return json(400, {error: 'invalid_grant'});
    }
    if (req.method !== 'GET') { state.writes++; state.nonGet.push(`${req.method} ${url.pathname}`); return json(405, {}); }
    if (url.pathname === '/oauth/authorize') { res.writeHead(302, {location: `${url.searchParams.get('redirect_uri')}?code=CODE1&state=${url.searchParams.get('state')}`}); state.scope = url.searchParams.get('scope'); state.rawAuthorize = req.url; return res.end(); }
    state.calls++;
    state.authHeaders.add(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${state.access}`) return json(401, {message: 'expired'});
    if (url.pathname === '/v4/locations') return json(200, page([{uid: U(1), name: 'Triton HQ', displayName: 'Triton'}], url));
    if (url.pathname === '/v4/users') return state.usersForbidden ? json(403, {message: 'forbidden'}) : json(200, page([{uid: U(51), firstName: 'Sam', lastName: 'Rivera', email: 's@x.invalid'}], url));
    if (url.pathname === '/v4/conversations') {
      let list = convs;
      if (!url.searchParams.get('cursor') && url.searchParams.get('since')) list = convs.filter(c => c.lastItemAt >= url.searchParams.get('since'));
      state.lastConvQuery = url.search;
      // cursor paging is over the full filtered set in the real API; emulate with index into convs
      return json(200, page(url.searchParams.get('cursor') ? convs : list, url));
    }
    const m = /^\/v4\/conversations\/([0-9a-f-]+)\/messages$/.exec(url.pathname);
    // The real endpoint refuses a page size (seen Nov 30, 2026).
    if (m && url.searchParams.has('limit')) return json(400, {message: '/limit has Unexpected field: limit.'});
    if (m) { state.lastMsgQuery = url.search; return json(200, page([...msgs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), url)); }
    if (url.pathname === '/v4/contacts') return json(200, page([{uid: U(9), name: 'Dana Whitfield', phoneNumbers: ['+16195550142']}], url));
    if (url.pathname === '/v4/slow') return setTimeout(() => json(200, {}), 100);
    return json(404, {message: 'not found'});
  });
});

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`); };
const base = `http://127.0.0.1:${PORT}`;
async function rpc(method, params, token = 'mcptoken') {
  const res = await fetch(`${base}/mcp`, {method: 'POST', headers: {'content-type': 'application/json', ...(token ? {authorization: `Bearer ${token}`} : {})}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})});
  return {status: res.status, body: res.status === 200 ? await res.json() : null};
}
const tool = async (name, args = {}) => { const r = await rpc('tools/call', {name, arguments: args}); return {text: r.body.result.content[0].text, isError: r.body.result.isError}; };

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-'));
  const envBase = {PATH: process.env.PATH, PORT: String(PORT), PODIUM_CLIENT_ID: 'cid', PODIUM_CLIENT_SECRET: 'csecret', PODIUM_MCP_TOKEN: 'mcptoken', SETUP_KEY: 'setupkey', PUBLIC_URL: base, STATE_DIR: dir,
    PODIUM_API_BASE: `http://127.0.0.1:${MOCK_PORT}/v4`, PODIUM_OAUTH_BASE: `http://127.0.0.1:${MOCK_PORT}/oauth`, CHECK_AFTER_MS: '300'};
  let log = '';
  const start = () => new Promise(resolve => { const c = spawn('node', [path.join(__dirname, '..', 'server.js')], {env: envBase}); c.stdout.on('data', d => { log += d; if (String(d).includes('listening')) resolve(c); }); c.stderr.on('data', d => (log += d)); });
  let child = await start();
  try {
    let r = await (await fetch(`${base}/health`)).json();
    check('health before sign-in says not connected', r.ok && r.connected === false && r.signIn === 'needed');
    check('mcp without key is 401', (await rpc('tools/list', {}, '')).status === 401);
    check('mcp wrong key is 401', (await rpc('tools/list', {}, 'nope')).status === 401);
    check('GET /mcp is 405', (await fetch(`${base}/mcp`, {headers: {authorization: 'Bearer mcptoken'}})).status === 405);
    r = await rpc('initialize', {protocolVersion: '2025-06-18'});
    check('initialize', r.body.result.serverInfo.name === 'podium-inbox' && r.body.result.protocolVersion === '2025-06-18');
    r = await rpc('tools/list', {});
    check('5 tools, all read-only', r.body.result.tools.length === 5 && r.body.result.tools.every(t => t.annotations.readOnlyHint === true));
    check('no tool name suggests writing', !r.body.result.tools.some(t => /send|create|update|delete|reply|post/i.test(t.name)));
    let t = await tool('list_conversations');
    check('tools before sign-in explain it', t.isError && /not connected/.test(t.text));
    check('oauth start without key is 403', (await fetch(`${base}/oauth/start`, {redirect: 'manual'})).status === 403);
    check('oauth callback with unknown state is 400', (await fetch(`${base}/oauth/callback?code=CODE1&state=zzz`)).status === 400);
    const s1 = await fetch(`${base}/oauth/start?key=setupkey`, {redirect: 'manual'});
    check('oauth start redirects to Podium', s1.status === 302 && s1.headers.get('location').startsWith(`http://127.0.0.1:${MOCK_PORT}/oauth/authorize`));
    const s2 = await fetch(s1.headers.get('location'), {redirect: 'manual'});
    const s3 = await fetch(s2.headers.get('location'));
    check('callback completes sign-in', s3.status === 200 && /Podium is connected/.test(await s3.text()));
    check('only read scopes requested', state.scope.split(' ').every(x => x.startsWith('read_')) && state.scope.includes('read_messages'), state.scope);
    check('scope spaces sent as %20', /scope=read_messages%20read_contacts/.test(state.rawAuthorize), state.rawAuthorize);
    const mode = fs.statSync(path.join(dir, 'tokens.json')).mode & 0o777;
    // Windows has no such file modes; the Pi does, and that is where it matters.
    check('token file is private (600)', process.platform === 'win32' || mode === 0o600, mode.toString(8));
    check('state cannot be replayed', (await fetch(s2.headers.get('location'))).status === 400);
    check('second sign-in refused without again=1', (await fetch(`${base}/oauth/start?key=setupkey`, {redirect: 'manual'})).status === 409);

    t = await tool('podium_status');
    check('status lists the location', !t.isError && /1 location/.test(t.text) && /Triton/.test(t.text), t.text);
    r = await (await fetch(`${base}/health`)).json();
    check('health says sign-in ok after a read', r.connected === true && r.signIn === 'ok');
    t = await tool('list_conversations', {limit: 5});
    check('list: 5 lines, newest first, names resolved', t.text.split('\n').filter(l => /^0000/.test(l)).length === 5 && /assigned: Sam Rivera/.test(t.text) && /location: Triton/.test(t.text) && /nextCursor: 5/.test(t.text), t.text);
    check('list default asks desc + since ~7d', /order=desc/.test(state.lastConvQuery) && /since=/.test(state.lastConvQuery), state.lastConvQuery);
    t = await tool('list_conversations', {cursor: '5', limit: 5});
    check('list by cursor sends no other filter', state.lastConvQuery === '?cursor=5&limit=5' && /Customer 5 /.test(t.text), state.lastConvQuery);
    t = await tool('find_conversations', {query: 'whitfield'});
    check('find by name', /1 match/.test(t.text) && /Dana Whitfield/.test(t.text), t.text);
    t = await tool('find_conversations', {query: '(619) 555-0142'});
    check('find by phone in another format', /1 match/.test(t.text) && /Dana Whitfield/.test(t.text), t.text);
    t = await tool('find_conversations', {query: 'Oyelaran', days: 30});
    check('find pages past 200', /1 match/.test(t.text) && /Scanned 230/.test(t.text), t.text.split('\n')[0]);
    t = await tool('find_conversations', {query: 'Oyelaran', days: 30, max_scan: 100});
    check('find says when it stopped early', /No conversation matches/.test(t.text) && /stopped early/.test(t.text), t.text);
    t = await tool('find_conversations', {query: 'zzzz nobody'});
    check('find with no hit says so', /No conversation matches/.test(t.text));
    t = await tool('read_conversation', {conversation_uid: U(1007)});
    const lines = t.text.split('\n').filter(l => l.startsWith('['));
    check('read: 4 messages oldest first', lines.length === 4 && /Thursday instead/.test(lines[0]) && /Reminder sent/.test(lines[3]), t.text);
    check('read: inbound shows customer, outbound shows staff', /Dana Whitfield: Can you come/.test(lines[0]) && /Us \(Sam Rivera\): Yes, Thursday/.test(lines[1]), lines.join(' / '));
    check('read: attachment counted, link not exposed', /\[1 attachment: image\/jpeg\]/.test(lines[2]) && !/x\.invalid/.test(t.text), lines[2]);
    check('read: failure reason shown', /not delivered: Attempted to send SMS to a landline/.test(lines[3]), lines[3]);
    check('read: inbox link included', t.text.includes(`https://app.podium.com/inbox/redirect-messages/${U(1007)}`));
    check('read sends Podium no page size', !/limit/.test(state.lastMsgQuery) && /order=desc/.test(state.lastMsgQuery), state.lastMsgQuery);
    t = await tool('read_conversation', {conversation_uid: U(1007), limit: 2});
    const newest = t.text.split('\n').filter(l => l.startsWith('['));
    check('read: limit applied here, newest kept', !t.isError && newest.length === 2 && /Reminder sent/.test(newest[1]) && /4 were available/.test(t.text), t.text.split('\n')[0]);
    t = await tool('read_conversation', {conversation_uid: '../../users'});
    check('read rejects a bad uid', t.isError);
    t = await tool('podium_get', {path: '/contacts', params: {limit: 5}});
    check('podium_get reads contacts as JSON', !t.isError && JSON.parse(t.text).data[0].name === 'Dana Whitfield');
    for (const bad of ['/messages', '/conversations/../oauth/token', '/invoices', 'https://evil.invalid/x', '/contacts?x=1', '/conversations//x', '/campaigns']) {
      t = await tool('podium_get', {path: bad});
      check(`podium_get refuses ${bad}`, t.isError && /not readable/.test(t.text), t.text);
    }
    t = await tool('podium_get', {path: '/users/nope/zzz'});
    check('podium API 404 is reported, not thrown', t.isError && /HTTP 404/.test(t.text), t.text);

    // token expiry: Podium rotates the access token; connector refreshes once and carries on
    const before = state.tokenCalls.length; state.access = 'EXPIRED-ELSEWHERE';
    // make the refresh produce a new access token
    t = await tool('podium_status');
    check('refreshes on 401 and retries', !t.isError && state.tokenCalls.length === before + 1 && state.tokenCalls.at(-1) === 'refresh_token', `${t.text} ${state.tokenCalls}`);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8'));
    check('rotated refresh token saved', saved.refresh_token === state.refresh, `${saved.refresh_token} vs ${state.refresh}`);

    // restart: stays connected from the saved token
    child.kill(); await new Promise(r => child.on('exit', r));
    child = await start();
    r = await (await fetch(`${base}/health`)).json();
    check('still connected after restart', r.connected === true && r.signIn === 'unknown');
    await new Promise(r2 => setTimeout(r2, 700));
    r = await (await fetch(`${base}/health`)).json();
    check('self-check after start sets sign-in ok', r.signIn === 'ok', JSON.stringify(r));
    t = await tool('read_conversation', {conversation_uid: U(1007), since: '2026-01-01'});
    check('read with since asks asc', !t.isError && /order=asc/.test(state.lastMsgQuery) && /since=2026-01-01T00/.test(state.lastMsgQuery), state.lastMsgQuery);

    // users scope missing: lines fall back to ids, nothing breaks
    child.kill(); await new Promise(r => child.on('exit', r));
    state.usersForbidden = true; child = await start();
    t = await tool('list_conversations', {limit: 3});
    check('works without the users permission', !t.isError && t.text.includes(`assigned: ${U(51)}`), t.text);

    // refresh token revoked
    state.refresh = 'REVOKED'; state.access = 'GONE';
    t = await tool('podium_status');
    check('revoked sign-in gives a clear error', t.isError && /sign in again/.test(t.text) && !/csecret|R\d|A\d/.test(t.text), t.text);
    r = await (await fetch(`${base}/health`)).json();
    check('health says sign-in needed after Podium refuses it', r.signIn === 'needed', JSON.stringify(r));

    r = await rpc('tools/call', {name: 'send_message', arguments: {}});
    check('unknown tool is an error', r.body.error && r.body.error.code === -32602);
    check('404 elsewhere', (await fetch(`${base}/nope`)).status === 404);
    check('Podium never saw a non-GET call (except token)', state.writes === 0, state.nonGet.join(','));
    check('log holds no secrets or customer text', !/csecret|mcptoken|setupkey|Whitfield|Thursday|5550142|A\d\b|R\d\b/.test(log), log);
  } catch (e) { fail++; console.log('CRASH', e); }
  child.kill(); mock.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
