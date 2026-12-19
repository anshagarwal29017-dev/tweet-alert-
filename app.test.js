import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tweetalert-'));
Object.assign(process.env, {
  TWEETALERT_SKIP_ENV_FILE: '1', DATA_DIR: path.join(dir, 'data'), STORAGE_DIR: path.join(dir, 'storage'),
  RAZORPAY_KEY_ID: 'rzp_test_unit', RAZORPAY_KEY_SECRET: 'unit_secret', RAZORPAY_WEBHOOK_SECRET: 'hook_secret',
});

const { createApp } = await import('../backend/server.js');
const { setClock } = await import('../backend/config/time.js');
const { setMailTransport } = await import('../backend/services/mail.js');
const { setSmsTransport } = await import('../backend/services/sms.js');
const { setRazorpayFetch } = await import('../backend/services/razorpay.js');
const { generatePassword } = await import('../Task_03_Forgot_Password/generator.js');
const { STRINGS } = await import('../Task_05_Multilanguage/locales.js');
const { db } = await import('../backend/config/db.js');

const mails = [];
const texts = [];
setMailTransport((m) => mails.push(m));
setSmsTransport((m) => texts.push(m));
const lastCode = (box) => (box.at(-1).text || box.at(-1).body).match(/\b\d{6}\b/)[0];

const at = (time, day = '2026-12-17') => { const ms = Date.parse(`${day}T${time}+05:30`); setClock(() => ms); return ms; };

const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  mobile: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

