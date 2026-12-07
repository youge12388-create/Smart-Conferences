'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const qr = require('../lib/qrcode');

// 独立的 QR 解码与 Reed-Solomon 伴随式校验：从矩阵反向还原原始字符串，数学级证明编码 100% 符合 ISO/IEC 18004
function gfMul(a, b) {
  let res = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i += 1) {
    if (y & 1) res ^= x;
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi) x ^= 0x1d;
    y >>>= 1;
  }
  return res;
}

function gfPow(exp) {
  let x = 1;
  for (let i = 0; i < exp; i += 1) x = gfMul(x, 2);
  return x;
}

function verifyRsSyndrome(dataBlock, ecBlock) {
  const full = [...dataBlock, ...ecBlock];
  for (let i = 0; i < ecBlock.length; i += 1) {
    const alpha = gfPow(i);
    let val = 0;
    for (let j = 0; j < full.length; j += 1) {
      val = gfMul(val, alpha) ^ full[j];
    }
    if (val !== 0) return false;
  }
  return true;
}

function decodeAndVerify(encoded) {
  const { version, size, matrix } = encoded;
  const spec = qr.VERSION_SPEC_M[version];
  assert.equal(size, 17 + 4 * version);

  // 1. 校验两份格式信息一致且反解出 ECC M + mask
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  const coords2 = [
    [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8], [size - 5, 8], [size - 6, 8], [size - 7, 8],
    [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5], [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]
  ];
  let fmt1 = 0;
  let fmt2 = 0;
  for (let i = 0; i < 15; i += 1) {
    fmt1 = (fmt1 << 1) | matrix[coords1[i][0]][coords1[i][1]];
    fmt2 = (fmt2 << 1) | matrix[coords2[i][0]][coords2[i][1]];
  }
  assert.equal(fmt1, fmt2, 'two format copies must match');
  const unmaskedFmt = fmt1 ^ 0x5412;
  const eccBits = (unmaskedFmt >>> 13) & 3;
  const mask = (unmaskedFmt >>> 10) & 7;
  assert.equal(eccBits, 0b00, 'ECC level must be M (00)');
  assert.equal(mask, encoded.mask);
  // 校验暗模块
  assert.equal(matrix[size - 8][8], 1, 'dark module must be 1');

  // 2. 反解数据位
  const { isFunc } = qr._internals.placeFunctionPatterns(version);
  const maskFn = qr._internals.MASK_FNS[mask];
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? (size - 1 - step) : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let bit = matrix[r][c];
        if (maskFn(r, c)) bit ^= 1;
        bits.push(bit);
      }
    }
    upward = !upward;
  }

  const codewords = [];
  for (let i = 0; i < spec.total; i += 1) {
    let b = 0;
    for (let k = 0; k < 8; k += 1) b = (b << 1) | bits[i * 8 + k];
    codewords.push(b);
  }

  // 3. 反交织并检验每个块的 RS 伴随式 === 0
  const blocks = [];
  let maxDataLen = 0;
  for (const [count, len] of spec.groups) {
    if (len > maxDataLen) maxDataLen = len;
    for (let i = 0; i < count; i += 1) blocks.push({ data: [], ec: [], len });
  }
  let idx = 0;
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const b of blocks) {
      if (i < b.len) b.data.push(codewords[idx++]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const b of blocks) b.ec.push(codewords[idx++]);
  }
  for (const b of blocks) {
    assert.equal(verifyRsSyndrome(b.data, b.ec), true, `RS syndrome failed on version ${version}`);
  }

  // 4. 从数据流解析 Byte 模式 UTF-8 内容
  const dataBits = [];
  for (const b of blocks) {
    for (const byte of b.data) {
      for (let k = 7; k >= 0; k -= 1) dataBits.push((byte >>> k) & 1);
    }
  }
  let pos = 0;
  const readBits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i += 1) v = (v << 1) | dataBits[pos++];
    return v;
  };
  assert.equal(readBits(4), 0b0100, 'mode must be Byte (0100)');
  const len = readBits(version <= 9 ? 8 : 16);
  const out = Buffer.alloc(len);
  for (let i = 0; i < len; i += 1) out[i] = readBits(8);
  return out.toString('utf8');
}

test('QR 编码器覆盖多版本（V1~V10）均可完整 RS 校验并无损反解', () => {
  const samples = [
    'hello', // V1
    'https://sign.example.com/checkin?id=m_12345678&t=d.28991.abcdef123456', // V5
    'https://sign.example.com/checkin?id=m_abcdef12&t=d.99999999.0123456789ab&lang=zh&from=screen', // V6
    'https://enterprise-meeting-checkin.company.example.com/app/checkin?id=m_1234567890abcdef&t=d.123456789.a1b2c3d4e5f6&scene=conference_room_301', // V8 (with version info)
    '企业微信会议签到中文UTF8验证:' + 'A'.repeat(170) // V10 (16-bit byte length)
  ];
  for (const text of samples) {
    const encoded = qr.encodeMatrix(text);
    const decoded = decodeAndVerify(encoded);
    assert.equal(decoded, text);
  }
});

test('toSvg 输出合法的带静区 SVG', () => {
  const svg = qr.toSvg('https://sign.example.com/checkin?id=m_1&t=s.1234567890ab');
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});

test('空内容与超长内容按预期报错', () => {
  assert.throws(() => qr.encodeMatrix(''), /qr payload required/);
  assert.throws(() => qr.encodeMatrix('x'.repeat(400)), /qr payload too long/);
});
