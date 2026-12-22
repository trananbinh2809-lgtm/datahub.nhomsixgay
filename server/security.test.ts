import assert from 'node:assert/strict';
import test from 'node:test';
import type express from 'express';
import { checkCookieOrigin, createRateLimiter, securityHeaders } from './http.ts';
import { buildVietnamesePdf } from './pdf.ts';

function mockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader(k: string, v: string) {
      headers.set(k.toLowerCase(), v);
    },
    removeHeader(k: string) {
      headers.delete(k.toLowerCase());
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as express.Response;
  return {
    res,
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
  };
}

test('securityHeaders sets defensive HTTP headers', () => {
  const m = mockRes();
  let called = false;
  securityHeaders({ headers: {}, secure: false } as express.Request, m.res, () => { called = true; });
  assert.equal(called, true);
  assert.equal(m.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(m.headers.get('x-frame-options'), 'DENY');
  assert.equal(m.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('checkCookieOrigin allows same-origin and blocks cross-origin requests', () => {
  const okRes = mockRes();
  let allowed = false;
  checkCookieOrigin(
    { headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } } as express.Request,
    okRes.res,
    () => { allowed = true; },
  );
  assert.equal(allowed, true);

  const badRes = mockRes();
  let blockedNext = false;
  checkCookieOrigin(
    { headers: { host: 'localhost:3000', origin: 'https://evil.example' } } as express.Request,
    badRes.res,
    () => { blockedNext = true; },
  );
  assert.equal(blockedNext, false);
  assert.equal(badRes.statusCode, 403);
});

test('createRateLimiter blocks requests exceeding max within window', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Too many' });
  const req = { ip: '127.0.0.1' } as express.Request;

  let passed = 0;
  for (let i = 0; i < 2; i++) {
    const m = mockRes();
    limiter(req, m.res, () => { passed++; });
  }
  assert.equal(passed, 2);

  const blocked = mockRes();
  let passedThird = false;
  limiter(req, blocked.res, () => { passedThird = true; });
  assert.equal(passedThird, false);
  assert.equal(blocked.statusCode, 429);
  assert.ok(blocked.headers.get('retry-after'));
  limiter.reset();
});

test('buildVietnamesePdf produces a valid multi-line Unicode PDF buffer', async () => {
  const buf = await buildVietnamesePdf({
    title: 'Báo cáo tiến độ lớp Công nghệ thông tin K11',
    subtitle: 'Xuất lúc: 18/12/2026',
    sections: [
      {
        heading: 'Danh sách nhóm',
        lines: Array.from({ length: 45 }, (_, i) => `- Nhóm ${i + 1}: Đã hoàn thành 85%, nộp đúng hạn`),
      },
    ],
  });
  assert.ok(Buffer.isBuffer(buf));
  assert.ok(buf.length > 1000);
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
});
