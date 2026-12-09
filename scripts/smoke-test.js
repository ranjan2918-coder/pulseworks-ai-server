/**
 * End-to-end API smoke test using an in-memory MongoDB.
 *   npm i -D mongodb-memory-server && node scripts/smoke-test.js
 */
process.env.NODE_ENV = 'test';
process.env.ADMIN_EMAILS = 'admin@test.edu';
const assert = require('assert');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const app = require('../app');
const User = require('../models/User');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');

(async () => {
  const mem = process.env.TEST_MONGO_URI ? { getUri: () => process.env.TEST_MONGO_URI, stop: async () => {} } : await MongoMemoryServer.create();
  await connectDB(mem.getUri());
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, { token, body, form } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    const r = await fetch(base + path, { method, headers, body: form || (body && JSON.stringify(body)) });
    const json = await r.json().catch(() => ({}));
    return { status: r.status, json, headers: r.headers };
  };
  const ok = (label) => console.log('  ✓', label);

  // --- auth
  let r = await call('POST', '/auth/signup', { body: { name: 'M', email: 'member@test.edu', password: 'password123' } });
  assert.equal(r.status, 201); assert.equal(r.json.user.role, 'member'); assert.ok(!('password' in r.json.user));
  assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
  ok('signup member → 201, httpOnly cookie, no password in payload');
  const stored = await User.findOne({ email: 'member@test.edu' }).select('+password');
  assert.match(stored.password, /^\$2[aby]\$12\$/); ok('password stored as bcrypt hash');
  const memberToken = r.json.token;

  r = await call('POST', '/auth/signup', { body: { email: 'member@test.edu', password: 'password123' } });
  assert.equal(r.status, 400); ok('duplicate email → 400');
  r = await call('POST', '/auth/login', { body: { email: 'member@test.edu', password: 'wrong' } });
  assert.equal(r.status, 401); assert.equal(r.json.message, 'Invalid email or password'); ok('bad login → 401');
  r = await call('POST', '/auth/signup', { body: { name: 'A', email: 'admin@test.edu', password: 'password123' } });
  const adminToken = r.json.token; assert.equal(r.json.user.role, 'admin'); ok('admin signup gets admin role');
  r = await call('GET', '/auth/me', { token: memberToken }); assert.equal(r.status, 200); ok('GET /auth/me');
  r = await call('GET', '/auth/me'); assert.equal(r.status, 401); ok('no token → 401');

  // --- tasks
  r = await call('POST', '/tasks', { token: memberToken, body: { title: 'ab' } });
  assert.equal(r.status, 400); assert.equal(r.json.message, 'Title must be 3-120 characters'); ok('title < 3 → 400');
  r = await call('POST', '/tasks', { token: memberToken, body: { title: 'x'.repeat(121) } });
  assert.equal(r.status, 400); ok('title > 120 → 400');
  r = await call('POST', '/tasks', { token: memberToken, body: { title: 'Prepare Q4 report', description: 'Revenue numbers for the board.\n\nCharts for revenue by region.', status: 'todo', priority: 'urgent', dueDate: '05-12-2026' } });
  assert.equal(r.status, 201); assert.equal(r.json.data.dueDate.slice(0, 10), '2026-12-05'); ok('create task (dd-mm-yyyy due date)');
  const id = r.json.data._id;
  await call('POST', '/tasks', { token: memberToken, body: { title: 'Second task', status: 'done', priority: 'low' } });
  r = await call('GET', '/tasks?status=done', { token: memberToken }); assert.equal(r.json.count, 1); ok('filter by status');
  r = await call('GET', '/tasks?priority=urgent', { token: memberToken }); assert.equal(r.json.count, 1); ok('filter by priority');
  r = await call('PATCH', `/tasks/${id}`, { token: memberToken, body: { status: 'doing' } });
  assert.equal(r.json.data.status, 'doing'); ok('PATCH status');
  r = await call('GET', `/tasks/${id}`, { token: adminToken }); assert.equal(r.status, 200); ok('admin can read any task');
  r = await call('POST', '/auth/signup', { body: { email: 'other@test.edu', password: 'password123' } });
  r = await call('GET', `/tasks/${id}`, { token: r.json.token }); assert.equal(r.status, 404); ok("other member can't see task → 404");

  // --- attachments
  let form = new FormData(); form.append('file', new Blob([PNG], { type: 'image/png' }), 'report.png');
  r = await call('POST', `/tasks/${id}/attachments`, { token: memberToken, form });
  assert.equal(r.status, 201); const attId = r.json.data._id; ok('upload PNG → 201');
  form = new FormData(); form.append('file', new Blob(['hello'], { type: 'application/pdf' }), 'x.pdf');
  r = await call('POST', `/tasks/${id}/attachments`, { token: memberToken, form }); assert.equal(r.status, 400); ok('PDF rejected → 400');
  form = new FormData(); form.append('file', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
  r = await call('POST', `/tasks/${id}/attachments`, { token: memberToken, form }); assert.equal(r.status, 400); ok('fake PNG (bad magic bytes) → 400');
  form = new FormData(); form.append('file', new Blob([PNG, Buffer.alloc(5 * 1024 * 1024)], { type: 'image/png' }), 'big.png');
  r = await call('POST', `/tasks/${id}/attachments`, { token: memberToken, form });
  assert.equal(r.status, 400); assert.equal(r.json.message, 'File exceeds the 5 MB limit'); ok('> 5 MB rejected → 400');
  const fr = await fetch(`${base}/tasks/${id}/attachments/${attId}/file`, { headers: { Authorization: `Bearer ${memberToken}` } });
  assert.equal(fr.status, 200); assert.equal(fr.headers.get('content-type'), 'image/png'); ok('download attachment');

  r = await call('POST', `/tasks/${id}/summary`, { token: memberToken }); assert.equal(r.status, 200); ok('summary');
  r = await call('POST', `/tasks/${id}/ask`, { token: memberToken, body: { question: 'what about revenue by region?' } });
  assert.ok(r.json.data.sources.length); ok(`ask → sources: ${r.json.data.sources.join(', ')}`);

  r = await call('DELETE', `/tasks/${id}/attachments/${attId}`, { token: memberToken }); assert.equal(r.status, 200); ok('delete attachment');
  r = await call('GET', '/activity', { token: memberToken }); assert.ok(r.json.data.length >= 4); ok(`activity feed (${r.json.data.length} events)`);
  r = await call('DELETE', `/tasks/${id}`, { token: memberToken }); assert.equal(r.status, 200); ok('delete task');
  r = await call('GET', `/tasks/${id}`, { token: memberToken }); assert.equal(r.status, 404); ok('deleted task → 404');

  // --- RBAC
  r = await call('GET', '/admin/users', { token: memberToken }); assert.equal(r.status, 403); ok('member → /admin/users → 403');
  r = await call('GET', '/admin/users?page=1&limit=2', { token: adminToken });
  assert.equal(r.status, 200); assert.equal(r.json.data.length, 2); assert.equal(r.json.pagination.total, 3); ok('admin → paginated users');
  r = await call('POST', '/auth/logout', { token: memberToken }); assert.equal(r.status, 200); ok('logout');

  console.log('\nAll API checks passed.');
  server.close(); await mongoose.disconnect(); await mem.stop();
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
