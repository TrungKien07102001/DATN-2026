// =====================================================================
//  App - điều hướng các màn hình: Trang chủ (điểm danh), Đăng ký khuôn mặt,
//  Thư viện bài học, Lịch sử tập trung, Cài đặt
// =====================================================================
const App = {
  db: null,
  info: null,
  student: null,       // học sinh đã điểm danh
  sessions: [],
  screen: null,
  adminUntil: 0,       // đã nhập PIN gần đây (5 phút không hỏi lại)

  saveDb() {
    return window.api.saveDb(this.db);
  },

  getProgress(studentId, lessonId) {
    return { ...((this.db.progress[studentId] || {})[lessonId] || {}) };
  },

  setProgress(studentId, lessonId, p) {
    if (!this.db.progress[studentId]) this.db.progress[studentId] = {};
    this.db.progress[studentId][lessonId] = p;
  },

  lessonIcon(type) {
    return { video: '🎬', audio: '🎧', pdf: '📕', image: '🖼️', html: '🌐', text: '📄' }[type] || '📘';
  },

  lessonTypeLabel(type) {
    return { video: 'Video', audio: 'Âm thanh', pdf: 'PDF', image: 'Hình ảnh', html: 'Bài giảng HTML', text: 'Văn bản' }[type] || type;
  },

  logAttendance(student, action, note = '', photo = null) {
    this.db.attendance.push({
      id: uid(),
      studentId: student.id,
      studentName: student.name,
      className: student.className || '',
      action,
      note,
      photo,
      time: Date.now()
    });
    if (this.db.attendance.length > 5000) this.db.attendance.splice(0, this.db.attendance.length - 5000);
    this.saveDb();
    Home.renderToday();
  },

  async requireAdmin(reason) {
    if (Date.now() < this.adminUntil) return true;
    const ok = await askPin(reason);
    if (ok) this.adminUntil = Date.now() + 5 * 60 * 1000;
    return ok;
  },

  async go(name, opts = {}) {
    if (Study.isActive()) return;
    if (name === 'settings' && this.screen !== 'settings') {
      if (!(await this.requireAdmin('Phần Cài đặt chỉ dành cho thầy cô / phụ huynh.'))) return;
    }
    if (name === 'register') {
      if (!(await this.requireAdmin('Đăng ký khuôn mặt cần mã PIN của thầy cô / phụ huynh.'))) return;
    }

    // Rời màn hình cũ
    if (this.screen === 'home') Home.leave();
    if (this.screen === 'register') Register.leave();

    this.screen = name;
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.go === name));

    const needsCamera = name === 'home' || name === 'register';
    if (!needsCamera) FaceEngine.stopCamera();

    if (name === 'home') Home.enter();
    if (name === 'register') Register.enter(opts.studentId);
    if (name === 'library') Library.render();
    if (name === 'history') History.enter();
    if (name === 'settings') Settings.render();
  },

  // Nạp các bài học mẫu có sẵn vào thư viện (bỏ qua bài mẫu đã bị xóa, trừ khi khôi phục)
  async seedBuiltin(restore = false) {
    let list = [];
    try { list = (await window.api.builtinLessons()) || []; } catch { list = []; }
    if (!Array.isArray(this.db.removedBuiltins)) this.db.removedBuiltins = [];
    if (restore) this.db.removedBuiltins = [];
    let added = 0;
    for (const b of list) {
      const existing = this.db.lessons.find(l => l.builtinKey === b.builtinKey);
      if (existing) {
        // cập nhật đường dẫn (thư mục ứng dụng có thể đã bị di chuyển)
        Object.assign(existing, { path: b.path, url: b.url, size: b.size, type: b.type, ext: b.ext, icon: b.icon, subject: b.subject });
        continue;
      }
      if (this.db.removedBuiltins.includes(b.builtinKey)) continue;
      this.db.lessons.push({ id: 'builtin-' + b.builtinKey, ...b, builtin: true, addedAt: 0 });
      added++;
    }
    await this.saveDb();
    return { added, total: list.length };
  },

  async builtinMissing() {
    let list = [];
    try { list = (await window.api.builtinLessons()) || []; } catch { return 0; }
    return list.filter(b => !this.db.lessons.some(l => l.builtinKey === b.builtinKey)).length;
  },

  // 🔄 RESET LẠI TỪ ĐẦU: xóa toàn bộ dữ liệu, đưa ứng dụng về như lúc mới cài
  async resetEverything({ forgotPin = false } = {}) {
    if (Study.isActive()) return;
    if (!forgotPin && !(await this.requireAdmin('Reset lại từ đầu cần mã PIN của thầy cô / phụ huynh.'))) return;

    const input = el('input', { type: 'text', class: 'input', placeholder: 'Gõ RESET', autocomplete: 'off' });
    const err = el('div', { class: 'error-text' });
    const ok = await openModal({
      title: '🔄 Reset lại từ đầu?',
      body: el('div', {},
        forgotPin ? el('p', { class: 'web-note' }, '🔐 Không nhớ mã PIN thì chỉ có thể reset toàn bộ ứng dụng. Sau khi reset sẽ tạo mã PIN mới.') : null,
        el('p', {}, 'Những dữ liệu sau sẽ bị ', el('b', {}, 'xóa vĩnh viễn'), ':'),
        el('ul', { class: 'reset-list' },
          el('li', {}, '👨‍🎓 Tất cả học sinh và ', el('b', {}, 'dữ liệu khuôn mặt')),
          el('li', {}, '📚 Thư viện bài học'),
          el('li', {}, '🗓️ Lịch sử điểm danh, 📊 điểm tập trung, 📝 ghi chú'),
          el('li', {}, '⚙️ Cài đặt và mã PIN (sẽ tạo mã PIN mới)')),
        el('p', { class: 'muted small' }, 'File video / PDF gốc trong máy tính không bị xóa. Nên xuất Excel ở mục Lịch sử trước nếu cần giữ kết quả.'),
        el('label', { class: 'field' }, 'Gõ chữ RESET để xác nhận', input),
        err),
      actions: [
        { label: 'Hủy', value: false },
        {
          label: '🔄 Reset lại từ đầu', cls: 'btn-danger',
          onClick: (close) => {
            if (input.value.trim().toUpperCase() !== 'RESET') {
              err.textContent = 'Hãy gõ đúng chữ RESET.';
              input.focus();
              return false;
            }
            close(true);
            return false;
          }
        }
      ]
    });
    if (ok !== true) return;

    try {
      await window.api.resetAll();
      this.db = await window.api.getDb();
      await this.seedBuiltin();
      this.sessions = [];
      this.adminUntil = 0;
      this.setStudent(null);
      Tools.reset();
      this.screen = null;
      await this.go('home');
      Home.renderToday();
      await PinSetup.run(true);
      await openModal({
        title: '✨ Đã reset xong!',
        body: el('div', {},
          el('p', {}, 'Ứng dụng đã trở về như lúc mới cài. Để bắt đầu lại:'),
          el('ol', { class: 'reset-list' },
            el('li', {}, 'Bấm ➕ Đăng ký học sinh mới để đăng ký khuôn mặt.'),
            el('li', {}, 'Vào 📚 Bài học: đã có sẵn bài học mẫu, thầy cô / phụ huynh có thể thêm video / bài giảng.'))),
        actions: [{ label: 'Bắt đầu thôi! 🚀', cls: 'btn-primary' }]
      });
    } catch (e) {
      console.error(e);
      toast('⚠️ Không reset được: ' + (e.message || e), 'error', 6000);
    }
  },

  setStudent(st) {
    this.student = st;
    const chip = $('#studentChip');
    if (st) {
      $('#studentChipAvatar').replaceChildren(avatar(st.photo, st.name, 38));
      $('#studentChipName').textContent = st.name;
      $('#studentChipClass').textContent = st.className ? 'Lớp ' + st.className : '';
      chip.classList.remove('hidden');
    } else {
      chip.classList.add('hidden');
    }
    Home.renderState();
  }
};

