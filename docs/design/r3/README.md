# Nexus Virtual Library · Bản thiết kế chờ duyệt

Ngày 29/12/2026 · Chỉ thiết kế · Nền tảng R2 tại `2c9da58`

## Trải nghiệm đã thống nhất

Giữ landing hiện tại. Sau đăng nhập, người học có thể đi trong một thư viện ấm áp, nhìn thấy những người đang đi và đang ngồi, tìm bạn, tìm bàn theo môn và ngồi học cùng nhau. Người học tự chọn hình dáng avatar và trang trí góc học tập. Việc tìm bạn phải tôn trọng quyền riêng tư và thời gian tập trung.

Hai concept đã xem là [sảnh](hall.png) và [bàn học](table.png). Đây là ảnh tham khảo. Chất lượng WebGL cần được đo trên thiết bị thật sau khi được duyệt.

## Quyết định và phạm vi

- Dùng Colyseus cho người đi lại trong thư viện và LiveKit cho media ngay từ phiên bản đầu. Phòng học hiện có vẫn quản lý quyền, chat, thời gian học và tiến độ.
- Thiết kế cho 100 người đồng thời trên toàn hệ thống. Phải kiểm tra riêng trường hợp mọi người cùng vào một sảnh và trường hợp nhiều bàn gọi video cùng lúc.
- Cache giảm tải cho PostgreSQL. Không cấp quyền từ dữ liệu đã cũ. Không báo lưu thành công khi dữ liệu chưa được ghi bền vững.
- Ưu tiên giữ phiên học khi cảnh 3D gián đoạn. Người dùng phải biết thao tác nào bị tạm dừng, dữ liệu nào đã lưu và cách tiếp tục học.

## Bản trải nghiệm để xem trước

[Từ cửa thư viện đến buổi học](experience.md) gồm bố cục desktop và điện thoại, tìm bạn, giữ chỗ và gọi video. Trong ảnh mẫu, nhãn “3/6 seats” chỉ minh họa. Bản đề xuất dùng “3 online · up to 6” vì người mất kết nối tạm thời vẫn có thể giữ ghế.

## Quyết định vòng hai

- [Colyseus và LiveKit](multiplayer.md) cho 100 người toàn hệ thống. Mỗi tài khoản một ghế và một tab media. Hoãn ngoại lệ host. Bốn camera và một màn hình mỗi bàn là cấu hình đề xuất.
- Vị trí bàn mặc định Public, Private ẩn liên kết cá nhân. Phòng riêng luôn được ưu tiên. Công khai vị trí không cấp quyền xem media.
- Watch chỉ dành cho phòng công khai cho phép xem trước. Người xem nghe và xem ẩn danh với người trong bàn, không phát. Hiển thị tổng số người xem và cảnh báo trước khi bật thiết bị. Cần duyệt việc cho xem màn hình, số người xem tối đa và mặc định preview của phòng cũ.
- [Cache và phục hồi](resilience.md) dùng hai gateway, bộ nhớ cục bộ và Redis cho dữ liệu được phép dùng lại. PostgreSQL quyết định quyền và xác nhận lưu. Ngân sách 98 câu SQL/giây khi ổn định là dự toán cần đo lại với người xem.
- Đề xuất hàng đợi vé tạm ưu tiên người đã quay lại. Hết 30 giây phải kết thúc lần tự nối, kể cả chờ DB. Người dùng chọn Retry hoặc Leave. Lượt học hết hạn theo nhịp cuối tại máy chủ nên có thể hết trước hạn phía trình duyệt.

## Điều kiện để trình duyệt

1. Chốt luồng từ tìm bạn đến ngồi học, quyền hiển thị và trải nghiệm trên máy yếu.
2. Xác định bên có quyền quyết định cho mỗi thao tác. Kiểm tra tranh chấp ghế cuối, nhiều tab, thu hồi quyền và chuyển instance.
3. Tính ngân sách truy vấn lúc cache lạnh, khi Redis mất kết nối và khi 100 người kết nối lại. Mô tả cách khôi phục khi PostgreSQL gián đoạn.
4. Phân biệt mục tiêu hiệu năng với kết quả đã đo. Ghi rõ chi phí vận hành và lựa chọn còn cần chủ sản phẩm quyết định.

Chỉ bắt đầu triển khai sau khi người dùng duyệt thiết kế tổng hợp.
