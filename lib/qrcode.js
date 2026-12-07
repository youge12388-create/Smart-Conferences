/* ============================================================
   零依赖标准 QR Code 编码器（ISO/IEC 18004 Model 2）
   - 支持 Byte 模式 UTF-8 编码，Version 1~12 自动选型，ECC Level M
   - 完整 Reed-Solomon 纠错、BCH 格式/版本信息与 8 种掩码最优评分
   - 输出布尔矩阵或可直接嵌入页面的清晰矢量 SVG（静区默认 4 模块）
   ============================================================ */
'use strict';

// ECC Level M 版本参数表（Version 1~12）
// groups: [[blockCount, dataCodewordsPerBlock], ...]
const VERSION_SPEC_M = {
  1:  { total: 26,  ecPerBlock: 10, groups: [[1, 16]],          align: [] },
  2:  { total: 44,  ecPerBlock: 16, groups: [[1, 28]],          align: [6, 18] },
  3:  { total: 70,  ecPerBlock: 26, groups: [[1, 44]],          align: [6, 22] },
  4:  { total: 100, ecPerBlock: 18, groups: [[2, 32]],          align: [6, 26] },
  5:  { total: 134, ecPerBlock: 24, groups: [[2, 43]],          align: [6, 30] },
  6:  { total: 172, ecPerBlock: 16, groups: [[4, 27]],          align: [6, 34] },
  7:  { total: 196, ecPerBlock: 18, groups: [[4, 31]],          align: [6, 22, 38] },
  8:  { total: 242, ecPerBlock: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  9:  { total: 292, ecPerBlock: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  10: { total: 346, ecPerBlock: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] },
  11: { total: 404, ecPerBlock: 30, groups: [[1, 50], [4, 51]], align: [6, 30, 54] },
  12: { total: 466, ecPerBlock: 22, groups: [[6, 36], [2, 37]], align: [6, 32, 58] }
};

// GF(256) 查找表，本原多项式 x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}());

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

// 缓存不同纠错码字长度的 RS 生成多项式（首项 1 省略）
const rsPolyCache = new Map();
function rsGeneratorPoly(degree) {
  if (rsPolyCache.has(degree)) return rsPolyCache.get(degree);
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  const trimmed = poly.slice(1);
  rsPolyCache.set(degree, trimmed);
  return trimmed;
}

function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j += 1) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j], factor);
    }
    rem[ecLen - 1] = gfMul(gen[ecLen - 1], factor);
  }
  return rem;
}

function dataCapacity(spec) {
  return spec.groups.reduce((sum, [count, cw]) => sum + count * cw, 0);
}

function pickVersion(byteLength) {
  for (let v = 1; v <= 12; v += 1) {
    const spec = VERSION_SPEC_M[v];
    const capBytes = dataCapacity(spec);
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= capBytes * 8) return v;
  }
  throw new Error('qr payload too long');
}

function buildDataCodewords(bytes, version) {
  const spec = VERSION_SPEC_M[version];
  const capBytes = dataCapacity(spec);
  const bits = [];
  function pushBits(val, len) {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  }
  // Byte 模式指示符 0100
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);
  // 终止符（最多 4 个 0）
  const maxBits = capBytes * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  // 补齐到字节边界
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(capBytes);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i += 1) {
    let b = 0;
    for (let k = 0; k < 8; k += 1) b = (b << 1) | bits[i * 8 + k];
    codewords[i] = b;
  }
  // 交替填充 0xEC 与 0x11
  const pads = [0xec, 0x11];
  for (let i = byteCount; i < capBytes; i += 1) {
    codewords[i] = pads[(i - byteCount) % 2];
  }
  return codewords;
}

function interleaveCodewords(dataCodewords, version) {
  const spec = VERSION_SPEC_M[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  let maxDataLen = 0;
  for (const [count, len] of spec.groups) {
    if (len > maxDataLen) maxDataLen = len;
    for (let i = 0; i < count; i += 1) {
      const slice = dataCodewords.subarray(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeRemainder(slice, spec.ecPerBlock));
    }
  }

  const out = [];
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) out.push(ec[i]);
  }
  return Uint8Array.from(out);
}

