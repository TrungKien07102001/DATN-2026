// =====================================================================
//  StudyGuard - Tiến trình chính (Electron main process)
//  - Tạo cửa sổ ứng dụng
//  - Khóa màn hình (kiosk) khi đang học, chặn phím tắt, kéo cửa sổ về
//    phía trước nếu học sinh cố mở ứng dụng khác
//  - Lưu / đọc dữ liệu (học sinh, bài học, điểm danh, phiên học) ra file JSON
//  - Giới hạn các trang web mà công cụ (ChatGPT, Google Dịch) được mở
// =====================================================================
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

const {
  app, BrowserWindow, ipcMain, dialog, globalShortcut,
  powerSaveBlocker, session, shell, systemPreferences
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL, fileURLToPath } = require('url');

const isDev = process.argv.includes('--dev');

let win = null;
let studyLocked = false;
let refocusTimer = null;
let powerBlockId = null;

// ---------------------------------------------------------------------
//  Đường dẫn dữ liệu
// ---------------------------------------------------------------------
const MODEL_DIR = path.join(__dirname, 'node_modules', '@vladmandic', 'face-api', 'model');
const dataDir = () => path.join(app.getPath('userData'), 'StudyGuardData');
const dbFile = () => path.join(dataDir(), 'db.json');
const sessionsFile = () => path.join(dataDir(), 'sessions.json');
const lessonsDir = () => path.join(dataDir(), 'bai-hoc');   // bài học thầy cô / phụ huynh thêm vào

// Tên file không trùng trong thư mục bài học
function uniqueLessonPath(name) {
  fs.mkdirSync(lessonsDir(), { recursive: true });
  const ext = path.extname(name);
  const base = path.basename(name, ext).replace(/[\\/:*?"<>|]+/g, '_') || 'bai-hoc';
  for (let i = 1; i < 1000; i++) {
    const p = path.join(lessonsDir(), i === 1 ? base + ext : `${base} (${i})${ext}`);
    if (!fs.existsSync(p)) return p;
  }
  return path.join(lessonsDir(), `${base}-${Date.now()}${ext}`);
}
const insideLessonsDir = (p) => path.resolve(p).startsWith(path.resolve(lessonsDir()) + path.sep);

const DEFAULT_SETTINGS = {
  pin: '',                   // Mã PIN của thầy cô / phụ huynh (tạo ở lần mở đầu tiên)
  matchThreshold: 0.5,       // Ngưỡng so khớp khuôn mặt (càng nhỏ càng chặt)
  absentSeconds: 4,          // Vắng mặt bao nhiêu giây thì tạm dừng
  distractPauseSeconds: 20,  // Mất tập trung liên tục bao nhiêu giây thì tạm dừng
  livenessEnabled: true,     // Chống gian lận bằng ảnh chụp (kiểm tra chớp mắt)
  livenessSeconds: 60,       // Không thấy chớp mắt trong bao lâu thì nghi là ảnh
  minDocMinutes: 5,          // Thời gian học tối thiểu với tài liệu (PDF, ảnh...)
  sleepySeconds: 10,         // Nhắm mắt (ngủ gật) bao nhiêu giây thì tạm dừng
  aiKey: '',                 // Khóa API cho Trợ lý AI ngay trong màn hình học
  aiBaseUrl: 'https://api.openai.com/v1',
  aiModel: 'gpt-4o-mini',
  allowToolPopup: false      // (chỉ bản HTML) cho mở ChatGPT ở cửa sổ riêng
};

const DEFAULT_DB = {
  students: [],
  lessons: [],
  attendance: [],
  progress: {},
  notes: {},
  settings: DEFAULT_SETTINGS
};

function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return JSON.parse(JSON.stringify(fallback));
  }
}

// Ghi file an toàn: ghi ra file tạm rồi đổi tên (tránh hỏng dữ liệu khi mất điện)
function writeJson(file, data) {
  ensureDataDir();
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
  fs.renameSync(tmp, file);
}