// =====================================================================
//  TRANG CHỦ - ĐIỂM DANH BẰNG KHUÔN MẶT
// =====================================================================
const Home = (() => {
  let previewOn = false;
  let busy = false;

  function init() {
    $('#btnCheckin').addEventListener('click', checkin);
    $('#btnGoRegister').addEventListener('click', () => App.go('register'));
    $('#btnHomeReset').addEventListener('click', () => App.resetEverything());
    $('#btnGoLearn').addEventListener('click', () => App.go('library'));
    $('#btnSwitchUser').addEventListener('click', () => App.setStudent(null));
    $('#btnLogout').addEventListener('click', () => {
      App.setStudent(null);
      App.go('home');
    });
  }

  async function enter() {
    renderState();
    renderToday();
    setStatus('📷 Đang mở camera…');
    try {
      await FaceEngine.attach($('#homeVideo'));
      previewOn = true;
      preview();
    } catch {
      setStatus('⚠️ Không mở được camera. Kiểm tra camera và quyền truy cập.', 'bad');
    }
  }

  function leave() {
    previewOn = false;
    FaceEngine.drawBoxes($('#homeCanvas'), $('#homeVideo'), null);
  }

  // Xem trước camera, vẽ khung mặt
  async function preview() {
    while (previewOn) {
      if (!busy) {
        const v = $('#homeVideo');
        const faces = await FaceEngine.analyze(v, false);
        if (!previewOn) break;
        FaceEngine.drawBoxes($('#homeCanvas'), v, faces, '#4F6BED');
        if (!App.student) {
          if (faces === null) setStatus('📷 Đang chờ camera…');
          else if (!faces.length) setStatus('🙂 Hãy nhìn thẳng vào camera nhé');
          else if (faces.length > 1) setStatus('👥 Chỉ một bạn đứng trước camera thôi nhé', 'warn');
          else setStatus('✅ Đã thấy khuôn mặt – bấm Điểm danh!', 'good');
        }
      }
      await sleep(250);
    }
  }

  function setStatus(text, cls = '') {
    const p = $('#homeStatus');
    p.textContent = text;
    p.className = 'status-pill ' + cls;
  }

  function renderState() {
    const st = App.student;
    $('#homeActionsGuest').classList.toggle('hidden', !!st);
    $('#homeActionsUser').classList.toggle('hidden', !st);
    $('#homeRing').classList.toggle('ok', !!st);
    if (st) {
      const last = [...App.db.attendance].reverse().find(a => a.studentId === st.id && a.action === 'Điểm danh');
      $('#homeTitle').textContent = `Xin chào, ${st.name}! 🎉`;
      $('#homeSub').innerHTML = `Bạn đã điểm danh lúc <b>${last ? fmtTime(last.time) : '--:--'}</b>. Sẵn sàng học chưa nào?`;
      setStatus('✅ Đã điểm danh thành công', 'good');
    } else {
      $('#homeTitle').textContent = 'Chào bạn! 👋';
      $('#homeSub').innerHTML = App.db.students.length
        ? 'Nhìn vào camera rồi bấm <b>Điểm danh</b> để bắt đầu học nhé.'
        : 'Chưa có học sinh nào. Nhờ thầy cô / bố mẹ <b>đăng ký khuôn mặt</b> cho bạn trước nhé.';
    }
  }

  function renderToday() {
    const list = $('#todayList');
    if (!list) return;
    const seen = new Map();
    for (const a of App.db.attendance) {
      if (a.action === 'Điểm danh' && isToday(a.time) && !seen.has(a.studentId)) seen.set(a.studentId, a);
    }
    list.innerHTML = '';
    if (!seen.size) {
      list.append(el('li', { class: 'muted' }, 'Chưa có ai điểm danh hôm nay.'));
      return;
    }
    for (const a of seen.values()) {
      const st = App.db.students.find(s => s.id === a.studentId);
      list.append(el('li', {},
        avatar(a.photo || st?.photo, a.studentName, 40),
        el('div', {}, el('b', {}, a.studentName), el('small', {}, a.className ? 'Lớp ' + a.className : '')),
        el('span', { class: 'time' }, fmtTime(a.time))));
    }
  }

  async function checkin() {
    if (busy) return;
    if (!App.db.students.length) {
      toast('Chưa có học sinh nào được đăng ký khuôn mặt.', 'warn');
      return;
    }
    busy = true;
    const btn = $('#btnCheckin');
    btn.disabled = true;
    setStatus('🔍 Đang nhận diện khuôn mặt…');
    const v = $('#homeVideo');
    const thr = App.db.settings.matchThreshold;
    const deadline = performance.now() + 5000;
    let lastId = null, streak = 0, sawFace = false, unknown = 0;

    try {
      while (performance.now() < deadline) {
        const faces = await FaceEngine.analyze(v, true);
        FaceEngine.drawBoxes($('#homeCanvas'), v, faces, '#4F6BED');
        if (faces && faces.length && faces[0].descriptor) {
          sawFace = true;
          const best = FaceEngine.identify(faces[0].descriptor, App.db.students);
          if (best.student && best.distance <= thr) {
            if (lastId === best.student.id) streak++;
            else { lastId = best.student.id; streak = 1; }
            if (streak >= 2) {
              const photo = FaceEngine.snapshot(v, faces[0].box, 96);
              App.setStudent(best.student);
              App.logAttendance(best.student, 'Điểm danh', '', photo);
              beep(880, 120, 2);
              toast(`✅ Điểm danh thành công: ${best.student.name}`, 'success');
              return;
            }
          } else {
            unknown++;
            streak = 0;
            lastId = null;
          }
        }
        await sleep(100);
      }
      if (!sawFace) setStatus('❓ Không thấy khuôn mặt. Hãy ngồi ngay ngắn trước camera.', 'bad');
      else if (unknown) setStatus('🚫 Không nhận ra bạn. Bạn đã đăng ký khuôn mặt chưa?', 'bad');
      else setStatus('Chưa nhận diện được, thử lại nhé.', 'warn');
      beep(300, 220, 1);
    } finally {
      busy = false;
      btn.disabled = false;
    }
  }

  return { init, enter, leave, renderState, renderToday };
})();

