# 🦉 StudyGuard – Ứng dụng tự học có điểm danh khuôn mặt & đánh giá sự tập trung

Ứng dụng cho **trẻ nhỏ, học sinh, sinh viên tự học** trên máy tính:

- Điểm danh bằng **khuôn mặt** (đăng ký 1 lần).
- Khi học, màn hình **bị khóa**, camera ở **góc trên bên phải** kiểm tra liên tục: đúng người không, có tập trung không, có **ngủ gật** không.
- Vắng mặt / sai người / tắt camera / ngủ gật / rời màn hình → bài học **tạm dừng**, bấm **Tiếp tục** để học tiếp.
- Dưới camera có **công cụ học tập**: Hỏi bài (AI), máy tính cầm tay, thước kẻ, thước đo góc, bảng cửu chương, từ điển, ghi chú, bảng nháp, hẹn giờ.
- Mọi buổi học được **lưu lại mức độ tập trung** để thầy cô / phụ huynh xem, xuất Excel.

Có **2 cách dùng**:

| | Bản 1 file HTML (`StudyGuard.html`) | Bản cài đặt (VS Code / Electron) |
|---|---|---|
| Cách mở | Bấm đúp file, mở bằng **Chrome** hoặc **Edge** (hoặc Live Server trong VS Code) | Bấm đúp **`CAI-DAT-VA-CHAY.bat`** (hoặc `npm install` rồi `npm start`) |
| Cài đặt | Không cần | Cần Node.js, cài 1 lần |
| Khóa màn hình | Toàn màn hình + khóa bàn phím | Chế độ kiosk, khóa chặt hơn |
| Lưu dữ liệu | Thư mục `du-lieu-studyguard` bạn chọn | `%APPDATA%\StudyGuard\StudyGuardData` |

---

## 🚀 Bắt đầu nhanh (bản HTML)

1. Bấm đúp **`StudyGuard.html`** → mở bằng **Google Chrome** hoặc **Microsoft Edge**. Lần đầu cần **Internet**.
2. **Chọn nơi lưu dữ liệu** → bấm *📂 Chọn thư mục lưu dữ liệu* → chọn thư mục **`studyguard`** (nơi có file StudyGuard.html). Ứng dụng tự tạo thư mục con **`du-lieu-studyguard`**.
3. **Tạo mã PIN** cho thầy cô / phụ huynh (4–8 chữ số, đừng cho học sinh biết).
4. Cho phép dùng **camera** khi trình duyệt hỏi.
5. Thầy cô / phụ huynh: Trang chủ → *➕ Đăng ký học sinh mới* (nhập PIN) → chụp 5 tư thế.
6. Học sinh: nhìn camera → *📸 Điểm danh* → *📚 Bài học* → **▶ Học**.

> Những lần sau, trình duyệt có thể hỏi lại quyền mở thư mục: bấm **🔓 Mở dữ liệu** → chọn **“Cho phép”** (nên chọn *“Cho phép mỗi lần truy cập”* để không phải hỏi lại).

## 🚀 Bắt đầu nhanh (bản cài đặt – VS Code)

1. Cài **Node.js bản LTS**: https://nodejs.org
2. Giải nén, bấm đúp **`CAI-DAT-VA-CHAY.bat`**. Lần đầu nó tự cài thư viện (**chỉ 1 lần**, 3–10 phút; mạng chậm thì tự thử máy chủ dự phòng), các lần sau mở ngay.
3. Hoặc trong VS Code: *Terminal → New Terminal* → `npm install` (1 lần) → `npm start` (hoặc bấm **F5**).

---

## 💾 Dữ liệu được lưu ở đâu?

**Bản HTML** – trong thư mục bạn chọn ở lần đầu:

```
studyguard/
├── StudyGuard.html
└── du-lieu-studyguard/          ← TẤT CẢ dữ liệu nằm ở đây
    ├── db.json                  học sinh (mẫu khuôn mặt), danh sách bài học, điểm danh, tiến độ, ghi chú, cài đặt, mã PIN
    ├── sessions.json            lịch sử từng buổi học & mức độ tập trung
    ├── bai-hoc/                 video, PDF, bài giảng mà thầy cô / phụ huynh đã thêm
    ├── sao-luu/                 bản sao lưu tự động mỗi ngày (giữ 10 ngày)
    └── DOC-TOI.txt
```

- **Mở bằng trình duyệt khác** (Chrome → Edge, hoặc mở bằng Live Server): ở màn hình *Chọn nơi lưu dữ liệu*, chọn lại **đúng thư mục `studyguard`** (hoặc `du-lieu-studyguard`) → toàn bộ học sinh, bài học, lịch sử hiện ra như cũ.
- Dữ liệu cũ từng lưu trong trình duyệt sẽ **tự chuyển** sang thư mục khi bạn chọn thư mục lần đầu.
- Đổi thư mục: **⚙️ Cài đặt → 💾 Nơi lưu dữ liệu → 📂 Đổi thư mục**.
- Mang sang máy khác: chép cả thư mục `studyguard` (có `du-lieu-studyguard`) sang, mở file HTML và chọn lại thư mục.