function loadDb() {
  const db = readJson(dbFile(), DEFAULT_DB);
  for (const k of Object.keys(DEFAULT_DB)) {
    if (db[k] === undefined) db[k] = JSON.parse(JSON.stringify(DEFAULT_DB[k]));
  }
  db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
  return db;
}

// ---------------------------------------------------------------------
//  Các trang web được phép mở trong công cụ hỗ trợ học tập
// ---------------------------------------------------------------------
const ALLOWED_HOSTS = [
  'chatgpt.com', 'openai.com',                    // ChatGPT (+ trang đăng nhập)
  'translate.google.com', 'accounts.google.com',  // Google Dịch + đăng nhập Google
  'google.com', 'gstatic.com',
  'login.live.com', 'login.microsoftonline.com',  // đăng nhập Microsoft
  'appleid.apple.com'                             // đăng nhập Apple
];

function isAllowedUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === 'about:') return true;
    if (u.protocol !== 'https:') return false;
    return ALLOWED_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch {
    return false;
  }
}

// Phím tắt bị chặn bên trong ứng dụng
function shouldBlockInput(input) {
  if (input.type !== 'keyDown') return false;
  const key = (input.key || '').toLowerCase();
  const ctrl = input.control || input.meta;
  if (isDev && !studyLocked) return false;
  if (key === 'f5' || key === 'f11' || key === 'f12') return true;
  if (ctrl && ['r', 'w', 'q', 'n', 't', 'p', 'h', 'm'].includes(key)) return true;
  if (ctrl && input.shift && ['i', 'j', 'c'].includes(key)) return true;
  if (studyLocked && input.alt && (key === 'f4' || key === 'tab')) return true;
  return false;
}

// ---------------------------------------------------------------------
//  Cửa sổ chính
// ---------------------------------------------------------------------
function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    title: 'StudyGuard - Học tập trung',
    backgroundColor: '#FFF8EE',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,          // dùng cho ChatGPT / Google Dịch
      plugins: true,             // xem PDF
      backgroundThrottling: false // vẫn theo dõi camera khi cửa sổ bị che
    }
  });

  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
    if (isDev) win.webContents.openDevTools({ mode: 'detach' });
  });

  // Không cho đóng cửa sổ khi đang học
  win.on('close', (e) => {
    if (studyLocked) {
      e.preventDefault();
      win.webContents.send('lock:blocked', 'close');
    }
  });

  // Học sinh cố chuyển sang ứng dụng khác -> báo cho giao diện và kéo cửa sổ về
  win.on('blur', () => {
    if (!studyLocked) return;
    win.webContents.send('lock:blur');
    setTimeout(bringToFront, 120);
  });

  win.on('minimize', () => {
    if (studyLocked) {
      win.restore();
      bringToFront();
    }
  });

  win.webContents.on('before-input-event', (e, input) => {
    if (shouldBlockInput(input)) e.preventDefault();
  });

  // Không cho trang chính mở cửa sổ mới hoặc chuyển trang
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  // Chỉ cho phép webview tải các trang trong danh sách cho phép
  win.webContents.on('will-attach-webview', (e, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (!isAllowedUrl(params.src)) e.preventDefault();
  });
}

function bringToFront() {
  if (!win || win.isDestroyed() || !studyLocked) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  win.focus();
}

// ---------------------------------------------------------------------
//  Khóa / mở khóa màn hình khi học
// ---------------------------------------------------------------------
const LOCK_SHORTCUTS = [
  'CommandOrControl+W', 'CommandOrControl+Q', 'CommandOrControl+R',
  'CommandOrControl+N', 'CommandOrControl+T', 'CommandOrControl+H',
  'CommandOrControl+M', 'CommandOrControl+Shift+I', 'F11', 'Alt+F4',
  'Alt+Tab', 'Super+D', 'Super+Tab'
];

