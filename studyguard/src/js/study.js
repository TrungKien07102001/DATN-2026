// =====================================================================
//  Study - điều khiển một buổi học
//  - Khóa màn hình, hiển thị bài học (video / PDF / ảnh / HTML / văn bản)
//  - Theo dõi camera liên tục (~5 lần/giây):
//      * có khuôn mặt không, có đúng học sinh không (so khớp mỗi ~1.8 giây)
//      * hướng đầu (nhìn đi chỗ khác), mắt nhắm lâu (buồn ngủ)
//      * chớp mắt / cử động đầu (chống gian lận bằng ảnh chụp)
//      * nhắm mắt lâu (ngủ gật) -> nhắc nhở, rồi tạm dừng
//  - Tạm dừng khi vắng mặt / sai người / tắt camera / rời ứng dụng
//  - Tính thời gian tập trung, lưu dòng thời gian & sự kiện
// =====================================================================

// Dải màu thể hiện dòng thời gian của buổi học (mỗi ký tự = 5 giây)
function timelineStrip(str) {
  const wrap = el('div', { class: 'timeline' });
  if (!str) {
    wrap.append(el('div', { class: 'tl-empty' }, 'Chưa có dữ liệu'));
    return wrap;
  }
  const names = { F: 'Tập trung', D: 'Lơ là', A: 'Vắng mặt', P: 'Tạm dừng' };
  let i = 0;
  while (i < str.length) {
    let j = i;
    while (j < str.length && str[j] === str[i]) j++;
    const n = j - i;
    wrap.append(el('div', {
      class: `tl-seg ${str[i]}`,
      style: { flexGrow: n },
      title: `${names[str[i]] || ''} · phút ${fmtClock(i * 5)} → ${fmtClock(j * 5)}`
    }));
    i = j;
  }
  return wrap;
}

