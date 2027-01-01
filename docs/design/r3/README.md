# Nexus Virtual Library · Plan R3

Bản 2 · 29/12/2026 · Chỉ plan và design. Chưa viết code ứng dụng cho tới khi người dùng duyệt design.

File này thắng khi các bản nháp bên dưới nói khác. Chi tiết: [trải nghiệm](experience.md), [người đi lại và cuộc gọi](multiplayer.md), [sự cố](resilience.md), [đề bài mỹ thuật](art-brief.md).

## Mục tiêu

Sau đăng nhập, người học bước vào một thư viện ấm áp, thấy người đang đi và đang ngồi học, tìm bạn hoặc bàn theo môn, rồi ngồi xuống học cùng nhau. 2D luôn làm được mọi việc mà 3D làm được. Bản đầu có đủ thư viện 3D, người đi lại bằng Colyseus và gọi video bằng LiveKit, cho 100 người đồng thời.

**Coi là hỏng nếu** cảnh đẹp nhưng giật trên máy thường, hoặc người học mất phiên vì 3D lỗi, hoặc lộ người đang ở phòng kín.

**Không làm trong R3:** phần còn lại của R2, âm thanh theo khoảng cách, chat ngoài bàn, tự vận hành LiveKit.

**Người dùng duyệt 31/12/2026:** tổng cộng 4 sảnh (thư viện, vườn kính, đài thiên văn đêm, quán cà phê gác mái), nối qua cửa vòm, mỗi lần chỉ vẽ một sảnh, mục tiêu 10 bàn × 10 ghế mỗi sảnh, rộng và nhiều chi tiết hơn thư viện hiện tại nhưng không nhồi nhét. Mỗi bàn chỉ vẽ tối đa 10 người: trong phòng là mình và 9 người (người được ghim trước, rồi người vào sớm nhất), ngoài sảnh là 10 người vào sớm nhất. Phòng vẫn chứa tới 20 người. Thư viện bản rộng hơn chỉ là đề xuất, làm sau khi duyệt. Đổi sảnh qua cửa vòm chỉ khi nhân vật chạm ngưỡng cửa; bấm vào cửa chỉ là đi tới đó, và WASD, cần điều khiển hoặc bấm chỗ khác huỷ ngay (người dùng, 2027-01-01). Hiện chỉ thiết kế và dựng mẫu. 088 vẫn làm với một sảnh 8 bàn.

## Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| Xây đủ hạ tầng dự phòng trước, 3D sau (bản 1) | Chịu lỗi tốt ngay từ đầu | Tốn công nhất trước khi biết 3D có đẹp và mượt không |
| **Design và đo 3D trước, một máy chủ, thêm dự phòng khi số đo cần (chọn)** | Rủi ro lớn nhất lộ ra sớm, mỗi bước dùng được riêng | Khởi động lại máy chủ làm mọi người nối lại một lần |
| Chỉ làm sảnh 2D minh họa | Rẻ nhất | Không đúng trải nghiệm người dùng muốn |

## Thứ tự làm

Mỗi bước chỉ bắt đầu khi bước trước đạt và người dùng đồng ý.

| Bước | Làm gì | Đạt khi |
|---|---|---|
| **0 · Design** (cảnh, avatar và giao diện đã được duyệt 29/12/2026, đang thêm skin và tóc) | Dựng sảnh, bàn học, avatar và đồ vật trong Blender theo [đề bài](art-brief.md), kèm trang xem thử three.js đứng riêng | Người dùng duyệt |
| **1 · Đo** | Chạy cảnh đã duyệt với 24 avatar giả lập trên một điện thoại Android tầm trung và một laptop đồ họa tích hợp | P95 mỗi khung ≤ 33 ms, tải đầu ≤ 4 MB. Không đạt thì giảm chi tiết trước, không đi tiếp |
| **2 · LiveKit trong phòng 2D hiện có** | Thay mesh, tối đa 4 camera, 1 màn hình mỗi bàn, thu hồi quyền | Kiểm bằng máy nhận độc lập. Có ích kể cả khi bỏ 3D |
| **3 · Sảnh 3D, người ngồi** | Bàn và ghế lấy từ API phòng, xem trước, ngồi xuống, avatar tùy chỉnh, chuyển 2D | Ngồi xuống tới lúc có snapshot p95 ≤ 2 giây |
| **4 · Colyseus, người đi lại** | Một sảnh, một tiến trình, lọc 24 người gần nhất | 100 kết nối giả lập trong một sảnh, 0 câu SQL do bước chân. **Phát hành bản đầu** |
| **5 · Dự phòng** | Gateway thứ hai, Redis adapter, cache chung, hàng đợi vé, DB dự phòng | Chỉ làm khi chạm một ngưỡng bên dưới |