function setLock(on) {
  if (!win || win.isDestroyed()) return false;
  studyLocked = !!on;

  if (studyLocked) {
    win.setKiosk(true);
    try { win.setSkipTaskbar(true); } catch { /* không hỗ trợ */ }
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMinimizable(false);
    win.setClosable(false);
    for (const acc of LOCK_SHORTCUTS) {
      try { globalShortcut.register(acc, () => {}); } catch { /* hệ điều hành không cho đăng ký */ }
    }
    clearInterval(refocusTimer);
    refocusTimer = setInterval(() => {
      if (studyLocked && win && !win.isDestroyed() && !win.isFocused()) {
        win.webContents.send('lock:blur');
        bringToFront();
      }
    }, 1000);
    if (powerBlockId === null) powerBlockId = powerSaveBlocker.start('prevent-display-sleep');
    bringToFront();
  } else {
    clearInterval(refocusTimer);
    refocusTimer = null;
    globalShortcut.unregisterAll();
    win.setAlwaysOnTop(false);
    win.setKiosk(false);
    try { win.setSkipTaskbar(false); } catch { /* không hỗ trợ */ }
    win.setMinimizable(true);
    win.setClosable(true);
    if (powerBlockId !== null) {
      powerSaveBlocker.stop(powerBlockId);
      powerBlockId = null;
    }
    win.maximize();
  }
  return studyLocked;
}

// ---------------------------------------------------------------------
//  IPC: giao tiếp với giao diện
// ---------------------------------------------------------------------
const LESSON_TYPES = {
  video: ['mp4', 'webm', 'ogv', 'ogg', 'm4v', 'mov', 'mkv'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'],
  html: ['html', 'htm'],
  text: ['txt', 'md']
};

function lessonTypeOf(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  for (const [type, exts] of Object.entries(LESSON_TYPES)) {
    if (exts.includes(ext)) return type;
  }
  return null;
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    isDev,
    version: app.getVersion(),
    dataDir: dataDir(),
    lessonsDir: lessonsDir(),
    platform: process.platform
  }));

  ipcMain.handle('db:get', () => loadDb());
  ipcMain.handle('db:save', (e, db) => { writeJson(dbFile(), db); return true; });

  ipcMain.handle('sessions:list', () => readJson(sessionsFile(), []));
  ipcMain.handle('sessions:add', (e, record) => {
    const list = readJson(sessionsFile(), []);
    list.push(record);
    writeJson(sessionsFile(), list);
    return true;
  });
  ipcMain.handle('sessions:replace', (e, list) => { writeJson(sessionsFile(), list || []); return true; });
  ipcMain.handle('data:reset', () => {
    for (const f of [dbFile(), sessionsFile()]) { try { fs.unlinkSync(f); } catch { /* chưa có file */ } }
    try { fs.rmSync(lessonsDir(), { recursive: true, force: true }); } catch { /* bỏ qua */ }
    return true;
  });
  ipcMain.handle('lessons:delete', (e, p) => {
    try { if (p && insideLessonsDir(p)) fs.unlinkSync(p); } catch { /* đã xóa */ }
    return true;
  });
  ipcMain.handle('sessions:delete', (e, id) => {
    const list = readJson(sessionsFile(), []).filter(s => s.id !== id);
    writeJson(sessionsFile(), list);
    return true;
  });

  // Chọn bài học (video, PDF, ...) từ máy tính
  // Bài học mẫu có sẵn (thư mục bai-hoc-mau)
  ipcMain.handle('lessons:builtin', () => {
    const dir = path.join(__dirname, 'bai-hoc-mau');
    let list = [];
    try { list = JSON.parse(fs.readFileSync(path.join(dir, 'lessons.json'), 'utf8')); } catch { return []; }
    return list.map(l => {
      const p = path.join(dir, l.file);
      if (!fs.existsSync(p)) return null;
      return {
        builtinKey: l.key, title: l.title, icon: l.icon, subject: l.subject,
        path: p, url: pathToFileURL(p).href, ext: path.extname(p).slice(1).toLowerCase(),
        type: lessonTypeOf(p), size: fs.statSync(p).size
      };
    }).filter(Boolean);
  });

  ipcMain.handle('lessons:pick', async () => {
    const all = Object.values(LESSON_TYPES).flat();
    const res = await dialog.showOpenDialog(win, {
      title: 'Chọn bài giảng / video để học',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Bài học', extensions: all },
        { name: 'Video', extensions: LESSON_TYPES.video },
        { name: 'Tài liệu PDF', extensions: LESSON_TYPES.pdf }
      ]
    });
    if (res.canceled) return [];
    // Chép bài học vào thư mục dữ liệu (StudyGuardData/bai-hoc) để không bị mất khi file gốc bị xóa / di chuyển
    const out = [];
    for (const src of res.filePaths) {
      const type = lessonTypeOf(src);
      if (!type) continue;
      const dest = uniqueLessonPath(path.basename(src));
      await fs.promises.copyFile(src, dest);
      out.push({
        path: dest,
        url: pathToFileURL(dest).href,
        name: path.basename(src, path.extname(src)),
        ext: path.extname(src).slice(1).toLowerCase(),
        type,
        size: fs.statSync(dest).size
      });
    }
    return out;
  });

  ipcMain.handle('file:exists', (e, p) => {
    try { return fs.statSync(p).isFile(); } catch { return false; }
  });

  ipcMain.handle('file:readText', (e, p) => {
    try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
  });

  // Mô hình nhận diện khuôn mặt (đọc qua IPC vì fetch() không đọc được file://)
  ipcMain.handle('model:list', () => {
    try { return fs.readdirSync(MODEL_DIR); } catch { return []; }
  });
  ipcMain.handle('model:read', (e, fileUrl) => {
    try {
      const p = path.resolve(fileURLToPath(fileUrl));
      if (!p.startsWith(path.resolve(MODEL_DIR))) return null; // chỉ đọc thư mục model
      return fs.readFileSync(p);
    } catch {
      return null;
    }
  });

  ipcMain.handle('lock:set', (e, on) => setLock(on));

  ipcMain.handle('export:csv', async (e, fileName, content) => {
    const res = await dialog.showSaveDialog(win, {
      title: 'Xuất dữ liệu',
      defaultPath: path.join(app.getPath('documents'), fileName),
      filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }]
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, '﻿' + content, 'utf8'); // BOM để Excel hiển thị tiếng Việt
    return res.filePath;
  });

  ipcMain.handle('data:open', () => {
    ensureDataDir();
    return shell.openPath(dataDir());
  });

  ipcMain.handle('app:quit', () => {
    if (!studyLocked) app.quit();
    return !studyLocked;
  });
}

