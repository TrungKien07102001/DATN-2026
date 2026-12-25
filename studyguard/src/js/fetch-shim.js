// Chromium không cho fetch() đọc file:// nên mô hình nhận diện khuôn mặt
// (nằm trong node_modules) được đọc qua tiến trình chính.
// File này PHẢI được nạp trước face-api.js.
(function () {
  const originalFetch = window.fetch.bind(window);

  window.fetch = async function (input, init) {
    const raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    let url;
    try {
      url = new URL(raw, window.location.href);
    } catch {
      return originalFetch(input, init);
    }

    if (url.protocol === 'file:') {
      const data = await window.api.readModel(url.href);
      if (!data) return new Response(null, { status: 404, statusText: 'Not Found' });
      const type = url.pathname.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      return new Response(data, { status: 200, headers: { 'Content-Type': type } });
    }
    return originalFetch(input, init);
  };
})();
