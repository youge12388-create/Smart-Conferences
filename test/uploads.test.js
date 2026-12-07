'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const uploads = require('../lib/uploads');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-uploads-test-'));

after(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

test('validateFileMeta 校验白名单与大小并拦截危险文件', () => {
  assert.equal(uploads.validateFileMeta('会议纪要.pdf', 1024).mimeType, 'application/pdf');
  assert.equal(uploads.validateFileMeta('report.docx', 2048).inlineAllowed, false);
  assert.ok(uploads.validateFileMeta('evil.html', 100).error);
  assert.ok(uploads.validateFileMeta('xss.svg', 100).error);
  assert.ok(uploads.validateFileMeta('script.exe', 100).error);
  assert.ok(uploads.validateFileMeta('empty.pdf', 0).error);
  assert.ok(uploads.validateFileMeta('huge.pdf', uploads.MAX_FILE_SIZE + 1).error);
});

test('saveAttachment 写入磁盘、隔离路径并支持清理', () => {
  const buf = Buffer.from('# 周会纪要\n- 决议 A', 'utf8');
  const res = uploads.saveAttachment(tempRoot, 'm_abc123', '../../恶意路径/周会纪要.md', buf, { id: 'u_1', name: '游sir' });
  assert.equal(res.error, undefined);
  assert.equal(res.attachment.originalName, '周会纪要.md');
  assert.ok(res.attachment.storedName.endsWith('.md'));

  const fp = uploads.resolveAttachmentPath(tempRoot, 'm_abc123', res.attachment.storedName);
  assert.equal(fs.readFileSync(fp, 'utf8'), '# 周会纪要\n- 决议 A');

  assert.throws(() => uploads.resolveAttachmentPath(tempRoot, '../escape', 'a.pdf'), /invalid meeting id/);
  assert.throws(() => uploads.resolveAttachmentPath(tempRoot, 'm_abc123', '../a.pdf'), /invalid stored filename/);

  uploads.removeAttachmentFile(tempRoot, 'm_abc123', res.attachment.storedName);
  assert.equal(fs.existsSync(fp), false);
});

test('contentDisposition 仅对安全类型允许 inline 且防 XSS', () => {
  assert.ok(uploads.contentDisposition('纪要.pdf', true).startsWith('inline;'));
  assert.ok(uploads.contentDisposition('纪要.docx', true).startsWith('attachment;'));
  assert.ok(uploads.contentDisposition('纪要.pdf', false).startsWith('attachment;'));
  assert.equal(uploads.canInlinePreview('a.pdf'), true);
  assert.equal(uploads.canInlinePreview('a.docx'), false);
  assert.equal(uploads.canInlinePreview('a.html'), false);
});