// =====================================================================
//  ĐĂNG KÝ KHUÔN MẶT (một lần)
// =====================================================================
const Register = (() => {
  const STEPS = [
    { text: 'Nhìn thẳng vào camera 🙂', icon: '😐' },
    { text: 'Quay mặt sang trái một chút ⬅️', icon: '👈' },
    { text: 'Quay mặt sang phải một chút ➡️', icon: '👉' },
    { text: 'Hơi ngẩng mặt lên ⬆️', icon: '☝️' },
    { text: 'Cười thật tươi nào 😄', icon: '😄' }
  ];
  let editingId = null;
  let previewOn = false;
  let capturing = false;

  function init() {
    $('#btnRegStart').addEventListener('click', capture);
    $('#btnRegCancel').addEventListener('click', () => {
      if (capturing) return;
      App.go(editingId ? 'settings' : 'home');
    });
  }

  async function enter(studentId = null) {
    editingId = studentId || null;
    const st = editingId ? App.db.students.find(s => s.id === editingId) : null;
    $('#regTitle').textContent = st ? `📸 Đăng ký lại khuôn mặt: ${st.name}` : '➕ Đăng ký khuôn mặt học sinh';
    $('#regName').value = st ? st.name : '';
    $('#regClass').value = st ? st.className || '' : '';
    $('#regThumbs').innerHTML = '';
    renderSteps(-1, []);
    setInstruction('Đặt khuôn mặt vào giữa khung hình');
    try {
      await FaceEngine.attach($('#regVideo'));
      previewOn = true;
      preview();
    } catch {
      setInstruction('⚠️ Không mở được camera');
    }
  }

  function leave() {
    previewOn = false;
  }

  async function preview() {
    while (previewOn) {
      if (!capturing) {
        const v = $('#regVideo');
        const faces = await FaceEngine.analyze(v, false);
        if (!previewOn) break;
        FaceEngine.drawBoxes($('#regCanvas'), v, faces, '#4F6BED');
      }
      await sleep(250);
    }
  }

  function setInstruction(t) {
    $('#regInstruction').textContent = t;
  }

  function renderSteps(active, doneFlags) {
    const box = $('#regSteps');
    box.innerHTML = '';
    STEPS.forEach((s, i) => {
      const state = doneFlags[i] ? 'done' : i === active ? 'active' : '';
      box.append(el('div', { class: `reg-step ${state}` },
        el('span', {}, doneFlags[i] ? '✅' : s.icon), s.text));
    });
  }

  async function capture() {
    if (capturing) return;
    const name = $('#regName').value.trim();
    const className = $('#regClass').value.trim();
    if (!name) {
      toast('Hãy nhập họ tên học sinh.', 'warn');
      $('#regName').focus();
      return;
    }
    capturing = true;
    $('#btnRegStart').disabled = true;
    $('#regThumbs').innerHTML = '';
    const v = $('#regVideo');
    const descriptors = [];
    let photo = null;
    const done = [];

    try {
      for (let i = 0; i < STEPS.length; i++) {
        renderSteps(i, done);
        setInstruction(STEPS[i].text);
        await sleep(i === 0 ? 600 : 1300); // thời gian để đổi tư thế
        let got = null;
        const until = performance.now() + 7000;
        while (performance.now() < until) {
          const faces = await FaceEngine.analyze(v, true);
          FaceEngine.drawBoxes($('#regCanvas'), v, faces, '#2BB673');
          if (faces && faces.length === 1 && faces[0].descriptor && faces[0].score > 0.6 && faces[0].box.width > 70) {
            got = faces[0];
            break;
          }
          if (faces && faces.length > 1) setInstruction('👥 Chỉ một người trước camera thôi nhé!');
          await sleep(120);
        }
        if (!got) throw new Error('Không thấy rõ khuôn mặt. Hãy ngồi gần camera hơn, đủ ánh sáng rồi thử lại.');
        descriptors.push(got.descriptor.map(x => Number(x.toFixed(5))));
        const thumb = FaceEngine.snapshot(v, got.box, i === 0 ? 160 : 72);
        if (i === 0) photo = thumb;
        $('#regThumbs').append(el('img', { src: thumb, alt: '' }));
        done[i] = true;
        beep(990, 80, 1);
      }
      renderSteps(-1, done);

      // Kiểm tra 5 ảnh có cùng một người không
      const inconsistent = descriptors.some(d => FaceEngine.minDistance(d, [descriptors[0]]) > 0.62);
      if (inconsistent) throw new Error('Các ảnh chụp không giống cùng một người. Hãy chụp lại nhé.');

      // Kiểm tra trùng với học sinh khác
      const others = App.db.students.filter(s => s.id !== editingId);
      const thr = App.db.settings.matchThreshold;
      let dup = null;
      for (const d of descriptors) {
        const best = FaceEngine.identify(d, others);
        if (best.student && best.distance < thr * 0.9) { dup = best.student; break; }
      }
      if (dup) {
        const ok = await confirmBox('⚠️ Khuôn mặt giống học sinh khác',
          `Khuôn mặt này rất giống "${dup.name}" đã đăng ký. Vẫn lưu học sinh mới?`, 'Vẫn lưu', 'btn-danger');
        if (!ok) throw new Error('Đã hủy đăng ký.');
      }

      if (editingId) {
        const st = App.db.students.find(s => s.id === editingId);
        Object.assign(st, { name, className, descriptors, photo, updatedAt: Date.now() });
        if (App.student && App.student.id === st.id) App.setStudent(st);
      } else {
        App.db.students.push({ id: uid(), name, className, descriptors, photo, createdAt: Date.now() });
      }
      await App.saveDb();
      setInstruction('🎉 Đăng ký thành công!');
      toast(`🎉 Đã đăng ký khuôn mặt cho ${name}`, 'success');
      await sleep(900);
      capturing = false;
      App.go(editingId ? 'settings' : 'home');
    } catch (err) {
      setInstruction('⚠️ ' + err.message);
      toast(err.message, 'error', 5000);
    } finally {
      capturing = false;
      $('#btnRegStart').disabled = false;
    }
  }

  return { init, enter, leave };
})();

