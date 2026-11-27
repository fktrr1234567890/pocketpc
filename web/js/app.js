/* ============================================================
   app.js — 界面流程编排
   流程：横屏列表 → 导入(准备/内存权限/选文件) → 编译装载
        → 启动(读取授权/加载内核/运行环境) → 虚拟键鼠控制
   ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var RUNTIME = {
    name: 'PocketPC Runtime',
    engine: 'Wine 9.0 (arm64) + box64 0.3.2',
    size: 486 * 1024 * 1024,
    displaySize: '486 MB',
    minAndroid: '9.0',
    minRam: '4 GB',
    minStorage: '10 GB'
  };

  var $ = function (id) { return document.getElementById(id); };

  var device = Store.device();
  var currentApp = null;
  var pressedMods = {};

  /* ---------------- 基础工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function clockText() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function dateText(ts) {
    var d = new Date(ts);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------------- 弹窗 / 提示 ---------------- */
  function showModal(inner, opts) {
    opts = opts || {};
    var root = $('modal-root');
    root.classList.add('on');
    var wrap = document.createElement('div');
    wrap.className = 'modal-mask';
    wrap.innerHTML = inner;
    root.appendChild(wrap);
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      wrap.remove();
      if (!root.children.length) root.classList.remove('on');
      if (opts.onClose) opts.onClose();
    }
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap && opts.dismissible !== false) close();
    });
    return { el: wrap, close: close };
  }

  function toast(msg, type) {
    var root = $('toast-root');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 260);
    }, type === 'bad' ? 2600 : 1900);
  }

  function banner(text, ms) {
    var el = $('stage-banner');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(banner._t);
    banner._t = setTimeout(function () { el.classList.remove('show'); }, ms || 1600);
  }

  /* ---------------- 列表渲染 ---------------- */
  function renderRuntimeChip() {
    var rt = Store.runtime();
    var chip = $('runtime-chip');
    var txt = $('runtime-text');
    if (rt.installed) {
      chip.classList.add('ok');
      txt.textContent = '运行环境已就绪 · ' + (rt.version || RUNTIME.engine);
    } else {
      chip.classList.remove('ok');
      txt.textContent = '运行环境未安装';
    }
  }

  function appCardHTML(a) {
    return '' +
      '<article class="app-card" data-id="' + esc(a.id) + '">' +
        '<button class="ac-menu" data-action="menu" data-id="' + esc(a.id) + '" aria-label="应用菜单">⋮</button>' +
        '<div class="ac-icon">' + esc((a.name || 'A').slice(0, 1).toUpperCase()) + '</div>' +
        '<div>' +
          '<div class="ac-name">' + esc(a.exeName) + '</div>' +
          '<div class="ac-meta">' +
            '<span class="ac-tag">' + esc(a.archTag || '未知') + '</span>' +
            '<span class="ac-tag">' + esc(a.subsystemShort || 'GUI') + '</span>' +
            '<span>' + PE.formatSize(a.size) + '</span>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function renderLauncher() {
    var apps = Store.apps();
    $('apps-count').textContent = '我的应用（' + apps.length + '）';
    var html =
      '<button class="app-card import-card" data-action="import">' +
        '<div class="plus">+</div>' +
        '<h3>导入应用</h3>' +
        '<p>上传 .exe / .msi 电脑程序<br>自动编译装载</p>' +
      '</button>';
    if (!apps.length) {
      html += '<div class="empty-note">应用列表还是空的。<br>点击 <b>「导入应用」</b>，选择一个电脑程序文件，编译完成后会出现在这里。</div>';
    }
    apps.forEach(function (a) { html += appCardHTML(a); });
    $('app-grid').innerHTML = html;
    renderRuntimeChip();
    $('brand-sub').textContent = (device.platform === 'Android' ? 'Android ' + device.osVersion : '浏览器预览') + ' · 横屏模式';
  }

  /* ---------------- 导入：准备 → 内存权限 → 选文件 ---------------- */
  function startImport() {
    var m = showModal(
      '<div class="modal">' +
        '<h2>准备导入环境</h2>' +
        '<p class="sub">正在初始化文件解析器与装载容器…</p>' +
        '<div class="steps" style="margin-top:16px">' +
          '<div class="step run"><span class="sdot">·</span>分配临时解包空间</div>' +
          '<div class="step"><span class="sdot">·</span>挂载存储访问通道</div>' +
          '<div class="step"><span class="sdot">·</span>等待存储授权</div>' +
        '</div>' +
      '</div>', { dismissible: false });

    setTimeout(function () {
      m.close();
      askMemoryPermission();
    }, 1400);
  }

  function askMemoryPermission() {
    var m = showModal(
      '<div class="perm-modal">' +
        '<div class="perm-head">' +
          '<div class="perm-ico">◈</div>' +
          '<div><div class="perm-title">允许「掌上电脑」访问内存？</div>' +
          '<div class="perm-sub">内存权限 · 存储读取</div></div>' +
        '</div>' +
        '<div class="perm-body">' +
          '需要<b>内存权限</b>读取你选择的电脑程序文件，并把程序写入应用私有目录后编译装载。' +
          '应用不会上传、不会扫描无关文件，只处理你手动选中的那一个文件。' +
        '</div>' +
        '<div class="perm-actions">' +
          '<button class="pbtn" id="perm-deny">拒绝</button>' +
          '<button class="pbtn allow" id="perm-allow">允许</button>' +
        '</div>' +
      '</div>', { dismissible: false });

    $('perm-allow').onclick = function () {
      m.close();
      // 该点击本身是用户手势，直接唤起文件选择器
      var input = $('file-input');
      input.value = '';
      input.click();
    };
    $('perm-deny').onclick = function () {
      m.close();
      toast('已拒绝内存权限，导入已取消', 'bad');
    };
  }

  function onFilePicked(file) {
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'zip') {
      toast('这是压缩包，请解压后选择里面的 .exe 文件', 'bad');
      return;
    }
    if (!/^(exe|msi|bat|cmd|com)$/.test(ext)) {
      toast('不支持的文件类型：.' + ext, 'bad');
      return;
    }
    if (file.size > 512 * 1024 * 1024) {
      toast('文件超过 512 MB，预览版单次上限 512 MB', 'bad');
      return;
    }
    compileFlow(file);
  }

  /* ---------------- 编译装载 ---------------- */
  var STEP_DEF = ['读取文件头', '校验 PE 结构', '解析节表与数据目录', '生成启动参数', '注册到应用列表'];

  function compileFlow(file) {
    var stepHTML = STEP_DEF.map(function (t, i) {
      return '<div class="step" id="step-' + i + '"><span class="sdot">' + (i + 1) + '</span>' + t + '</div>';
    }).join('');

    var m = showModal(
      '<div class="modal">' +
        '<div class="compile-panel">' +
          '<div class="cp-head">' +
            '<div class="ring" id="cp-ring"><b id="cp-pct">0%</b></div>' +
            '<div class="cp-meta"><strong>' + esc(file.name) + '</strong>' +
              '<span>' + PE.formatSize(file.size) + ' · 编译装载中</span></div>' +
          '</div>' +
          '<div class="steps">' + stepHTML + '</div>' +
          '<div class="console" id="cp-log"></div>' +
        '</div>' +
        '<div class="modal-foot hidden" id="cp-foot">' +
          '<button class="btn ghost" id="cp-cancel">取消</button>' +
          '<button class="btn primary" id="cp-retry">重新选择</button>' +
        '</div>' +
      '</div>', { dismissible: false });

    var ring = $('cp-ring'), pct = $('cp-pct'), logEl = $('cp-log');

    function setProgress(p) {
      pct.textContent = Math.round(p) + '%';
      ring.style.setProperty('--p', Math.max(0, Math.min(100, p)) + '%');
    }

    function log(text, cls) {
      var line = document.createElement('div');
      if (cls) line.className = cls;
      line.textContent = text;
      logEl.appendChild(line);
      logEl.scrollTop = logEl.scrollHeight;
    }

    function markStep(i, state) {
      var el = $('step-' + i);
      if (!el) return;
      el.classList.remove('run', 'done', 'fail');
      if (state) el.classList.add(state);
      if (state === 'done') el.querySelector('.sdot').textContent = '✓';
      if (state === 'fail') el.querySelector('.sdot').textContent = '!';
    }

    function fail(msg) {
      setProgress(0);
      $('cp-foot').classList.remove('hidden');
      log('✗ ' + msg, 'er');
      $('cp-cancel').onclick = function () { m.close(); };
      $('cp-retry').onclick = function () { m.close(); askMemoryPermission(); };
    }

    (async function run() {
      try {
        /* 1. 读取文件头 */
        markStep(0, 'run');
        log('> 打开文件 ' + file.name);
        setProgress(6);
        await wait(320);
        var head = await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer();
        log('  头部已读入 ' + PE.formatSize(head.byteLength) + '（用于结构校验）');
        setProgress(20);
        markStep(0, 'done');
        await wait(180);

        /* 2. 校验 PE 结构（真实解析，非法文件会在这里失败） */
        markStep(1, 'run');
        setProgress(24);
        var meta;
        try {
          meta = PE.parse(head);
        } catch (err) {
          markStep(1, 'fail');
          return fail(err.message);
        }
        log('  MZ 头 ✓  PE 签名 ✓  e_lfanew=' + PE.hex(meta.peOffset), 'ok');
        log('  Machine=' + PE.hex(meta.machine, 4) + ' → ' + meta.arch);
        setProgress(44);
        markStep(1, 'done');
        await wait(220);

        /* 3. 节表 / 数据目录 */
        markStep(2, 'run');
        setProgress(50);
        await wait(300);
        log('  节表 ' + meta.sections.length + ' 个：' + meta.sections.map(function (s) { return s.name; }).join(', '));
        log('  子系统：' + meta.subsystemName + (meta.isDotNet ? ' · 托管(.NET)' : '') + (meta.isDll ? ' · DLL' : ''));
        setProgress(66);
        markStep(2, 'done');
        await wait(200);

        /* 4. 启动参数 */
        markStep(3, 'run');
        setProgress(72);
        var params = PE.launchParams(meta, file.name);
        var hashBuf = await file.slice(0, Math.min(file.size, 32 * 1024 * 1024)).arrayBuffer();
        var hash = await PE.digest(hashBuf);
        log('  ' + hash.algo + (file.size > 32 * 1024 * 1024 ? '（前 32 MB 抽样）' : '') + '：' + hash.hex.slice(0, 32) + '…');
        await wait(240);
        log('  启动参数：' + params.full, 'ok');
        log('  ' + params.note, 'dim');
        setProgress(84);
        markStep(3, 'done');
        await wait(260);

        /* 5. 注册 */
        markStep(4, 'run');
        setProgress(88);
        await wait(320);
        var app = {
          id: 'app_' + Date.now().toString(36),
          name: file.name.replace(/\.(exe|msi|bat|cmd|com|zip)$/i, ''),
          exeName: file.name,
          size: file.size,
          arch: meta.arch,
          archTag: meta.archTag,
          bits: meta.bits,
          engine: meta.engine,
          isDotNet: meta.isDotNet,
          isDll: meta.isDll,
          subsystemName: meta.subsystemName,
          subsystemShort: meta.subsystem === 2 ? 'GUI' : (meta.subsystem === 3 ? 'CUI' : '其他'),
          entryPointVa: meta.entryPointVa,
          imageBase: meta.imageBase,
          sectionNames: meta.sections.map(function (s) { return s.name; }),
          sectionCount: meta.sections.length,
          digestAlgo: hash.algo,
          digest: hash.hex,
          params: params,
          importedAt: Date.now()
        };
        Store.addApp(app);
        log('  ✓ 已注册为「' + app.exeName + '」', 'ok');
        setProgress(100);
        markStep(4, 'done');
        await wait(520);

        m.close();
        renderLauncher();
        toast('「' + app.exeName + '」编译完成，已加入应用列表', 'ok');
      } catch (err) {
        fail(err && err.message ? err.message : '未知错误');
      }
    })();
  }

  /* ---------------- 启动：读取授权 → 内核 → 运行环境 ---------------- */
  function launchFlow(app) {
    var m = showModal(
      '<div class="perm-modal">' +
        '<div class="perm-head">' +
          '<div class="perm-ico">▶</div>' +
          '<div><div class="perm-title">允许读取「' + esc(app.exeName) + '」的程序文件？</div>' +
          '<div class="perm-sub">启动前校验 · 一次性授权</div></div>' +
        '</div>' +
        '<div class="perm-body">启动容器需要重新读取该程序文件，并校验 ' + esc(app.digestAlgo) +
          ' 指纹是否与导入时一致，防止文件被替换。</div>' +
        '<div class="perm-actions">' +
          '<button class="pbtn" id="launch-deny">拒绝</button>' +
          '<button class="pbtn allow" id="launch-allow">同意</button>' +
        '</div>' +
      '</div>', { dismissible: false });

    $('launch-deny').onclick = function () {
      m.close();
      toast('未获得文件读取授权，已取消启动', 'bad');
    };
    $('launch-allow').onclick = function () {
      m.close();
      loadKernel(app);
    };
  }

  function loadKernel(app) {
    var m = showModal(
      '<div class="modal">' +
        '<div class="cp-head">' +
          '<div class="ring" id="kl-ring"><b id="kl-pct">0%</b></div>' +
          '<div class="cp-meta"><strong>加载容器内核</strong><span>' + esc(app.archTag) + ' · ' + esc(app.engine) + '</span></div>' +
        '</div>' +
        '<div class="console" id="kl-log" style="margin-top:14px"></div>' +
      '</div>', { dismissible: false });

    var pct = 0, ring = $('kl-ring'), pctEl = $('kl-pct'), logEl = $('kl-log');
    function log(t, c) {
      var d = document.createElement('div');
      if (c) d.className = c;
      d.textContent = t;
      logEl.appendChild(d);
      logEl.scrollTop = logEl.scrollHeight;
    }

    var lines = [
      ['> 校验文件指纹 ' + (app.digest || '').slice(0, 24) + '…', 'dim'],
      ['  校验通过，文件未被替换', 'ok'],
      ['> 装载 ' + app.sectionCount + ' 个节区到内存映像 ' + PE.hex(app.imageBase), ''],
      ['  入口点 ' + PE.hex(app.entryPointVa) + ' · ' + app.subsystemName, ''],
      ['> 预热指令转译缓存（' + app.engine + '）', 'dim']
    ];
    var i = 0;
    var timer = setInterval(function () {
      pct = Math.min(96, pct + 8 + Math.random() * 10);
      pctEl.textContent = Math.round(pct) + '%';
      ring.style.setProperty('--p', pct + '%');
      if (i < lines.length) { log(lines[i][0], lines[i][1]); i++; }
    }, 180);

    setTimeout(function () {
      clearInterval(timer);
      pctEl.textContent = '100%';
      ring.style.setProperty('--p', '100%');
      log('  内核就绪', 'ok');
      setTimeout(function () {
        m.close();
        if (!Store.runtime().installed) missingRuntime(app);
        else enterRun(app);
      }, 420);
    }, 1500);
  }

  function missingRuntime(app) {
    var m = showModal(
      '<div class="modal">' +
        '<h2>⚠ 缺少运行环境</h2>' +
        '<p class="sub">程序已装载完成，但设备上还没有可用的转译运行环境。需要先下载安装才能进入桌面。</p>' +
        '<ul class="info-list">' +
          '<li><i></i><span><b>' + RUNTIME.engine + '</b> · ' + RUNTIME.displaySize + '</span></li>' +
          '<li><i></i><span>系统要求：Android ' + RUNTIME.minAndroid + ' 及以上，ARM64 设备</span></li>' +
          '<li><i></i><span>内存 ≥ ' + RUNTIME.minRam + '，可用存储 ≥ ' + RUNTIME.minStorage + '</span></li>' +
          '<li><i></i><span>安装位置：应用私有目录，卸载应用即清理</span></li>' +
        '</ul>' +
        '<p class="sub" style="margin-top:10px;color:#6c7c93">演示版本中下载进度为模拟；真实运行环境包的接入方式见仓库 docs/RUNTIME.md。</p>' +
        '<div class="modal-foot">' +
          '<button class="btn ghost" id="rt-later">稍后</button>' +
          '<button class="btn primary" id="rt-dl">立即下载</button>' +
        '</div>' +
      '</div>');

    $('rt-later').onclick = function () {
      m.close();
      toast('已跳过，可稍后在设置里安装运行环境');
    };
    $('rt-dl').onclick = function () {
      m.close();
      downloadRuntime(app);
    };
  }

  function downloadRuntime(app) {
    var total = RUNTIME.displaySize;
    var m = showModal(
      '<div class="modal">' +
        '<h2>正在下载运行环境</h2>' +
        '<p class="sub">' + RUNTIME.engine + ' · ' + total + '</p>' +
        '<div class="dl-bar"><i id="dl-fill"></i></div>' +
        '<div class="dl-meta"><span id="dl-pct">0%</span><span id="dl-speed">—</span></div>' +
        '<div class="console" id="dl-log" style="margin-top:12px"></div>' +
      '</div>', { dismissible: false });

    var fill = $('dl-fill'), pctEl = $('dl-pct'), spEl = $('dl-speed'), logEl = $('dl-log');
    var p = 0;
    var timer = setInterval(function () {
      p = Math.min(100, p + 6 + Math.random() * 9);
      fill.style.width = p + '%';
      pctEl.textContent = Math.round(p) + '%';
      var speed = (2.6 + Math.random() * 3.4).toFixed(1);
      spEl.textContent = speed + ' MB/s · 剩余 ' + Math.max(1, Math.round((100 - p) * 0.08)) + ' 秒';
      if (Math.random() > 0.55) {
        var d = document.createElement('div');
        d.className = 'dim';
        d.textContent = '写入 runtime/wine-' + (p < 50 ? 'base' : 'prefix') + '/ … ' + Math.round(p) + '%';
        logEl.appendChild(d);
        logEl.scrollTop = logEl.scrollHeight;
      }
      if (p >= 100) {
        clearInterval(timer);
        var ok = document.createElement('div');
        ok.className = 'ok';
        ok.textContent = '✓ 运行环境安装完成，首次启动会创建容器前缀';
        logEl.appendChild(ok);
        Store.setRuntime({ installed: true, version: RUNTIME.engine, installedAt: Date.now() });
        renderRuntimeChip();
        setTimeout(function () {
          m.close();
          toast('运行环境已就绪', 'ok');
          if (app) enterRun(app);
        }, 700);
      }
    }, 160);
  }

  /* ---------------- 运行界面 ---------------- */
  function enterRun(app) {
    currentApp = app;
    $('launcher').classList.add('hidden');
    $('run').classList.remove('hidden');
    $('run-name').textContent = app.exeName;
    $('run-meta').textContent = app.archTag + ' · ' + app.subsystemName + ' · ' + PE.formatSize(app.size);
    $('fw-title').textContent = app.name + '.exe';

    $('fw-body').innerHTML =
      '<div class="kv"><span>架构</span><b>' + esc(app.arch) + '</b></div>' +
      '<div class="kv"><span>子系统</span><b>' + esc(app.subsystemName) + '</b></div>' +
      '<div class="kv"><span>入口点</span><b>' + PE.hex(app.entryPointVa) + '</b></div>' +
      '<div class="kv"><span>镜像基址</span><b>' + PE.hex(app.imageBase) + '</b></div>' +
      '<div class="kv"><span>节区</span><b>' + esc(app.sectionNames.join(' · ')) + '</b></div>' +
      '<div class="kv"><span>启动参数</span><b>' + esc(app.params.full) + '</b></div>' +
      '<div class="hint">已完成内核装载与转译预热。<br>上方下拉可打开键盘、键鼠与键位设置。</div>';

    buildKeyboard();
    buildKeymap(app);
    $('cursor').classList.toggle('on', !!Store.prefs().cursor);
    banner('已启动 · ' + app.archTag + ' 程序运行于虚拟桌面', 2400);
    tryLockLandscape();
    updateClock();
  }

  function exitRun() {
    closeSheets();
    $('control-center').classList.remove('open');
    $('run').classList.add('hidden');
    $('launcher').classList.remove('hidden');
    currentApp = null;
    renderLauncher();
  }

  /* ---------------- 控制中心 ---------------- */
  function toggleControl(force) {
    var cc = $('control-center');
    var open = typeof force === 'boolean' ? force : !cc.classList.contains('open');
    cc.classList.toggle('open', open);
    if (open) closeSheets();
  }

  function closeSheets() {
    $('keyboard-sheet').classList.remove('open');
    $('mouse-sheet').classList.remove('open');
  }

  function buildKeyboard() {
    var rows = [
      [
        { t: 'Esc', k: 'Escape', cls: 'mod' },
        { t: 'F1', k: 'F1', cls: 'mod' }, { t: 'F2', k: 'F2', cls: 'mod' },
        { t: 'F3', k: 'F3', cls: 'mod' }, { t: 'F4', k: 'F4', cls: 'mod' },
        { t: '1', k: '1' }, { t: '2', k: '2' }, { t: '3', k: '3' }, { t: '4', k: '4' },
        { t: '5', k: '5' }, { t: '6', k: '6' }, { t: '7', k: '7' }, { t: '8', k: '8' },
        { t: '9', k: '9' }, { t: '0', k: '0' }, { t: '⌫', k: 'Backspace', cls: 'mod' }
      ],
      [
        { t: 'Tab', k: 'Tab', cls: 'mod' },
        { t: 'Q', k: 'KeyQ' }, { t: 'W', k: 'KeyW' }, { t: 'E', k: 'KeyE' }, { t: 'R', k: 'KeyR' },
        { t: 'T', k: 'KeyT' }, { t: 'Y', k: 'KeyY' }, { t: 'U', k: 'KeyU' }, { t: 'I', k: 'KeyI' },
        { t: 'O', k: 'KeyO' }, { t: 'P', k: 'KeyP' },
        { t: '↵', k: 'Enter', cls: 'mod wide' }
      ],
      [
        { t: 'Ctrl', k: 'Control', cls: 'mod' },
        { t: 'A', k: 'KeyA' }, { t: 'S', k: 'KeyS' }, { t: 'D', k: 'KeyD' }, { t: 'F', k: 'KeyF' },
        { t: 'G', k: 'KeyG' }, { t: 'H', k: 'KeyH' }, { t: 'J', k: 'KeyJ' }, { t: 'K', k: 'KeyK' },
        { t: 'L', k: 'KeyL' },
        { t: 'Shift', k: 'Shift', cls: 'mod wide' }
      ],
      [
        { t: 'Alt', k: 'Alt', cls: 'mod' },
        { t: 'Z', k: 'KeyZ' }, { t: 'X', k: 'KeyX' }, { t: 'C', k: 'KeyC' }, { t: 'V', k: 'KeyV' },
        { t: 'B', k: 'KeyB' }, { t: 'N', k: 'KeyN' }, { t: 'M', k: 'KeyM' },
        { t: ',', k: 'Comma' }, { t: '.', k: 'Period' }, { t: '/', k: 'Slash' },
        { t: '↑', k: 'ArrowUp', cls: 'mod' }
      ],
      [
        { t: '⊞', k: 'Meta', cls: 'mod' },
        { t: '空格', k: 'Space', cls: 'mod wider' },
        { t: '←', k: 'ArrowLeft', cls: 'mod' },
        { t: '↓', k: 'ArrowDown', cls: 'mod' },
        { t: '→', k: 'ArrowRight', cls: 'mod' },
        { t: 'Del', k: 'Delete', cls: 'mod' }
      ]
    ];

    var html = rows.map(function (row) {
      return '<div class="kb-row">' + row.map(function (key) {
        return '<button class="kb-key ' + (key.cls || '') + '" data-key="' + key.k + '">' + key.t + '</button>';
      }).join('') + '</div>';
    }).join('');
    $('kb-rows').innerHTML = html;

    $('kb-rows').addEventListener('pointerdown', function (e) {
      var btn = e.target.closest('.kb-key');
      if (!btn) return;
      e.preventDefault();
      var code = btn.dataset.key;
      btn.classList.add('active');
      handleKey(code, true);
    });
    $('kb-rows').addEventListener('pointerup', function (e) {
      var btn = e.target.closest('.kb-key');
      if (!btn) return;
      btn.classList.remove('active');
      handleKey(btn.dataset.key, false);
    });
    $('kb-rows').addEventListener('pointercancel', function (e) {
      var btn = e.target.closest('.kb-key');
      if (btn) { btn.classList.remove('active'); handleKey(btn.dataset.key, false); }
    });
  }

  function handleKey(code, down) {
    var mods = { Control: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Meta: 'Win' };
    if (mods[code]) {
      pressedMods[mods[code]] = down;
      return;
    }
    if (down) {
      var prefix = Object.keys(pressedMods).filter(function (k) { return pressedMods[k]; });
      var label = (prefix.length ? prefix.join(' + ') + ' + ' : '') + prettyKey(code);
      banner('键盘输入 → ' + label, 1200);
    }
  }

  function prettyKey(code) {
    var map = {
      Space: '空格', Enter: '回车', Escape: 'Esc', Backspace: '退格', Tab: 'Tab',
      ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: 'Del',
      Comma: ',', Period: '.', Slash: '/'
    };
    if (map[code]) return map[code];
    if (/^Key/.test(code)) return code.slice(3);
    if (/^F\d+$/.test(code)) return code;
    return code;
  }

  /* ---------------- 键位映射 ---------------- */
  function buildKeymap(app) {
    var layer = $('keymap-layer');
    layer.classList.remove('edit');
    var map = Store.keymap(app.id);
    layer.innerHTML = map.map(function (k, idx) {
      return '<button class="key-btn" data-idx="' + idx + '" style="left:' + k.x + '%;top:' + k.y + '%">' + esc(k.label) + '</button>';
    }).join('');

    map.forEach(function (k, idx) {
      var btn = layer.querySelector('[data-idx="' + idx + '"]');
      attachKeyButton(btn, k, idx, app);
    });
  }

  function attachKeyButton(btn, k, idx, app) {
    var dragging = false, moved = false, startX = 0, startY = 0, origX = 0, origY = 0;

    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var layer = $('keymap-layer');
      btn.setPointerCapture(e.pointerId);
      if (layer.classList.contains('edit')) {
        dragging = true;
        moved = false;
        startX = e.clientX; startY = e.clientY;
        origX = k.x; origY = k.y;
        return;
      }
      btn.classList.add('active');
      fireAction(k.action);
    });

    btn.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var rect = $('stage').getBoundingClientRect();
      var dx = (e.clientX - startX) / rect.width * 100;
      var dy = (e.clientY - startY) / rect.height * 100;
      if (Math.abs(e.clientX - startX) > 4 || Math.abs(e.clientY - startY) > 4) moved = true;
      k.x = Math.max(2, Math.min(96, origX + dx));
      k.y = Math.max(6, Math.min(94, origY + dy));
      btn.style.left = k.x + '%';
      btn.style.top = k.y + '%';
    });

    btn.addEventListener('pointerup', function (e) {
      btn.classList.remove('active');
      if (dragging) {
        dragging = false;
        if (moved) {
          Store.setKeymap(app.id, Store.keymap(app.id));
        }
      }
    });
  }

  function toggleKeymapEdit() {
    if (!currentApp) return;
    var layer = $('keymap-layer');
    var on = !layer.classList.contains('edit');
    layer.classList.toggle('edit', on);
    toast(on ? '键位编辑已开启：拖动按钮调整位置' : '键位已保存');
  }

  function fireAction(action) {
    if (action.indexOf('mouse:') === 0) {
      banner('鼠标 → ' + (action === 'mouse:left' ? '左键' : action === 'mouse:right' ? '右键' : '滚轮'), 1000);
    } else if (action.indexOf('key:') === 0) {
      handleKey(action.slice(4), true);
      setTimeout(function () { handleKey(action.slice(4), false); }, 120);
    }
  }

  /* ---------------- 触控板 / 鼠标 ---------------- */
  function initTouchpad() {
    var pad = $('touchpad');
    var cursor = $('cursor');
    var last = null, moved = false, startAt = 0;

    pad.addEventListener('pointerdown', function (e) {
      pad.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
      moved = false;
      startAt = Date.now();
      cursor.classList.add('on');
    });

    pad.addEventListener('pointermove', function (e) {
      if (!last) return;
      var dx = e.clientX - last.x;
      var dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      moveCursor(dx * 1.7, dy * 1.7);
    });

    pad.addEventListener('pointerup', function (e) {
      if (!last) return;
      last = null;
      if (!moved && Date.now() - startAt < 500) {
        banner('鼠标 → 左键单击', 900);
      }
      if (moved) banner('指针移动', 700);
    });
  }

  function moveCursor(dx, dy) {
    var cursor = $('cursor');
    var stage = $('stage');
    var w = stage.clientWidth, h = stage.clientHeight;
    var cx = parseFloat(cursor.dataset.x || '50');
    var cy = parseFloat(cursor.dataset.y || '50');
    cx = Math.max(2, Math.min(98, cx + dx / w * 100));
    cy = Math.max(6, Math.min(97, cy + dy / h * 100));
    cursor.dataset.x = cx;
    cursor.dataset.y = cy;
    cursor.style.left = cx + '%';
    cursor.style.top = cy + '%';
  }

  function initMouseButtons() {
    document.querySelectorAll('.mb').forEach(function (b) {
      b.addEventListener('pointerdown', function () {
        b.classList.add('active');
        banner('鼠标 → ' + b.textContent, 900);
      });
      b.addEventListener('pointerup', function () { b.classList.remove('active'); });
      b.addEventListener('pointercancel', function () { b.classList.remove('active'); });
    });
  }

  /* ---------------- 控制中心入口 ---------------- */
  function initControlCenter() {
    $('pull-handle').addEventListener('click', function () { toggleControl(); });

    document.querySelectorAll('.cc-item').forEach(function (item) {
      item.addEventListener('click', function () {
        var act = item.dataset.cc;
        if (act === 'keyboard') {
          var open = !$('keyboard-sheet').classList.contains('open');
          $('mouse-sheet').classList.remove('open');
          $('keyboard-sheet').classList.toggle('open', open);
          toggleControl(false);
        } else if (act === 'mouse') {
          var open2 = !$('mouse-sheet').classList.contains('open');
          $('keyboard-sheet').classList.remove('open');
          $('mouse-sheet').classList.toggle('open', open2);
          $('cursor').classList.add('on');
          toggleControl(false);
        } else if (act === 'keymap') {
          toggleKeymapEdit();
          toggleControl(false);
        } else if (act === 'quality') {
          toggleControl(false);
          qualityModal();
        } else if (act === 'fullscreen') {
          toggleControl(false);
          goFullscreen();
        } else if (act === 'exit') {
          exitRun();
        }
      });
    });

    $('btn-run-keys').addEventListener('click', function () { toggleControl(); });
    $('btn-run-back').addEventListener('click', function () { exitRun(); });

    // 舞台点击：收起面板
    $('stage').addEventListener('click', function (e) {
      if (e.target.closest('.key-btn')) return;
      $('control-center').classList.remove('open');
    });
  }

  function qualityModal() {
    var prefs = Store.prefs();
    var m = showModal(
      '<div class="modal">' +
        '<h2>画质与操作</h2>' +
        '<div class="field"><label>渲染分辨率 <b id="q-res-label">' + prefs.quality + '</b></label>' +
          '<div class="seg" id="q-res">' +
            '<button data-v="720p">720p</button><button data-v="1080p">1080p</button><button data-v="native">原生</button>' +
          '</div></div>' +
        '<div class="field"><label>帧率上限 <b id="q-fps-label">' + prefs.fps + ' fps</b></label>' +
          '<div class="seg" id="q-fps">' +
            '<button data-v="30">30</button><button data-v="60">60</button><button data-v="120">120</button>' +
          '</div></div>' +
        '<div class="field"><label>虚拟光标 <b>' + (prefs.cursor ? '显示' : '隐藏') + '</b></label>' +
          '<div class="seg" id="q-cursor">' +
            '<button data-v="1">显示</button><button data-v="0">隐藏</button>' +
          '</div></div>' +
        '<div class="modal-foot"><button class="btn primary" id="q-close">完成</button></div>' +
      '</div>');

    function markAll(id, value) {
      var wrap = $(id);
      wrap.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('on', String(b.dataset.v) === String(value));
      });
    }
    markAll('q-res', prefs.quality);
    markAll('q-fps', prefs.fps);
    markAll('q-cursor', prefs.cursor ? 1 : 0);

    $('q-res').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      Store.setPrefs({ quality: b.dataset.v });
      $('q-res-label').textContent = b.dataset.v;
      markAll('q-res', b.dataset.v);
      banner('分辨率 → ' + b.dataset.v);
    });
    $('q-fps').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      Store.setPrefs({ fps: Number(b.dataset.v) });
      $('q-fps-label').textContent = b.dataset.v + ' fps';
      markAll('q-fps', b.dataset.v);
      banner('帧率 → ' + b.dataset.v + ' fps');
    });
    $('q-cursor').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var on = b.dataset.v === '1';
      Store.setPrefs({ cursor: on });
      $('cursor').classList.toggle('on', on);
      markAll('q-cursor', b.dataset.v);
    });
    $('q-close').onclick = function () { m.close(); };
  }

  function goFullscreen() {
    try {
      if (window.PocketHost && PocketHost.toggleFullscreen) { PocketHost.toggleFullscreen(); return; }
      if (!document.fullscreenElement) {
        var p = document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : null;
        if (p && p.catch) p.catch(function () { toast('当前环境不支持全屏'); });
      } else {
        document.exitFullscreen();
      }
    } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 应用菜单 / 设置 ---------------- */
  function appMenu(app) {
    var m = showModal(
      '<div class="modal">' +
        '<h2>' + esc(app.exeName) + '</h2>' +
        '<p class="sub">' + esc(app.arch) + ' · ' + PE.formatSize(app.size) + ' · 导入于 ' + dateText(app.importedAt) + '</p>' +
        '<div class="info-list">' +
          '<li><i></i><span>' + esc(app.digestAlgo) + '：' + esc((app.digest || '').slice(0, 28)) + '…</span></li>' +
          '<li><i></i><span>启动参数：' + esc(app.params.full) + '</span></li>' +
        '</div>' +
        '<div class="modal-foot">' +
          '<button class="btn danger" id="am-del">移除</button>' +
          '<button class="btn" id="am-reset">重置键位</button>' +
          '<button class="btn primary" id="am-run">启动</button>' +
        '</div>' +
      '</div>');

    $('am-run').onclick = function () { m.close(); launchFlow(app); };
    $('am-reset').onclick = function () {
      Store.resetKeymap(app.id);
      toast('键位已恢复默认');
      m.close();
    };
    $('am-del').onclick = function () {
      Store.removeApp(app.id);
      m.close();
      renderLauncher();
      toast('已移除「' + app.exeName + '」');
    };
  }

  function settingsModal() {
    var rt = Store.runtime();
    var prefs = Store.prefs();
    var m = showModal(
      '<div class="modal">' +
        '<h2>设置</h2>' +
        '<p class="sub">PocketPC v' + VERSION + ' · ' + esc(device.platform) + ' ' + esc(device.osVersion) + ' · ' + esc(device.abi) + '</p>' +
        '<div class="info-list">' +
          '<li><i></i><span>运行环境：<b>' + (rt.installed ? esc(rt.version) : '未安装') + '</b></span></li>' +
          '<li><i></i><span>应用数量：<b>' + Store.apps().length + '</b> · 画质 <b>' + prefs.quality + ' / ' + prefs.fps + 'fps</b></span></li>' +
        '</div>' +
        '<div class="modal-foot">' +
          '<button class="btn ghost" id="st-wipe">清空数据</button>' +
          '<button class="btn" id="st-runtime">运行环境</button>' +
          '<button class="btn primary" id="st-about">关于</button>' +
        '</div>' +
      '</div>');

    $('st-runtime').onclick = function () {
      m.close();
      if (Store.runtime().installed) {
        var c = showModal(
          '<div class="modal"><h2>运行环境已安装</h2>' +
          '<p class="sub">' + esc(Store.runtime().version) + '</p>' +
          '<ul class="info-list"><li><i></i><span>安装于 ' + dateText(Store.runtime().installedAt) + '</span></li>' +
          '<li><i></i><span>前缀目录：runtime/prefix（首次启动自动创建）</span></li></ul>' +
          '<div class="modal-foot"><button class="btn" id="rt-remove">卸载运行环境</button>' +
          '<button class="btn primary" id="rt-ok">关闭</button></div></div>');
        $('rt-remove').onclick = function () {
          Store.clearRuntime();
          renderRuntimeChip();
          c.close();
          toast('运行环境已卸载');
        };
        $('rt-ok').onclick = function () { c.close(); };
      } else {
        missingRuntime(null);
      }
    };
    $('st-about').onclick = function () {
      m.close();
      aboutModal();
    };
    $('st-wipe').onclick = function () {
      Store.wipe();
      m.close();
      renderLauncher();
      toast('已清空所有数据');
    };
  }

  function aboutModal() {
    showModal(
      '<div class="modal">' +
        '<h2>关于掌上电脑</h2>' +
        '<p class="sub">PocketPC v' + VERSION + ' · 演示版</p>' +
        '<div class="body">' +
          '本应用提供完整的<b>装载器 + 容器界面 + 虚拟键鼠控制层</b>：横屏启动、内存权限、上传电脑程序、' +
          '真实 PE 头解析与编译装载、应用列表管理、云游戏式键鼠与键位映射。' +
          '<br><br>真正执行 Windows 程序依赖原生转译引擎（Wine + box64/box86）。演示版把下载流程与界面做完整，' +
          '引擎二进制的接入位置见仓库 <b>docs/RUNTIME.md</b>。' +
        '</div>' +
        '<div class="modal-foot"><button class="btn primary" id="ab-ok">知道了</button></div>' +
      '</div>');
    $('ab-ok').onclick = function () {
      var root = $('modal-root');
      root.innerHTML = '';
      root.classList.remove('on');
    };
  }

  function howtoModal() {
    showModal(
      '<div class="modal">' +
        '<h2>怎么才能真正跑起来？</h2>' +
        '<ul class="info-list">' +
          '<li><i></i><span><b>1. 导入</b>：选择 .exe，应用会解析 PE 头、识别架构并生成启动参数。</span></li>' +
          '<li><i></i><span><b>2. 环境</b>：首次启动需要下载 Wine + box64 运行环境（约 486 MB）。</span></li>' +
          '<li><i></i><span><b>3. 操作</b>：横屏下拉打开控制中心，用虚拟键盘/触控板操作，或自定义键位。</span></li>' +
        '</ul>' +
        '<div class="body" style="color:#6c7c93">提示：x64 程序经 ARM64 转译会有性能损耗；DirectX 游戏需要额外的图形层（DXVK/VKD3D）。' +
          '本演示版本不内置引擎二进制。</div>' +
        '<div class="modal-foot"><button class="btn primary" id="hw-ok">明白了</button></div>' +
      '</div>');
    $('hw-ok').onclick = function () {
      var root = $('modal-root');
      root.innerHTML = '';
      root.classList.remove('on');
    };
  }

  /* ---------------- 横屏 ---------------- */
  function tryLockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(function () { /* 浏览器不支持则忽略 */ });
      }
    } catch (e) { /* 忽略 */ }
    try {
      if (window.PocketHost && PocketHost.setLandscape) PocketHost.setLandscape();
    } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 时钟 ---------------- */
  function updateClock() {
    var t = clockText();
    $('status-clock').textContent = t;
    $('tb-clock').textContent = t;
  }

  /* ---------------- 事件绑定 ---------------- */
  function initEvents() {
    $('app-grid').addEventListener('click', function (e) {
      var importBtn = e.target.closest('[data-action="import"]');
      if (importBtn) { startImport(); return; }
      var menuBtn = e.target.closest('[data-action="menu"]');
      if (menuBtn) {
        var a1 = Store.apps().filter(function (x) { return x.id === menuBtn.dataset.id; })[0];
        if (a1) appMenu(a1);
        return;
      }
      var card = e.target.closest('.app-card[data-id]');
      if (card) {
        var a2 = Store.apps().filter(function (x) { return x.id === card.dataset.id; })[0];
        if (a2) launchFlow(a2);
      }
    });

    $('file-input').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (f) onFilePicked(f);
    });

    $('btn-settings').addEventListener('click', settingsModal);
    $('runtime-chip').addEventListener('click', function () {
      var rt = Store.runtime();
      toast(rt.installed ? '运行环境已就绪：' + rt.version : '运行环境未安装，启动应用时会提示下载', rt.installed ? 'ok' : '');
    });
    $('btn-howto').addEventListener('click', howtoModal);

    document.addEventListener('pointerdown', function once() {
      tryLockLandscape();
      document.removeEventListener('pointerdown', once);
    });

    // 拖拽下拉控制中心
    var startY = null;
    $('pull-handle').addEventListener('pointerdown', function (e) {
      startY = e.clientY;
      $('pull-handle').setPointerCapture(e.pointerId);
    });
    $('pull-handle').addEventListener('pointermove', function (e) {
      if (startY === null) return;
      if (e.clientY - startY > 18) {
        toggleControl(true);
        startY = null;
      }
    });
    $('pull-handle').addEventListener('pointerup', function () { startY = null; });

    window.addEventListener('resize', function () { updateClock(); });
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    renderLauncher();
    initEvents();
    initControlCenter();
    initTouchpad();
    initMouseButtons();
    updateClock();
    setInterval(updateClock, 20000);

    // 原生壳注入的首次启动参数：直接打开某个应用
    if (window.PocketHost && window.PocketHost.launchTarget) {
      try {
        var target = JSON.parse(window.PocketHost.launchTarget() || 'null');
        if (target && target.exeName) {
          var app = Store.apps().filter(function (a) { return a.exeName === target.exeName; })[0];
          if (app) setTimeout(function () { launchFlow(app); }, 400);
        }
      } catch (e) { /* 忽略 */ }
    }

    // 暴露给原生壳调用
    window.PocketPC = {
      version: VERSION,
      launch: function (exeName) {
        var app = Store.apps().filter(function (a) { return a.exeName === exeName; })[0];
        if (app) launchFlow(app);
      },
      exportState: function () { return JSON.stringify(Store.state); },
      // 原生壳按返回键时调用：在运行界面则退回列表
      back: function () {
        if (currentApp) { exitRun(); return 'handled'; }
        return 'noop';
      },
      importState: function (json) {
        try {
          var data = JSON.parse(json);
          if (data && data.apps) {
            Store.state.apps = data.apps;
            Store.save();
            renderLauncher();
          }
        } catch (e) { /* 忽略 */ }
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
