// Cầu nối an toàn giữa giao diện (renderer) và tiến trình chính
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('app:info'),

  // Dữ liệu
  getDb: () => ipcRenderer.invoke('db:get'),
  saveDb: (db) => ipcRenderer.invoke('db:save', db),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  addSession: (record) => ipcRenderer.invoke('sessions:add', record),
  deleteSession: (id) => ipcRenderer.invoke('sessions:delete', id),
  replaceSessions: (list) => ipcRenderer.invoke('sessions:replace', list),
  resetAll: () => ipcRenderer.invoke('data:reset'),

  // Bài học
  pickLessons: () => ipcRenderer.invoke('lessons:pick'),
  fileExists: (p) => ipcRenderer.invoke('file:exists', p),
  readText: (p) => ipcRenderer.invoke('file:readText', p),
  builtinLessons: () => ipcRenderer.invoke('lessons:builtin'),
  lessonUrl: async (lesson) => lesson.url,
  deleteLessonFile: (p) => ipcRenderer.invoke('lessons:delete', p),
  relock: () => {},
  isWeb: false,

  // Mô hình nhận diện khuôn mặt
  listModels: () => ipcRenderer.invoke('model:list'),
  readModel: (url) => ipcRenderer.invoke('model:read', url),

  // Khóa màn hình
  setLock: (on) => ipcRenderer.invoke('lock:set', on),
  onBlur: (cb) => ipcRenderer.on('lock:blur', () => cb()),
  onBlocked: (cb) => ipcRenderer.on('lock:blocked', (e, what) => cb(what)),

  // Khác
  exportCsv: (name, content) => ipcRenderer.invoke('export:csv', name, content),
  openDataFolder: () => ipcRenderer.invoke('data:open'),
  quit: () => ipcRenderer.invoke('app:quit')
});
