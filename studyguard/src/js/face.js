// =====================================================================
//  FaceEngine - camera + nhận diện khuôn mặt
//  1) face-api: phát hiện khuôn mặt + vector đặc trưng 128 chiều
//     -> so khớp xem có đúng học sinh đã đăng ký không
//  2) MediaPipe Face Landmarker (478 điểm + "điểm nhắm mắt"):
//     -> nhận biết CHỚP MẮT / NHẮM MẮT (ngủ gật) và hướng đầu chính xác.
//     (Điểm mốc mắt của face-api gần như không đổi khi nhắm mắt nên trước đây
//      hệ thống không nhận ra chớp mắt / ngủ gật.)
//  Nếu không tải được MediaPipe (mất mạng) thì tự dùng cách dự phòng.
// =====================================================================
const FaceEngine = (() => {
  const LOCAL_BASE = '../node_modules/@vladmandic/face-api/model/';
  const CDN_BASE = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
  const MODEL_NAMES = {
    detector: 'tiny_face_detector_model',
    landmarks: 'face_landmark_68_model',
    recognition: 'face_recognition_model'
  };
  const MP_VERSION = '0.10.14';
  const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
  const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
  const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

  let ready = false;
  let loading = null;
  let stream = null;
  let detectorOptions = null;
  let mp = null;            // MediaPipe FaceLandmarker (null = dùng dự phòng)
  let mpError = '';
  let mpLoading = false;
  let mpLastTs = 0;

  const withTimeout = (p, ms, msg) => Promise.race([
    p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))
  ]);

  // ---------------- Nạp mô hình ----------------
  async function loadModels(onProgress = () => {}) {
    if (ready) return;
    if (loading) return loading;
    loading = (async () => {
      if (typeof faceapi === 'undefined') {
        throw new Error('Không tải được thư viện nhận diện khuôn mặt. Hãy kiểm tra kết nối Internet (hoặc chạy "npm install" với bản VS Code).');
      }
      if (faceapi.tf && faceapi.tf.setBackend) {
        try { await faceapi.tf.setBackend('webgl'); } catch { /* dùng backend mặc định */ }
        await faceapi.tf.ready();
      }

      let files = [];
      try { files = (await window.api.listModels()) || []; } catch { files = []; }
      const useLocal = files.length > 0;
      // Bản HTML: đưa thư mục CDN, face-api tự tìm file "<tên>-weights_manifest.json"
      const manifest = (name) => {
        if (!useLocal) return CDN_BASE;
        const f = files.find(x => x.startsWith(name) && x.endsWith('.json'));
        if (!f) throw new Error('Thiếu file mô hình ' + name);
        return LOCAL_BASE + f;
      };

      onProgress('Đang tải mô hình phát hiện khuôn mặt…', 10);
      await faceapi.nets.tinyFaceDetector.loadFromUri(manifest(MODEL_NAMES.detector));
      onProgress('Đang tải mô hình điểm mốc khuôn mặt…', 30);
      await faceapi.nets.faceLandmark68Net.loadFromUri(manifest(MODEL_NAMES.landmarks));
      onProgress('Đang tải mô hình nhận dạng khuôn mặt…', 50);
      await faceapi.nets.faceRecognitionNet.loadFromUri(manifest(MODEL_NAMES.recognition));
      detectorOptions = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 });

      // Bộ nhận biết chớp mắt (~10 MB) tải NGẦM, không bắt chờ: ứng dụng mở ngay,
      // trong lúc chờ thì dùng cách dự phòng, tải xong tự chuyển sang.
      loadMediaPipe();

      // Chạy thử 1 lần để "làm nóng" GPU
      onProgress('Đang khởi động…', 85);
      const c = document.createElement('canvas');
      c.width = 160; c.height = 120;
      await faceapi.detectAllFaces(c, detectorOptions).withFaceLandmarks().withFaceDescriptors();

      ready = true;
      onProgress('Sẵn sàng!', 100);
    })();
    try {
      await loading;
    } catch (err) {
      loading = null;
      throw err;
    }
  }

  async function loadMediaPipe() {
    if (mp || mpLoading) return;
    mpLoading = true;
    try {
      const vision = await withTimeout(import(MP_BUNDLE), 90000, 'Hết thời gian tải MediaPipe');
      const fileset = await withTimeout(vision.FilesetResolver.forVisionTasks(MP_WASM), 90000, 'Hết thời gian tải MediaPipe');
      const make = (delegate) => vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MP_MODEL, delegate },
        outputFaceBlendshapes: true,
        runningMode: 'VIDEO',
        numFaces: 3,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
      try {
        mp = await withTimeout(make('GPU'), 120000, 'Hết thời gian tải mô hình mắt');
      } catch (e) {
        console.warn('MediaPipe GPU lỗi, chuyển sang CPU:', e);
        mp = await withTimeout(make('CPU'), 120000, 'Hết thời gian tải mô hình mắt');
      }
      mpError = '';
    } catch (e) {
      mp = null;
      mpError = e && e.message ? e.message : String(e);
      console.warn('Không tải được MediaPipe, dùng cách dự phòng:', e);
    } finally {
      mpLoading = false;
    }
  }

  // ---------------- Camera ----------------
  function cameraLive() {
    return !!stream && stream.active &&
      stream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled && !t.muted);
  }

  async function startCamera() {
    if (cameraLive()) return stream;
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false
    });
    stream.getVideoTracks().forEach(t => {
      t.addEventListener('ended', () => { if (stream && !stream.active) stream = null; });
    });
    return stream;
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
  }

  async function attach(videoEl) {
    const s = await startCamera();
    if (videoEl.srcObject !== s) videoEl.srcObject = s;
    try { await videoEl.play(); } catch { /* bỏ qua */ }
  }

  function videoReady(videoEl) {
    return videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0;
  }

  // ---------------- Phân tích khuôn mặt ----------------
  function avgPoint(pos, idx) {
    let x = 0, y = 0;
    for (const i of idx) { x += pos[i].x; y += pos[i].y; }
    return { x: x / idx.length, y: y / idx.length };
  }
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  // Hướng đầu: yaw (quay trái/phải, 0 = nhìn thẳng), pitch (cúi/ngẩng)
  function poseFrom(nose, chin, eyeMid, sideL, sideR) {
    const dL = dist(nose, sideL);
    const dR = dist(nose, sideR);
    return {
      yaw: (dL - dR) / Math.max(1e-6, dL + dR),
      pitch: (nose.y - eyeMid.y) / Math.max(1e-6, chin.y - eyeMid.y)
    };
  }

  // 68 điểm mốc của face-api (dự phòng)
  function metrics68(pos) {
    const eyeL = avgPoint(pos, range(36, 41));
    const eyeR = avgPoint(pos, range(42, 47));
    const eyeMid = { x: (eyeL.x + eyeR.x) / 2, y: (eyeL.y + eyeR.y) / 2 };
    const pose = poseFrom(pos[30], pos[8], eyeMid, pos[2], pos[14]);
    const ear = (i) => (dist(pos[i + 1], pos[i + 5]) + dist(pos[i + 2], pos[i + 4])) /
      Math.max(1e-6, 2 * dist(pos[i], pos[i + 3]));
    return { ...pose, ear: (ear(36) + ear(42)) / 2, eyeClosed: null, source: 'face-api' };
  }

  // 478 điểm mốc của MediaPipe + điểm nhắm mắt (0 = mở to, 1 = nhắm hẳn)
  function analyzeMP(videoEl) {
    const ts = Math.max(mpLastTs + 1, performance.now());
    mpLastTs = ts;
    const res = mp.detectForVideo(videoEl, ts);
    const W = videoEl.videoWidth, H = videoEl.videoHeight;
    return (res.faceLandmarks || []).map((lm, i) => {
      const P = (k) => ({ x: lm[k].x * W, y: lm[k].y * H });
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of lm) {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
      const eyeR = avgPoint([P(33), P(133)], [0, 1]);
      const eyeL = avgPoint([P(362), P(263)], [0, 1]);
      const eyeMid = { x: (eyeL.x + eyeR.x) / 2, y: (eyeL.y + eyeR.y) / 2 };
      const pose = poseFrom(P(1), P(152), eyeMid, P(234), P(454));
      const cats = (res.faceBlendshapes && res.faceBlendshapes[i] && res.faceBlendshapes[i].categories) || [];
      const score = (n) => { const c = cats.find(c => c.categoryName === n); return c ? c.score : 0; };
      const eyeClosed = (score('eyeBlinkLeft') + score('eyeBlinkRight')) / 2;
      return {
        box: { x: x0 * W, y: y0 * H, width: (x1 - x0) * W, height: (y1 - y0) * H },
        score: 0.9,
        metrics: { ...pose, ear: null, eyeClosed, source: 'mediapipe' },
        descriptor: null
      };
    });
  }

  const byArea = (a, b) => (b.box.width * b.box.height) - (a.box.width * a.box.height);

  /**
   * Phân tích 1 khung hình.
   * withDescriptor = true: dùng face-api (có vector đặc trưng để so khớp người),
   *   và nếu có MediaPipe thì lấy thêm hướng đầu + điểm nhắm mắt chính xác.
   * withDescriptor = false: chỉ cần biết có mặt không, nhìn đâu, mắt mở hay nhắm.
   * @returns mảng khuôn mặt (lớn nhất đứng đầu): { box, score, metrics, descriptor? }
   */
  async function analyze(videoEl, withDescriptor = false) {
    if (!ready || !videoReady(videoEl)) return null;
    let mpFaces = null;
    if (mp) {
      try { mpFaces = analyzeMP(videoEl).sort(byArea); } catch (e) { console.warn('MediaPipe lỗi:', e); mpFaces = null; }
    }
    if (!withDescriptor && mpFaces) return mpFaces;

    const task = faceapi.detectAllFaces(videoEl, detectorOptions).withFaceLandmarks();
    const results = withDescriptor ? await task.withFaceDescriptors() : await task;
    const faces = results
      .map(r => ({
        box: r.detection.box,
        score: r.detection.score,
        metrics: metrics68(r.landmarks.positions),
        descriptor: r.descriptor ? Array.from(r.descriptor) : null
      }))
      .sort(byArea);
    if (mpFaces) {
      // Ghép số đo chính xác của MediaPipe vào khuôn mặt lớn nhất
      if (faces.length && mpFaces.length) faces[0].metrics = mpFaces[0].metrics;
      // face-api đôi khi bỏ sót mặt nghiêng: vẫn coi là có người
      if (!faces.length && mpFaces.length) return mpFaces;
    }
    return faces;
  }

  // ---------------- So khớp khuôn mặt ----------------
  function euclid(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
    return Math.sqrt(s);
  }

  function minDistance(descriptor, samples) {
    if (!descriptor || !samples || !samples.length) return Infinity;
    let best = Infinity;
    for (const s of samples) best = Math.min(best, euclid(descriptor, s));
    return best;
  }

  // Tìm học sinh giống nhất
  function identify(descriptor, students) {
    let best = { student: null, distance: Infinity };
    for (const st of students) {
      const d = minDistance(descriptor, st.descriptors);
      if (d < best.distance) best = { student: st, distance: d };
    }
    return best;
  }

  // ---------------- Tiện ích hình ảnh ----------------
  function snapshot(videoEl, box = null, size = 160) {
    if (!videoReady(videoEl)) return null;
    const c = document.createElement('canvas');
    let sx = 0, sy = 0, sw = videoEl.videoWidth, sh = videoEl.videoHeight;
    if (box) {
      const pad = Math.max(box.width, box.height) * 0.45;
      const side = Math.max(box.width, box.height) + pad * 2;
      sx = Math.max(0, box.x + box.width / 2 - side / 2);
      sy = Math.max(0, box.y + box.height / 2 - side / 2);
      sw = Math.min(side, videoEl.videoWidth - sx);
      sh = Math.min(side, videoEl.videoHeight - sy);
    }
    const scale = size / Math.max(sw, sh);
    c.width = Math.round(sw * scale);
    c.height = Math.round(sh * scale);
    const ctx = c.getContext('2d');
    ctx.translate(c.width, 0); // lật như gương cho giống hình người dùng thấy
    ctx.scale(-1, 1);
    ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }

  // Vẽ khung quanh khuôn mặt lên canvas phủ trên video
  function drawBoxes(canvas, videoEl, faces, color = '#2BB673') {
    if (!canvas || !videoReady(videoEl)) return;
    if (canvas.width !== videoEl.videoWidth) canvas.width = videoEl.videoWidth;
    if (canvas.height !== videoEl.videoHeight) canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!faces) return;
    faces.forEach((f, i) => {
      const { x, y, width, height } = f.box;
      ctx.lineWidth = Math.max(3, canvas.width / 160);
      ctx.strokeStyle = i === 0 ? color : '#FF9F1C';
      const r = Math.min(width, height) * 0.12;
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, r);
      ctx.stroke();
    });
  }

  return {
    loadModels, isReady: () => ready,
    eyeDetector: () => (mp ? 'mediapipe' : mpLoading ? 'loading' : 'fallback'),
    retryEyeDetector: () => loadMediaPipe(),
    eyeDetectorError: () => mpError,
    startCamera, stopCamera, attach, cameraLive, videoReady,
    analyze, minDistance, identify, snapshot, drawBoxes
  };
})();