// =====================================================================
//  THƯ VIỆN BÀI HỌC
// =====================================================================
const Library = (() => {
  let filter = 'all';

  function init() {
    $('#btnAddLesson').addEventListener('click', addLessons);
    $('#btnRestoreSamples').addEventListener('click', async () => {
      if (!(await App.requireAdmin('Thêm lại bài học mẫu cần mã PIN của thầy cô / phụ huynh.'))) return;
      const r = await App.seedBuiltin(true);
      render();
      toast(r.added ? `📦 Đã thêm lại ${r.added} bài học mẫu` : 'Các bài học mẫu đều đã có trong thư viện', 'success');
    });
    $$('#libFilter button').forEach(b => b.addEventListener('click', () => {
      filter = b.dataset.f;
      $$('#libFilter button').forEach(x => x.classList.toggle('active', x === b));
      render();
    }));
  }

  // Chỉ thầy cô / phụ huynh (có mã PIN) mới được thêm bài học
  async function addLessons() {
    if (!(await App.requireAdmin('Chỉ thầy cô / phụ huynh mới được thêm bài học. Hãy nhập mã PIN.'))) return;
    let files = [];
    try {
      files = await window.api.pickLessons();
    } catch (e) {
      toast('⚠️ Không thêm được bài học: ' + (e.message || e), 'error', 6000);
      return;
    }
    if (!files.length) return;
    let added = 0;
    for (const f of files) {
      if (App.db.lessons.some(l => !l.builtin && (l.path === f.path || (l.title === f.name && l.size === f.size)))) {
        window.api.deleteLessonFile(f.path); // trùng bài đã có -> bỏ bản vừa chép
        continue;
      }
      App.db.lessons.push({
        id: uid(), title: f.name, path: f.path, url: f.url,
        type: f.type, ext: f.ext, size: f.size, addedAt: Date.now()
      });
      added++;
    }
    await App.saveDb();
    render();
    const where = lessonWhere();
    toast(added ? `➕ Đã thêm ${added} bài học${where ? ' – lưu tại ' + where : ''}` : 'Các bài này đã có trong thư viện', added ? 'success' : 'info', 6000);
  }

  // Bài học được lưu ở đâu (để thầy cô / phụ huynh biết)
  function lessonWhere() {
    if (window.api.isWeb) {
      const f = window.api.lessonFolderLabel && window.api.lessonFolderLabel();
      return f ? `thư mục "${f}"` : '';
    }
    return App.info && App.info.lessonsDir ? App.info.lessonsDir : '';
  }

  function render() {
    const grid = $('#lessonGrid');
    grid.innerHTML = '';
    const st = App.student;
    $('#libSub').textContent = st
      ? `${st.name}, chọn bài giảng hoặc video để bắt đầu học nhé.`
      : 'Hãy điểm danh ở Trang chủ trước khi bắt đầu học.';

    const lessons = App.db.lessons.filter(l =>
      filter === 'all' || (filter === 'video' ? ['video', 'audio'].includes(l.type) : !['video', 'audio'].includes(l.type)));

    App.builtinMissing().then(n => $('#btnRestoreSamples').classList.toggle('hidden', n === 0));
    const where = lessonWhere();
    $('#libWhere').textContent = where
      ? `📁 Bài học thêm vào được lưu tại: ${where}`
      : (window.api.isWeb ? '📁 Bài học đang lưu trong bộ nhớ trình duyệt – nên chọn thư mục lưu dữ liệu trong ⚙️ Cài đặt.' : '');

    if (!lessons.length) {
      grid.append(el('div', { class: 'empty' },
        el('div', { class: 'empty-icon' }, '📭'),
        el('h3', {}, 'Chưa có bài học nào'),
        el('p', { class: 'muted' }, 'Thầy cô / phụ huynh bấm "➕ Thêm bài học" (cần mã PIN) để chọn video (MP4, WebM…), PDF, hình ảnh hoặc bài giảng HTML.')));
      return;
    }

    // Bài tự thêm (mới nhất trước), sau đó là bài học mẫu theo thứ tự có sẵn
    const ordered = [...lessons.filter(l => !l.builtin).reverse(), ...lessons.filter(l => l.builtin)];
    for (const l of ordered) {
      const p = st ? App.getProgress(st.id, l.id) : {};
      let pct = 0;
      if (p.completed) pct = 100;
      else if (p.duration) pct = Math.min(99, Math.round((p.maxWatched || 0) / p.duration * 100));
      const status = !st ? '' : p.completed ? '✅ Đã hoàn thành' : p.sessions ? `⏳ Đang học · ${fmtDuration(p.totalSeconds)}` : '🆕 Chưa học';

      grid.append(el('div', { class: `lesson-card t-${l.type}` },
        el('div', { class: 'lesson-thumb' },
          el('span', {}, l.icon || App.lessonIcon(l.type)),
          l.builtin ? el('span', { class: 'sample-badge' }, '⭐ Bài mẫu') : null,
          l.type === 'video' ? el('span', { class: 'type-badge' }, '▶ Video') : null),
        el('div', { class: 'lesson-info' },
          el('h3', { title: l.title }, l.title),
          el('small', { class: 'muted' }, `${l.subject ? l.subject + ' · ' : ''}${App.lessonTypeLabel(l.type)} · ${fmtSize(l.size)}`),
          st ? el('div', { class: 'mini-progress' }, el('div', { style: { width: pct + '%' } })) : null,
          st ? el('small', {}, status) : null),
        el('div', { class: 'lesson-actions' },
          el('button', { class: 'btn btn-primary', onclick: () => startLesson(l) }, '▶ Học'),
          el('button', { class: 'icon-btn', title: 'Đổi tên (thầy cô / phụ huynh)', onclick: () => rename(l) }, '✏️'),
          el('button', { class: 'icon-btn', title: 'Xóa khỏi thư viện (thầy cô / phụ huynh)', onclick: () => remove(l) }, '🗑️'))));
    }
  }

  async function rename(l) {
    if (!(await App.requireAdmin('Đổi tên bài học cần mã PIN của thầy cô / phụ huynh.'))) return;
    const name = await promptBox('✏️ Đổi tên bài học', 'Tên bài học', l.title);
    if (!name) return;
    l.title = name;
    await App.saveDb();
    render();
  }

  async function remove(l) {
    if (!(await App.requireAdmin('Xóa bài học cần mã PIN của thầy cô / phụ huynh.'))) return;
    if (!(await confirmBox('Xóa bài học?', `Xóa "${l.title}" khỏi thư viện? (Bản chép trong thư mục dữ liệu cũng bị xóa; file gốc bạn chọn lúc đầu vẫn còn)`, 'Xóa', 'btn-danger'))) return;
    App.db.lessons = App.db.lessons.filter(x => x.id !== l.id);
    if (!l.builtin) window.api.deleteLessonFile(l.path);
    if (l.builtin) {
      if (!Array.isArray(App.db.removedBuiltins)) App.db.removedBuiltins = [];
      App.db.removedBuiltins.push(l.builtinKey);
    }
    await App.saveDb();
    render();
  }

  async function startLesson(l) {
    if (!App.student) {
      toast('Hãy điểm danh bằng khuôn mặt trước khi học nhé!', 'warn');
      App.go('home');
      return;
    }
    if (!(await window.api.fileExists(l.path))) {
      toast(window.api.isWeb
        ? '⚠️ Không tìm thấy file bài học. Nếu bài được thêm ở trình duyệt khác / thư mục khác, hãy chọn đúng thư mục dữ liệu trong ⚙️ Cài đặt.'
        : '⚠️ Không tìm thấy file bài học (có thể đã bị xóa hoặc di chuyển).', 'error', 7000);
      return;
    }
    const ok = await openModal({
      title: `▶ Bắt đầu học: ${l.title}`,
      body: el('div', { class: 'start-info' },
        el('p', {}, '🔒 Màn hình sẽ được ', el('b', {}, 'khóa'), ' – không mở được ứng dụng khác cho đến khi học xong.'),
        el('p', {}, '📷 Camera ở góc trên bên phải sẽ kiểm tra liên tục xem đúng là bạn và bạn có tập trung không.'),
        el('p', {}, '⏸️ Nếu rời khỏi chỗ ngồi, bài học sẽ tạm dừng. Quay lại và bấm ', el('b', {}, 'Tiếp tục'), '.'),
        el('p', {}, '🧰 Cột bên phải có Trợ lý AI, máy tính cầm tay, thước kẻ, thước đo góc, bảng cửu chương, ghi chú…'),
        el('p', {}, '☕ Muốn nghỉ giải lao thì bấm ', el('b', {}, '⏸️ Tạm dừng'), ' – màn hình vẫn khóa cho đến khi học xong.')),
      actions: [
        { label: 'Để sau', value: false },
        { label: '🚀 Bắt đầu học', value: true, cls: 'btn-primary' }
      ]
    });
    if (ok) Study.start(App.student, l);
  }

  return { init, render };
})();

