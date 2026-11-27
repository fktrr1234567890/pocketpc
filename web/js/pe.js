/* ============================================================
   pe.js — 真实 PE/COFF 头解析 + 校验值计算
   本文件不做任何"假装"：上传的文件若不是一个合法的
   Windows 可执行文件（MZ + PE\0\0），解析会直接失败。
   ============================================================ */
(function (global) {
  'use strict';

  var MACHINE = {
    0x014c: { name: 'x86 (i386)', bits: 32, tag: '32 位', engine: 'box86 + wine' },
    0x8664: { name: 'x64 (AMD64)', bits: 64, tag: '64 位', engine: 'box64 + wine' },
    0x01c0: { name: 'ARM', bits: 32, tag: 'ARM32', engine: 'arm 原生' },
    0x01c4: { name: 'ARMv7 Thumb', bits: 32, tag: 'ARM32', engine: 'arm 原生' },
    0xaa64: { name: 'ARM64', bits: 64, tag: 'ARM64', engine: 'arm64 原生' },
    0x0200: { name: 'IA64', bits: 64, tag: 'Itanium', engine: '不支持' },
    0x01c2: { name: 'ARM Thumb-2', bits: 32, tag: 'ARM32', engine: 'arm 原生' }
  };

  var SUBSYSTEM = {
    0: '未知', 1: 'Native（内核驱动）', 2: 'Windows GUI（图形界面）',
    3: 'Windows CUI（控制台）', 7: 'POSIX CUI', 9: 'Windows CE',
    10: 'EFI 应用', 11: 'EFI 引导服务', 12: 'EFI 运行时'
  };

  function readAscii(bytes, off, len) {
    var s = '';
    for (var i = 0; i < len; i++) {
      var c = bytes[off + i];
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function hex(n, pad) {
    var s = (n >>> 0).toString(16).toUpperCase();
    while (s.length < (pad || 8)) s = '0' + s;
    return '0x' + s;
  }

  /**
   * 解析 PE 文件头。
   * @param {ArrayBuffer} buffer 文件（至少前 1KB，建议 64KB 以上）
   * @returns {object} 解析结果
   * @throws {Error} 结构非法时抛错
   */
  function parse(buffer) {
    var bytes = new Uint8Array(buffer);
    var dv = new DataView(buffer);

    if (bytes.length < 64) throw new Error('文件长度不足 64 字节，不可能包含 DOS 头');

    // ---- DOS 头 ----
    if (dv.getUint16(0, true) !== 0x5a4d) {
      throw new Error('缺少 MZ 签名（前两字节不是 4D 5A），这不是 Windows 可执行文件');
    }
    var peOffset = dv.getUint32(0x3c, true);
    if (peOffset < 0x40 || peOffset + 0x18 > bytes.length) {
      throw new Error('DOS 头中的 e_lfanew 指向非法偏移（' + hex(peOffset) + '）');
    }

    // ---- PE 签名 ----
    if (dv.getUint32(peOffset, true) !== 0x00004550) {
      throw new Error('偏移 ' + hex(peOffset) + ' 处没有 PE 签名（50 45 00 00），文件已损坏或被加壳');
    }

    var coff = peOffset + 4;
    var machine = dv.getUint16(coff, true);
    var numberOfSections = dv.getUint16(coff + 2, true);
    var timeDateStamp = dv.getUint32(coff + 4, true);
    var sizeOfOptionalHeader = dv.getUint16(coff + 16, true);
    var characteristics = dv.getUint16(coff + 18, true);

    var opt = coff + 20;
    if (opt + 2 > bytes.length) throw new Error('可选头被截断');
    var magic = dv.getUint16(opt, true);
    if (magic !== 0x010b && magic !== 0x020b) throw new Error('可选头 magic 非法（' + hex(magic) + '）');
    var is64 = magic === 0x020b;

    var entryPointRva = dv.getUint32(opt + 16, true);
    var imageBase = is64
      ? Number(dv.getBigUint64(opt + 24, true))
      : dv.getUint32(opt + 28, true);
    var subsystem = dv.getUint16(opt + 68, true);
    var numberOfRvaAndSizes = opt + (is64 ? 108 : 92) <= bytes.length - 4
      ? dv.getUint32(opt + (is64 ? 108 : 92), true) : 0;

    // 数据目录第 14 项 = COM 描述符（.NET / CLR）
    var dirBase = opt + (is64 ? 112 : 96);
    var isDotNet = false;
    if (numberOfRvaAndSizes > 14 && dirBase + 14 * 8 + 8 <= bytes.length) {
      isDotNet = dv.getUint32(dirBase + 14 * 8, true) !== 0;
    }

    // ---- 节表 ----
    var sections = [];
    var secOff = opt + sizeOfOptionalHeader;
    for (var i = 0; i < numberOfSections; i++) {
      var p = secOff + i * 40;
      if (p + 40 > bytes.length) break;
      var name = readAscii(bytes, p, 8) || ('sec' + i);
      sections.push({
        name: name,
        virtualSize: dv.getUint32(p + 8, true),
        virtualAddress: dv.getUint32(p + 12, true),
        rawSize: dv.getUint32(p + 16, true),
        rawPtr: dv.getUint32(p + 20, true),
        characteristics: dv.getUint32(p + 36, true),
        executable: (dv.getUint32(p + 36, true) & 0x20000000) !== 0
      });
    }

    var archInfo = MACHINE[machine] || { name: '未知架构 ' + hex(machine, 4), bits: 0, tag: '未知', engine: '未适配' };

    return {
      peOffset: peOffset,
      machine: machine,
      arch: archInfo.name,
      archTag: archInfo.tag,
      bits: archInfo.bits,
      engine: archInfo.engine,
      is64: is64,
      isDll: (characteristics & 0x2000) !== 0,
      isDotNet: isDotNet,
      subsystem: subsystem,
      subsystemName: SUBSYSTEM[subsystem] || ('未知（' + subsystem + '）'),
      entryPointRva: entryPointRva,
      entryPointVa: imageBase + entryPointRva,
      imageBase: imageBase,
      numberOfSections: numberOfSections,
      sections: sections,
      timeDateStamp: timeDateStamp,
      characteristics: characteristics
    };
  }

  /** 生成给"运行引擎"的启动参数（与 Wine/box64 约定一致） */
  function launchParams(meta, fileName) {
    var env = 'WINEDEBUG=-all';
    var prefix = meta.archTag === '32 位' ? 'box86' : (meta.archTag === '64 位' ? 'box64' : 'native');
    return {
      env: env,
      engine: prefix,
      argv: ['wine', fileName],
      full: env + ' ' + prefix + ' wine ' + fileName + ' -windowed',
      compat: meta.bits === 64 ? 'wine64' : 'wine32',
      note: meta.archTag === '64 位'
        ? 'x64 指令经 box64 动态转译为 ARM64，性能损耗约 40%–70%'
        : 'x86 指令经 box86 转译，对 CPU 密集程序更敏感'
    };
  }

  /** 文件大小格式化 */
  function formatSize(n) {
    if (!n && n !== 0) return '--';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  /** SHA-256（安全上下文可用时用 WebCrypto，否则回退 FNV-1a） */
  function digest(buffer) {
    if (global.crypto && global.crypto.subtle && global.crypto.subtle.digest) {
      return global.crypto.subtle.digest('SHA-256', buffer).then(function (h) {
        var arr = Array.from(new Uint8Array(h));
        return {
          algo: 'SHA-256',
          hex: arr.map(function (b) { return b.toString(16).padStart(2, '0'); }).join('')
        };
      }).catch(function () { return fnv(buffer); });
    }
    return Promise.resolve(fnv(buffer));
  }

  function fnv(buffer) {
    var bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64 * 1024 * 1024));
    var h = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = (h * 0x01000193) >>> 0;
    }
    return { algo: 'FNV-1a', hex: ('00000000' + h.toString(16)).slice(-8) };
  }

  global.PE = {
    parse: parse,
    launchParams: launchParams,
    formatSize: formatSize,
    digest: digest,
    hex: hex
  };
})(window);