// ---------------------------------------------------------------------
//  Quyền camera, webview
// ---------------------------------------------------------------------
function setupSessions() {
  const allowMain = ['media', 'fullscreen', 'clipboard-sanitized-write'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(allowMain.includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowMain.includes(permission));

  // Phiên riêng cho công cụ web (giữ đăng nhập ChatGPT)
  const tools = session.fromPartition('persist:tools');
  tools.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['clipboard-sanitized-write', 'fullscreen'].includes(permission));
  });
  // Dùng User-Agent giống Chrome để các trang web hiển thị bình thường
  const ua = app.userAgentFallback
    .replace(/\s?Electron\/[\d.]+/i, '')
    .replace(/\s?studyguard\/[\d.]+/i, '')
    .replace(/\s?StudyGuard\/[\d.]+/i, '');
  tools.setUserAgent(ua);

  app.on('web-contents-created', (e, contents) => {
    if (contents.getType() !== 'webview') return;
    contents.setWindowOpenHandler(({ url }) => {
      if (isAllowedUrl(url)) contents.loadURL(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (ev, url) => {
      if (!isAllowedUrl(url)) ev.preventDefault();
    });
    contents.on('will-redirect', (ev, url) => {
      if (!isAllowedUrl(url)) ev.preventDefault();
    });
    contents.on('before-input-event', (ev, input) => {
      if (shouldBlockInput(input)) ev.preventDefault();
    });
  });
}

// ---------------------------------------------------------------------
//  Khởi động
// ---------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    ensureDataDir();
    if (process.platform === 'darwin') {
      try { await systemPreferences.askForMediaAccess('camera'); } catch { /* bỏ qua */ }
    }
    setupSessions();
    registerIpc();
    createWindow();
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