// =====================================================================
//  LỊCH SỬ HỌC & MỨC ĐỘ TẬP TRUNG
// =====================================================================
const History = (() => {
  let tab = 'sessions';

  function init() {
    $('#histStudent').addEventListener('change', render);
    $$('#histTabs button').forEach(b => b.addEventListener('click', () => {
      tab = b.dataset.t;
      $$('#histTabs button').forEach(x => x.classList.toggle('active', x === b));
      render();
    }));
    $('#btnExport').addEventListener('click', exportCsv);
  }

  async function enter() {
    App.sessions = await window.api.listSessions();
    const sel = $('#histStudent');
    const prev = sel.value || (App.student ? App.student.id : 'all');
    const people = new Map(App.db.students.map(s => [s.id, s.name]));
    for (const s of App.sessions) if (!people.has(s.studentId)) people.set(s.studentId, s.studentName + ' (đã xóa)');
    sel.innerHTML = '';
    sel.append(el('option', { value: 'all' }, '👥 Tất cả học sinh'));
    for (const [id, name] of people) sel.append(el('option', { value: id }, name));
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'all';
    render();
  }

  const selected = () => $('#histStudent').value;

  function filteredSessions() {
    const id = selected();
    return App.sessions
      .filter(s => id === 'all' || s.studentId === id)
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  function filteredAttendance() {
    const id = selected();
    return App.db.attendance
      .filter(a => id === 'all' || a.studentId === id)
      .sort((a, b) => b.time - a.time);
  }

  function render() {
    $('#histChartCard').classList.toggle('hidden', tab !== 'sessions');
    if (tab === 'sessions') renderSessions();
    else renderAttendance();
  }

  function renderSessions() {
    const list = filteredSessions();
    const totalActive = list.reduce((a, s) => a + s.activeSeconds, 0);
    const totalFocused = list.reduce((a, s) => a + s.focusedSeconds, 0);
    const avg = totalActive ? Math.round(totalFocused / totalActive * 100) : 0;
    const stats = $('#histStats');
    stats.innerHTML = '';
    stats.append(
      statCard('📚', 'Số buổi học', String(list.length)),
      statCard('⏱️', 'Tổng thời gian học', fmtDuration(totalActive)),
      statCard('🎯', 'Điểm tập trung TB', list.length ? `${avg}% · ${focusGrade(avg).label}` : '--'),
      statCard('⏸️', 'Tổng lần tạm dừng', String(list.reduce((a, s) => a + s.pauses, 0))));

    // Biểu đồ cột 14 buổi gần nhất
    const chart = $('#histChart');
    chart.innerHTML = '';
    const recent = list.slice(0, 14).reverse();
    if (!recent.length) chart.append(el('p', { class: 'muted' }, 'Chưa có buổi học nào.'));
    for (const s of recent) {
      const g = focusGrade(s.focusScore);
      chart.append(el('div', { class: 'bar-col', title: `${s.studentName} · ${s.lessonTitle} · ${s.focusScore}%`, onclick: () => detail(s) },
        el('span', { class: 'bar-val' }, `${s.focusScore}%`),
        el('div', { class: 'bar-track' }, el('div', { class: `bar ${g.cls}`, style: { height: Math.max(3, s.focusScore) + '%' } })),
        el('span', { class: 'bar-lbl' }, fmtDateTime(s.startedAt).slice(0, 5))));
    }

    const table = $('#histTable');
    table.innerHTML = '';
    table.append(el('thead', {}, el('tr', {},
      ['Thời gian', 'Học sinh', 'Bài học', 'Thời lượng', 'Tập trung', 'Tạm dừng', 'Kết quả', ''].map(h => el('th', {}, h)))));
    const tb = el('tbody');
    if (!list.length) tb.append(el('tr', {}, el('td', { colspan: '8', class: 'muted center' }, 'Chưa có dữ liệu.')));
    for (const s of list) {
      const g = focusGrade(s.focusScore);
      tb.append(el('tr', { class: 'clickable', onclick: () => detail(s) },
        el('td', {}, fmtDateTime(s.startedAt)),
        el('td', {}, el('b', {}, s.studentName), s.className ? el('small', { class: 'muted' }, ` · ${s.className}`) : null),
        el('td', {}, `${App.lessonIcon(s.lessonType)} ${s.lessonTitle}`),
        el('td', {}, fmtDuration(s.activeSeconds)),
        el('td', {}, el('span', { class: `grade ${g.cls}` }, `${s.focusScore}%`), ' ', el('small', { class: 'muted' }, g.label)),
        el('td', {}, String(s.pauses)),
        el('td', {}, s.completed ? '✅ Hoàn thành' : s.endedEarly ? '⛔ Dừng sớm' : '⏳ Chưa xong'),
        el('td', {}, el('button', { class: 'icon-btn' }, '🔎'))));
    }
    table.append(tb);
  }

  function renderAttendance() {
    const list = filteredAttendance();
    const today = list.filter(a => isToday(a.time) && a.action === 'Điểm danh');
    const days = new Set(list.filter(a => a.action === 'Điểm danh').map(a => new Date(a.time).toDateString()));
    const stats = $('#histStats');
    stats.innerHTML = '';
    stats.append(
      statCard('🗓️', 'Lượt điểm danh hôm nay', String(today.length)),
      statCard('📆', 'Số ngày có đi học', String(days.size)),
      statCard('🧾', 'Tổng số bản ghi', String(list.length)));

    const table = $('#histTable');
    table.innerHTML = '';
    table.append(el('thead', {}, el('tr', {},
      ['', 'Thời gian', 'Học sinh', 'Lớp', 'Hoạt động', 'Bài học'].map(h => el('th', {}, h)))));
    const tb = el('tbody');
    if (!list.length) tb.append(el('tr', {}, el('td', { colspan: '6', class: 'muted center' }, 'Chưa có dữ liệu.')));
    for (const a of list.slice(0, 500)) {
      tb.append(el('tr', {},
        el('td', {}, avatar(a.photo, a.studentName, 36)),
        el('td', {}, fmtDateTime(a.time)),
        el('td', {}, el('b', {}, a.studentName)),
        el('td', {}, a.className),
        el('td', {}, el('span', { class: `tag ${a.action === 'Điểm danh' ? 'tag-blue' : a.action === 'Vào học' ? 'tag-green' : 'tag-gray'}` }, a.action)),
        el('td', {}, a.note || '')));
    }
    table.append(tb);
  }

  function detail(s) {
    const g = focusGrade(s.focusScore);
    const events = el('ul', { class: 'event-list' },
      (s.events || []).map(e => el('li', { class: `ev-${e.type}` },
        el('span', { class: 'ev-time' }, fmtClock(e.t)),
        el('span', {}, e.msg),
        e.img ? el('img', { src: e.img, alt: '' }) : null)));
    const body = el('div', { class: 'detail' },
      el('p', { class: 'muted' }, `${s.studentName}${s.className ? ' · Lớp ' + s.className : ''} · ${fmtDateTime(s.startedAt)} → ${fmtTime(s.endedAt)}`),
      el('div', { class: 'stat-row compact' },
        statCard('🎯', 'Điểm tập trung', `${s.focusScore}% · ${g.label}`),
        statCard('⏱️', 'Thời gian học', fmtDuration(s.activeSeconds)),
        statCard('✅', 'Tập trung', fmtDuration(s.focusedSeconds)),
        statCard('👀', 'Lơ là', fmtDuration(s.distractedSeconds)),
        statCard('🙈', 'Vắng mặt', fmtDuration(s.absentSeconds)),
        statCard('⏸️', 'Tạm dừng', `${s.pauses} lần · ${fmtDuration(s.pausedSeconds)}`),
        s.breaks ? statCard('☕', 'Tự nghỉ giải lao', `${s.breaks} lần`) : null),
      el('h3', {}, 'Dòng thời gian'),
      timelineStrip(s.timeline),
      el('div', { class: 'legend' },
        el('span', {}, el('i', { class: 'dot f' }), 'Tập trung'),
        el('span', {}, el('i', { class: 'dot d' }), 'Lơ là'),
        el('span', {}, el('i', { class: 'dot a' }), 'Vắng mặt'),
        el('span', {}, el('i', { class: 'dot p' }), 'Tạm dừng')),
      el('h3', {}, `Nhật ký sự kiện (${(s.events || []).length})`),
      events);
    openModal({
      title: `${App.lessonIcon(s.lessonType)} ${s.lessonTitle}`,
      body, wide: true,
      actions: [
        {
          label: '🗑️ Xóa buổi học', cls: 'btn-danger', onClick: async () => {
            if (!(await App.requireAdmin('Xóa dữ liệu buổi học cần mã PIN.'))) return false;
            await window.api.deleteSession(s.id);
            App.sessions = App.sessions.filter(x => x.id !== s.id);
            render();
          }
        },
        { label: 'Đóng', cls: 'btn-primary' }
      ]
    });
  }

  async function exportCsv() {
    let rows, name;
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'sessions') {
      rows = [csvRow(['Bắt đầu', 'Kết thúc', 'Học sinh', 'Lớp', 'Bài học', 'Loại', 'Thời gian học (giây)',
        'Tập trung (giây)', 'Lơ là (giây)', 'Vắng mặt (giây)', 'Tạm dừng (giây)', 'Số lần tạm dừng',
        'Số lần rời ứng dụng', 'Số lần nghỉ giải lao', 'Điểm tập trung (%)', 'Xếp loại', 'Hoàn thành', 'Kết thúc sớm'])];
      for (const s of filteredSessions()) {
        rows.push(csvRow([fmtDateTime(s.startedAt), fmtDateTime(s.endedAt), s.studentName, s.className, s.lessonTitle,
          App.lessonTypeLabel(s.lessonType), s.activeSeconds, s.focusedSeconds, s.distractedSeconds, s.absentSeconds,
          s.pausedSeconds, s.pauses, s.blurCount, s.breaks || 0, s.focusScore, focusGrade(s.focusScore).label,
          s.completed ? 'Có' : 'Không', s.endedEarly ? 'Có' : 'Không']));
      }
      name = `StudyGuard_phien_hoc_${stamp}.csv`;
    } else {
      rows = [csvRow(['Thời gian', 'Học sinh', 'Lớp', 'Hoạt động', 'Bài học'])];
      for (const a of filteredAttendance()) {
        rows.push(csvRow([fmtDateTime(a.time), a.studentName, a.className, a.action, a.note]));
      }
      name = `StudyGuard_diem_danh_${stamp}.csv`;
    }
    const saved = await window.api.exportCsv(name, rows.join('\r\n'));
    if (saved) toast('⬇️ Đã xuất file: ' + saved, 'success', 5000);
  }

  return { init, enter };
})();

