/* ============================================================
   会议纪要附件安全上传与下载模块（零依赖）
   - 严格扩展名白名单与 20MB 大小上限
   - 磁盘路径隔离（仅用服务端生成 ID + 安全扩展名，杜绝路径穿越）
   - 内联预览仅允许 PDF/位图/纯文本，绝不内联 HTML/SVG 防 XSS
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB

const ALLOWED_EXTENSIONS = {
  '.pdf':  { mime: 'application/pdf', inline: true },
  '.doc':  { mime: 'application/msword', inline: false },
  '.docx': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', inline: false },
  '.xls':  { mime: 'application/vnd.ms-excel', inline: false },
  '.xlsx': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', inline: false },
  '.ppt':  { mime: 'application/vnd.ms-powerpoint', inline: false },
  '.pptx': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', inline: false },
  '.txt':  { mime: 'text/plain; charset=utf-8', inline: true },
  '.md':   { mime: 'text/markdown; charset=utf-8', inline: true },
  '.csv':  { mime: 'text/csv; charset=utf-8', inline: false },
  '.png':  { mime: 'image/png', inline: true },
  '.jpg':  { mime: 'image/jpeg', inline: true },
  '.jpeg': { mime: 'image/jpeg', inline: true },
  '.webp': { mime: 'image/webp', inline: true },
  '.gif':  { mime: 'image/gif', inline: true },
  '.zip':  { mime: 'application/zip', inline: false }
};

function sanitizeOriginalName(rawName) {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/')).trim();
  // 移除控制字符与不安全分隔符
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '_').slice(0, 140);
  return cleaned || 'attachment';
}

function validateFileMeta(rawName, size) {
  const originalName = sanitizeOriginalName(rawName);
  const ext = path.extname(originalName).toLowerCase();
  const rule = ALLOWED_EXTENSIONS[ext];
  if (!rule) {
    return { error: 'unsupported file type' };
  }
  if (!Number.isFinite(size) || size <= 0) {
    return { error: 'empty file' };
  }
  if (size > MAX_FILE_SIZE) {
    return { error: 'file too large (max 20MB)' };
  }
  return { originalName, ext, mimeType: rule.mime, inlineAllowed: rule.inline };
}

function isSafeId(val) {
  return /^[a-zA-Z0-9_-]{2,64}$/.test(String(val || ''));
}

function meetingUploadDir(uploadsRoot, meetingId) {
  if (!isSafeId(meetingId)) throw new Error('invalid meeting id');
  const rootResolved = path.resolve(uploadsRoot);
  const dir = path.resolve(rootResolved, meetingId);
  if (!dir.startsWith(rootResolved + path.sep)) throw new Error('invalid upload path');
  return dir;
}

function resolveAttachmentPath(uploadsRoot, meetingId, storedName) {
  if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]{1,8}$/.test(String(storedName || ''))) {
    throw new Error('invalid stored filename');
  }
  const dir = meetingUploadDir(uploadsRoot, meetingId);
  const target = path.resolve(dir, storedName);
  if (!target.startsWith(dir + path.sep)) throw new Error('invalid attachment path');
  return target;
}

function saveAttachment(uploadsRoot, meetingId, rawName, buffer, uploader) {
  if (!Buffer.isBuffer(buffer)) return { error: 'invalid file buffer' };
  const checked = validateFileMeta(rawName, buffer.length);
  if (checked.error) return { error: checked.error };

  const id = 'f_' + crypto.randomBytes(6).toString('hex');
  const storedName = id + checked.ext;
  const dir = meetingUploadDir(uploadsRoot, meetingId);
  fs.mkdirSync(dir, { recursive: true });
  const target = resolveAttachmentPath(uploadsRoot, meetingId, storedName);
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, target);

  return {
    attachment: {
      id,
      originalName: checked.originalName,
      storedName,
      mimeType: checked.mimeType,
      size: buffer.length,
      uploadedAt: Date.now(),
      uploadedById: uploader && uploader.id ? String(uploader.id) : '',
      uploadedByName: uploader && uploader.name ? String(uploader.name) : ''
    }
  };
}

function removeAttachmentFile(uploadsRoot, meetingId, storedName) {
  try {
    const target = resolveAttachmentPath(uploadsRoot, meetingId, storedName);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch (e) { /* 忽略已删除或非法路径 */ }
}

function removeMeetingUploads(uploadsRoot, meetingId) {
  try {
    const dir = meetingUploadDir(uploadsRoot, meetingId);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { /* 忽略 */ }
}

function contentDisposition(originalName, inlineRequested) {
  const ext = path.extname(originalName || '').toLowerCase();
  const rule = ALLOWED_EXTENSIONS[ext];
  const disposition = (inlineRequested && rule && rule.inline) ? 'inline' : 'attachment';
  const asciiFallback = sanitizeOriginalName(originalName).replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(originalName || 'file');
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function canInlinePreview(originalName) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  return !!(ALLOWED_EXTENSIONS[ext] && ALLOWED_EXTENSIONS[ext].inline);
}

module.exports = {
  MAX_FILE_SIZE,
  ALLOWED_EXTENSIONS,
  sanitizeOriginalName,
  validateFileMeta,
  resolveAttachmentPath,
  saveAttachment,
  removeAttachmentFile,
  removeMeetingUploads,
  contentDisposition,
  canInlinePreview
};