let server, base;
before(async () => {
  at('09:00:00');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client(ua = UA.edge) {
  let cookie = '';
  return async function call(url, { method = 'GET', body, headers = {}, raw } = {}) {
    const isForm = body instanceof FormData;
    const res = await fetch(base + url, {
      method,
      headers: { 'User-Agent': ua, 'X-TweetAlert': '1', Cookie: cookie, ...(body && !isForm && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw ?? (body && !isForm ? JSON.stringify(body) : body),
    });
    const set = res.headers.getSetCookie()[0];
    if (set) cookie = set.split(';')[0];
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, code: data.error?.code };
  };
}

let count = 0;
async function newUser(ua) {
  const n = ++count;
  const user = { name: `User ${n}`, username: `user${n}`, email: `user${n}@example.com`, mobile: `+9198765000${String(n).padStart(2, '0')}`, password: 'CorrectHorse1' };
  const call = client(ua);
  assert.equal((await call('/api/auth/register', { method: 'POST', body: user })).status, 201);
  return { call, user };
}
const login = (call, user, password = user.password) => call('/api/auth/login', { method: 'POST', body: { identifier: user.email, password } });
async function member() {
  const m = await newUser(UA.edge);
  assert.equal((await login(m.call, m.user)).status, 200);
  return m;
}

function wav(seconds, rate = 8000) {
  const data = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(data, 40);
  return b;
}

test('site: pages are served, private files are not', async () => {
  const call = client();
  for (const p of ['/', '/login.html', '/profile.html', '/settings.html', '/shared/common.js',
    '/Task_01_Notifications/index.html', '/Task_02_Audio_Tweets/index.html', '/Task_03_Forgot_Password/index.html',
    '/Task_04_Subscriptions/index.html', '/Task_05_Multilanguage/index.html', '/Task_06_Login_History/index.html']) {
    assert.equal((await call(p)).status, 200, p);
  }
  for (const p of ['/.env', '/.env.example', '/package.json', '/backend/server.js', '/data/tweetalert.db']) {
    assert.equal((await call(p)).status, 404, p);
  }
  assert.equal((await call('/api/tweets')).status, 401);
  assert.equal((await call('/api/auth/logout', { method: 'POST', headers: { 'X-TweetAlert': '' } })).code, 'FORBIDDEN');
});

test('task 6: Chrome needs an email code, Edge does not, mobile has a time window', async () => {
  const { user } = await newUser();
  assert.equal((await login(client(), user, 'wrong-password')).code, 'BAD_CREDENTIALS');

  const edge = await login(client(UA.edge), user);
  assert.ok(edge.data.user);

  const chrome = client(UA.chrome);
  const step = await login(chrome, user);
  assert.equal(step.data.otpRequired, true);
  assert.equal((await chrome('/api/auth/me')).status, 401);
  const code = lastCode(mails);
  const wrong = code === '000000' ? '000001' : '000000';
  const verify = (c) => chrome('/api/auth/login/verify', { method: 'POST', body: { challengeId: step.data.challengeId, code: c } });
  assert.equal((await verify(wrong)).code, 'OTP_INVALID');
  assert.equal((await verify(code)).status, 200);
  assert.equal((await verify(code)).code, 'OTP_INVALID'); // single use

  at('09:59:59');
  assert.equal((await login(client(UA.mobile), user)).code, 'MOBILE_LOGIN_CLOSED');
  at('13:00:00');
  assert.equal((await login(client(UA.mobile), user)).code, 'MOBILE_LOGIN_CLOSED');
  at('10:00:00');
  assert.equal((await login(client(UA.mobile), user)).data.otpRequired, true); // mobile Chrome: both rules

  const { data } = await chrome('/api/login-history');
  assert.ok(data.history.some((h) => h.status === 'blocked' && h.device === 'mobile' && h.os === 'Android'));
  assert.ok(data.history.some((h) => h.browser.startsWith('Edge') && h.device === 'desktop' && h.ip));
});

test('task 1: preference is saved and new tweets are streamed', async () => {
  at('09:00:00');
  const { call } = await member();
  assert.equal((await call('/api/notifications/preference', { method: 'PUT', body: { enabled: true } })).status, 200);
  assert.equal((await call('/api/auth/me')).data.user.notificationsEnabled, true);
  assert.equal((await call('/api/tweets', { method: 'POST', body: { text: 'I love Cricket' } })).status, 201);
  assert.equal((await call('/api/tweets', { method: 'POST', body: { text: 'again' } })).code, 'TWEET_LIMIT');
});

test('task 2: window, OTP, size/duration/type checks and playback', async () => {
  at('13:59:59');
  const { call } = await member();
  const otp = () => call('/api/audio/otp', { method: 'POST' });
  assert.equal((await otp()).code, 'AUDIO_WINDOW_CLOSED');
  at('19:00:00');
  assert.equal((await otp()).code, 'AUDIO_WINDOW_CLOSED');
  at('14:00:00');

  const send = (buffer, token, name = 'a.wav') => {
    const form = new FormData();
    form.append('audio', new Blob([buffer]), name);
    form.append('text', 'hello');
    return call('/api/audio/upload', { method: 'POST', body: form, headers: token ? { 'X-Upload-Token': token } : {} });
  };
  assert.equal((await send(wav(1))).code, 'OTP_REQUIRED');

  const step = await otp();
  const { data } = await call('/api/audio/otp/verify', { method: 'POST', body: { challengeId: step.data.challengeId, code: lastCode(mails) } });
  assert.equal((await send(Buffer.from('not audio at all, just text'), data.uploadToken, 'fake.mp3')).code, 'AUDIO_UNSUPPORTED');
  assert.equal((await send(wav(301), data.uploadToken)).code, 'AUDIO_TOO_LONG');
  assert.equal((await send(Buffer.alloc(100 * 1024 * 1024 + 1), data.uploadToken)).code, 'AUDIO_TOO_LARGE');

  const ok = await send(wav(300), data.uploadToken);
  assert.equal(ok.status, 201);
  const file = await call(`/api/audio/file/${ok.data.tweet.audioId}`);
  assert.equal(file.data.length, wav(300).length);
  assert.ok((await call('/api/tweets')).data.tweets.some((t) => t.audioId === ok.data.tweet.audioId));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'storage', 'tmp')), []);
});