// =====================================================================
//  CÀI ĐẶT
// =====================================================================
const Settings = (() => {
  function init() {
    $('#setThreshold').addEventListener('input', (e) => { $('#valThreshold').textContent = e.target.value; });
    $('#btnSaveSettings').addEventListener('click', save);
    $('#btnSavePin').addEventListener('click', savePin);
    $('#btnSetRegister').addEventListener('click', () => App.go('register'));
    $('#btnOpenData').addEventListener('click', () => window.api.openDataFolder());
    $('#btnResetAll').addEventListener('click', () => App.resetEverything());
    $('#btnPickData').addEventListener('click', pickDataFolder);
    $('#btnSaveAi').addEventListener('click', saveAi);
    $('#btnTestAi').addEventListener('click', testAi);
    $('#btnQuit').addEventListener('click', async () => {
      if (await confirmBox('Thoát ứng dụng?', 'Bạn có chắc muốn thoát StudyGuard?', 'Thoát', 'btn-danger')) window.api.quit();
    });
  }

  function render() {
    const c = App.db.settings;
    $('#setThreshold').value = c.matchThreshold;
    $('#valThreshold').textContent = c.matchThreshold;
    $('#setAbsent').value = c.absentSeconds;
    $('#setDistract').value = c.distractPauseSeconds;
    $('#setLiveness').checked = !!c.livenessEnabled;
    $('#setLivenessSec').value = c.livenessSeconds;
    $('#setMinDoc').value = c.minDocMinutes;
    $('#setSleepy').value = c.sleepySeconds || 10;
    $('#pinWarn').classList.toggle('hidden', !['1234', '0000', '1111', '123456'].includes(c.pin));
    const ed = FaceEngine.eyeDetector();
    $('#eyeDetectorInfo').textContent = ed === 'mediapipe'
      ? '👁️ Bộ nhận biết chớp mắt / ngủ gật: MediaPipe (chính xác).'
      : ed === 'loading'
        ? '👁️ Đang tải ngầm bộ nhận biết chớp mắt (MediaPipe)… Trong lúc chờ vẫn học bình thường.'
        : '👁️ Bộ nhận biết chớp mắt: chế độ dự phòng (không tải được MediaPipe – kiểm tra Internet rồi mở lại). Xác minh người thật vẫn dùng được bằng cách quay đầu.';
    if (ed === 'fallback') FaceEngine.retryEyeDetector();
    $('#setAiKey').value = c.aiKey || '';
    $('#setAiBase').value = c.aiBaseUrl || 'https://api.openai.com/v1';
    $('#setAiModel').value = c.aiModel || 'gpt-4o-mini';
    $('#setPopup').checked = !!c.allowToolPopup;
    $('#rowPopup').classList.toggle('hidden', !window.api.isWeb);
    $('#setPin').value = '';
    renderDataPlace();
    renderStudents();
  }

  function renderStudents() {
    const box = $('#studentList');
    box.innerHTML = '';
    if (!App.db.students.length) {
      box.append(el('p', { class: 'muted' }, 'Chưa có học sinh nào.'));
      return;
    }
    for (const st of App.db.students) {
      const hasFace = st.descriptors && st.descriptors.length > 0;
      box.append(el('div', { class: 'student-row' },
        avatar(st.photo, st.name, 48),
        el('div', { class: 'grow' },
          el('b', {}, st.name),
          el('small', { class: 'muted' }, st.className ? 'Lớp ' + st.className : ''),
          hasFace
            ? el('small', { class: 'face-ok' }, `✅ Đã có khuôn mặt (${st.descriptors.length} mẫu) · ${fmtDateTime(st.updatedAt || st.createdAt)}`)
            : el('small', { class: 'face-none' }, '⚪ Chưa có khuôn mặt – cần đăng ký để điểm danh')),
        el('div', { class: 'student-actions' },
          el('button', { class: 'mini-btn', onclick: () => App.go('register', { studentId: st.id }) },
            hasFace ? '📸 Đăng ký lại' : '📸 Đăng ký khuôn mặt'),
          hasFace ? el('button', { class: 'mini-btn warn', onclick: () => cancelFace(st) }, '🚫 Hủy khuôn mặt') : null,
          el('button', { class: 'mini-btn danger', onclick: () => removeStudent(st) }, '🗑️ Xóa học sinh'))));
    }
  }

  // Xóa ảnh khuôn mặt của học sinh trong lịch sử điểm danh và nhật ký buổi học
  async function purgeFaceImages(studentId) {
    for (const a of App.db.attendance) if (a.studentId === studentId) a.photo = null;
    const sessions = await window.api.listSessions();
    for (const s of sessions) {
      if (s.studentId !== studentId) continue;
      for (const e of s.events || []) e.img = null;
    }
    await window.api.replaceSessions(sessions);
    App.sessions = sessions;
  }

  // Hủy khuôn mặt: xóa toàn bộ dữ liệu khuôn mặt nhưng vẫn giữ học sinh và lịch sử học
  async function cancelFace(st) {
    const ok = await confirmBox('🚫 Hủy khuôn mặt?',
      `Xóa toàn bộ dữ liệu khuôn mặt của "${st.name}" (mẫu nhận diện, ảnh đại diện, ảnh lúc điểm danh và ảnh trong nhật ký học). ` +
      'Học sinh vẫn còn trong danh sách và giữ nguyên lịch sử học, nhưng sẽ không điểm danh được cho đến khi đăng ký lại.',
      'Hủy khuôn mặt', 'btn-danger');
    if (!ok) return;
    st.descriptors = [];
    st.photo = null;
    st.updatedAt = Date.now();
    await purgeFaceImages(st.id);
    if (App.student && App.student.id === st.id) App.setStudent(null);
    await App.saveDb();
    renderStudents();
    Home.renderToday();
    toast(`🚫 Đã hủy khuôn mặt của ${st.name}`, 'success');
  }

  async function removeStudent(st) {
    const alsoHistory = el('input', { type: 'checkbox' });
    const ok = await openModal({
      title: '🗑️ Xóa học sinh?',
      body: el('div', {},
        el('p', {}, `Xóa "${st.name}" khỏi danh sách cùng toàn bộ dữ liệu khuôn mặt và ảnh của bạn ấy.`),
        el('label', { class: 'field check' }, alsoHistory, 'Xóa luôn lịch sử học và điểm danh của học sinh này')),
      actions: [
        { label: 'Hủy', value: false },
        { label: 'Xóa học sinh', value: true, cls: 'btn-danger' }
      ]
    });
    if (ok !== true) return;
    await purgeFaceImages(st.id);
    App.db.students = App.db.students.filter(s => s.id !== st.id);
    if (alsoHistory.checked) {
      App.db.attendance = App.db.attendance.filter(a => a.studentId !== st.id);
      delete App.db.progress[st.id];
      for (const k of Object.keys(App.db.notes)) if (k.startsWith(st.id + '__')) delete App.db.notes[k];
      const sessions = (await window.api.listSessions()).filter(s => s.studentId !== st.id);
      await window.api.replaceSessions(sessions);
      App.sessions = sessions;
    }
    if (App.student && App.student.id === st.id) App.setStudent(null);
    await App.saveDb();
    renderStudents();
    Home.renderToday();
    toast(`🗑️ Đã xóa ${st.name}`, 'success');
  }

  const clampNum = (v, min, max, def) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };

  async function save() {
    const c = App.db.settings;
    c.matchThreshold = clampNum($('#setThreshold').value, 0.35, 0.65, 0.5);
    c.absentSeconds = clampNum($('#setAbsent').value, 2, 60, 4);
    c.distractPauseSeconds = clampNum($('#setDistract').value, 5, 300, 20);
    c.livenessEnabled = $('#setLiveness').checked;
    c.livenessSeconds = clampNum($('#setLivenessSec').value, 20, 600, 60);
    c.minDocMinutes = clampNum($('#setMinDoc').value, 0, 120, 5);
    c.sleepySeconds = clampNum($('#setSleepy').value, 4, 120, 10);
    await App.saveDb();
    render();
    toast('💾 Đã lưu cài đặt', 'success');
  }

  // ----- Nơi lưu dữ liệu -----
  function renderDataPlace() {
    const box = $('#dataPath');
    box.innerHTML = '';
    const pick = $('#btnPickData');
    const open = $('#btnOpenData');
    if (!window.api.isWeb) {
      box.append(
        el('p', {}, '📁 Dữ liệu: ', el('code', {}, App.info.dataDir)),
        el('p', { class: 'muted small' }, 'Gồm db.json (học sinh, khuôn mặt, bài học, điểm danh, cài đặt), sessions.json (lịch sử tập trung) và thư mục bai-hoc (bài học đã thêm).'));
      pick.classList.add('hidden');
      open.classList.remove('hidden');
      return;
    }
    open.classList.add('hidden');
    const st = window.api.storage.status();
    if (!st.supported) {
      box.append(el('p', { class: 'web-note' }, '⚠️ Trình duyệt này không hỗ trợ lưu vào thư mục. Dữ liệu chỉ nằm trong trình duyệt này. Hãy dùng Google Chrome hoặc Microsoft Edge.'));
      pick.classList.add('hidden');
      return;
    }
    if (st.mode === 'folder') {
      box.append(
        el('p', {}, '✅ Đang lưu vào thư mục ', el('b', {}, st.folder), ' trên máy tính.'),
        el('p', { class: 'muted small' }, 'Trong đó có: db.json (học sinh, khuôn mặt, bài học, điểm danh, cài đặt), sessions.json (lịch sử tập trung), bai-hoc/ (video, PDF đã thêm), sao-luu/ (bản sao lưu mỗi ngày).'),
        el('p', { class: 'muted small' }, '💡 Mở bằng trình duyệt khác (Edge, Chrome…) thì chọn lại đúng thư mục này để dùng tiếp dữ liệu.'));
      pick.textContent = '📂 Đổi thư mục lưu dữ liệu';
    } else {
      box.append(el('p', { class: 'web-note' }, '⚠️ Dữ liệu đang nằm trong bộ nhớ của trình duyệt này – mở bằng trình duyệt khác sẽ không thấy. Bấm nút dưới đây để lưu vào một thư mục trên máy tính.'));
      pick.textContent = '📂 Chọn thư mục lưu dữ liệu';
    }
    pick.classList.remove('hidden');
  }

  async function pickDataFolder() {
    let info;
    try {
      info = await window.api.storage.pick();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('⚠️ Không mở được thư mục này: ' + (e.message || e) + ' – hãy chọn thư mục khác (ví dụ thư mục studyguard).', 'error', 8000);
      return;
    }
    const st = window.api.storage.status();
    if (info.hasData) {
      const ok = await confirmBox('📂 Thư mục đã có dữ liệu',
        `Thư mục "${info.handle.name}" đã có dữ liệu StudyGuard. Chuyển sang dùng dữ liệu trong thư mục đó? (Dữ liệu đang dùng không bị xóa.)`, 'Dùng thư mục này');
      if (!ok) return;
    }
    await window.api.storage.use(info.handle, { migrate: true, fromCurrent: st.mode === 'folder' });
    App.db = await window.api.getDb();
    await App.seedBuiltin();
    App.sessions = await window.api.listSessions();
    App.setStudent(null);
    render();
    toast(`✅ Dữ liệu đã được lưu vào thư mục "${info.handle.name}"`, 'success', 6000);
  }

  function readAiFields() {
    const c = App.db.settings;
    c.aiKey = $('#setAiKey').value.trim();
    c.aiBaseUrl = ($('#setAiBase').value.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
    c.aiModel = $('#setAiModel').value.trim() || 'gpt-4o-mini';
    c.allowToolPopup = $('#setPopup').checked;
  }

  async function saveAi() {
    readAiFields();
    await App.saveDb();
    toast('🤖 Đã lưu cài đặt Trợ lý AI', 'success');
  }

  async function testAi() {
    readAiFields();
    const out = $('#aiTestResult');
    if (!App.db.settings.aiKey) {
      out.textContent = '⚠️ Hãy nhập khóa API trước.';
      return;
    }
    out.textContent = '⏳ Đang kiểm tra…';
    try {
      const reply = await Tools.askAI([{ role: 'user', content: 'Chào bạn! Trả lời đúng một câu ngắn.' }]);
      out.textContent = '✅ Kết nối được! Trợ lý trả lời: ' + reply.slice(0, 120);
      await App.saveDb();
    } catch (e) {
      out.textContent = '❌ ' + e.message;
    }
  }

  async function savePin() {
    const pin = $('#setPin').value.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      toast('Mã PIN phải gồm 4–8 chữ số.', 'warn');
      return;
    }
    App.db.settings.pin = pin;
    await App.saveDb();
    $('#setPin').value = '';
    $('#pinWarn').classList.add('hidden');
    toast('🔐 Đã đổi mã PIN', 'success');
  }

  return { init, render };
})();

