// =====================================================================
//  Công cụ hỗ trợ học tập (hiện dưới camera trong màn hình học)
//  Trợ lý AI (ChatGPT), Máy tính cầm tay, Thước kẻ, Thước đo góc,
//  Bảng cửu chương, Dịch, Ghi chú, Bảng nháp, Hẹn giờ
//  Tất cả mở NGAY TRONG màn hình học – không cần thoát ra ngoài.
// =====================================================================
const Tools = (() => {
  const panes = {};      // DOM của từng công cụ (giữ lại để không mất trạng thái)
  const overlays = {};   // thước kẻ, thước đo góc (nổi trên bài học)
  let current = null;
  let ctx = { studentId: null, lessonId: null, lessonTitle: '', studentName: '' };
  let chatHistory = [];

  const TITLES = {
    chatgpt: '🤖 Hỏi bài (Trợ lý AI)',
    calc: '🧮 Máy tính cầm tay',
    times: '✖️ Bảng cửu chương',
    translate: '🌐 Dịch / Từ điển',
    notes: '📝 Ghi chú bài học',
    draw: '✏️ Bảng nháp',
    timer: '⏰ Hẹn giờ'
  };

  const settings = () => (typeof App !== 'undefined' && App.db ? App.db.settings : {});
  const isWeb = () => !!(window.api && window.api.isWeb);

  // Cách hiển thị Trợ lý AI / Dịch:
  //  'api'     – có khóa API: trò chuyện ngay trong màn hình học (cả 2 bản)
  //  'webview' – bản Electron, chưa có khóa: nhúng trang chatgpt.com ngay trong bảng công cụ
  //  'popup'   – bản HTML, thầy cô cho phép: mở cửa sổ riêng
  //  'none'    – bản HTML, chưa cấu hình
  function webMode() {
    if (settings().aiKey) return 'api';
    if (!isWeb()) return 'webview';
    return settings().allowToolPopup ? 'popup' : 'none';
  }

  function init() {
    $$('#toolsGrid button').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.overlay) toggleOverlay(b.dataset.overlay);
      else toggle(b.dataset.tool);
    }));
    $('#btnToolClose').addEventListener('click', close);
    $('#btnToolWide').addEventListener('click', () => $('#study').classList.toggle('tool-wide'));
  }

  function setContext(studentId, lessonId, lessonTitle = '', studentName = '') {
    ctx = { studentId, lessonId, lessonTitle, studentName };
    chatHistory = [];
    if (panes.chatgpt && panes.chatgpt._reset) panes.chatgpt._reset();
    if (panes.notes) loadNotes();
  }

  function toggle(name) {
    if (current === name) return close();
    open(name);
  }

  function open(name) {
    const body = $('#toolBody');
    // Trợ lý AI / Dịch: dựng lại nếu cài đặt đã thay đổi
    if (panes[name] && panes[name]._mode && panes[name]._mode !== webMode()) {
      panes[name].remove();
      delete panes[name];
    }
    if (!panes[name]) {
      panes[name] = BUILDERS[name]();
      body.append(panes[name]);
    }
    Object.entries(panes).forEach(([k, node]) => node.classList.toggle('hidden', k !== name));
    $('#toolTitle').textContent = TITLES[name];
    $('#toolPanel').classList.remove('hidden');
    $('#study').classList.add('tool-open');   // bảng công cụ mở ngay dưới camera, cột phải rộng ra
    $$('#toolsGrid button[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === name));
    current = name;
    if (name === 'notes') loadNotes();
    if (name === 'draw') panes.draw._resize();
    if (panes[name]._focus) setTimeout(panes[name]._focus, 50);
  }

  function close() {
    $('#toolPanel').classList.add('hidden');
    $('#study').classList.remove('tool-open', 'tool-wide');
    $$('#toolsGrid button[data-tool]').forEach(b => b.classList.remove('active'));
    current = null;
  }

  // Khi kết thúc buổi học: đóng bảng, xóa bảng nháp, cất thước
  function reset() {
    close();
    if (panes.draw) panes.draw._clear();
    for (const k of Object.keys(overlays)) toggleOverlay(k);
    for (const k of ['chatgpt', 'translate']) {
      if (panes[k] && panes[k]._closeAll) panes[k]._closeAll();
    }
    chatHistory = [];
    if (panes.chatgpt && panes.chatgpt._reset) panes.chatgpt._reset();
  }

  // ---------------------------------------------------------------
  //  Gọi Trợ lý AI (API kiểu OpenAI: /chat/completions)
  // ---------------------------------------------------------------
  const SYSTEM_PROMPT = () => `Bạn là "Cú Mèo", trợ lý học tập thân thiện cho học sinh tiểu học và trung học cơ sở ở Việt Nam.
- Luôn trả lời bằng tiếng Việt (trừ khi học sinh hỏi về tiếng Anh), câu ngắn, dễ hiểu, giọng vui vẻ, khích lệ.
- Với bài tập: hướng dẫn từng bước, đặt câu hỏi gợi mở để học sinh tự làm; chỉ đưa đáp án cuối cùng khi học sinh đã thử hoặc nhờ kiểm tra bài.
- Dùng ví dụ gần gũi với trẻ em. Trả lời tối đa khoảng 150 chữ.
- Chỉ nói về học tập. Nếu câu hỏi không phù hợp với trẻ em hoặc không liên quan đến học tập, hãy từ chối nhẹ nhàng và khuyên hỏi thầy cô hoặc bố mẹ.
- Không bao giờ xin thông tin cá nhân của học sinh.
${ctx.lessonTitle ? `Học sinh đang học bài: "${ctx.lessonTitle}".` : ''}`;

  async function askAI(messages, { system = null, maxTokens = 700 } = {}) {
    const c = settings();
    if (!c.aiKey) throw new Error('Chưa có khóa API. Thầy cô / phụ huynh nhập trong ⚙️ Cài đặt → Trợ lý AI.');
    const url = (c.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '') + '/chat/completions';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.aiKey },
        body: JSON.stringify({
          model: c.aiModel || 'gpt-4o-mini',
          messages: [{ role: 'system', content: system || SYSTEM_PROMPT() }, ...messages],
          temperature: 0.5,
          max_tokens: maxTokens
        }),
        signal: ctrl.signal
      });
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Trợ lý trả lời lâu quá, thử lại nhé.' : 'Không kết nối được Internet hoặc máy chủ AI.');
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch { /* không phải JSON */ }
    if (!res.ok) {
      const m = (data && data.error && data.error.message) || res.statusText || '';
      if (res.status === 401) throw new Error('Khóa API không đúng hoặc đã hết hạn (lỗi 401).');
      if (res.status === 429) throw new Error('Đã hết lượt dùng hoặc hỏi quá nhanh (lỗi 429). ' + m);
      if (res.status === 404) throw new Error('Không tìm thấy mô hình / địa chỉ máy chủ (lỗi 404). ' + m);
      throw new Error(`Lỗi ${res.status}: ${m}`);
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text) throw new Error('Trợ lý không trả lời, thử lại nhé.');
    return String(text).trim();
  }

  // Hiển thị chữ có định dạng đơn giản (in đậm, xuống dòng, gạch đầu dòng) – an toàn, không chèn HTML lạ
  function richText(text) {
    let h = escapeHtml(text);
    h = h.replace(/```([\s\S]*?)```/g, (m, c) => `<pre>${c.trim()}</pre>`);
    h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
    h = h.replace(/^\s*[-*•]\s+(.*)$/gm, '<span class="li">• $1</span>');
    h = h.replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1<i>$2</i>');
    h = h.replace(/^#{1,4}\s*(.*)$/gm, '<b>$1</b>');
    h = h.replace(/<\/span>\n/g, '</span>');
    return h.replace(/\n/g, '<br>');
  }

  function say(text, lang = 'en-US') {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = 0.85;
      const v = speechSynthesis.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith(lang.slice(0, 2)));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch { /* không hỗ trợ đọc */ }
  }

  function note(type, msg) {
    if (typeof Study !== 'undefined' && Study.note) Study.note(type, msg);
  }

  // ---------------------------------------------------------------
  //  🤖 Trợ lý AI – trò chuyện ngay trong màn hình học
  // ---------------------------------------------------------------
  function buildChat() {
    const wrap = el('div', { class: 'ai-chat' });
    const list = el('div', { class: 'ai-msgs' });
    const input = el('textarea', { class: 'ai-input', rows: '2', placeholder: 'Hỏi Cú Mèo về bài học… (Enter để gửi)' });
    const send = el('button', { class: 'btn btn-primary ai-send', title: 'Gửi' }, '➤');
    let busy = false;

    const bubble = (role, html) => {
      const b = el('div', { class: `ai-msg ${role}` },
        role === 'bot' ? el('span', { class: 'ai-av' }, '🦉') : null,
        el('div', { class: 'ai-bubble', html }));
      list.append(b);
      list.scrollTop = list.scrollHeight;
      return b;
    };
    const greet = () => {
      list.innerHTML = '';
      bubble('bot', `Chào ${escapeHtml(ctx.studentName || 'bạn')}! Mình là <b>Cú Mèo</b> 🦉. Bạn chưa hiểu chỗ nào trong bài${ctx.lessonTitle ? ` <b>“${escapeHtml(ctx.lessonTitle)}”</b>` : ''} thì hỏi mình nhé!`);
    };

    async function ask(q) {
      q = q.trim();
      if (!q || busy) return;
      busy = true;
      send.disabled = true;
      input.value = '';
      bubble('me', escapeHtml(q).replace(/\n/g, '<br>'));
      note('ai', 'Hỏi Trợ lý AI: ' + q.slice(0, 140));
      chatHistory.push({ role: 'user', content: q });
      const typing = bubble('bot', '<span class="typing"><i></i><i></i><i></i></span>');
      try {
        const reply = await askAI(chatHistory.slice(-12));
        chatHistory.push({ role: 'assistant', content: reply });
        typing.querySelector('.ai-bubble').innerHTML = richText(reply);
      } catch (e) {
        chatHistory.pop();
        typing.querySelector('.ai-bubble').innerHTML = '⚠️ ' + escapeHtml(e.message);
        typing.classList.add('err');
      } finally {
        busy = false;
        send.disabled = false;
        list.scrollTop = list.scrollHeight;
        input.focus();
      }
    }

    const chips = el('div', { class: 'ai-chips' },
      ['Giải thích lại bài học dễ hiểu hơn', 'Cho em một ví dụ', 'Đố em 1 câu về bài này', 'Em làm thế này đúng chưa?']
        .map(t => el('button', { onclick: () => (t.endsWith('chưa?') ? (input.value = t + ' ', input.focus()) : ask(t)) }, t)));
    send.addEventListener('click', () => ask(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input.value); }
    });
    wrap.append(list, chips, el('div', { class: 'ai-row' }, input, send),
      el('p', { class: 'muted tiny' }, '🔒 Câu hỏi được lưu vào nhật ký buổi học để thầy cô / bố mẹ xem.'));
    greet();
    wrap._reset = greet;
    wrap._focus = () => input.focus();
    wrap._mode = 'api';
    return wrap;
  }

  // ---------------------------------------------------------------
  //  🌐 Dịch bằng Trợ lý AI (không cần mở trang ngoài)
  // ---------------------------------------------------------------
  function buildAiTranslate() {
    const wrap = el('div', { class: 'translate' });
    const dir = el('select', { class: 'select' },
      el('option', { value: 'en-vi' }, 'Tiếng Anh → Tiếng Việt'),
      el('option', { value: 'vi-en' }, 'Tiếng Việt → Tiếng Anh'),
      el('option', { value: 'auto-vi' }, 'Tự nhận ngôn ngữ → Tiếng Việt'));
    const src = el('textarea', { class: 'notes-area tr-src', placeholder: 'Nhập từ hoặc câu cần dịch…' });
    const out = el('div', { class: 'tr-out muted' }, 'Bản dịch sẽ hiện ở đây.');
    const go = el('button', { class: 'btn btn-primary' }, '🌐 Dịch');
    const speakSrc = el('button', { class: 'btn btn-ghost', title: 'Nghe câu gốc' }, '🔊 Nghe');
    let last = '';
    go.addEventListener('click', async () => {
      const text = src.value.trim();
      if (!text) return;
      go.disabled = true;
      out.className = 'tr-out muted';
      out.textContent = '⏳ Đang dịch…';
      const target = dir.value.endsWith('en') ? 'tiếng Anh' : 'tiếng Việt';
      try {
        const r = await askAI([{ role: 'user', content: text }], {
          system: `Bạn là công cụ dịch cho học sinh. Dịch đoạn văn sang ${target}. Chỉ trả về bản dịch. Nếu đầu vào là MỘT từ đơn, trả về: bản dịch, rồi xuống dòng ghi loại từ và một câu ví dụ ngắn kèm nghĩa.`,
          maxTokens: 400
        });
        last = r;
        out.className = 'tr-out';
        out.innerHTML = richText(r);
        note('translate', 'Dịch: ' + text.slice(0, 80));
      } catch (e) {
        out.className = 'tr-out err';
        out.textContent = '⚠️ ' + e.message;
      } finally {
        go.disabled = false;
      }
    });
    speakSrc.addEventListener('click', () => {
      const en = dir.value === 'vi-en' ? last.split('\n')[0] : src.value;
      if (en.trim()) say(en, 'en-US');
    });
    wrap.append(dir, src, el('div', { class: 'row gap' }, go, speakSrc), out);
    wrap._mode = 'api';
    wrap._focus = () => src.focus();
    return wrap;
  }

  // ---------------------------------------------------------------
  //  Trang web nhúng (bản Electron: ChatGPT / Google Dịch ngay trong bảng công cụ)
  // ---------------------------------------------------------------
  function buildWebview(url) {
    const wrap = el('div', { class: 'tool-web' });
    const loading = el('div', { class: 'web-loading' }, '⏳ Đang tải…');
    const wv = document.createElement('webview');
    wv.setAttribute('src', url);
    wv.setAttribute('partition', 'persist:tools');
    wv.addEventListener('did-start-loading', () => loading.classList.remove('hidden'));
    wv.addEventListener('did-stop-loading', () => loading.classList.add('hidden'));
    wv.addEventListener('did-fail-load', (e) => {
      if (e.errorCode === -3) return; // bị hủy (chuyển trang) – bỏ qua
      loading.classList.remove('hidden');
      loading.textContent = '⚠️ Không tải được trang. Kiểm tra kết nối Internet.';
    });
    const bar = el('div', { class: 'web-bar' },
      el('button', { class: 'icon-btn', title: 'Quay lại', onclick: () => wv.canGoBack() && wv.goBack() }, '←'),
      el('button', { class: 'icon-btn', title: 'Tải lại', onclick: () => wv.reload() }, '⟳'),
      el('button', { class: 'icon-btn', title: 'Trang đầu', onclick: () => wv.loadURL(url) }, '⌂'),
      el('span', { class: 'muted small' }, new URL(url).hostname));
    wrap.append(bar, wv, loading);
    wrap._mode = 'webview';
    return wrap;
  }

  // Bản HTML: mở cửa sổ riêng (chỉ khi thầy cô cho phép trong Cài đặt)
  const popups = new Set();
  window.__toolPopupOpen = () => {
    for (const w of popups) if (w.closed) popups.delete(w);
    return popups.size > 0;
  };
  function buildPopup(url, label, icon) {
    const wrap = el('div', { class: 'tool-popup' });
    const status = el('p', { class: 'muted small' }, '');
    const open = () => {
      const w = 480;
      const h = Math.min(860, screen.availHeight - 40);
      const left = Math.max(0, screen.availWidth - w - 350);
      const win = window.open(url, 'sg_' + label, `popup=yes,width=${w},height=${h},left=${left},top=20`);
      if (!win) {
        status.textContent = '⚠️ Trình duyệt đang chặn cửa sổ bật lên. Hãy cho phép pop-up cho trang này rồi bấm lại.';
        return;
      }
      popups.add(win);
      note('tool', `Mở ${label} ở cửa sổ riêng`);
      win.focus();
      status.textContent = '✅ Đã mở bên cạnh. Dùng xong hãy đóng cửa sổ đó và bấm vào bài học để quay lại.';
    };
    wrap.append(
      el('div', { class: 'tool-popup-icon' }, icon),
      el('h3', {}, label),
      el('p', { class: 'muted' }, `${label} sẽ mở trong một cửa sổ nhỏ bên cạnh bài học.`),
      el('button', { class: 'btn btn-primary btn-xl', onclick: open }, `Mở ${label}`),
      status,
      el('p', { class: 'web-note' }, '💡 Muốn dùng ngay trong màn hình học (không cần mở cửa sổ ngoài): nhập khóa API ở ⚙️ Cài đặt → Trợ lý AI.'));
    wrap._closeAll = () => { for (const w of popups) try { w.close(); } catch { /* bỏ qua */ } popups.clear(); };
    wrap._mode = 'popup';
    return wrap;
  }

  // Khi chưa có khóa API: học sinh ghi câu hỏi lại để hỏi thầy cô / bố mẹ (lưu vào nhật ký buổi học)
  function buildAskTeacher() {
    const wrap = el('div', { class: 'ask-teacher' });
    const ta = el('textarea', { class: 'notes-area ask-input', placeholder: 'Em chưa hiểu chỗ nào? Viết câu hỏi vào đây…' });
    const list = el('div', { class: 'ask-list' });
    const send = el('button', { class: 'btn btn-primary' }, '📮 Gửi câu hỏi cho thầy cô / bố mẹ');
    send.addEventListener('click', () => {
      const q = ta.value.trim();
      if (!q) { ta.focus(); return; }
      note('question', 'Câu hỏi cho thầy cô: ' + q.slice(0, 300));
      list.prepend(el('div', { class: 'ask-item' }, '✅ ', q));
      ta.value = '';
      toast('📮 Đã lưu câu hỏi – thầy cô / bố mẹ sẽ thấy trong Lịch sử tập trung', 'success', 4000);
    });
    wrap.append(
      el('div', { class: 'ask-head' }, el('span', { class: 'ask-owl' }, '🦉'),
        el('div', {}, el('b', {}, 'Hỏi bài'),
          el('p', { class: 'muted small' }, 'Câu hỏi được lưu lại để thầy cô / bố mẹ giải đáp sau buổi học.'))),
      ta, send, list,
      el('p', { class: 'web-note small' }, '💡 Muốn Cú Mèo (AI) trả lời ngay: thầy cô / phụ huynh nhập khóa API trong ⚙️ Cài đặt → 🤖 Trợ lý AI.'));
    wrap._mode = 'none';
    wrap._focus = () => ta.focus();
    return wrap;
  }

  // Từ điển Anh – Việt nhỏ cho học sinh (dùng được không cần Internet)
  const DICT_RAW = `a|một;about|về;afternoon|buổi chiều;air|không khí;animal|con vật;answer|câu trả lời, trả lời;apple|quả táo;arm|cánh tay;art|mỹ thuật;ask|hỏi;aunt|cô, dì;autumn|mùa thu;baby|em bé;back|lưng, phía sau;bad|xấu, tệ;bag|cái cặp, cái túi;ball|quả bóng;banana|quả chuối;bathroom|phòng tắm;beautiful|đẹp;bed|cái giường;bedroom|phòng ngủ;big|to, lớn;bike|xe đạp;bird|con chim;black|màu đen;blue|màu xanh dương;board|cái bảng;boat|con thuyền;body|cơ thể;book|quyển sách;bookcase|tủ sách;box|cái hộp;boy|bạn trai, cậu bé;bread|bánh mì;breakfast|bữa sáng;brother|anh, em trai;brown|màu nâu;bus|xe buýt;buy|mua;cake|bánh ngọt;can|có thể;car|ô tô;cat|con mèo;chair|cái ghế;chicken|con gà, thịt gà;child|đứa trẻ;children|trẻ em;circle|hình tròn;city|thành phố;class|lớp học;classroom|phòng học;clean|sạch, lau dọn;clock|đồng hồ;close|đóng;cloud|đám mây;cloudy|nhiều mây;cold|lạnh;color|màu sắc;colour|màu sắc;come|đến;computer|máy tính;cook|nấu ăn;count|đếm;cow|con bò;cry|khóc;cup|cái cốc;cut|cắt;dance|nhảy múa;day|ngày;desk|bàn học;dinner|bữa tối;dog|con chó;doll|búp bê;door|cửa ra vào;draw|vẽ;dress|váy;drink|uống;duck|con vịt;ear|cái tai;easy|dễ;eat|ăn;egg|quả trứng;eight|số tám;elephant|con voi;English|tiếng Anh;eraser|cục tẩy;evening|buổi tối;eye|mắt;face|khuôn mặt;family|gia đình;farm|nông trại;fast|nhanh;father|bố;fish|con cá;five|số năm;floor|sàn nhà;flower|bông hoa;fly|bay;food|thức ăn;foot|bàn chân;football|bóng đá;four|số bốn;friend|bạn bè;fruit|hoa quả;garden|khu vườn;girl|bạn gái, cô bé;give|đưa cho;glass|cái cốc thủy tinh;go|đi;good|tốt, giỏi;grandfather|ông;grandmother|bà;grape|quả nho;green|màu xanh lá;hair|tóc;hand|bàn tay;happy|vui vẻ;hat|cái mũ;head|cái đầu;hello|xin chào;help|giúp đỡ;homework|bài tập về nhà;horse|con ngựa;hospital|bệnh viện;hot|nóng;house|ngôi nhà;hungry|đói;ice cream|kem;kitchen|nhà bếp;kite|con diều;know|biết;learn|học;leg|cái chân;lesson|bài học;library|thư viện;like|thích;lion|sư tử;listen|nghe;little|nhỏ bé;live|sống;long|dài;look|nhìn;love|yêu;lunch|bữa trưa;map|bản đồ;math|môn toán;maths|môn toán;milk|sữa;monkey|con khỉ;month|tháng;moon|mặt trăng;morning|buổi sáng;mother|mẹ;mouth|cái miệng;music|âm nhạc;name|tên;new|mới;nice|đẹp, tốt;night|ban đêm;nine|số chín;nose|cái mũi;notebook|quyển vở;number|con số;old|cũ, già;one|số một;open|mở;orange|quả cam, màu cam;park|công viên;pen|bút mực;pencil|bút chì;pencil case|hộp bút;picture|bức tranh;pig|con lợn;pink|màu hồng;plane|máy bay;play|chơi;please|làm ơn;purple|màu tím;question|câu hỏi;rabbit|con thỏ;rain|mưa;rainy|có mưa;read|đọc;red|màu đỏ;rice|cơm, gạo;river|dòng sông;room|căn phòng;ruler|thước kẻ;run|chạy;sad|buồn;school|trường học;science|môn khoa học;sea|biển;see|nhìn thấy;seven|số bảy;shirt|áo sơ mi;shoe|chiếc giày;short|ngắn, thấp;sing|hát;sister|chị, em gái;sit|ngồi;six|số sáu;sky|bầu trời;sleep|ngủ;slow|chậm;small|nhỏ;snow|tuyết;sorry|xin lỗi;speak|nói;spring|mùa xuân;square|hình vuông;stand|đứng;star|ngôi sao;student|học sinh;study|học bài;summer|mùa hè;sun|mặt trời;sunny|có nắng;swim|bơi;table|cái bàn;tall|cao;teacher|giáo viên;teeth|răng;ten|số mười;thank you|cảm ơn;three|số ba;tiger|con hổ;tired|mệt;today|hôm nay;tomorrow|ngày mai;tooth|cái răng;toy|đồ chơi;train|tàu hỏa;tree|cái cây;triangle|hình tam giác;two|số hai;umbrella|cái ô;uncle|chú, bác, cậu;vegetable|rau;Vietnamese|tiếng Việt;walk|đi bộ;wash|rửa;watch|xem, đồng hồ đeo tay;water|nước;weather|thời tiết;week|tuần;white|màu trắng;window|cửa sổ;windy|có gió;winter|mùa đông;write|viết;year|năm;yellow|màu vàng;yesterday|hôm qua;young|trẻ;zoo|sở thú;Monday|thứ Hai;Tuesday|thứ Ba;Wednesday|thứ Tư;Thursday|thứ Năm;Friday|thứ Sáu;Saturday|thứ Bảy;Sunday|Chủ nhật`;
  let DICT = null;
  const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  function dict() {
    if (!DICT) DICT = DICT_RAW.split(';').map(p => { const [en, vi] = p.split('|'); return { en, vi, fe: fold(en), fv: fold(vi) }; });
    return DICT;
  }

  function buildDictionary(extra = null) {
    const wrap = el('div', { class: 'translate dict' });
    const input = el('input', { class: 'input', placeholder: 'Gõ từ tiếng Anh hoặc tiếng Việt… (vd: apple, con mèo)' });
    const out = el('div', { class: 'dict-list' });
    const render = () => {
      const q = fold(input.value.trim());
      out.innerHTML = '';
      if (!q) {
        out.append(el('p', { class: 'muted small' }, `Từ điển nhỏ có ${dict().length} từ thường gặp ở tiểu học. Bấm 🔊 để nghe đọc.`));
        return;
      }
      const hits = dict().filter(w => w.fe.startsWith(q) || w.fv.includes(q) || w.fe.includes(q))
        .sort((a, b) => (b.fe.startsWith(q) - a.fe.startsWith(q)) || a.en.length - b.en.length)
        .slice(0, 30);
      if (!hits.length) {
        out.append(el('p', { class: 'muted' }, '🤔 Chưa có từ này trong từ điển nhỏ. Hãy ghi vào 📝 Ghi chú để hỏi thầy cô nhé.'));
        return;
      }
      for (const w of hits) {
        out.append(el('div', { class: 'dict-row' },
          el('button', { class: 'icon-btn', title: 'Nghe đọc', onclick: () => say(w.en, 'en-US') }, '🔊'),
          el('b', {}, w.en), el('span', {}, w.vi)));
      }
    };
    input.addEventListener('input', render);
    wrap.append(input, out);
    if (extra) wrap.append(extra);
    render();
    wrap._mode = settings().aiKey ? 'api' : (isWeb() ? (settings().allowToolPopup ? 'popup' : 'none') : 'webview');
    wrap._focus = () => input.focus();
    return wrap;
  }

  function buildAssistant() {
    const mode = webMode();
    if (mode === 'api') return buildChat();
    if (mode === 'webview') return buildWebview('https://chatgpt.com/');
    if (mode === 'popup') return buildPopup('https://chatgpt.com/', 'ChatGPT', '🤖');
    return buildAskTeacher();
  }

  function buildTranslate() {
    const mode = webMode();
    const url = 'https://translate.google.com/?sl=auto&tl=vi&op=translate';
    if (mode === 'api') return buildAiTranslate();
    if (mode === 'webview') return buildWebview(url);
    if (mode === 'popup') {
      const p = buildPopup(url, 'Google Dịch', '🌐');
      const d = buildDictionary(p);
      d._closeAll = p._closeAll;
      return d;
    }
    return buildDictionary();
  }

  // ---------------------------------------------------------------
  //  ✖️ Bảng cửu chương
  // ---------------------------------------------------------------
  function buildTimes() {
    const wrap = el('div', { class: 'times' });
    let n = 2, hide = false;
    const nums = el('div', { class: 'times-nums' });
    const table = el('div', { class: 'times-table' });
    const hideBtn = el('button', { class: 'btn btn-ghost' }, '🙈 Che kết quả để tự kiểm tra');
    const quizQ = el('b', {}, '');
    const quizIn = el('input', { class: 'input times-in', inputmode: 'numeric', placeholder: '?' });
    const quizOut = el('span', {}, '');
    let qa = 0, qb = 0;
    const newQuiz = () => {
      qa = n; qb = 1 + Math.floor(Math.random() * 10);
      quizQ.textContent = `${qa} × ${qb} = `;
      quizIn.value = '';
      quizOut.textContent = '';
    };
    const render = () => {
      nums.innerHTML = '';
      for (let k = 1; k <= 10; k++) {
        nums.append(el('button', { class: k === n ? 'on' : '', onclick: () => { n = k; render(); newQuiz(); } }, String(k)));
      }
      table.innerHTML = '';
      for (let k = 1; k <= 10; k++) {
        const res = el('span', { class: `times-res ${hide ? 'hid' : ''}`, title: hide ? 'Bấm để xem' : '' }, String(n * k));
        res.addEventListener('click', () => res.classList.remove('hid'));
        table.append(el('div', { class: 'times-row' }, el('span', {}, `${n} × ${k} =`), res));
      }
      hideBtn.textContent = hide ? '👀 Hiện tất cả kết quả' : '🙈 Che kết quả để tự kiểm tra';
    };
    hideBtn.addEventListener('click', () => { hide = !hide; render(); });
    const check = () => {
      if (!quizIn.value) return;
      if (Number(quizIn.value) === qa * qb) {
        quizOut.className = 'ok-text';
        quizOut.textContent = '✔ Đúng rồi!';
        setTimeout(newQuiz, 900);
      } else {
        quizOut.className = 'error-text';
        quizOut.textContent = '✘ Thử lại nhé';
      }
    };
    quizIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
    wrap.append(
      el('p', { class: 'muted small' }, 'Chọn bảng nhân:'), nums, table, hideBtn,
      el('div', { class: 'times-quiz' }, el('span', {}, '⚡ Đố nhanh: '), quizQ, quizIn,
        el('button', { class: 'btn btn-primary', onclick: check }, 'OK'), quizOut));
    render();
    newQuiz();
    return wrap;
  }

  // ---------------------------------------------------------------
  //  📏 Thước kẻ & 📐 Thước đo góc – nổi trên bài học, kéo để di chuyển, xoay được
  // ---------------------------------------------------------------
  function makeMovable(node, { originX, originY, x, y, onChange = () => {} }) {
    const state = { x, y, angle: 0 };
    node.style.transformOrigin = `${originX}px ${originY}px`;
    const apply = () => {
      node.style.transform = `translate(${state.x}px, ${state.y}px) rotate(${state.angle}deg)`;
      onChange(state);
    };
    // Vị trí tâm xoay trên màn hình
    const pivot = () => {
      const r = $('#overlayLayer').getBoundingClientRect();
      return { x: r.left + state.x + originX, y: r.top + state.y + originY };
    };
    node.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[data-nodrag]')) return;
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, ox = state.x, oy = state.y;
      const layer = $('#overlayLayer').getBoundingClientRect();
      const move = (ev) => {
        state.x = Math.max(-originX - 200, Math.min(layer.width - 40, ox + ev.clientX - sx));
        state.y = Math.max(-originY, Math.min(layer.height - 30, oy + ev.clientY - sy));
        apply();
      };
      const up = () => { node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); };
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', up);
    });
    const rotateHandle = (handle) => {
      handle.setAttribute('data-nodrag', '');
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handle.setPointerCapture(e.pointerId);
        const p = pivot();
        const a0 = Math.atan2(e.clientY - p.y, e.clientX - p.x) * 180 / Math.PI;
        const start = state.angle;
        const move = (ev) => {
          const a = Math.atan2(ev.clientY - p.y, ev.clientX - p.x) * 180 / Math.PI;
          let ang = start + (a - a0);
          ang = ((ang % 360) + 540) % 360 - 180;
          const snap = Math.round(ang / 15) * 15;
          if (Math.abs(ang - snap) < 2.5) ang = snap; // hít vào các góc 0°, 15°, 30°, 45°…
          state.angle = Math.round(ang * 10) / 10;
          apply();
        };
        const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
      });
    };
    const rotateBy = (d) => { state.angle = Math.round((state.angle + d) * 10) / 10; apply(); };
    const setAngle = (a) => { state.angle = a; apply(); };
    apply();
    return { state, rotateHandle, rotateBy, setAngle, apply };
  }

  function overlayButtons(ctrl, name) {
    return el('div', { class: 'ov-btns', 'data-nodrag': '' },
      el('button', { title: 'Xoay trái 15°', onclick: () => ctrl.rotateBy(-15) }, '⟲'),
      el('button', { title: 'Xoay phải 15°', onclick: () => ctrl.rotateBy(15) }, '⟳'),
      el('button', { title: 'Đặt thẳng lại', onclick: () => ctrl.setAngle(0) }, '0°'),
      el('button', { title: 'Cất đi', onclick: () => toggleOverlay(name) }, '✕'));
  }

  function makeRuler() {
    const MM = 96 / 25.4;              // 1 mm (đơn vị CSS) = 3,78 px
    const PAD = 5, LEN = 200, EXTRA = 26, H = 24;   // mm
    const W = PAD + LEN + EXTRA;
    const node = el('div', { class: 'ov ruler', style: { width: W * MM + 'px', height: H * MM + 'px' } });
    let ticks = '';
    for (let i = 0; i <= LEN; i++) {
      const len = i % 10 === 0 ? 7.5 : i % 5 === 0 ? 5 : 3;
      ticks += `<line x1="${PAD + i}" y1="0" x2="${PAD + i}" y2="${len}" stroke="#1F2A44" stroke-width="${i % 10 === 0 ? 0.32 : 0.2}"/>`;
      if (i % 10 === 0) ticks += `<text x="${PAD + i}" y="11.6" font-size="3.4" text-anchor="middle" font-weight="800" fill="#1F2A44">${i / 10}</text>`;
    }
    node.innerHTML = `<svg width="${W * MM}" height="${H * MM}" viewBox="0 0 ${W} ${H}">${ticks}
      <text x="${PAD + LEN / 2}" y="20" font-size="3" text-anchor="middle" fill="#5B6782" font-weight="700">cm · kéo để di chuyển · núm ↻ để xoay</text></svg>`;
    const angleTag = el('span', { class: 'ov-angle' }, '0°');
    const knob = el('div', { class: 'ov-knob', title: 'Kéo để xoay' }, '↻');
    const layer = $('#overlayLayer').getBoundingClientRect();
    const ctrl = makeMovable(node, {
      originX: PAD * MM, originY: 0,
      x: Math.max(10, (layer.width - W * MM) / 2), y: Math.max(20, layer.height * 0.35),
      onChange: (st) => { angleTag.textContent = `${Math.round(st.angle)}°`; }
    });
    ctrl.rotateHandle(knob);
    node.append(el('div', { class: 'ov-side', style: { left: (PAD + LEN + 1) * MM + 'px' } }, overlayButtons(ctrl, 'ruler'), knob, angleTag));
    return node;
  }

  function makeProtractor() {
    const R = 190, M = 26;               // bán kính (px), lề
    const W = 2 * R + 2 * M, H = R + M + 64;
    const cx = R + M, cy = R + M;
    const node = el('div', { class: 'ov protractor', style: { width: W + 'px', height: H + 'px' } });
    const pt = (deg, r) => [cx + r * Math.cos(deg * Math.PI / 180), cy - r * Math.sin(deg * Math.PI / 180)];
    let g = `<path d="M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy} Z" fill="rgba(79,107,237,.16)" stroke="#4F6BED" stroke-width="2"/>`;
    g += `<path d="M ${cx - R * 0.55} ${cy} A ${R * 0.55} ${R * 0.55} 0 0 1 ${cx + R * 0.55} ${cy}" fill="none" stroke="#4F6BED" stroke-width="1" opacity=".5"/>`;
    for (let d = 0; d <= 180; d++) {
      const len = d % 10 === 0 ? 16 : d % 5 === 0 ? 11 : 6;
      const [x1, y1] = pt(d, R);
      const [x2, y2] = pt(d, R - len);
      g += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1F2A44" stroke-width="${d % 10 === 0 ? 1.4 : 0.8}"/>`;
      if (d % 10 === 0) {
        const [tx, ty] = pt(d, R - 28);
        g += `<text x="${tx}" y="${ty + 4}" font-size="12" font-weight="900" text-anchor="middle" fill="#1F2A44">${d}</text>`;
        const [ix, iy] = pt(d, R - 46);
        g += `<text x="${ix}" y="${iy + 4}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#8E97AD">${180 - d}</text>`;
      }
    }
    g += `<line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="#1F2A44" stroke-width="1.6"/>`;
    g += `<line x1="${cx}" y1="${cy - 10}" x2="${cx}" y2="${cy + 10}" stroke="#1F2A44" stroke-width="1.6"/><circle cx="${cx}" cy="${cy}" r="3.5" fill="#EF4F4F"/>`;
    g += `<line id="pNeedle" x1="${cx}" y1="${cy}" x2="${cx + R + 14}" y2="${cy}" stroke="#EF4F4F" stroke-width="2.5"/>`;
    g += `<rect x="${M}" y="${cy}" width="${2 * R}" height="24" rx="6" fill="rgba(79,107,237,.16)" stroke="#4F6BED" stroke-width="2"/>`;
    g += `<text x="${cx}" y="${cy + 17}" font-size="11" text-anchor="middle" fill="#5B6782" font-weight="700">đặt chấm đỏ vào đỉnh góc</text>`;
    node.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g}</svg>`;
    const needleKnob = el('div', { class: 'ov-needle', title: 'Kéo kim đỏ để đo góc' });
    const reading = el('div', { class: 'ov-reading' }, '0°');
    const angleTag = el('span', { class: 'ov-angle' }, '0°');
    const knob = el('div', { class: 'ov-knob', title: 'Kéo để xoay thước' }, '↻');
    let needle = 0;
    const setNeedle = (deg) => {
      needle = Math.max(0, Math.min(180, deg));
      const [x2, y2] = pt(needle, R + 14);
      const line = node.querySelector('#pNeedle');
      line.setAttribute('x2', x2);
      line.setAttribute('y2', y2);
      needleKnob.style.left = x2 + 'px';
      needleKnob.style.top = y2 + 'px';
      reading.textContent = `${Math.round(needle)}°`;
    };
    const layer = $('#overlayLayer').getBoundingClientRect();
    const ctrl = makeMovable(node, {
      originX: cx, originY: cy,
      x: Math.max(10, (layer.width - W) / 2), y: Math.max(10, layer.height * 0.25),
      onChange: (st) => { angleTag.textContent = `thước xoay ${Math.round(st.angle)}°`; }
    });
    ctrl.rotateHandle(knob);
    needleKnob.setAttribute('data-nodrag', '');
    needleKnob.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      needleKnob.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = $('#overlayLayer').getBoundingClientRect();
        const px = r.left + ctrl.state.x + cx, py = r.top + ctrl.state.y + cy;
        const screenDeg = Math.atan2(-(ev.clientY - py), ev.clientX - px) * 180 / Math.PI;
        let local = screenDeg + ctrl.state.angle;          // đổi sang góc trên thước
        local = ((local % 360) + 360) % 360;
        if (local > 270) local = 0; else if (local > 180) local = 180;
        setNeedle(Math.round(local));
      };
      const up = () => { needleKnob.removeEventListener('pointermove', move); needleKnob.removeEventListener('pointerup', up); };
      needleKnob.addEventListener('pointermove', move);
      needleKnob.addEventListener('pointerup', up);
    });
    node.append(needleKnob, reading,
      el('div', { class: 'ov-side prot', style: { top: (cy + 30) + 'px' } }, overlayButtons(ctrl, 'protractor'), knob, angleTag));
    reading.style.left = cx + 'px';
    reading.style.top = (cy - R * 0.32) + 'px';
    setNeedle(60);
    return node;
  }

  function toggleOverlay(name) {
    if (overlays[name]) {
      overlays[name].remove();
      delete overlays[name];
    } else {
      overlays[name] = name === 'ruler' ? makeRuler() : makeProtractor();
      $('#overlayLayer').append(overlays[name]);
      note('tool', name === 'ruler' ? 'Dùng thước kẻ' : 'Dùng thước đo góc');
    }
    $$('#toolsGrid button[data-overlay]').forEach(b => b.classList.toggle('active', !!overlays[b.dataset.overlay]));
  }

  // ---------------------------------------------------------------
  //  Máy tính cầm tay (tự tính biểu thức, không dùng eval)
  // ---------------------------------------------------------------
  function evaluate(expr) {
    const src = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'p').replace(/√/g, 'r');
    let i = 0;
    const peek = () => src[i];
    const skip = () => { while (src[i] === ' ') i++; };
    function parseExpr() {
      let v = parseTerm();
      for (;;) {
        skip();
        if (peek() === '+') { i++; v += parseTerm(); }
        else if (peek() === '-') { i++; v -= parseTerm(); }
        else return v;
      }
    }
    function parseTerm() {
      let v = parseFactor();
      for (;;) {
        skip();
        if (peek() === '*') { i++; v *= parseFactor(); }
        else if (peek() === '/') {
          i++;
          const d = parseFactor();
          if (d === 0) throw new Error('Không chia được cho 0');
          v /= d;
        } else if (/[(pr\d.]/.test(peek() || '')) {
          v *= parseFactor(); // nhân ngầm: 2π, 3(4+1), 2√9
        } else return v;
      }
    }
    function parseFactor() {
      let base = parseUnary();
      skip();
      if (peek() === '^') { i++; return Math.pow(base, parseFactor()); }
      return base;
    }
    function parseUnary() {
      skip();
      if (peek() === '-') { i++; return -parseUnary(); }
      if (peek() === '+') { i++; return parseUnary(); }
      return parsePostfix();
    }
    function parsePostfix() {
      let v = parsePrimary();
      skip();
      while (peek() === '%' || peek() === '²') {
        v = peek() === '%' ? v / 100 : v * v;
        i++;
        skip();
      }
      return v;
    }
    function parsePrimary() {
      skip();
      const c = peek();
      if (c === '(') {
        i++;
        const v = parseExpr();
        skip();
        if (peek() !== ')') throw new Error('Thiếu dấu )');
        i++;
        return v;
      }
      if (c === 'p') { i++; return Math.PI; }
      if (c === 'r') {
        i++;
        const v = parsePrimary();
        if (v < 0) throw new Error('Không lấy căn số âm');
        return Math.sqrt(v);
      }
      const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i)) || /^\d+\.?/.exec(src.slice(i));
      if (!m) throw new Error('Biểu thức sai');
      i += m[0].length;
      return parseFloat(m[0]);
    }
    const v = parseExpr();
    skip();
    if (i < src.length) throw new Error('Biểu thức sai');
    if (!isFinite(v)) throw new Error('Kết quả quá lớn');
    return Math.round(v * 1e10) / 1e10;
  }

  function buildCalc() {
    const wrap = el('div', { class: 'calc', tabindex: '0' });
    const hist = el('div', { class: 'calc-hist' });
    const expr = el('div', { class: 'calc-expr' }, '');
    const out = el('div', { class: 'calc-out' }, '0');
    let s = '';
    let justDone = false;
    const render = () => { expr.textContent = s || ' '; };
    const press = (k) => {
      if (k === 'C') { s = ''; out.textContent = '0'; render(); return; }
      if (k === '⌫') { s = s.slice(0, -1); render(); return; }
      if (k === '=') {
        if (!s) return;
        try {
          const v = evaluate(s);
          const line = el('div', {}, `${s} = `, el('b', {}, String(v)));
          hist.prepend(line);
          while (hist.children.length > 6) hist.lastChild.remove();
          out.textContent = String(v);
          s = String(v);
          justDone = true;
        } catch (e) {
          out.textContent = e.message;
        }
        render();
        return;
      }
      if (justDone && /[\d.(π√]/.test(k)) s = '';
      justDone = false;
      s += k === 'x²' ? '²' : k === '√' ? '√' : k;
      render();
    };
    const keys = [
      ['C', '⌫', '(', ')', '÷'],
      ['√', '7', '8', '9', '×'],
      ['x²', '4', '5', '6', '−'],
      ['^', '1', '2', '3', '+'],
      ['π', '%', '0', '.', '=']
    ];
    const grid = el('div', { class: 'calc-keys' },
      keys.flat().map(k => el('button', {
        class: `ck ${/[÷×−+=]/.test(k) ? 'op' : ''} ${k === '=' ? 'eq' : ''} ${['C', '⌫'].includes(k) ? 'fn' : ''}`,
        onclick: () => { press(k); wrap.focus(); }
      }, k)));
    wrap.addEventListener('keydown', (e) => {
      const map = { '*': '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: '⌫', Escape: 'C', Delete: 'C' };
      const k = map[e.key] || e.key;
      if (/^[\d.+()%^]$/.test(k) || ['×', '÷', '−', '=', '⌫', 'C'].includes(k)) {
        e.preventDefault();
        press(k);
      }
    });
    wrap.append(hist, el('div', { class: 'calc-screen' }, expr, out), grid,
      el('p', { class: 'muted small' }, 'Có thể gõ phím trực tiếp: 0-9 + - * / ( ) ^ % Enter'));
    return wrap;
  }

  // ---------------------------------------------------------------
  //  Ghi chú (lưu theo học sinh + bài học)
  // ---------------------------------------------------------------
  function buildNotes() {
    const wrap = el('div', { class: 'notes' });
    const ta = el('textarea', { class: 'notes-area', placeholder: 'Ghi lại những ý chính của bài học…' });
    const status = el('small', { class: 'muted' }, '');
    let timer = null;
    ta.addEventListener('input', () => {
      status.textContent = 'Đang lưu…';
      clearTimeout(timer);
      timer = setTimeout(async () => {
        App.db.notes[noteKey()] = ta.value;
        await App.saveDb();
        status.textContent = '✔ Đã lưu ' + fmtTime(Date.now());
      }, 600);
    });
    wrap.append(ta, status);
    wrap._ta = ta;
    wrap._status = status;
    return wrap;
  }
  const noteKey = () => `${ctx.studentId}__${ctx.lessonId}`;
  function loadNotes() {
    if (!panes.notes) return;
    panes.notes._ta.value = App.db.notes[noteKey()] || '';
    panes.notes._status.textContent = '';
  }

  // ---------------------------------------------------------------
  //  Bảng nháp (vẽ / tính nháp)
  // ---------------------------------------------------------------
  function buildDraw() {
    const wrap = el('div', { class: 'draw' });
    const canvas = el('canvas', { class: 'draw-canvas' });
    const g = canvas.getContext('2d');
    let color = '#1F2A44', size = 3, erasing = false, drawing = false, last = null;

    const setPen = (c, btn) => {
      color = c; erasing = false;
      $$('.draw-tools button', wrap).forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    };
    const tools = el('div', { class: 'draw-tools' },
      ['#1F2A44', '#EF4F4F', '#4F6BED', '#2BB673'].map((c, idx) => {
        const b = el('button', { class: `swatch ${idx === 0 ? 'active' : ''}`, style: { background: c } });
        b.addEventListener('click', () => setPen(c, b));
        return b;
      }),
      (() => {
        const b = el('button', { class: 'eraser' }, '🧽 Tẩy');
        b.addEventListener('click', () => {
          erasing = true;
          $$('.draw-tools button', wrap).forEach(x => x.classList.remove('active'));
          b.classList.add('active');
        });
        return b;
      })(),
      el('button', { class: 'clear', onclick: () => clear() }, '🗑️ Xóa hết'));

    function resize() {
      requestAnimationFrame(() => {
        const r = canvas.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const ratio = window.devicePixelRatio || 1;
        const old = document.createElement('canvas');
        old.width = canvas.width; old.height = canvas.height;
        if (canvas.width) old.getContext('2d').drawImage(canvas, 0, 0);
        canvas.width = Math.round(r.width * ratio);
        canvas.height = Math.round(r.height * ratio);
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, r.width, r.height);
        if (old.width) g.drawImage(old, 0, 0, old.width / ratio, old.height / ratio);
      });
    }
    function clear() {
      const r = canvas.getBoundingClientRect();
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, r.width, r.height);
    }
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    canvas.addEventListener('pointerdown', (e) => {
      drawing = true; last = pos(e);
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      g.strokeStyle = erasing ? '#ffffff' : color;
      g.lineWidth = erasing ? 22 : size;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(last.x, last.y);
      g.lineTo(p.x, p.y);
      g.stroke();
      last = p;
    });
    const stop = () => { drawing = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointerleave', stop);
    new ResizeObserver(resize).observe(canvas);

    wrap.append(tools, canvas);
    wrap._resize = resize;
    wrap._clear = clear;
    return wrap;
  }

  // ---------------------------------------------------------------
  //  Hẹn giờ (đếm ngược)
  // ---------------------------------------------------------------
  function buildTimer() {
    const wrap = el('div', { class: 'timer' });
    const display = el('div', { class: 'timer-display' }, '00:00');
    let remain = 0, handle = null;
    const render = () => { display.textContent = fmtClock(remain); };
    const start = (min) => {
      remain = min * 60;
      render();
      clearInterval(handle);
      handle = setInterval(() => {
        remain--;
        render();
        if (remain <= 0) {
          clearInterval(handle);
          beep(880, 220, 3);
          toast('⏰ Hết giờ rồi!', 'warn', 5000);
        }
      }, 1000);
    };
    const presets = el('div', { class: 'timer-presets' },
      [5, 10, 15, 25, 45].map(m => el('button', { class: 'btn btn-ghost', onclick: () => start(m) }, `${m} phút`)));
    const stopBtn = el('button', {
      class: 'btn btn-danger', onclick: () => { clearInterval(handle); remain = 0; render(); }
    }, '⏹ Dừng');
    wrap.append(display, presets, stopBtn,
      el('p', { class: 'muted small' }, 'Dùng để tự đặt thời gian làm bài tập hoặc ôn bài.'));
    return wrap;
  }

  const BUILDERS = {
    chatgpt: buildAssistant,
    translate: buildTranslate,
    calc: buildCalc,
    times: buildTimes,
    notes: buildNotes,
    draw: buildDraw,
    timer: buildTimer
  };

  return { init, open, close, reset, setContext, evaluate, askAI, toggleOverlay };
})();