test('task 3: one recovery per IST day, reset works, generator is letters only', async () => {
  at('09:00:00');
  const { user } = await newUser();
  const call = client();
  const ask = (method, identifier) => call('/api/password/request', { method: 'POST', body: { method, identifier } });

  const first = await ask('mobile', user.mobile);
  assert.equal(first.status, 200);
  const code = lastCode(texts);
  const again = await ask('email', user.email);
  assert.equal(again.code, 'RECOVERY_LIMIT');
  assert.equal(again.data.error.message, 'You can use this option only one time per day.');

  const { data } = await call('/api/password/verify', { method: 'POST', body: { challengeId: first.data.challengeId, code } });
  const password = generatePassword(16);
  assert.equal((await call('/api/password/reset', { method: 'POST', body: { resetToken: data.resetToken, password } })).status, 200);
  assert.equal((await login(client(), user)).code, 'BAD_CREDENTIALS');
  assert.equal((await login(client(), user, password)).status, 200);

  at('00:00:01', '2026-12-18');
  assert.equal((await ask('email', user.email)).status, 200);
  // unknown accounts look the same
  assert.equal((await ask('email', 'nobody@example.com')).status, 200);
  assert.equal((await ask('email', 'nobody@example.com')).code, 'RECOVERY_LIMIT');

  for (let i = 0; i < 500; i++) assert.match(generatePassword(12), /^(?=.*[a-z])(?=.*[A-Z])[A-Za-z]{12}$/);
});

test('task 4: window, signature, amount check, limits, invoice email, webhook', async () => {
  const payments = new Map();
  const refunds = [];
  let orders = 0;
  setRazorpayFetch(async (url, opts) => {
    const reply = (data) => ({ ok: true, json: async () => data });
    if (url.endsWith('/orders')) return reply({ id: `order_${++orders}`, ...JSON.parse(opts.body) });
    const [, id, action] = url.match(/payments\/([^/]+)(?:\/(\w+))?/);
    if (action === 'refund') { refunds.push(id); return reply({}); }
    if (action === 'capture') payments.get(id).status = 'captured';
    return reply(payments.get(id));
  });
  const sign = (s, secret = 'unit_secret') => crypto.createHmac('sha256', secret).update(s).digest('hex');

  at('09:59:59');
  const { call, user } = await member();
  const order = (plan) => call('/api/subscriptions/order', { method: 'POST', body: { plan } });
  assert.equal((await order('silver')).code, 'PAYMENT_WINDOW_CLOSED');
  at('11:00:00');
  assert.equal((await order('silver')).code, 'PAYMENT_WINDOW_CLOSED');

  let now = at('10:30:00');
  const o = (await order('bronze')).data;
  assert.equal(o.amount, 10000);
  assert.equal(o.secondsLeft, 1800);
  payments.set('pay_1', { order_id: o.orderId, amount: 10000, currency: 'INR', status: 'authorized', created_at: now / 1000 });
  const verify = (orderId, paymentId, signature) => call('/api/subscriptions/verify', { method: 'POST',
    body: { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } });
  assert.equal((await verify(o.orderId, 'pay_1', 'forged')).code, 'PAYMENT_NOT_VERIFIED');
  const good = sign(`${o.orderId}|pay_1`);
  const done = await verify(o.orderId, 'pay_1', good);
  assert.equal(done.data.status.plan, 'bronze');
  assert.equal(done.data.invoiceEmail, 'sent');
  assert.equal(mails.at(-1).to, user.email);
  assert.ok(fs.readFileSync(mails.at(-1).attachments[0].path).subarray(0, 4).equals(Buffer.from('%PDF')));
  const before = mails.length;
  await verify(o.orderId, 'pay_1', good); // replay does nothing
  assert.equal(mails.length, before);

  for (let i = 0; i < 3; i++) assert.equal((await call('/api/tweets', { method: 'POST', body: { text: `t${i}` } })).status, 201);
  assert.equal((await call('/api/tweets', { method: 'POST', body: { text: 'four' } })).code, 'TWEET_LIMIT');

  const history = (await call('/api/subscriptions/payments')).data.payments;
  assert.equal((await call(`/api/subscriptions/invoices/${history[0].id}`)).data.subarray(0, 4).toString(), '%PDF');
  const other = await member();
  assert.equal((await other.call(`/api/subscriptions/invoices/${history[0].id}`)).status, 404);

  // paid after the window closed: refunded, not activated
  const late = (await order('gold')).data;
  payments.set('pay_2', { order_id: late.orderId, amount: 100000, currency: 'INR', status: 'captured', created_at: Date.parse('2026-12-17T11:00:05+05:30') / 1000 });
  assert.equal((await verify(late.orderId, 'pay_2', sign(`${late.orderId}|pay_2`))).code, 'PAYMENT_WINDOW_CLOSED');
  assert.deepEqual(refunds, ['pay_2']);

  // wrong amount
  const cheap = (await order('gold')).data;
  payments.set('pay_3', { order_id: cheap.orderId, amount: 100, currency: 'INR', status: 'captured', created_at: now / 1000 });
  assert.equal((await verify(cheap.orderId, 'pay_3', sign(`${cheap.orderId}|pay_3`))).code, 'PAYMENT_NOT_VERIFIED');

  // webhook activates when the browser never returns
  const hooked = (await order('gold')).data;
  payments.set('pay_4', { id: 'pay_4', order_id: hooked.orderId, amount: 100000, currency: 'INR', status: 'captured', created_at: now / 1000 });
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payments.get('pay_4') } } });
  const hook = (signature) => client()('/api/subscriptions/webhook', { method: 'POST', raw, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': signature } });
  assert.equal((await hook('bad')).status, 400);
  assert.equal((await hook(sign(raw, 'hook_secret'))).status, 200);
  assert.equal((await call('/api/auth/me')).data.subscription.plan, 'gold');
  setRazorpayFetch();
});

