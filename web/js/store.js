/* ============================================================
   store.js — 本地状态（应用列表 / 运行环境 / 键位 / 画质）
   原生壳里由 Android 通过 JS 桥注入真实设备信息；
   纯浏览器打开时使用浏览器环境信息。
   ============================================================ */
(function (global) {
  'use strict';

  var KEY = 'pocketpc.v1';

  var DEFAULTS = {
    apps: [],
    runtime: { installed: false, version: '', installedAt: null },
    keymaps: {},
    prefs: { quality: '1080p', fps: 60, cursor: true },
    firstRun: true
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var state = load();

  function load() {
    try {
      var raw = global.localStorage.getItem(KEY);
      if (!raw) return clone(DEFAULTS);
      var parsed = JSON.parse(raw);
      return Object.assign(clone(DEFAULTS), parsed);
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  function persist() {
    try {
      global.localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  var Store = {
    get state() { return state; },

    save: persist,

    apps: function () { return state.apps; },

    addApp: function (app) {
      // 同名覆盖，避免重复导入同一程序
      state.apps = state.apps.filter(function (a) {
        return a.exeName !== app.exeName || a.size !== app.size;
      });
      state.apps.unshift(app);
      persist();
      return app;
    },

    removeApp: function (id) {
      state.apps = state.apps.filter(function (a) { return a.id !== id; });
      delete state.keymaps[id];
      persist();
    },

    runtime: function () { return state.runtime; },

    setRuntime: function (patch) {
      state.runtime = Object.assign(state.runtime, patch);
      persist();
    },

    clearRuntime: function () {
      state.runtime = { installed: false, version: '', installedAt: null };
      persist();
    },

    prefs: function () { return state.prefs; },

    setPrefs: function (patch) {
      state.prefs = Object.assign(state.prefs, patch);
      persist();
    },

    keymap: function (appId) {
      if (!state.keymaps[appId]) state.keymaps[appId] = defaultKeymap();
      return state.keymaps[appId];
    },

    setKeymap: function (appId, map) {
      state.keymaps[appId] = map;
      persist();
    },

    resetKeymap: function (appId) {
      state.keymaps[appId] = defaultKeymap();
      persist();
      return state.keymaps[appId];
    },

    wipe: function () {
      state = clone(DEFAULTS);
      persist();
    }
  };

  function defaultKeymap() {
    // 云游戏常见布局：左侧 WASD，右侧鼠标键，底部空格/ESC
    return [
      { label: 'W', action: 'key:KeyW', x: 7, y: 48 },
      { label: 'A', action: 'key:KeyA', x: 3.2, y: 62 },
      { label: 'S', action: 'key:KeyS', x: 7, y: 70 },
      { label: 'D', action: 'key:KeyD', x: 10.8, y: 62 },
      { label: '左键', action: 'mouse:left', x: 87.5, y: 50 },
      { label: '右键', action: 'mouse:right', x: 91, y: 62 },
      { label: 'ESC', action: 'key:Escape', x: 3.2, y: 34 },
      { label: '空格', action: 'key:Space', x: 39, y: 88 }
    ];
  }

  /** 设备/宿主信息：原生壳会覆盖 window.PocketHost */
  function deviceInfo() {
    if (global.PocketHost && typeof global.PocketHost.info === 'function') {
      try {
        var raw = global.PocketHost.info();
        if (raw) return JSON.parse(raw);
      } catch (e) { /* 忽略，走后备 */ }
    }
    var ua = navigator.userAgent;
    var platform = /Android/.test(ua) ? 'Android' : (/iPhone|iPad/.test(ua) ? 'iOS' : 'Desktop');
    var m = ua.match(/Android\s([\d.]+)/);
    return {
      platform: platform,
      osVersion: m ? m[1] : '—',
      model: '浏览器预览',
      abi: platform === 'Android' ? 'arm64-v8a' : 'x86_64',
      ram: 0,
      storage: 0,
      native: false
    };
  }

  Store.device = deviceInfo;
  Store.defaultKeymap = defaultKeymap;

  global.Store = Store;
})(window);
