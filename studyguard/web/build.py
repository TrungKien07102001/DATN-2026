# Tạo bản 1 file HTML (StudyGuard.html) chạy trực tiếp trên trình duyệt
# từ mã nguồn bản Electron. Chạy: python web/build.py
import base64
import json
import mimetypes
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
OUT = os.path.join(ROOT, 'StudyGuard.html')
FACEAPI_CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js'


def read(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return f.read()


def patch(text, old, new, name):
    if old not in text:
        raise SystemExit(f'Không tìm thấy đoạn cần sửa trong {name}: {old[:70]!r}')
    return text.replace(old, new, 1)


# face.js / tools.js / study.js / app.js dùng chung cho cả 2 bản (tự nhận biết bản HTML qua window.api.isWeb)
face = read(SRC, 'js', 'face.js')
tools = read(SRC, 'js', 'tools.js')
study = read(SRC, 'js', 'study.js')
app = read(SRC, 'js', 'app.js')

# ---------------- utils.js: không thay đổi ----------------
utils = read(SRC, 'js', 'utils.js')

# ---------------- CSS ----------------
css = read(SRC, 'css', 'styles.css')

# ---------------- HTML ----------------
html = read(SRC, 'index.html')
html = patch(html, '<link rel="stylesheet" href="css/styles.css">', '<style>\n' + css + '\n</style>', 'index.html')
html = patch(html, '<button id="btnQuit" class="btn btn-danger">', '<button id="btnQuit" class="btn btn-danger hidden">', 'index.html')

scripts_start = html.index('<script src="js/fetch-shim.js"></script>')
scripts_end = html.index('</body>')
inline = lambda code: '<script>\n' + code + '\n</script>\n'

# ---------------- Bài học mẫu nhúng thẳng vào file HTML ----------------
MIME = {'webm': 'video/webm', 'mp4': 'video/mp4', 'html': 'text/html', 'htm': 'text/html', 'pdf': 'application/pdf',
        'mp3': 'audio/mpeg', 'png': 'image/png', 'jpg': 'image/jpeg', 'txt': 'text/plain'}
samples = []
sample_dir = os.path.join(ROOT, 'bai-hoc-mau')
for l in json.load(open(os.path.join(sample_dir, 'lessons.json'), encoding='utf-8')):
    p = os.path.join(sample_dir, l['file'])
    data = open(p, 'rb').read()
    ext = l['file'].rsplit('.', 1)[-1].lower()
    samples.append({'key': l['key'], 'title': l['title'], 'icon': l.get('icon', ''), 'subject': l.get('subject', ''),
                    'ext': ext, 'mime': MIME.get(ext) or mimetypes.guess_type(p)[0] or 'application/octet-stream',
                    'size': len(data), 'data': base64.b64encode(data).decode()})
samples_js = 'window.__BUILTIN_LESSONS = ' + json.dumps(samples, ensure_ascii=False) + ';'
html = (html[:scripts_start]
        + f'<script src="{FACEAPI_CDN}"></script>\n'
        + inline(samples_js)
        + inline(read(ROOT, 'web', 'web-api.js'))
        + inline(utils) + inline(face) + inline(tools) + inline(study) + inline(app)
        + html[scripts_end:])

assert 'src="js/' not in html and 'href="css/' not in html and 'src="../node_modules' not in html
with open(OUT, 'w', encoding='utf-8') as f:
    f.write(html)
print('Đã tạo', OUT, f'({len(html) // 1024} KB, {len(samples)} bài học mẫu)')