// =====================================================================
//  TẠO MÃ PIN LẦN ĐẦU (không bao giờ hiện mã PIN ra màn hình)
// =====================================================================
const PinSetup = {
  async run(force = false) {
    if (!force && App.db.settings.pin) return;
    const p1 = el('input', { type: 'password', inputmode: 'numeric', maxlength: '8', class: 'input pin-input', placeholder: '••••', autocomplete: 'new-password' });
    const p2 = el('input', { type: 'password', inputmode: 'numeric', maxlength: '8', class: 'input pin-input', placeholder: '••••', autocomplete: 'new-password' });
    const err = el('div', { class: 'error-text' });
    await openModal({
      title: '🔐 Tạo mã PIN cho thầy cô / phụ huynh',
      dismissable: false,
      body: el('div', {},
        el('p', {}, 'Mã PIN dùng để: vào ⚙️ Cài đặt, đăng ký khuôn mặt, thêm bài học, kết thúc bài học sớm, cho học tiếp khi bị kẹt.'),
        el('p', { class: 'web-note' }, '🤫 Đừng cho học sinh biết mã PIN nhé.'),
        el('label', { class: 'field' }, 'Mã PIN (4–8 chữ số)', p1),
        el('label', { class: 'field' }, 'Nhập lại mã PIN', p2),
        err),
      actions: [{
        label: '💾 Lưu mã PIN', cls: 'btn-primary',
        onClick: async (close) => {
          if (!/^\d{4,8}$/.test(p1.value)) { err.textContent = 'Mã PIN phải gồm 4–8 chữ số.'; return false; }
          if (p1.value !== p2.value) { err.textContent = 'Hai lần nhập không giống nhau.'; return false; }
          if (['1234', '0000', '1111', '123456', '12345678'].includes(p1.value)) { err.textContent = 'Mã PIN này dễ đoán quá, chọn mã khác nhé.'; return false; }
          App.db.settings.pin = p1.value;
          await App.saveDb();
          close(true);
          return false;
        }
      }]
    });
  }
};