test('task 5: French by email, others by SMS, applied only after verification', async () => {
  let now = at('09:00:00');
  const { call } = await member();
  for (const [language, box, other] of [['fr', mails, texts], ['hi', texts, mails], ['en', texts, mails]]) {
    const count = other.length;
    const step = await call('/api/language/otp', { method: 'POST', body: { language } });
    assert.equal(other.length, count);
    const old = (await call('/api/auth/me')).data.user.language;
    assert.notEqual(old, language);
    const done = await call('/api/language/otp/verify', { method: 'POST', body: { challengeId: step.data.challengeId, code: lastCode(box) } });
    assert.equal(done.data.language, language);
  }

  const step = (await call('/api/language/otp', { method: 'POST', body: { language: 'es' } })).data;
  const body = { challengeId: step.challengeId };
  assert.equal((await call('/api/language/otp/resend', { method: 'POST', body })).code, 'OTP_WAIT');
  setClock(() => now + 6 * 60 * 1000);
  assert.equal((await call('/api/language/otp/verify', { method: 'POST', body: { ...body, code: lastCode(texts) } })).code, 'OTP_EXPIRED');
  assert.equal((await call('/api/language/otp/resend', { method: 'POST', body })).status, 200);
  assert.equal((await call('/api/language/otp/verify', { method: 'POST', body: { ...body, code: lastCode(texts) } })).status, 200);
});

test('translations: every key used in the site has all six languages', () => {
  for (const [key, row] of Object.entries(STRINGS)) assert.ok(row.length === 6 && row.every(Boolean), key);
  const files = ['.', 'shared', ...fs.readdirSync('.').filter((d) => d.startsWith('Task_'))]
    .flatMap((d) => fs.readdirSync(d).filter((f) => /\.(html|js)$/.test(f) && f !== 'locales.js').map((f) => path.join(d, f)));
  const source = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const used = new Set(source.match(/\b(nav|title|common|auth|home|otp|notif|audio|pw|sub|profile|settings|lang|hist|err|plan)\.[A-Za-z_]+(\.[a-z]+)?(?=['"`])/g));
  assert.deepEqual([...used].filter((k) => !STRINGS[k] && !/\.(js|css|html)$/.test(k)), []);
});