const Study = (() => {
  const REASONS = {
    absent: {
      icon: '🙈', title: 'Bạn đi đâu rồi?',
      text: 'Không thấy khuôn mặt bạn trước camera nên bài học đã tạm dừng.',
      log: 'Vắng mặt trước camera'
    },
    nocam: {
      icon: '📷', title: 'Không có camera',
      text: 'Không nhận được hình ảnh từ camera. Hãy bật camera hoặc mở nắp che camera.',
      log: 'Camera bị tắt / bị che'
    },
    stranger: {
      icon: '🚫', title: 'Không đúng người học',
      text: 'Khuôn mặt trước camera không phải là {name}. Bài học đã tạm dừng.',
      log: 'Phát hiện người khác học thay'
    },
    distracted: {
      icon: '👀', title: 'Bạn đang mất tập trung',
      text: 'Bạn đã không nhìn vào bài học trong một thời gian khá lâu.',
      log: 'Mất tập trung quá lâu'
    },
    liveness: {
      icon: '🖼️', title: 'Cần xác minh người thật',
      text: 'Lâu rồi hệ thống không thấy bạn chớp mắt hay cử động – có thể đây là ảnh chụp. Bấm Tiếp tục học, rồi chớp mắt hoặc quay đầu sang trái – phải.',
      log: 'Nghi dùng ảnh chụp (không chớp mắt, không cử động)'
    },
    sleepy: {
      icon: '😴', title: 'Bạn đang buồn ngủ à?',
      text: 'Mắt bạn nhắm quá lâu nên bài học đã tạm dừng. Đứng dậy vươn vai, uống ngụm nước rồi bấm Tiếp tục học nhé!',
      log: 'Nhắm mắt quá lâu (ngủ gật)'
    },
    blur: {
      icon: '🔒', title: 'Không được rời khỏi bài học',
      text: 'Bạn vừa thử rời khỏi màn hình học (mở ứng dụng khác, chuyển tab hoặc thoát toàn màn hình). Trong giờ học chỉ được dùng bài học và các công cụ bên phải. Muốn nghỉ thì bấm ⏸ Tạm dừng nhé.',
      log: 'Cố mở ứng dụng khác / rời màn hình học'
    },
    manual: {
      icon: '☕', title: 'Đang nghỉ giải lao',
      text: 'Bài học đang tạm dừng (màn hình vẫn khóa), thời gian nghỉ không bị tính là mất tập trung. Sẵn sàng thì bấm Tiếp tục học nhé!',
      log: 'Học sinh bấm Tạm dừng (nghỉ giải lao)'
    }
  };

  const STATUS = {
    starting: ['📷 Đang khởi động…', 'neutral'],
    focused: ['✅ Đang tập trung', 'good'],
    away: ['👀 Đang nhìn chỗ khác', 'warn'],
    eyesclosed: ['😴 Mắt đang nhắm', 'warn'],
    absent: ['❓ Không thấy bạn', 'bad'],
    nocam: ['📷 Không có camera', 'bad'],
    stranger: ['🚫 Không đúng người', 'bad'],
    paused: ['⏸️ Đang tạm dừng', 'neutral']
  };
  const BOX_COLOR = { good: '#2BB673', warn: '#FF9F1C', bad: '#EF4F4F', neutral: '#4F6BED' };
  const MAX_EVENT_IMAGES = 20;
  // Điểm nhắm mắt: 0 = mở to, 1 = nhắm hẳn
  const EYE_CLOSED = 0.55;
  const EYE_OPEN = 0.35;

  let s = null;        // trạng thái buổi học
  let student = null;
  let lesson = null;
  let media = null;    // <video>/<audio> nếu bài học là video/âm thanh
  let loopHandle = null;
  let nudgeHandle = null;
  let currentUrl = null;

  const settings = () => App.db.settings;
  const camVideo = () => $('#studyVideo');

  function init() {
    $('#btnResume').addEventListener('click', resume);
    $('#btnFinish').addEventListener('click', finishClicked);
    $('#btnPause').addEventListener('click', () => {
      if (isActive() && !s.paused) pause('manual');
    });
    $('#btnPinOverride').addEventListener('click', pinOverride);
    window.api.onBlur(() => {
      if (s && !s.ended && !s.paused && !s.verifying && Date.now() > s.ignoreBlurUntil) pause('blur');
    });
    window.api.onBlocked(() => {
      if (s) toast('🔒 Không thể đóng ứng dụng khi đang học.', 'warn');
    });
  }

  const isActive = () => !!s && !s.ended;

  // ------------------------------------------------------------------
  //  Bắt đầu
  // ------------------------------------------------------------------
  async function start(st, ls) {
    student = st;
    lesson = ls;
    const prog = App.getProgress(st.id, ls.id);
    const now = performance.now();
    s = {
      id: uid(),
      startedAt: Date.now(),
      sec: { focused: 0, distracted: 0, absent: 0, paused: 0 },
      pauses: 0, blurCount: 0, events: [], eventImages: 0,
      timeline: '', bucket: { F: 0, D: 0, A: 0, P: 0 }, bucketTotal: 0,
      paused: false, verifying: false, ended: false, pauseReason: null, pauseStart: 0,
      lastTick: now, obs: 'starting', obsSince: now, cat: 'F', catSince: now,
      strangerStreak: 0, lastRecognizeAt: 0, lastDistance: null,
      earBase: null, eyeClosedAt: null, lastAliveAt: now, livenessWarned: false, motion: [],
      sleepyNudgeAt: 0, failCount: 0,
      poseSamples: [], poseBase: null,
      nudgeAt: 0, othersAt: -1e9, lastCamRetry: 0, lastProgressSave: Date.now(),
      maxWatched: prog.maxWatched || 0, completedBefore: !!prog.completed,
      mediaEnded: false, wasPlaying: false, breaks: 0,
      ignoreBlurUntil: Date.now() + 4000 // bỏ qua lúc cửa sổ đang chuyển sang chế độ khóa
    };

    // Giao diện
    $('#studyLessonTitle').textContent = lesson.title;
    $('#studyStudent').textContent = `${student.name}${student.className ? ' · Lớp ' + student.className : ''}`;
    $('#studyIcon').textContent = App.lessonIcon(lesson.type);
    $('#pauseOverlay').classList.add('hidden');
    $('#app').classList.add('hidden');
    $('#study').classList.remove('hidden');
    Tools.setContext(student.id, lesson.id, lesson.title, student.name);
    updateUi();

    await window.api.setLock(true);
    await renderLesson(prog);

    try {
      await FaceEngine.attach(camVideo());
    } catch {
      toast('📷 Không mở được camera!', 'error');
    }

    logEvent('start', 'Bắt đầu học');
    App.logAttendance(student, 'Vào học', lesson.title);
    loop();
  }

  // ------------------------------------------------------------------
  //  Hiển thị bài học
  // ------------------------------------------------------------------
  async function renderLesson(prog) {
    const box = $('#lessonContainer');
    box.innerHTML = '';
    media = null;
    const url = await window.api.lessonUrl(lesson);
    currentUrl = url;

    switch (lesson.type) {
      case 'video':
        media = el('video', {
          class: 'lesson-video', src: url, controls: true, autoplay: true,
          controlslist: 'nodownload noremoteplayback noplaybackrate', disablepictureinpicture: true
        });
        box.append(media);
        break;
      case 'audio':
        media = el('audio', { src: url, controls: true, autoplay: true, controlslist: 'nodownload' });
        box.append(el('div', { class: 'audio-card' },
          el('div', { class: 'audio-art' }, '🎧'), el('h2', {}, lesson.title), media));
        break;
      case 'pdf':
        box.append(el('iframe', { class: 'lesson-frame', src: url + '#toolbar=1&navpanes=0' }));
        break;
      case 'image':
        box.append(el('div', { class: 'image-wrap' }, el('img', { src: url, alt: lesson.title })));
        break;
      case 'html':
        box.append(el('iframe', {
          class: 'lesson-frame white', src: url,
          sandbox: 'allow-scripts allow-same-origin allow-forms'
        }));
        break;
      case 'text': {
        const txt = await window.api.readText(lesson.path);
        box.append(el('div', { class: 'text-wrap' }, el('pre', {}, txt ?? 'Không đọc được file.')));
        break;
      }
      default:
        box.append(el('div', { class: 'text-wrap' }, 'Không hỗ trợ loại bài học này.'));
    }

    if (media) wireMedia(prog);
  }

  function wireMedia(prog) {
    media.addEventListener('loadedmetadata', () => {
      if (prog.position > 5 && !prog.completed && prog.position < media.duration - 3) {
        media.currentTime = prog.position;
        toast(`▶ Học tiếp từ ${fmtClock(prog.position)}`, 'info');
      }
    }, { once: true });

    media.addEventListener('timeupdate', () => {
      if (!s || s.paused) return;
      const t = media.currentTime;
      if (t > s.maxWatched && t - s.maxWatched < 3) s.maxWatched = t;
      if (Date.now() - s.lastProgressSave > 15000) {
        s.lastProgressSave = Date.now();
        saveProgress(false);
      }
    });

    // Không cho tua qua phần chưa xem (trừ khi đã học xong bài trước đó)
    media.addEventListener('seeking', () => {
      if (!s || s.completedBefore) return;
      if (media.currentTime > s.maxWatched + 2) {
        media.currentTime = s.maxWatched;
        nudge('⏩ Hãy xem lần lượt, không tua qua phần chưa học nhé!');
      }
    });

    // Không cho phát khi đang tạm dừng
    media.addEventListener('play', () => {
      if (s && s.paused) media.pause();
    });

    media.addEventListener('ratechange', () => {
      if (media.playbackRate > 1.5) media.playbackRate = 1.5;
    });

    media.addEventListener('ended', () => {
      if (!s) return;
      s.mediaEnded = true;
      s.maxWatched = media.duration || s.maxWatched;
      nudge('🎉 Bạn đã học hết bài! Bấm "Hoàn thành bài học" để kết thúc.', 6000);
      updateUi();
    });

    media.addEventListener('error', () => {
      toast('⚠️ Không phát được file này (định dạng không hỗ trợ?). Hãy dùng MP4/WebM.', 'error', 6000);
    });
  }

  // ------------------------------------------------------------------
  //  Vòng lặp theo dõi
  // ------------------------------------------------------------------
  async function loop() {
    if (!isActive()) return;
    const t0 = performance.now();
    try {
      await tick();
    } catch (err) {
      console.error('Lỗi theo dõi:', err);
    }
    if (!isActive()) return;
    const spent = performance.now() - t0;
    // MediaPipe nhanh -> kiểm tra ~8 lần/giây để bắt kịp cái chớp mắt
    const period = FaceEngine.eyeDetector() === 'mediapipe' ? 120 : 200;
    loopHandle = setTimeout(loop, Math.max(30, period - spent));
  }

  async function tick() {
    const now = performance.now();
    const dt = Math.min(1.5, (now - s.lastTick) / 1000);
    s.lastTick = now;

    // Đang xác minh để tiếp tục -> vòng xác minh tự dùng camera
    if (s.verifying) {
      account('P', dt);
      updateUi();
      return;
    }

    const vid = camVideo();
    let obs;
    let faces = null;

    if (!FaceEngine.cameraLive() || !FaceEngine.videoReady(vid)) {
      obs = 'nocam';
      if (now - s.lastCamRetry > 4000) {
        s.lastCamRetry = now;
        FaceEngine.attach(vid).catch(() => {});
      }
    } else {
      const needDescriptor = now - s.lastRecognizeAt > 1800;
      faces = await FaceEngine.analyze(vid, needDescriptor);
      if (!isActive()) return;

      if (faces === null) {
        obs = 'nocam';
      } else if (faces.length === 0) {
        obs = 'absent';
        s.lastRecognizeAt = 0; // mặt xuất hiện lại -> so khớp ngay
      } else {
        const f = faces[0];
        if (faces.length > 1 && now - s.othersAt > 60000) {
          s.othersAt = now;
          logEvent('others', `Có ${faces.length} người trong khung hình`, FaceEngine.snapshot(vid));
        }
        if (f.descriptor) {
          s.lastRecognizeAt = now;
          s.lastDistance = FaceEngine.minDistance(f.descriptor, student.descriptors);
          s.strangerStreak = s.lastDistance > settings().matchThreshold ? s.strangerStreak + 1 : 0;
        }
        obs = s.strangerStreak >= 2 ? 'stranger' : attentionOf(f.metrics, now);
      }
    }

    const cat = obs === 'focused' ? 'F' : (obs === 'away' || obs === 'eyesclosed') ? 'D' : 'A';
    if (obs !== s.obs) { s.obs = obs; s.obsSince = now; }
    if (cat !== s.cat) { s.cat = cat; s.catSince = now; }

    const statusKey = s.paused ? 'paused' : obs;
    FaceEngine.drawBoxes($('#studyCanvas'), vid, faces, BOX_COLOR[STATUS[obs][1]]);
    setCamStatus(statusKey);

    if (s.paused) {
      account('P', dt);
    } else {
      account(cat, dt);
      applyRules(obs, cat, now);
    }
    updateUi();
  }

  // Điểm nhắm mắt 0..1 (MediaPipe cho sẵn; dự phòng thì ước lượng từ độ mở mắt EAR)
  function eyeScore(m) {
    if (m.eyeClosed !== null && m.eyeClosed !== undefined) return m.eyeClosed;
    if (!m.ear) return 0;
    if (s.earBase === null) s.earBase = m.ear;
    else if (m.ear > s.earBase * 0.85) s.earBase = s.earBase * 0.97 + m.ear * 0.03;
    return Math.max(0, Math.min(1, (1 - m.ear / s.earBase) / 0.5));
  }

  function markAlive(now) {
    s.lastAliveAt = now;
    s.livenessWarned = false;
  }

  // Đánh giá sự chú ý từ các điểm mốc khuôn mặt
  function attentionOf(m, now) {
    // --- Chớp mắt / nhắm mắt ---
    const e = eyeScore(m);
    if (e >= EYE_CLOSED) {
      if (!s.eyeClosedAt) s.eyeClosedAt = now;
    } else if (e <= EYE_OPEN && s.eyeClosedAt) {
      if (now - s.eyeClosedAt < 1500) markAlive(now); // chớp mắt = người thật
      s.eyeClosedAt = null;
    }

    // --- Cử động tự nhiên của đầu / mắt (ảnh chụp thì đứng yên) ---
    s.motion.push({ t: now, yaw: m.yaw, pitch: m.pitch, e });
    while (s.motion.length && now - s.motion[0].t > 4000) s.motion.shift();
    if (s.motion.length > 5 && now - s.motion[0].t > 1500) {
      const span = (k) => {
        let lo = Infinity, hi = -Infinity;
        for (const p of s.motion) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); }
        return hi - lo;
      };
      if (span('yaw') > 0.08 || span('pitch') > 0.06 || (m.source === 'mediapipe' && span('e') > 0.3)) markAlive(now);
    }

    // --- Hiệu chỉnh tư thế ngồi tự nhiên trong vài giây đầu ---
    if (!s.poseBase) {
      if (Math.abs(m.yaw) < 0.3) s.poseSamples.push(m);
      if (s.poseSamples.length >= 15) {
        const med = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
        s.poseBase = {
          yaw: Math.max(-0.25, Math.min(0.25, med(s.poseSamples.map(p => p.yaw)))),
          pitch: Math.max(0.28, Math.min(0.58, med(s.poseSamples.map(p => p.pitch))))
        };
      }
    }
    const base = s.poseBase || { yaw: 0, pitch: 0.42 };
    const dYaw = m.yaw - base.yaw;
    const dPitch = m.pitch - base.pitch;
    const away = Math.abs(dYaw) > 0.32 || Math.abs(dPitch) > 0.16;

    // Thích nghi chậm khi học sinh đổi tư thế ngồi
    if (!away && s.poseBase) {
      s.poseBase.yaw += dYaw * 0.01;
      s.poseBase.pitch += dPitch * 0.01;
    }

    if (s.eyeClosedAt && now - s.eyeClosedAt > 2000) return 'eyesclosed';
    return away ? 'away' : 'focused';
  }

  // Quy tắc tạm dừng / nhắc nhở
  function applyRules(obs, cat, now) {
    const cfg = settings();
    const catDur = (now - s.catSince) / 1000;
    const obsDur = (now - s.obsSince) / 1000;

    if (cat === 'A') {
      if (obs === 'stranger') return pause('stranger', FaceEngine.snapshot(camVideo()));
      if (obs === 'nocam' && obsDur >= 2.5) return pause('nocam');
      if (catDur >= cfg.absentSeconds) return pause(obs === 'nocam' ? 'nocam' : 'absent');
      return;
    }

    // Ngủ gật: nhắm mắt liên tục -> nhắc ngay, quá lâu thì tạm dừng
    if (obs === 'eyesclosed') {
      const closedFor = (now - s.eyeClosedAt) / 1000;
      if (closedFor >= (cfg.sleepySeconds || 10)) return pause('sleepy', FaceEngine.snapshot(camVideo()));
      if (closedFor >= 3 && now - s.sleepyNudgeAt > 6000) {
        s.sleepyNudgeAt = now;
        nudge('😴 Bạn buồn ngủ à? Mở mắt ra học tiếp nào!', 4000, true);
      }
    }

    if (cat === 'D') {
      if (catDur >= cfg.distractPauseSeconds) return pause('distracted');
      if (catDur >= 6 && now - s.nudgeAt > 10000) {
        s.nudgeAt = now;
        if (obs !== 'eyesclosed') nudge('👀 Nhìn vào bài học nhé!');
      }
    }

    if (cfg.livenessEnabled) {
      const still = (now - s.lastAliveAt) / 1000;
      if (still >= cfg.livenessSeconds) return pause('liveness');
      if (still >= cfg.livenessSeconds * 0.75 && !s.livenessWarned) {
        s.livenessWarned = true;
        nudge('😉 Chớp mắt hoặc cử động đầu một chút để hệ thống biết bạn đang ở đây nhé!');
      }
    }
  }

  // Cộng dồn thời gian + dòng thời gian (mỗi 5 giây 1 ký tự)
  function account(code, dt) {
    const key = { F: 'focused', D: 'distracted', A: 'absent', P: 'paused' }[code];
    s.sec[key] += dt;
    s.bucket[code] += dt;
    s.bucketTotal += dt;
    if (s.bucketTotal >= 5) flushBucket();
  }

  function flushBucket() {
    if (s.bucketTotal <= 0) return;
    const top = Object.entries(s.bucket).sort((a, b) => b[1] - a[1])[0][0];
    s.timeline += top;
    s.bucket = { F: 0, D: 0, A: 0, P: 0 };
    s.bucketTotal = 0;
  }

  // ------------------------------------------------------------------
  //  Tạm dừng & tiếp tục
  // ------------------------------------------------------------------
  function pause(reason, img = null) {
    if (!isActive() || s.paused) return;
    s.paused = true;
    if (reason === 'manual') s.breaks++;
    else s.pauses++;
    s.pauseReason = reason;
    s.pauseStart = performance.now();
    if (reason === 'blur') s.blurCount++;
    s.wasPlaying = !!media && !media.paused;
    if (media) media.pause();

    const R = REASONS[reason];
    if (!img && (reason === 'distracted' || reason === 'liveness')) img = FaceEngine.snapshot(camVideo());
    s.failCount = 0;
    logEvent('pause', R.log, img);

    $('#pauseIcon').textContent = R.icon;
    $('#pauseTitle').textContent = R.title;
    $('#pauseText').textContent = R.text.replace('{name}', student.name);
    $('#pauseMsg').textContent = '';
    $('#btnResume').disabled = false;
    $('#btnPinOverride').classList.add('hidden');
    $('#btnPause').disabled = true;
    $('#pauseOverlay').classList.remove('hidden');
    hideNudge();
    if (reason === 'sleepy') beep(880, 260, 3);
    else if (reason !== 'manual') beep(520, 200, 2);
    updateUi();
  }

  async function resume() {
    if (!isActive() || !s.paused || s.verifying) return;
    window.api.relock(); // quay lại toàn màn hình nếu lỡ bị thoát
    s.verifying = true;
    const btn = $('#btnResume');
    btn.disabled = true;
    const needLive = s.pauseReason === 'liveness';
    const msg = $('#pauseMsg');
    msg.textContent = needLive
      ? '🔍 Nhìn vào camera, rồi CHỚP MẮT hoặc QUAY ĐẦU sang trái – phải…'
      : '🔍 Đang kiểm tra khuôn mặt… Nhìn thẳng vào camera nhé.';

    const result = await verifyFace(needLive, (t) => { msg.textContent = t; });
    if (!isActive()) return;
    s.verifying = false;
    btn.disabled = false;

    if (!result.ok) {
      s.failCount++;
      msg.textContent = result.msg;
      // Không để học sinh bị kẹt: thầy cô / bố mẹ có thể nhập PIN cho học tiếp
      $('#btnPinOverride').classList.remove('hidden');
      beep(300, 220, 1);
      return;
    }
    finishResume(`Tiếp tục học (đã dừng ${fmtDuration((performance.now() - s.pauseStart) / 1000)})`);
  }

  async function pinOverride() {
    if (!isActive() || !s.paused || s.verifying) return;
    if (!(await askPin('Thầy cô / bố mẹ xác nhận cho học sinh học tiếp.'))) return;
    window.api.relock();
    finishResume('Thầy cô / phụ huynh nhập PIN cho học tiếp');
  }

  function finishResume(logMsg) {
    const now = performance.now();
    s.paused = false;
    s.verifying = false;
    s.pauseReason = null;
    s.obs = 'focused'; s.obsSince = now;
    s.cat = 'F'; s.catSince = now;
    s.strangerStreak = 0;
    s.lastAliveAt = now;
    s.livenessWarned = false;
    s.eyeClosedAt = null;
    s.motion = [];
    s.lastTick = now;
    s.ignoreBlurUntil = Date.now() + 1500;
    $('#pauseOverlay').classList.add('hidden');
    $('#btnPinOverride').classList.add('hidden');
    $('#btnResume').disabled = false;
    $('#btnPause').disabled = false;
    logEvent('resume', logMsg);
    if (media && s.wasPlaying) media.play().catch(() => {});
    toast('👍 Chào mừng bạn quay lại!', 'success');
  }

  // Xác minh lại trước khi cho học tiếp:
  //  - đúng khuôn mặt học sinh (2 lần khớp)
  //  - nếu cần chứng minh người thật: chớp mắt HOẶC quay đầu trái – phải
  async function verifyFace(needLive, onStatus = () => {}) {
    const vid = camVideo();
    try {
      await FaceEngine.attach(vid);
    } catch {
      return { ok: false, msg: '📷 Không mở được camera. Hãy kiểm tra camera rồi bấm lại.' };
    }
    const thr = settings().matchThreshold;
    const deadline = performance.now() + (needLive ? 15000 : 6000);
    let matches = 0, sawFace = false, sawStranger = false, alive = !needLive;
    let closedAt = null, earBase = null;
    let yawLo = Infinity, yawHi = -Infinity, pitchLo = Infinity, pitchHi = -Infinity;
    let lastStatus = '';

    while (performance.now() < deadline && isActive()) {
      if (!FaceEngine.videoReady(vid)) { await sleep(150); continue; }
      const faces = await FaceEngine.analyze(vid, matches < 2);
      FaceEngine.drawBoxes($('#studyCanvas'), vid, faces, '#4F6BED');
      if (faces && faces.length) {
        sawFace = true;
        const f = faces[0];
        const m = f.metrics;
        if (f.descriptor) {
          const d = FaceEngine.minDistance(f.descriptor, student.descriptors);
          if (d <= thr) matches++;
          else { sawStranger = true; matches = 0; }
        }
        if (!alive) {
          // chớp mắt
          let e = m.eyeClosed;
          if (e === null || e === undefined) {
            if (m.ear) {
              if (earBase === null || m.ear > earBase) earBase = earBase === null ? m.ear : earBase * 0.9 + m.ear * 0.1;
              e = Math.max(0, Math.min(1, (1 - m.ear / earBase) / 0.5));
            } else e = 0;
          }
          if (e >= EYE_CLOSED) closedAt = closedAt || performance.now();
          else if (e <= EYE_OPEN && closedAt) { alive = true; closedAt = null; }
          // quay đầu / gật đầu
          yawLo = Math.min(yawLo, m.yaw); yawHi = Math.max(yawHi, m.yaw);
          pitchLo = Math.min(pitchLo, m.pitch); pitchHi = Math.max(pitchHi, m.pitch);
          if (yawHi - yawLo > 0.14 || pitchHi - pitchLo > 0.1) alive = true;
        }
        if (matches >= 2 && alive) return { ok: true };
      }
      if (needLive) {
        const st = `${matches >= 2 ? '✅ Đã nhận ra bạn' : sawFace ? '🔍 Đang nhận diện khuôn mặt…' : '❓ Chưa thấy khuôn mặt'} · ` +
          (alive ? '✅ Đã xác minh người thật' : '👉 Hãy CHỚP MẮT hoặc QUAY ĐẦU sang trái – phải');
        if (st !== lastStatus) { lastStatus = st; onStatus(st); }
      }
      await sleep(30);
    }
    if (!sawFace) return { ok: false, msg: '❓ Chưa thấy khuôn mặt bạn. Ngồi ngay ngắn trước camera rồi bấm lại nhé.' };
    if (matches < 2 && sawStranger) {
      return { ok: false, msg: `🚫 Chưa nhận ra ${student.name}. Ngồi gần camera, đủ ánh sáng rồi bấm lại nhé.` };
    }
    if (!alive) return { ok: false, msg: '😉 Chưa thấy bạn chớp mắt hay quay đầu. Bấm lại, rồi quay đầu sang trái – phải thật chậm nhé.' };
    return { ok: false, msg: 'Chưa xác minh được, bấm lại nhé.' };
  }

  // ------------------------------------------------------------------
  //  Giao diện
  // ------------------------------------------------------------------
  function setCamStatus(key) {
    const [text, cls] = STATUS[key] || STATUS.starting;
    const chip = $('#camStatus');
    if (chip.textContent !== text) chip.textContent = text;
    chip.className = `cam-status ${cls}`;
  }

  const activeSeconds = () => s.sec.focused + s.sec.distracted + s.sec.absent;
  const focusPercent = () => {
    const a = activeSeconds();
    return a > 0 ? Math.round((s.sec.focused / a) * 100) : 0;
  };

  function isComplete() {
    if (!s) return false;
    if (media) {
      const dur = media.duration;
      if (s.mediaEnded) return true;
      if (dur && isFinite(dur) && s.maxWatched >= dur * 0.95) return true;
      return s.completedBefore && activeSeconds() >= 60;
    }
    return activeSeconds() >= settings().minDocMinutes * 60;
  }

  function progressText() {
    if (media && media.duration && isFinite(media.duration)) {
      return `đã xem ${Math.round((s.maxWatched / media.duration) * 100)}%`;
    }
    const need = settings().minDocMinutes * 60;
    return `đã học ${fmtClock(activeSeconds())} / ${fmtClock(need)}`;
  }

  function updateUi() {
    if (!s) return;
    $('#studyTimer').textContent = fmtClock(activeSeconds());
    $('#studyPauses').textContent = s.pauses;
    const a = activeSeconds();
    const pct = focusPercent();
    $('#focusPct').textContent = a >= 3 ? `${pct}%` : '--%';
    const bar = $('#focusBar');
    bar.style.width = (a >= 3 ? pct : 0) + '%';
    bar.className = pct >= 65 ? 'good' : pct >= 40 ? 'warn' : 'bad';
    $('#secF').textContent = fmtClock(s.sec.focused);
    $('#secD').textContent = fmtClock(s.sec.distracted);
    $('#secA').textContent = fmtClock(s.sec.absent);
    const done = isComplete();
    const fb = $('#btnFinish');
    fb.classList.toggle('done', done);
    fb.textContent = done ? '🏁 Hoàn thành bài học ✓' : `🏁 Kết thúc (${progressText()})`;
  }

  function nudge(msg, ms = 4000, loud = false) {
    const n = $('#studyNudge');
    n.textContent = msg;
    n.classList.toggle('loud', loud);
    n.classList.remove('hidden');
    clearTimeout(nudgeHandle);
    nudgeHandle = setTimeout(hideNudge, ms);
    if (loud) beep(880, 180, 3);
    else beep(740, 120, 1);
  }
  function hideNudge() {
    $('#studyNudge').classList.add('hidden');
  }

  function logEvent(type, msg, img = null) {
    if (!s) return;
    if (img && s.eventImages >= MAX_EVENT_IMAGES) img = null;
    if (img) s.eventImages++;
    s.events.push({ t: Math.round((Date.now() - s.startedAt) / 1000), at: Date.now(), type, msg, img });
    if (s.events.length > 300) s.events.shift();
  }

  // ------------------------------------------------------------------
  //  Kết thúc
  // ------------------------------------------------------------------
  async function finishClicked() {
    if (!isActive()) return;
    if (isComplete()) {
      const ok = await confirmBox('🏁 Hoàn thành bài học?', 'Bạn đã học xong bài này. Kết thúc buổi học nhé?', 'Kết thúc');
      if (ok) end(false);
    } else {
      const ok = await askPin(`Bạn chưa học xong bài (${progressText()}). Cần mã PIN của thầy cô / bố mẹ để kết thúc sớm.`);
      if (ok) end(true);
    }
  }

  function saveProgress(final) {
    const p = App.getProgress(student.id, lesson.id);
    if (media) {
      p.position = media.currentTime || 0;
      p.duration = isFinite(media.duration) ? media.duration : p.duration || 0;
      p.maxWatched = Math.max(p.maxWatched || 0, s.maxWatched);
    }
    if (final) {
      p.completed = p.completed || isComplete();
      p.lastStudied = Date.now();
      p.totalSeconds = (p.totalSeconds || 0) + activeSeconds();
      p.sessions = (p.sessions || 0) + 1;
      if (p.completed && media) p.position = 0;
    }
    App.setProgress(student.id, lesson.id, p);
    return App.saveDb();
  }

  async function end(early) {
    if (!isActive()) return;
    s.ended = true;
    clearTimeout(loopHandle);
    if (s.paused) {
      logEvent('resume', 'Kết thúc khi đang tạm dừng');
    }
    flushBucket();
    logEvent('end', early ? 'Kết thúc sớm (có PIN)' : 'Hoàn thành bài học');

    const completed = isComplete();
    const record = {
      id: s.id,
      studentId: student.id,
      studentName: student.name,
      className: student.className || '',
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      lessonType: lesson.type,
      startedAt: s.startedAt,
      endedAt: Date.now(),
      activeSeconds: Math.round(activeSeconds()),
      focusedSeconds: Math.round(s.sec.focused),
      distractedSeconds: Math.round(s.sec.distracted),
      absentSeconds: Math.round(s.sec.absent),
      pausedSeconds: Math.round(s.sec.paused),
      pauses: s.pauses,
      breaks: s.breaks,
      blurCount: s.blurCount,
      focusScore: focusPercent(),
      completed,
      endedEarly: !!early,
      timeline: s.timeline,
      events: s.events
    };

    try {
      await window.api.addSession(record);
      await saveProgress(true);
      App.logAttendance(student, 'Kết thúc học', lesson.title);
    } catch (err) {
      console.error(err);
      toast('⚠️ Lỗi khi lưu dữ liệu buổi học!', 'error');
    }

    // Dọn dẹp
    if (media) {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
    $('#lessonContainer').innerHTML = '';
    if (currentUrl && currentUrl.startsWith('blob:')) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    $('#btnPause').disabled = false;
    $('#btnPinOverride').classList.add('hidden');
    $('#pauseOverlay').classList.add('hidden');
    hideNudge();
    Tools.reset();
    FaceEngine.drawBoxes($('#studyCanvas'), camVideo(), null);
    await window.api.setLock(false);
    $('#study').classList.add('hidden');
    $('#app').classList.remove('hidden');

    s = null;
    media = null;
    App.go('library');
    showSummary(record);
  }

  function showSummary(r) {
    const g = focusGrade(r.focusScore);
    const msg = r.focusScore >= 80 ? 'Tuyệt vời! Bạn học rất tập trung. Cố gắng giữ vững nhé!'
      : r.focusScore >= 50 ? 'Khá tốt! Lần sau tập trung hơn một chút nữa nhé.'
        : 'Bạn hơi lơ là rồi. Lần sau ngồi ngay ngắn và nhìn vào bài học nhé!';
    const body = el('div', { class: 'summary' },
      el('div', { class: 'summary-emoji' }, g.emoji),
      el('div', { class: `summary-score ${g.cls}` }, `${r.focusScore}%`),
      el('div', { class: 'stars' }, '★'.repeat(g.stars) + '☆'.repeat(5 - g.stars)),
      el('p', { class: 'summary-label' }, `${g.label} — ${msg}`),
      el('div', { class: 'stat-row compact' },
        statCard('⏱️', 'Thời gian học', fmtDuration(r.activeSeconds)),
        statCard('🎯', 'Tập trung', fmtDuration(r.focusedSeconds)),
        statCard('👀', 'Lơ là', fmtDuration(r.distractedSeconds)),
        statCard('⏸️', 'Tạm dừng', `${r.pauses} lần`)),
      timelineStrip(r.timeline),
      el('p', { class: 'muted small' }, r.completed ? '✅ Đã hoàn thành bài học.' : '⏳ Chưa hoàn thành bài học.'));
    openModal({ title: `Kết quả: ${r.lessonTitle}`, body, actions: [{ label: 'OK 👍', cls: 'btn-primary' }] });
  }

  // Ghi chú sự kiện từ công cụ (vd. câu hỏi gửi Trợ lý AI)
  function note(type, msg) {
    if (isActive()) logEvent(type, msg);
  }

  return { init, start, isActive, note };
})();

function statCard(icon, label, value) {
  return el('div', { class: 'stat' },
    el('span', { class: 'stat-icon' }, icon),
    el('div', {}, el('small', {}, label), el('b', {}, value)));
}