// =====================================================================
//  CHỌN NƠI LƯU DỮ LIỆU (bản HTML) – hiện trong màn hình khởi động
// =====================================================================
const StorageGate = {
  show(title, html, buttons) {
    const box = $('#loaderAction');
    box.innerHTML = '';
    box.append(el('h3', {}, title), el('div', { html }),
      el('div', { class: 'loader-buttons' }, buttons));
    box.classList.remove('hidden');
    $('.loader-card').classList.add('wide');
    $('#loaderText').textContent = '👇 Bấm một nút bên dưới để vào ứng dụng';
  },
  note(text) {
    let n = $('#gateNote');
    if (!n) {
      n = el('p', { id: 'gateNote', class: 'web-note' });
      $('#loaderAction').append(n);
    }
    n.textContent = text;
  },
  hide() {
    $('#loaderAction').classList.add('hidden');
    $('.loader-card').classList.remove('wide');
  },
  async run() {
    const storage = window.api.storage;
    if (!storage) return;
    const st = await storage.init();
    if (st.state === 'ready' || st.state === 'browser' || st.state === 'unsupported') return;

    await new Promise((resolve) => {
      const done = () => { this.hide(); resolve(); };
      const pickBtn = (label, cls = 'btn-primary') => el('button', {
        class: `btn ${cls} btn-xl`,
        onclick: async () => {
          let info;
          try {
            info = await storage.pick();
          } catch (e) {
            if (e && e.name === 'AbortError') return; // bấm Hủy trong hộp chọn thư mục
            this.note('⚠️ Không mở được thư mục này (' + (e.message || e) + '). Hãy chọn thư mục khác (ví dụ Documents), hoặc bấm “⏭ Vào luôn”.');
            return;
          }
          try {
            await storage.use(info.handle, { migrate: true });
          } catch (e) {
            this.note('⚠️ Không ghi được vào thư mục này (' + (e.message || e) + '). Hãy chọn thư mục khác, hoặc bấm “⏭ Vào luôn”.');
            return;
          }
          done();
        }
      }, label);

      if (st.state === 'need-permission') {
        this.show('💾 Mở dữ liệu StudyGuard',
          `<p>Dữ liệu được lưu trong thư mục <b>${escapeHtml(st.folder)}</b> trên máy tính.</p>
           <p class="muted small">Bấm nút dưới đây, rồi chọn <b>“Cho phép”</b> (hoặc “Cho phép mỗi lần truy cập”) để trình duyệt mở thư mục.</p>`,
          [el('button', {
            class: 'btn btn-primary btn-xl',
            onclick: async () => {
              const ok = await storage.grant().catch(() => false);
              if (ok) done();
              else alert('Trình duyệt chưa được phép mở thư mục dữ liệu. Hãy bấm lại và chọn “Cho phép”.');
            }
          }, '🔓 Mở dữ liệu'),
          pickBtn('📂 Chọn thư mục khác', 'btn-ghost'),
          el('button', { class: 'btn btn-ghost', onclick: () => { storage.skipOnce(); done(); } }, '⏭ Vào luôn lần này (không mở thư mục)')]);
        return;
      }

      // Chưa chọn thư mục
      this.show('💾 Chọn nơi lưu dữ liệu',
        `<p>StudyGuard sẽ lưu học sinh, khuôn mặt, bài học và lịch sử tập trung vào thư mục
         <b>du-lieu-studyguard</b> trên máy tính – mở bằng Chrome hay Edge đều thấy cùng dữ liệu.</p>
         <ul class="gate-list">
           <li>👉 Nên chọn thư mục <b>studyguard</b> (nơi có file StudyGuard.html).</li>
           <li>🔁 Đã dùng StudyGuard ở trình duyệt khác? Chọn lại <b>đúng thư mục cũ</b> để dùng tiếp dữ liệu.</li>
         </ul>`,
        [pickBtn('📂 Chọn thư mục lưu dữ liệu'),
          el('button', {
            class: 'btn btn-ghost',
            onclick: async () => { await storage.useBrowser(); done(); }
          }, '⏭ Vào luôn – tạm lưu trong trình duyệt (chọn thư mục sau trong Cài đặt)')]);
    });
  }
};

// =====================================================================
//  KHỞI ĐỘNG
// =====================================================================
(async function boot() {
  const loaderText = $('#loaderText');
  const loaderBar = $('#loaderBar');
  try {
    loaderText.textContent = 'Đang mở dữ liệu…';
    await StorageGate.run();
    App.info = await window.api.info();
    App.db = await window.api.getDb();
    await App.seedBuiltin();

    $$('.nav-btn').forEach(b => b.addEventListener('click', () => App.go(b.dataset.go)));
    Home.init();
    Register.init();
    Library.init();
    History.init();
    Settings.init();
    Tools.init();
    Study.init();

    // Mạng chậm: sau 25 giây hiện nút tải lại để không tưởng là treo
    const slow = setTimeout(() => {
      const box = $('#loaderError');
      if (!box) return;
      box.classList.remove('hidden');
      box.innerHTML = '';
      box.append(el('div', {}, '⏳ Mạng hơi chậm, vẫn đang tải mô hình nhận diện khuôn mặt (chỉ lần đầu)… Đợi thêm chút, hoặc '),
        el('button', { class: 'btn btn-primary', onclick: () => location.reload() }, '🔄 Tải lại'));
    }, 25000);
    await FaceEngine.loadModels((text, pct) => {
      loaderText.textContent = text;
      loaderBar.style.width = pct + '%';
    });
    clearTimeout(slow);

    $('#loader').classList.add('fade');
    setTimeout(() => $('#loader').remove(), 400);
    await PinSetup.run();
    App.go('home');
  } catch (err) {
    console.error(err);
    loaderText.textContent = 'Không khởi động được 😢';
    const box = $('#loaderError');
    box.classList.remove('hidden');
    box.innerHTML = `<b>Lỗi:</b> ${escapeHtml(err.message || err)}<br><br>
      ${window.api && window.api.isWeb
        ? 'Lần đầu mở cần có <b>Internet</b> để tải mô hình nhận diện khuôn mặt. Hãy mở bằng <b>Google Chrome</b> hoặc <b>Microsoft Edge</b> rồi thử lại.'
        : 'Hãy chắc chắn đã chạy <code>npm install</code> (hoặc bấm đúp file <b>CAI-DAT-VA-CHAY.bat</b>). Nếu vẫn lỗi, kiểm tra kết nối Internet rồi mở lại ứng dụng.'}<br><br>`;
    box.append(el('button', { class: 'btn btn-primary', onclick: () => location.reload() }, '🔄 Thử lại'));
  }
})();