**Bản cài đặt** – `C:\Users\<tên>\AppData\Roaming\StudyGuard\StudyGuardData\` (có nút *📂 Mở thư mục dữ liệu* trong Cài đặt), cấu trúc giống như trên.

> Ứng dụng chỉ lưu **mẫu khuôn mặt dạng dãy số** và vài ảnh nhỏ (lúc điểm danh, lúc vi phạm) – không lưu video camera. Không gửi ảnh đi đâu.

---

## 📚 Bài học

- Có sẵn **6 bài học mẫu**: 🎬 Toán 2 – Bảng nhân 2 (video), 📏 Toán 3 – Đo độ dài, 🍕 Toán 4 – Phân số, 📐 Toán 4 – Góc, 🐾 Tiếng Anh 3 – Animals, 💧 Khoa học 4 – Vòng tuần hoàn của nước.
- **Chỉ thầy cô / phụ huynh** mới thêm, đổi tên, xóa bài học được (phải nhập **mã PIN**). Học sinh chỉ bấm **▶ Học**.
- Thêm bài: *📚 Bài học → 🔐 ➕ Thêm bài học* → nhập PIN → chọn file (MP4, WebM, MP3, PDF, ảnh, HTML, TXT). File được **chép vào thư mục `bai-hoc/`** trong thư mục dữ liệu, nên xóa / di chuyển file gốc cũng không sao. Dòng *📁 Bài học thêm vào được lưu tại…* ở đầu trang Bài học cho biết vị trí.
- Video tự học tiếp từ chỗ đã dừng và không cho tua qua phần chưa xem.

## 🧰 Công cụ dưới camera

Bấm một công cụ → bảng công cụ mở **ngay dưới camera** (cột phải rộng ra, không che bài học). Bấm lại hoặc ✕ để đóng, ⤢ để mở rộng.

| Công cụ | Ghi chú |
|---|---|
| 🤖 Hỏi bài | Có khóa API (⚙️ Cài đặt → 🤖 Trợ lý AI): Cú Mèo trả lời ngay, gợi ý từng bước. Chưa có khóa: học sinh **ghi câu hỏi gửi thầy cô / bố mẹ** (xem trong Lịch sử). Bản cài đặt chưa có khóa thì mở trang chatgpt.com ngay trong bảng. |
| 🧮 Máy tính | Có √, x², ^, %, π, gõ phím được |
| 📏 Thước kẻ | Nổi trên bài học, kéo để di chuyển, núm ↻ để xoay |
| 📐 Thước đo góc | Đặt chấm đỏ vào đỉnh góc, kéo kim đỏ để đọc số độ |
| ✖️ Cửu chương | Che kết quả để tự kiểm tra, đố nhanh |
| 🌐 Dịch / Từ điển | Từ điển Anh – Việt ~250 từ, có nghe đọc (không cần mạng). Có khóa API thì dịch câu bằng AI. |
| 📝 Ghi chú · ✏️ Bảng nháp · ⏰ Hẹn giờ | Ghi chú lưu theo từng bài học |

## 🔒 Khóa màn hình & ⏸️ Tạm dừng

- Khi học: toàn màn hình, chặn Alt+Tab, phím Windows, Esc, Ctrl+W… (bản HTML dùng *khóa bàn phím* của Chrome/Edge; bản cài đặt dùng chế độ kiosk). Cố thoát ra → bài học **tạm dừng** và ghi vào nhật ký.
- **⏸️ Tạm dừng** = nghỉ giải lao: bài dừng lại, thời gian nghỉ không bị tính là mất tập trung, **màn hình vẫn khóa** (không có nút mở khóa – trẻ không thoát ra xem phim được). Muốn thoát hẳn: *🏁 Kết thúc* → thầy cô / phụ huynh nhập PIN.
- `Ctrl + Alt + Del` là phím của Windows, không phần mềm nào chặn được. Bản HTML: giữ Esc vài giây vẫn thoát được toàn màn hình – khi đó bài tự tạm dừng và ghi nhật ký. Cần khóa tuyệt đối thì dùng thêm **Windows Assigned Access (Kiosk)** hoặc **Microsoft Family Safety**.

## 👁️ Camera theo dõi những gì?

Phiên bản này dùng **MediaPipe Face Landmarker** (tải từ Internet lần đầu) để nhận biết **mắt nhắm / mở** chính xác, cùng với face-api để nhận ra đúng học sinh.

| Tình huống | Xử lý |
|---|---|
| ✅ Đúng học sinh, nhìn vào màn hình, mắt mở | Tính là **tập trung** |
| 👀 Quay đầu / cúi / ngẩng nhiều | Nhắc sau 6 giây, **tạm dừng** sau 20 giây |
| 😴 **Nhắm mắt (ngủ gật)** | Nhắm quá **3 giây**: chuông + chữ đỏ *“Bạn buồn ngủ à?”*; quá **10 giây**: **tạm dừng** |
| 🙈 Không thấy mặt | Tạm dừng sau 4 giây |
| 📷 Tắt / che camera | Tạm dừng sau 2,5 giây |
| 🚫 Người khác ngồi vào | Tạm dừng ngay + chụp ảnh làm bằng chứng |
| 🖼️ Không chớp mắt **và** không cử động trong 60 giây (nghi dùng ảnh) | Tạm dừng, cần xác minh người thật |

**Bấm ▶ Tiếp tục học** → hệ thống nhận diện lại khuôn mặt. Nếu đang cần xác minh người thật: **chớp mắt** *hoặc* **quay đầu sang trái – phải** (dòng chữ xanh hướng dẫn trực tiếp: *✅ Đã nhận ra bạn · 👉 Hãy chớp mắt hoặc quay đầu…*). Nếu vẫn không qua được (camera mờ, thiếu sáng…), sẽ hiện nút **🔐 Thầy cô / bố mẹ cho học tiếp** – nhập PIN là học tiếp được, **không bao giờ bị kẹt**.

Các ngưỡng chỉnh trong **⚙️ Cài đặt → 🎯 Kiểm soát khi học** (độ chặt so khớp mặt, số giây vắng mặt, mất tập trung, ngủ gật, chống ảnh chụp…).

**Điểm tập trung (%) = thời gian tập trung ÷ thời gian học thực tế × 100** (không tính lúc tạm dừng). ≥80%: 🌟 Rất tập trung · 65–79%: Tốt · 50–64%: Khá · 35–49%: Chưa tập trung · <35%: Rất kém.

## 🔐 Mã PIN

- Tạo ở **lần mở đầu tiên** (hoặc sau khi reset). Ứng dụng **không bao giờ hiện mã PIN** ra màn hình.
- Cần PIN để: vào Cài đặt, đăng ký khuôn mặt, thêm / đổi tên / xóa bài học, kết thúc bài sớm, cho học tiếp khi bị kẹt.
- Đổi PIN: ⚙️ Cài đặt → 🔐 Mã PIN. **Quên PIN**: trong hộp nhập PIN bấm *“Quên mã PIN? Reset lại từ đầu”* (xóa toàn bộ dữ liệu, rồi tạo PIN mới).

---

## 📁 Cấu trúc mã nguồn

```
studyguard/
├── StudyGuard.html        # Bản 1 file (tạo từ src/ bằng: python web/build.py)
├── CAI-DAT-VA-CHAY.bat    # Windows: cài 1 lần + chạy bản cài đặt
├── main.js / preload.js   # Electron: cửa sổ, khóa màn hình, lưu dữ liệu
├── bai-hoc-mau/           # 6 bài học mẫu + lessons.json
├── web/                   # web-api.js (lưu thư mục / khóa màn hình cho bản HTML), build.py
└── src/
    ├── index.html, css/styles.css
    └── js/
        ├── face.js    # camera, face-api (nhận người), MediaPipe (mắt nhắm/mở, hướng đầu)
        ├── study.js   # buổi học: tập trung, ngủ gật, chống ảnh chụp, tạm dừng, tiếp tục
        ├── tools.js   # công cụ học tập
        ├── app.js     # điểm danh, đăng ký, bài học, lịch sử, cài đặt, PIN, nơi lưu dữ liệu
        └── utils.js   # hỗ trợ các thao tác như truy vấn và tạo phần tử HTML, định dạng thời gian, xử lý chuỗi, tạo mã định danh, hiển thị thông báo, phát âm thanh cảnh báo và xây dựng các hộp thoại tương tác với người dùng
