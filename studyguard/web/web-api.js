// =====================================================================
//  Bản chạy trên trình duyệt (1 file HTML): thay thế phần Electron
//  - Dữ liệu lưu vào MỘT THƯ MỤC TRÊN MÁY TÍNH (du-lieu-studyguard) nhờ
//    File System Access API của Chrome/Edge -> mở bằng trình duyệt nào cũng
//    thấy cùng dữ liệu (chỉ cần chọn lại thư mục 1 lần ở trình duyệt mới):
//        du-lieu-studyguard/
//          db.json          học sinh, khuôn mặt, bài học, điểm danh, cài đặt
//          sessions.json    lịch sử học & mức độ tập trung
//          bai-hoc/         file video / PDF / bài giảng đã thêm
//          sao-luu/         bản sao lưu tự động mỗi ngày
//  - Nếu chưa chọn thư mục: tạm lưu trong bộ nhớ trình duyệt (IndexedDB)
//  - "Khóa màn hình" = chế độ toàn màn hình + khóa bàn phím
// =====================================================================
(function () {
  const DB_NAME = 'StudyGuard';
  const STORE = 'kv';
  let dbPromise = null;

  function idb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function idbGet(key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, value) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function idbDel(key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  const DEFAULT_SETTINGS = {
    pin: '', matchThreshold: 0.5, absentSeconds: 4, distractPauseSeconds: 20, sleepySeconds: 10,
    livenessEnabled: true, livenessSeconds: 60, minDocMinutes: 5,
    aiKey: '', aiBaseUrl: 'https://api.openai.com/v1', aiModel: 'gpt-4o-mini',
    allowToolPopup: false
  };

  // ---------------- Thư mục dữ liệu trên máy tính ----------------
  const FS_SUPPORTED = typeof window.showDirectoryPicker === 'function';
  const DATA_FOLDER = 'du-lieu-studyguard';
  const LESSON_FOLDER = 'bai-hoc';
  let dir = null;          // thư mục dữ liệu đang dùng (null = bộ nhớ trình duyệt)
  let savedHandle = null;  // thư mục đã chọn trước đây (chờ cấp quyền)
  const queues = {};
  const queued = (key, fn) => {
    const p = (queues[key] || Promise.resolve()).then(fn, fn);
    queues[key] = p.catch(() => {});
    return p;
  };

  async function fsGetFile(name, folder = dir) {
    try {
      return await (await folder.getFileHandle(name)).getFile();
    } catch (e) {
      if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null;
      throw e;
    }
  }
  async function fsReadJson(name, folder = dir) {
    const f = await fsGetFile(name, folder);
    if (!f) return null;
    const t = await f.text();
    if (!t.trim()) return null;
    try {
      return JSON.parse(t);
    } catch {
      throw new Error(`File ${name} trong thư mục dữ liệu bị hỏng. Hãy lấy bản sao lưu trong thư mục "sao-luu".`);
    }
  }
  async function fsWrite(name, data, folder = dir) {
    const fh = await folder.getFileHandle(name, { create: true });
    const w = await fh.createWritable();   // ghi ra file tạm, chỉ thay file thật khi ghi xong
    await w.write(data);
    await w.close();
  }
  const fsWriteJson = (name, obj, folder = dir) => fsWrite(name, JSON.stringify(obj, null, 1), folder);

  // Tên file an toàn, không trùng
  async function uniqueName(folder, name) {
    const clean = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'bai-hoc';
    const dot = clean.lastIndexOf('.');
    const base = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    for (let i = 1; i < 1000; i++) {
      const n = i === 1 ? clean : `${base} (${i})${ext}`;
      if (!(await fsGetFile(n, folder))) return n;
    }
    return `${base}-${Date.now()}${ext}`;
  }

  async function lessonDir(create = true) {
    return dir.getDirectoryHandle(LESSON_FOLDER, { create });
  }

  const README_TEXT = `THƯ MỤC DỮ LIỆU STUDYGUARD
=========================
Đừng xóa hoặc sửa tay các file trong thư mục này.

db.json        : học sinh (mẫu khuôn mặt), danh sách bài học, điểm danh, tiến độ, ghi chú, cài đặt
sessions.json  : lịch sử từng buổi học và mức độ tập trung
bai-hoc/       : các file video / PDF / bài giảng mà thầy cô / phụ huynh đã thêm
sao-luu/       : bản sao lưu tự động (mỗi ngày 1 bản)

Mở StudyGuard bằng trình duyệt khác (Chrome, Edge...): khi được hỏi, hãy chọn lại
đúng thư mục này để dùng tiếp dữ liệu cũ.
`;

  // Sao lưu mỗi ngày 1 lần (giữ 10 bản gần nhất)
  async function dailyBackup() {
    try {
      const day = new Date().toISOString().slice(0, 10);
      const bk = await dir.getDirectoryHandle('sao-luu', { create: true });
      if (await fsGetFile(`db-${day}.json`, bk)) return;
      for (const name of ['db', 'sessions']) {
        const f = await fsGetFile(name + '.json');
        if (f) await fsWrite(`${name}-${day}.json`, await f.text(), bk);
      }
      const names = [];
      for await (const [n] of bk.entries()) names.push(n);
      const days = [...new Set(names.map(n => (n.match(/\d{4}-\d{2}-\d{2}/) || [])[0]).filter(Boolean))].sort();
      for (const d of days.slice(0, Math.max(0, days.length - 10))) {
        for (const n of names.filter(x => x.includes(d))) await bk.removeEntry(n).catch(() => {});
      }
    } catch (e) {
      console.warn('Không sao lưu được:', e);
    }
  }

  // Dữ liệu dạng JSON: thư mục (nếu đã chọn) hoặc bộ nhớ trình duyệt
  const getJson = (key) => (dir ? fsReadJson(key + '.json') : idbGet(key));
  const setJson = (key, val) => (dir
    ? queued(key, () => fsWriteJson(key + '.json', val))
    : idbSet(key, JSON.parse(JSON.stringify(val))));

  // Chuyển dữ liệu đang ở bộ nhớ trình duyệt sang thư mục
  async function migrateBrowserDataTo(target) {
    const db = await idbGet('db');
    const sessions = (await idbGet('sessions')) || [];
    if (db) {
      const ld = await target.getDirectoryHandle(LESSON_FOLDER, { create: true });
      for (const l of db.lessons || []) {
        if (!String(l.path).startsWith('file:')) continue;
        const blob = await idbGet(l.path);
        if (!blob) continue;
        const name = await uniqueName(ld, (blob.name || l.title || 'bai-hoc') + (blob.name ? '' : '.' + (l.ext || 'bin')));
        await fsWrite(name, blob, ld);
        l.path = 'dir:' + LESSON_FOLDER + '/' + name;
      }
      await fsWriteJson('db.json', db, target);
    }
    await fsWriteJson('sessions.json', sessions, target);
  }

  // ---------------- Bài học mẫu nhúng sẵn trong file (do build.py chèn vào) ----------------
  const BUILTIN = window.__BUILTIN_LESSONS || [];
  const builtinBlobs = {};
  function builtinBlob(key) {
    if (builtinBlobs[key]) return builtinBlobs[key];
    const l = BUILTIN.find(x => x.key === key);
    if (!l) return null;
    const bin = atob(l.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    builtinBlobs[key] = new Blob([bytes], { type: l.mime });
    return builtinBlobs[key];
  }
  async function fileBlob(p) {
    p = String(p);
    if (p.startsWith('builtin:')) return builtinBlob(p.slice(8));
    if (p.startsWith('dir:')) {
      if (!dir) return null;
      const [folder, ...rest] = p.slice(4).split('/');
      try {
        return await fsGetFile(rest.join('/'), await dir.getDirectoryHandle(folder));
      } catch { return null; }
    }
    return idbGet(p);
  }
  const DEFAULT_DB = { students: [], lessons: [], attendance: [], progress: {}, notes: {}, settings: DEFAULT_SETTINGS };

  const TYPES = {
    video: ['mp4', 'webm', 'ogv', 'ogg', 'm4v', 'mov', 'mkv'],
    audio: ['mp3', 'wav', 'm4a', 'aac', 'flac'],
    pdf: ['pdf'],
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'],
    html: ['html', 'htm'],
    text: ['txt', 'md']
  };
  const extOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
  const typeOf = (name) => Object.keys(TYPES).find(t => TYPES[t].includes(extOf(name))) || null;

  // ---------------- Khóa màn hình (toàn màn hình) ----------------
  let locked = false;
  let blurCb = null;
  const popupOpen = () => typeof window.__toolPopupOpen === 'function' && window.__toolPopupOpen();

  // Khóa bàn phím (Keyboard Lock API của Chrome/Edge): khi toàn màn hình, các phím
  // Esc, Alt+Tab, phím Windows, Ctrl+W… được giữ lại trong trang. Muốn thoát phải GIỮ Esc vài giây.
  function lockKeys() {
    try {
      if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {});
    } catch { /* trình duyệt không hỗ trợ */ }
  }
  function unlockKeys() {
    try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch { /* bỏ qua */ }
  }
  function enterFullscreen() {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(lockKeys).catch(() => {});
    } else if (document.fullscreenElement) {
      lockKeys();
    }
  }
  function fireBlur() {
    if (locked && blurCb) blurCb();
  }

  // Rời cửa sổ (Alt+Tab, bấm ra ngoài) – bỏ qua khi bấm vào bài học dạng khung (iframe)
  window.addEventListener('blur', () => {
    setTimeout(() => {
      if (locked && !document.hasFocus() && !popupOpen()) fireBlur();
    }, 150);
  });
  // Chuyển sang tab khác / thu nhỏ trình duyệt
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) fireBlur();
  });
  // Bấm Esc thoát toàn màn hình
  document.addEventListener('fullscreenchange', () => {
    if (locked && !document.fullscreenElement && !popupOpen()) fireBlur();
  });
  // Bấm vào bất kỳ đâu sẽ quay lại toàn màn hình (vd. sau khi đóng cửa sổ ChatGPT)
  document.addEventListener('pointerdown', () => {
    if (locked && !document.fullscreenElement && !popupOpen()) enterFullscreen();
  }, true);
  // Cảnh báo khi cố đóng / tải lại trang lúc đang học
  window.addEventListener('beforeunload', (e) => {
    if (locked) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  // Chặn phím tắt khi đang học (Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab, Alt+Tab, F5, F11, F12…)
  window.addEventListener('keydown', (e) => {
    if (!locked) return;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const typing = /^(input|textarea)$/i.test(e.target && e.target.tagName || '') || (e.target && e.target.isContentEditable);
    if (['f1', 'f3', 'f5', 'f6', 'f7', 'f11', 'f12', 'meta', 'os', 'contextmenu'].includes(k)) e.preventDefault();
    if (e.altKey && ['tab', 'f4', 'arrowleft', 'arrowright', 'home', 'd'].includes(k)) e.preventDefault();
    if (ctrl && ['w', 't', 'n', 'r', 'p', 's', 'o', 'h', 'j', 'l', 'd', 'u', 'g', 'f', 'k', 'e', 'q', 'tab', 'pageup', 'pagedown'].includes(k)) {
      // vẫn cho phép Ctrl+C/V/X/A/Z khi gõ chữ
      e.preventDefault();
    }
    if (ctrl && e.shiftKey && ['i', 'j', 'c', 'n', 't', 'delete', 'q', 'w', 'b'].includes(k)) e.preventDefault();
    if (k === 'escape' && !typing) e.preventDefault();
  }, true);
  // Không cho mở menu chuột phải, kéo-thả file ra ngoài
  window.addEventListener('contextmenu', (e) => { if (locked) e.preventDefault(); }, true);
  window.addEventListener('dragstart', (e) => { if (locked && e.target && e.target.tagName === 'A') e.preventDefault(); }, true);

  // ---------------- API giống bản Electron ----------------
  window.api = {
    isWeb: true,
    info: async () => ({
      isDev: false,
      version: '2.0.0-web',
      dataDir: dir ? `thư mục "${dir.name}" trên máy tính` : 'bộ nhớ của trình duyệt này',
      platform: 'web'
    }),

    // ----- Nơi lưu dữ liệu -----
    storage: {
      supported: FS_SUPPORTED,
      status: () => ({ mode: dir ? 'folder' : 'browser', folder: dir ? dir.name : '', supported: FS_SUPPORTED }),
      // Khởi động: dùng lại thư mục đã chọn trước đây (nếu còn quyền)
      async init() {
        if (!FS_SUPPORTED) return { state: 'unsupported' };
        try { savedHandle = await idbGet('dataDirHandle'); } catch { savedHandle = null; }
        if (!savedHandle) {
          const choice = await idbGet('storageChoice').catch(() => null);
          return { state: choice === 'browser' ? 'browser' : 'none' };
        }
        let perm = 'prompt';
        try { perm = await savedHandle.queryPermission({ mode: 'readwrite' }); } catch { perm = 'prompt'; }
        if (perm === 'granted') {
          dir = savedHandle;
          dailyBackup();
          return { state: 'ready', folder: dir.name };
        }
        return { state: 'need-permission', folder: savedHandle.name };
      },
      // Phải gọi ngay trong lúc bấm nút
      async grant() {
        if (!savedHandle) return false;
        const perm = await savedHandle.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') return false;
        dir = savedHandle;
        dailyBackup();
        return true;
      },
      async hasBrowserData() {
        const db = await idbGet('db').catch(() => null);
        return !!(db && ((db.students || []).length || (db.attendance || []).length || (db.lessons || []).some(l => !l.builtin)));
      },
      // Chọn thư mục (phải gọi ngay trong lúc bấm nút). Trả về thông tin để hỏi tiếp.
      async pick() {
        const picked = await window.showDirectoryPicker({ id: 'studyguard-data', mode: 'readwrite', startIn: 'documents' });
        let target = picked;
        const isDataFolder = picked.name === DATA_FOLDER || !!(await fsGetFile('db.json', picked));
        if (!isDataFolder) target = await picked.getDirectoryHandle(DATA_FOLDER, { create: true });
        const hasData = !!(await fsGetFile('db.json', target));
        return { handle: target, hasData, parent: isDataFolder ? '' : picked.name };
      },
      // Dùng thư mục đã chọn. migrate = chép dữ liệu đang có trong trình duyệt sang (nếu thư mục còn trống)
      async use(handle, { migrate = true, fromCurrent = false } = {}) {
        const hasData = !!(await fsGetFile('db.json', handle));
        if (!hasData) {
          if (fromCurrent && dir) {
            // chuyển từ thư mục cũ sang thư mục mới
            for (const name of ['db.json', 'sessions.json']) {
              const f = await fsGetFile(name);
              if (f) await fsWrite(name, await f.text(), handle);
            }
            try {
              const from = await dir.getDirectoryHandle(LESSON_FOLDER);
              const to = await handle.getDirectoryHandle(LESSON_FOLDER, { create: true });
              for await (const [n, h] of from.entries()) if (h.kind === 'file') await fsWrite(n, await h.getFile(), to);
            } catch { /* chưa có bài học */ }
          } else if (migrate) {
            await migrateBrowserDataTo(handle);
          }
        }
        await fsWrite('DOC-TOI.txt', README_TEXT, handle).catch(() => {});
        dir = handle;
        savedHandle = handle;
        await idbSet('dataDirHandle', handle);
        await idbDel('storageChoice').catch(() => {});
        dailyBackup();
        return { hadData: hasData };
      },
      // Vào luôn lần này mà không mở thư mục (lần sau vẫn hỏi lại)
      skipOnce() { dir = null; },
      async useBrowser() {
        dir = null;
        savedHandle = null;
        await idbDel('dataDirHandle').catch(() => {});
        await idbSet('storageChoice', 'browser');
      }
    },

    getDb: async () => {
      const db = (await getJson('db')) || JSON.parse(JSON.stringify(DEFAULT_DB));
      for (const k of Object.keys(DEFAULT_DB)) {
        if (db[k] === undefined) db[k] = JSON.parse(JSON.stringify(DEFAULT_DB[k]));
      }
      db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
      return db;
    },
    saveDb: (db) => setJson('db', db),

    listSessions: async () => (await getJson('sessions')) || [],
    addSession: (record) => queued('sessions-edit', async () => {
      const list = (await getJson('sessions')) || [];
      list.push(record);
      return setJson('sessions', list);
    }),
    deleteSession: (id) => queued('sessions-edit', async () => {
      const list = ((await getJson('sessions')) || []).filter(s => s.id !== id);
      return setJson('sessions', list);
    }),

    replaceSessions: (list) => setJson('sessions', list || []),
    // Xóa sạch mọi dữ liệu (học sinh, khuôn mặt, bài học, lịch sử) – giữ nguyên thư mục đã chọn
    resetAll: async () => {
      if (dir) {
        for (const n of ['db.json', 'sessions.json']) await dir.removeEntry(n).catch(() => {});
        await dir.removeEntry(LESSON_FOLDER, { recursive: true }).catch(() => {});
      }
      const handle = await idbGet('dataDirHandle').catch(() => null);
      const db = await idb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
      if (handle) await idbSet('dataDirHandle', handle);
      return true;
    },

    // Chọn file bài học -> chép vào thư mục dữ liệu (bai-hoc/) hoặc bộ nhớ trình duyệt
    pickLessons: () => new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = Object.values(TYPES).flat().map(e => '.' + e).join(',');
      input.addEventListener('cancel', () => resolve([]));
      input.addEventListener('change', async () => {
        const out = [];
        for (const f of input.files) {
          const type = typeOf(f.name);
          if (!type) continue;
          let key;
          try {
            if (dir) {
              const ld = await lessonDir(true);
              const name = await uniqueName(ld, f.name);
              await fsWrite(name, f, ld);
              key = 'dir:' + LESSON_FOLDER + '/' + name;
            } else {
              key = 'file:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
              await idbSet(key, f);
            }
          } catch (err) {
            alert(`Không lưu được "${f.name}" (có thể do hết dung lượng ổ đĩa).`);
            continue;
          }
          const ext = extOf(f.name);
          out.push({ path: key, url: '', name: f.name.replace(/\.[^.]+$/, ''), ext, type, size: f.size });
        }
        resolve(out);
      });
      input.click();
    }),
    builtinLessons: async () => BUILTIN.map(l => ({
      builtinKey: l.key, title: l.title, icon: l.icon, subject: l.subject,
      path: 'builtin:' + l.key, url: '', ext: l.ext, type: typeOf('x.' + l.ext), size: l.size
    })),
    fileExists: async (p) => !!(await fileBlob(p)),
    lessonUrl: async (lesson) => {
      const blob = await fileBlob(lesson.path);
      return blob ? URL.createObjectURL(blob) : '';
    },
    readText: async (p) => {
      const blob = await fileBlob(p);
      return blob ? blob.text() : null;
    },
    deleteLessonFile: async (p) => {
      p = String(p);
      if (p.startsWith('builtin:')) return true;
      if (p.startsWith('dir:')) {
        if (!dir) return false;
        const [folder, ...rest] = p.slice(4).split('/');
        try { await (await dir.getDirectoryHandle(folder)).removeEntry(rest.join('/')); } catch { /* đã xóa */ }
        return true;
      }
      return idbDel(p);
    },
    lessonFolderLabel: () => (dir ? `${dir.name}/${LESSON_FOLDER}` : ''),

    listModels: async () => [],
    readModel: async () => null,

    setLock: async (on) => {
      locked = !!on;
      if (locked) enterFullscreen();
      else {
        unlockKeys();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }
      return locked;
    },
    relock: () => { if (locked) enterFullscreen(); },
    onBlur: (cb) => { blurCb = cb; },
    onBlocked: () => {},

    exportCsv: async (name, content) => {
      const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      return 'thư mục Tải xuống (' + name + ')';
    },
    openDataFolder: async () => {},
    quit: async () => false
  };

  // Xin trình duyệt giữ dữ liệu lâu dài (không tự xóa khi thiếu dung lượng)
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
