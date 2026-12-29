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

## Plan R3 đã thống nhất

- [Colyseus và LiveKit](multiplayer.md) cho 100 người toàn hệ thống. Mỗi tài khoản một ghế và một tab media. Hoãn ngoại lệ host. Tối đa bốn camera mỗi bàn. Có chia sẻ màn hình ngay bản đầu, đề xuất một nguồn mỗi bàn.
- Vị trí bàn mặc định Public, Private ẩn liên kết cá nhân. Phòng riêng luôn được ưu tiên. Công khai vị trí không cấp quyền xem media.
- Watch chỉ dành cho phòng công khai cho phép xem trước. Người xem chỉ nhận mic và camera. Chủ phòng luôn thấy danh tính, thành viên thường chỉ thấy số lượng. Báo rõ trước khi xem hoặc bật thiết bị.
- [Cache và phục hồi](resilience.md) dùng hai gateway, bộ nhớ cục bộ và Redis cho dữ liệu được phép dùng lại. PostgreSQL quyết định quyền và xác nhận lưu. Ngân sách 98 câu SQL/giây khi ổn định là dự toán cần đo lại với người xem.
- Đề xuất hàng đợi vé tạm ưu tiên người đã quay lại. Hết 30 giây phải kết thúc lần tự nối, kể cả chờ DB. Người dùng chọn Retry hoặc Leave. Lượt học hết hạn theo nhịp cuối tại máy chủ nên có thể hết trước hạn phía trình duyệt.

## Chốt A–F ngày 29/12/2026

Áp dụng cho cả 3D và 2D. Khi viết spec, ưu tiên các quyết định này nếu bản nháp cũ khác nội dung.

| Mục | Hành vi cần giữ | Cách kiểm tra sau khi được duyệt triển khai |
|---|---|---|
| A · Màn hình | Hoãn quyền xem màn hình cho Watch. Thành viên ngồi vẫn chia sẻ với nhau. | Người xem nghe mic và thấy camera nhưng không nhận được track màn hình kể cả khi tự yêu cầu. |
| B · Treo tab | Cho phép học lâu không thao tác. Không hỏi “Still studying?” hay đẩy ra khi hết Pomodoro. Chỉ kiểm kết nối còn sống. | Để yên qua nhiều chu kỳ, sau đó đóng tab cuối, thử cả tắt máy đột ngột. Kiểm tra socket, media, avatar, vé chờ và ghế đều được thu hồi. |
| C · Watch | Không giới hạn thời gian khi chủ phòng cho phép và phiên còn mở. Không có mốc 10 phút. Không có tùy chọn ẩn danh với chủ phòng. Không phát, không chiếm ghế, không tính phút. | Chủ phòng thấy ai đang xem ngay khi vào và sau reconnect. Đổi chủ phải chuyển quyền xem danh sách. Khóa preview hoặc chuyển riêng tư phải ngắt Watch. |
| D · Đổi bàn | Một tài khoản chỉ tham gia một bàn với một vai trò. Phải rời trước khi đổi, kể cả ngồi A và muốn xem B. | Hai tab ở hai gateway tranh Sit và Watch chỉ một bên thành công. Tắt cuộc gọi không thay cho rời bàn. |
| E · Quay lại | Nhớ khu yêu thích và gợi ý Rejoin bàn gần nhất còn quyền. Không lưu lâu dài tọa độ hoặc đường đi. | Khi không còn quyền, về sảnh, không lộ tên bàn kín. Không tự ngồi hay bật media. |
| F · Mỹ thuật | Asset gốc dựng bằng Blender, xuất GLB với texture nén. Avatar dùng chung bộ xương, thay trang phục và phụ kiện. Ghép cảnh từ bàn, kệ, cây và đèn theo mô-đun. | Duyệt mẫu sảnh, bàn, avatar đi và ngồi, góc trang trí, ánh sáng ấm và chất lượng trên điện thoại trước khi nhân rộng. |

## Việc thiết kế tiếp theo cho Astra xhigh

1. Hợp nhất sơ đồ hạ tầng, ERD đề xuất và sơ đồ tuần tự cho Sit, Watch, đổi vai trò, thu hồi media và reconnect. Phân biệt dữ liệu bền với trạng thái tự hết hạn. Chưa tạo migration.
2. Đối chiếu phương án hàng đợi trong [resilience.md](resilience.md) với trường hợp mất một gateway, Redis hoặc PostgreSQL. Đưa chi phí media liên tục và tải người xem vào dự toán. Chưa có benchmark.
3. Trình duyệt riêng các đề xuất còn mở gồm mặc định preview cho phòng cũ, số người xem đồng thời mỗi bàn, số nguồn chia sẻ, phương án cách ly màn hình, hàng đợi và ngân sách hạ tầng. Không áp giới hạn thời lượng để thay cho giới hạn đồng thời.

## Điều kiện để trình duyệt

1. Chốt luồng từ tìm bạn đến ngồi học, quyền hiển thị và trải nghiệm trên máy yếu.
2. Xác định bên có quyền quyết định cho mỗi thao tác. Kiểm tra tranh chấp ghế cuối, nhiều tab, thu hồi quyền và chuyển instance.
3. Tính ngân sách truy vấn lúc cache lạnh, khi Redis mất kết nối và khi 100 người kết nối lại. Mô tả cách khôi phục khi PostgreSQL gián đoạn.
4. Phân biệt mục tiêu hiệu năng với kết quả đã đo. Ghi rõ chi phí vận hành và lựa chọn còn cần chủ sản phẩm quyết định.

Chỉ bắt đầu triển khai sau khi người dùng duyệt thiết kế tổng hợp.