```

## 🛠️ Xử lý lỗi thường gặp

| Lỗi | Cách sửa |
|---|---|
| Không mở được camera | Đóng Zoom / Meet / app Camera; Windows: Settings → Privacy → Camera → bật cho ứng dụng / trình duyệt; trên thanh địa chỉ bấm biểu tượng camera → Cho phép |
| Mở trình duyệt khác thấy trống | Ở màn hình *Chọn nơi lưu dữ liệu* chọn lại đúng thư mục `studyguard` / `du-lieu-studyguard` |
| Không chọn được thư mục khi mở file trực tiếp | Chọn thư mục khác (Documents…), hoặc mở bằng **Live Server** trong VS Code |
| Hay nhận nhầm / không nhận ra người | Đăng ký lại khuôn mặt nơi đủ sáng; chỉnh *Độ chặt khi so khớp* (0.45 chặt hơn, 0.55 dễ hơn) |
| Cài đặt báo bộ nhận biết mắt ở *“chế độ dự phòng”* | Không tải được MediaPipe (mất mạng). Kiểm tra Internet rồi mở lại; trong lúc đó xác minh người thật bằng cách **quay đầu** |
| `npm install` lỗi / chậm | Bấm đúp `CAI-DAT-VA-CHAY.bat` (tự dùng máy chủ dự phòng), hoặc dùng bản HTML |
| Quên mã PIN | Hộp nhập PIN → *Quên mã PIN? Reset lại từ đầu* |