function formatBitsForMask(mask) {
  // ECC Level M = 00
  const data = (0b00 << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBitsFor(version) {
  let rem = version << 12;
  for (let i = 5; i >= 0; i -= 1) {
    if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
  }
  return (version << 12) | rem;
}

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r)    => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

function createEmptyMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function placeFunctionPatterns(version) {
  const size = 17 + 4 * version;
  const modules = createEmptyMatrix(size);
  const isFunc = createEmptyMatrix(size);

  function setFunc(r, c, dark) {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  }

  // 定位图案（含 1 格白边分隔符）
  function drawFinder(top, left) {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dy - 3), Math.abs(dx - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  }
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 定时线
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 对齐图案
  const alignCoords = VERSION_SPEC_M[version].align;
  for (let i = 0; i < alignCoords.length; i += 1) {
    for (let j = 0; j < alignCoords.length; j += 1) {
      const cy = alignCoords[i];
      const cx = alignCoords[j];
      // 跳过与三个定位图案重叠的位置
      if ((i === 0 && j === 0) || (i === 0 && j === alignCoords.length - 1) || (i === alignCoords.length - 1 && j === 0)) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFunc(cy + dy, cx + dx, dist !== 1);
        }
      }
    }
  }

  // 预留格式信息区域与固定黑模块
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    isFunc[8][i] = 1;
    isFunc[i][8] = 1;
  }
  setFunc(size - 8, 8, true);

  // 版本信息（version >= 7）
  if (version >= 7) {
    const vbits = versionBitsFor(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vbits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, modules, isFunc };
}

function writeFormatBits(modules, size, mask) {
  const bits = formatBitsForMask(mask);
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  const coords2 = [
    [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8], [size - 5, 8], [size - 6, 8], [size - 7, 8],
    [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5], [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]
  ];
  for (let i = 0; i < 15; i += 1) {
    const bit = (bits >>> (14 - i)) & 1;
    const [r1, c1] = coords1[i];
    const [r2, c2] = coords2[i];
    modules[r1][c1] = bit;
    modules[r2][c2] = bit;
  }
}

function placeCodewords(modules, isFunc, size, codewords) {
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? (size - 1 - step) : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }
}

function evaluatePenalty(modules, size) {
  let penalty = 0;

  // 规则 1：同色连续 5 个及以上
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // 规则 2：2x2 同色块
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // 规则 3：类似定位符的 1:1:3:1:1 序列
  function hasFinderLike(arr) {
    let hits = 0;
    for (let i = 0; i <= arr.length - 11; i += 1) {
      if (
        (arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0) ||
        (arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1)
      ) {
        hits += 1;
      }
    }
    return hits * 40;
  }
  for (let r = 0; r < size; r += 1) penalty += hasFinderLike(modules[r]);
  const colBuf = new Uint8Array(size);
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) colBuf[r] = modules[r][c];
    penalty += hasFinderLike(colBuf);
  }

  // 规则 4：深浅模块比例偏离 50%
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) dark += modules[r][c];
  }
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

function encodeMatrix(text) {
  const str = String(text == null ? '' : text);
  if (!str) throw new Error('qr payload required');
  const bytes = Buffer.from(str, 'utf8');
  const version = pickVersion(bytes.length);
  const dataCodewords = buildDataCodewords(bytes, version);
  const finalCodewords = interleaveCodewords(dataCodewords, version);

  const { size, modules: baseModules, isFunc } = placeFunctionPatterns(version);
  placeCodewords(baseModules, isFunc, size, finalCodewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestMatrix = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const fn = MASK_FNS[mask];
    const candidate = baseModules.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunc[r][c] && fn(r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatBits(candidate, size, mask);
    const p = evaluatePenalty(candidate, size);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return { version, size, mask: bestMask, matrix: bestMatrix };
}

function toSvg(text, options = {}) {
  const { size, matrix } = encodeMatrix(text);
  const quiet = Number.isInteger(options.quietZone) && options.quietZone >= 0 ? options.quietZone : 4;
  const fg = String(options.fg || '#15241F');
  const bg = String(options.bg || '#FFFFFF');
  const full = size + quiet * 2;
  const parts = [];
  for (let r = 0; r < size; r += 1) {
    const row = matrix[r];
    let c = 0;
    while (c < size) {
      if (!row[c]) { c += 1; continue; }
      const start = c;
      while (c < size && row[c]) c += 1;
      parts.push(`M${start + quiet} ${r + quiet}h${c - start}v1h-${c - start}z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${full}" height="${full}" fill="${bg}"/><path d="${parts.join('')}" fill="${fg}"/></svg>`;
}

module.exports = {
  VERSION_SPEC_M,
  encodeMatrix,
  toSvg,
  _internals: { rsComputeRemainder, formatBitsForMask, versionBitsFor, MASK_FNS, placeFunctionPatterns }
};