**Ngưỡng mở bước 5**, chỉ cần một: khởi động lại máy chủ làm người học mất ghế (quá 25 giây), SQL trung bình trên 120 câu/giây trong 5 phút, độ trễ vòng lặp backend p95 trên 50 ms, hoặc cần cập nhật mà không ngắt ai.

## Đơn giản hóa so với bản 1

- **Một backend và một tiến trình Colyseus.** Danh sách người online tiếp tục ở RAM như R2. Không cần bầu chủ sảnh, xác nhận tab trong PostgreSQL hay kênh giữa các máy. Timer đã nằm trong DB và ghế giữ 30 giây nên một lần khởi động lại nhanh không làm mất phiên.
- **Ghế vẫn chốt trong PostgreSQL.** Ràng buộc một tài khoản một ghế và một người một ghế nằm ở DB. Vai trò Watch giữ ở RAM của backend, kiểm cùng chỗ với Sit.
- **Không thêm cache Redis.** Theo số của bản 1, cache danh sách chỉ giảm khoảng 6,7 xuống 4 câu SQL/giây. Đổi nhịp tải lại từ 5 lên 30 giây có lợi hơn nhiều. Gộp các yêu cầu trùng đang chạy trong backend là đủ.
- **Không có hàng đợi vé.** Client chờ ngẫu nhiên rồi thử lại, backend nhận tối đa 6 tab/giây, tab đầu của mỗi người trước. 100 người cần khoảng 17 giây. Giảm số câu SQL mỗi lần nối lại từ mức dự trù 52 xuống 20 trước khi tăng tốc độ nhận. Vẫn dừng ở 30 giây rồi hiện Retry hoặc Leave.
- **Tách màn hình khỏi Watch:** thử quyền nhận theo từng track của LiveKit trước. Nếu máy nhận độc lập vẫn lấy được màn hình thì dùng phòng LiveKit thứ hai như bản 1.

## Chi phí

Bắt đầu bằng gói LiveKit miễn phí: 5.000 phút và 50 GB mỗi tháng, khoảng 20 giờ gọi cho một bàn bốn người. Hết mức thì yêu cầu mới bị từ chối, không tự tính tiền. Chỉ kết nối khi bấm **Join video**. Tab ẩn quá 60 giây thì ngừng nhận hình, vẫn giữ tiếng và ghế. Cảnh báo ở 70% và 90%. Hỏi người dùng trước khi trả phí. Ở mức 60 người gọi, ước tính 311 USD/tháng với 2 giờ/ngày và khoảng 1.400 USD/tháng với 8 giờ/ngày.

## Quyết định A–F của người dùng

| Mục | Hành vi cần giữ | Cách kiểm tra |
|---|---|---|
| A · Màn hình | Thành viên ngồi chia sẻ với nhau. Watch chưa được xem màn hình. | Người xem không nhận được track màn hình kể cả khi tự yêu cầu. |
| B · Treo tab | Không hỏi “Still studying?”, không đẩy ra khi hết Pomodoro. Chỉ kiểm kết nối còn sống. | Để yên nhiều chu kỳ, rồi đóng tab cuối và thử tắt máy đột ngột. Socket, media, avatar và ghế đều được thu hồi. |
| C · Watch | Không giới hạn thời gian khi chủ phòng cho phép. Chủ phòng luôn thấy tên người xem, người khác thấy số lượng. Không phát, không chiếm ghế, không tính phút. | Chủ phòng thấy ai đang xem ngay khi vào và sau reconnect. Khóa preview hoặc chuyển riêng tư thì ngắt Watch. |
| D · Đổi bàn | Một tài khoản, một bàn, một vai trò. Phải rời trước khi đổi. | Hai tab tranh Sit và Watch, chỉ một bên thành công. |
| E · Quay lại | Nhớ khu yêu thích, gợi ý Rejoin bàn gần nhất còn quyền. Không lưu tọa độ. | Mất quyền thì về sảnh, không lộ tên bàn kín, không tự bật media. |
| F · Mỹ thuật | Asset gốc dựng bằng Blender, xuất GLB, texture nén. Avatar chung bộ xương, thay trang phục. Cảnh ghép mô-đun. | Duyệt mẫu ở bước 0 trước khi nhân rộng. |

## Chờ người dùng chốt

Không chặn bước 0. Tới khi có câu trả lời thì giữ nguyên quyết định hiện tại.

1. **C:** đề xuất Watch mặc định tắt, chủ phòng tự bật, và người đang phát camera cũng thấy tên người xem. Lý do: chủ phòng vắng thì không ai biết người lạ nào đang xem.
2. **Hiện tên tại bàn:** đang mặc định Public với mọi người trong Nexus. Đề xuất mặc định chỉ bạn bè.
3. **D:** đề xuất một nút **Leave and sit here** thay cho hai bước.
