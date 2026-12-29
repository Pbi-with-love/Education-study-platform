# Thư viện 3D · Người đi lại, chỗ ngồi và cuộc gọi tại bàn

> **Plan bản 2 thắng.** Bản đầu chạy một backend và một tiến trình Colyseus theo [README](README.md). Các phần sau để dành cho bước 5: tiến trình dự phòng và bầu chủ sảnh (mục 3, bước 1 và phần Room chết ở bước 4), xác nhận tab và vai trò Watch trong PostgreSQL (mục 4, bước 4 và 5), toàn bộ đoạn hai BE. Phòng LiveKit riêng cho màn hình chỉ dùng khi quyền theo track không đủ.

**Đề xuất để duyệt cho R3 · 29/12/2026 · Nền mã R2 tại `2c9da58`**

Phạm vi đã chọn gồm Colyseus và LiveKit ngay từ bản đầu, 100 người đồng thời trên toàn hệ thống. Các giới hạn, giao thức mới, chi phí và mốc kiểm thử dưới đây là đề xuất. Chưa có triển khai hay số đo tải.

## 1. Từ sảnh tới bàn học

Giữ nguyên landing. Sau đăng nhập, người học có thể đi giữa các kệ sách trong [sảnh](hall.png), thấy người đi bộ và người ngồi học, tìm bạn tại bàn công khai theo cài đặt hiển thị, hoặc mở danh sách để tới thẳng một bàn. Chọn “English Club · 3 người trực tuyến · tối đa 6” chỉ mở xem trước. Khi máy chủ xác nhận chỗ và trả trạng thái phòng, người học thấy mình ngồi ở [bàn](table.png). Mic và camera ban đầu đều tắt. Bàn vẫn dùng được khi WebGL hoặc cuộc gọi gặp lỗi.

**Khuyến nghị** dùng một sảnh chung do một tiến trình Colyseus mô phỏng, có tiến trình thứ hai dự phòng. Mỗi bàn dùng phòng học hiện có, mỗi phiên học có phòng LiveKit riêng khi cần media. Hai máy ứng dụng có thể đặt chung các tiến trình BE và Colyseus với hạn mức CPU riêng. Chọn LiveKit Cloud cho bản đầu nếu chấp nhận chi phí và nơi xử lý dữ liệu. SFU (Selective Forwarding Unit) nhận các luồng âm thanh và hình ảnh từ người phát rồi chuyển tiếp cho người nhận đã đăng ký.

| Phương án đã cân nhắc | Lợi ích | Đánh đổi ở 100 người |
|---|---|---|
| Một sảnh, lọc người theo khoảng cách, LiveKit Cloud | Dễ gặp bạn, một nơi quyết định chuyển động, nhà cung cấp vận hành SFU và TURN | Phải đo tải khi cả 100 người đứng gần nhau. Hỏng tiến trình làm cả sảnh phải kết nối lại |
| Chia sảnh theo tầng hoặc nhiều bản sao | Mỗi tiến trình xử lý ít người hơn, sự cố chỉ ảnh hưởng một phần | Cần chuyển vùng, điều phối bạn bè và tránh hiện hai phiên bản của một bàn. Chỉ cân nhắc sau khi đo |
| Giữ sảnh chung, tự vận hành LiveKit | Chủ động vị trí máy và giá truyền dữ liệu | Phải trực vận hành mạng, TURN, dự phòng và giải quyết việc dùng lại token sau thu hồi. Điều kiện ở mục 6 |

### Căn cứ trong kho mã

| R2 đang làm gì | Nơi kiểm tra và hệ quả cho R3 |
|---|---|
| Một Express + Socket.IO. Danh sách tab, người xem, người điều khiển, ngắt tài khoản dựa trên socket cục bộ | `docs/memory/ARCHITECTURE.md`, `backend/src/main/container.ts`, `backend/src/platform/socket.ts`, `backend/src/modules/sessions/routes/socket.ts`. Cần thay các phép đếm và ngắt cục bộ khi chạy nhiều máy |
| Xem trước, HTTP join và socket join áp dụng chính sách phòng. Sức chứa tạo qua API là 2–20, mặc định 10. Host có thể vượt một chỗ. Phòng nhóm tạo riêng tư với 12 chỗ | `packages/contracts/src/http.ts`, `backend/src/modules/rooms/{policies/policy,services/entry,services/groupRooms}.ts`, `docs/specs/016-room-access.md`, `docs/specs/025-be-rhythm-and-explore.md`. Sáu ghế trong ảnh chỉ là ví dụ |
| HTTP tạo phòng hoặc vào phòng có thể đã mở lượt học. Socket xác nhận, gộp nhiều tab, gửi snapshot. Heartbeat theo lô 10 giây, quá 30 giây đóng theo lần thấy cuối | `backend/src/modules/sessions/{services/service,repositories/attendance,policies/tiles}.ts`, `docs/specs/017-presence-and-snapshot.md`. Người xem không chiếm ghế, không tích phút |
| Mesh tạo kết nối theo socket. BE chuyển tiếp SDP/ICE trong phòng. Client tự giữ chế độ chỉ xem và gửi cờ media | `frontend/src/features/room/media/useWebRtc.ts`, `backend/src/modules/sessions/routes/signaling.socket.ts`, `packages/contracts/src/socket.ts`, `docs/memory/CONTRACTS.md`. R3 phải thay cả tín hiệu lẫn cách kiểm quyền |

## 2. Luồng và nơi quyết định

```mermaid
sequenceDiagram
    participant C as Trình duyệt
    participant B as BE HTTP và Socket.IO
    participant P as PostgreSQL
    participant R as Redis
    participant W as Colyseus
    participant L as LiveKit SFU
    C->>B: Xin vào sảnh sau đăng nhập
    B->>P: Xác thực tài khoản và quyền hiển thị
    B->>R: Tìm tiến trình đang giữ sảnh
    B->>W: Đặt một kết nối đúng sảnh và thế hệ
    B-->>C: Reservation ngắn hạn và phiên bản bản đồ
    C->>W: WSS trực tiếp tới tiến trình giữ sảnh
    loop Khi đi trong sảnh
        C->>W: Hướng đi và số thứ tự
        W-->>C: Vị trí đã kiểm tra và người trong tầm nhìn
    end
    C->>B: Xem trước rồi chọn vào học
    B->>P: Khóa, xét quyền, chốt ghế và lượt học
    P-->>B: Chốt ghế thành công
    B-->>C: Kết quả vào phòng qua HTTP
    C->>B: room:join qua Socket.IO
    B->>P: Kiểm lại quyền và xác nhận lượt
    B-->>C: room:snapshot và ack
    B->>R: Báo phiên bản chỗ ngồi sau commit
    R-->>W: Cập nhật người ngồi, bỏ bản đi bộ
    opt Người dùng tham gia âm thanh hoặc video
        C->>B: media:join trên socket đã vào phòng
        B->>P: Kiểm quyền hiện tại và ghi nhận quyền media
        B-->>C: Token riêng của lần kết nối này
        C->>L: WSS và WebRTC trực tiếp hoặc qua TURN
        L-->>C: Các track được phép nhận
    end
    B->>L: Thu hồi khi rời, bị loại hoặc hết quyền
```

- **PostgreSQL qua BE** quyết định tài khoản, quyền vào phòng, ghế, lượt học, phiên, đồng hồ và quyền media. `rooms` giữ cấu hình bàn và quyền vào. `sessions` quản lý ghế đang dùng, lượt học và quyền media theo phiên. Thời gian học vẫn tính bằng giao giữa lượt học và đoạn Pomodoro. Không lấy từ vị trí, thời gian mở video hay webhook.
- **Colyseus** quyết định tọa độ tạm và gửi phần cảnh mỗi người được thấy. **Redis** lưu bản sao có hạn, định tuyến và chuyển tín hiệu giữa tiến trình. Cả hai đều không cấp ghế hay quyền học.
- **Socket.IO** tiếp tục mang snapshot, chat, câu hỏi, mục tiêu, trạng thái, điều khiển và Pomodoro. **LiveKit** là SFU chuyển tiếp track của đúng bàn. Sảnh không có kênh âm thanh theo khoảng cách. Không gửi khung hình, SDP, ICE hay chuyển động qua Socket.IO.

### Danh tính bền vững

| Định danh đề xuất | Vòng đời và ràng buộc |
|---|---|
| `worldId`, `mapVersion` | `library-main` là sảnh logic. Tọa độ vật thể thuộc bản đồ đã phát hành. `zoneId` chỉ để lọc vùng trong sảnh |
| `worldEpoch`, `worldRoomId`, `processId` | Thế hệ chủ sảnh tăng khi đổi tiến trình. Hai ID sau do Colyseus cấp, có thể thay sau sự cố. Không dùng làm khóa bàn |
| `tableId = roomId` | UUID của `study_rooms`. Một bàn ứng với một phòng. Slug, tên, tọa độ và máy chủ có thể đổi. Bản đồ gắn bàn công khai với một vị trí `anchorId` duy nhất theo phiên bản. Bàn ngoài khu đang trưng bày vẫn tìm được trong danh sách |
| `seatId`, `sessionId`, `seatRevision` | Mã ghế ổn định trong bàn, độc lập thứ tự avatar. Phiên học lấy từ `room_sessions`. Phiên bản ghế tăng theo bàn cả khi đổi phiên. Chỉ một người trên mỗi ghế, một ghế công khai hoặc riêng tư đang giữ cho mỗi tài khoản R3 |
| `mediaRoom`, `mediaEpoch`, `grantId` | Tên phòng SFU ngẫu nhiên do BE gắn với một cặp phiên học và thế hệ media. Mỗi lần cấp quyền có một định danh mờ riêng. Không dùng email, tên người, mã mời, slug hoặc ID socket để đặt tên phòng |

## 3. Colyseus và đường đi trực tiếp

**Phân sảnh và đặt kết nối.** Đề xuất hai tiến trình trên hai máy, cùng `RedisDriver` và `RedisPresence`. Theo [cách Colyseus mở rộng](https://docs.colyseus.io/scalability), mỗi Room chỉ thuộc một tiến trình. BE chọn sảnh theo chỉ mục chung, không cho trình duyệt tự tạo phòng. Mỗi tiến trình có `publicAddress` qua proxy TLS định tuyến WSS đúng máy. Sau bắt tay, proxy chuyển thẳng đến Colyseus, không qua Express. Kiểm tra Origin và danh sách địa chỉ được phép, che thông tin reservation trong log cả tại proxy.

1. BE giữ quyền sở hữu sảnh có thời hạn trong PostgreSQL, chỉ định một tiến trình khỏe. Đề xuất gia hạn mỗi 2 giây cho 8 giây, dùng thời gian DB, so khớp chủ và thế hệ. BE chỉ công bố địa chỉ vào Redis sau khi Room đã nạp đúng bản đồ và bản chiếu ghế. Tiến trình phải tự dừng phát và nhận lệnh trước hạn nếu không thấy xác nhận gia hạn, trừ thời gian khứ hồi và biên an toàn. Mất chỉ mục Redis không cho phép tự bầu chủ. [Redis có thể mất ghi khi chuyển máy](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/).
2. Qua kênh nội bộ đã xác thực, BE yêu cầu [MatchMaker](https://docs.colyseus.io/matchmaker) đặt kết nối bằng `reserveSeatFor` trên Room đã chọn. Gắn người dùng, mã tab, thế hệ điều khiển và nonce ở phía máy chủ. Chỉ một reservation chưa tiêu thụ cho mỗi người, TTL đề xuất 10 giây. Giới hạn 100 avatar, dự trù thêm 8 chỗ kết nối kỹ thuật lúc chuyển tab. Tính cả chỗ đang chờ khi nhận người mới. Không mở các phương thức matchmaking công khai có thể đi vòng qua BE.
3. Client dùng [consumeSeatReservation](https://docs.colyseus.io/sdk) đúng một lần. Reservation là bí mật dạng bearer. Trước khi gửi cảnh, Room kiểm tra ràng buộc phía máy chủ, hạn, thế hệ và xác nhận mã dùng một lần (nonce) với BE bằng thao tác nguyên tử. Từ chối nếu đã dùng, bị đình chỉ hoặc sai Room. [Kiểm tra của Colyseus](https://docs.colyseus.io/auth/room) phân biệt `static onAuth` và `onAuth` của Room. Không dựa vào giả định cả hai đều chạy. Khi chuyển quyền điều khiển, máy chủ tăng `controlEpoch`, gỡ avatar cũ và gửi thế hệ mới cho tab vừa nhận quyền. Chuyển tab lái avatar không chuyển quyền phát media.
4. Mất mạng ngắn thì giữ chỗ kết nối 5 giây bằng [allowReconnection](https://docs.colyseus.io/room/reconnection), xét lại quyền và thế hệ khi quay lại, bỏ các bước đi đã xếp hàng. Khi Room chết, BE đợi hết hạn chủ cũ, tăng `worldEpoch` dưới khóa, tạo Room tại máy còn lại và đọc lại ghế theo lô. Client bỏ token nối lại cũ, xin reservation mới với độ trễ ngẫu nhiên, nhận toàn cảnh đúng quyền. Người đi xuất hiện ở cửa an toàn, người học giữ ghế cũ. Không cần lưu lộ trình. Khi bảo trì, ngừng cấp chỗ, chuyển chủ có xác nhận rồi mới tắt máy.

### Chuyển động và tầm nhìn (AOI)

Máy chủ mô phỏng 20 bước/giây trên mặt sàn, gửi thay đổi tối đa 10 lần/giây. Client gửi hướng tối đa 10 lần/giây, dự đoán vị trí của mình rồi sửa theo số thứ tự đã nhận. Nội suy người khác với bộ đệm thử 100–150 ms. Đi thường 1,6 m/s, đi nhanh 2,8 m/s, client gửi kèm cờ đi nhanh, máy chủ chặn ở 3 m/s, kiểm va chạm kệ và tường trên cùng phiên bản bản đồ, dừng sau 300 ms không có lệnh. Bỏ số thứ tự cũ, tọa độ tự khai, lệnh khi đã ngồi và gói vượt hạn mức. Chỉ giữ hướng mới nhất khi nghẽn. Nếu bộ đệm mạng tăng kéo dài, hạ nhịp rồi nối lại bằng snapshot.

- Chia mặt sàn thành ô 4 m. Xét người cùng tầng trong 12 m, giữ đến 15 m để tránh nhấp nháy. Lọc quyền trước khi xếp khoảng cách. Giới hạn 24 người khác trong [StateView](https://docs.colyseus.io/state/view), ưu tiên tối đa 8 người ngồi và 16 người đi, cho mượn phần trống giữa hai nhóm. Giữ bạn đang tìm nếu họ cho phép và ở trong vùng. Người xa chỉ đóng góp vào số chỗ công khai. Đo riêng chi phí mã hóa từng view.
- Avatar gồm mã trang phục và phụ kiện hợp lệ từ danh mục đã duyệt, có phiên bản và hình mặc định. Chỉ gửi khi xuất hiện hoặc đổi trang phục. Vật trang trí gắn với góc học áp dụng quyền riêng của chủ. Người ngồi lấy tư thế từ `seatId`, không gửi tọa độ mỗi bước. Dù đã đóng WSS sảnh để tiết kiệm pin, người đang học vẫn hiện qua bản chiếu ghế. Khi ghế được xác nhận, gỡ người đi và dựng người ngồi trong cùng bản cập nhật. Khi vào phòng kín hoặc chỉ xem, gỡ người đi mà không tiết lộ đích. Khi rời, xin lại kết nối sảnh và xuất hiện ở lối đi trống gần bàn công khai hoặc cửa chính.
- BE ghép tên và liên kết bàn công khai cho mọi người đăng nhập theo [quyền hiển thị](experience.md). Private gỡ nhãn và chỉ để lại avatar trung tính. Không công bố vị trí người đi, người xem, bàn kín hoặc nội dung học.

## 4. Giành ghế và học trên hai máy ứng dụng

**Ba thời điểm khác nhau.** Reservation Colyseus giữ một kết nối tới cảnh. Xem trước không giữ gì. Chỉ thao tác vào học mới giữ chỗ trong PostgreSQL. `participantCount` đếm người trực tuyến, có thể thấp hơn số chỗ đang giữ trong khoảng chờ nối lại.

1. Từ sảnh, danh sách hay liên kết đều gọi cùng dịch vụ vào phòng. Xét lại tài khoản, nhóm, mã mời, lệnh cấm và trạng thái phòng qua `rooms`. Xử lý lượt cũ đã quá hạn. Trong một giao dịch, khóa theo cùng thứ tự với các đường loại thành viên và đóng phòng, tuần tự hóa theo tài khoản, phòng, phiên, lượt học, ghế rồi xác nhận tab. Nếu phải khóa nhiều phòng thì xếp theo ID. Tính lại số chỗ sau [khóa hàng](https://www.postgresql.org/docs/17/explicit-locking.html), cấp ghế trống theo thứ tự cố định hoặc giữ ghế đang có. Không giữ khóa trong lúc gọi Redis, Colyseus hay LiveKit.
2. Cùng giao dịch cập nhật thành viên, ghế và lượt học, tăng `seatRevision`, ghi thay đổi cần phát. Áp dụng một quy tắc cho tạo phòng có host, HTTP join, socket vào trực tiếp và rejoin. Hai người tranh ghế cuối có một người thắng, người kia nhận `ROOM_FULL` và xem lại bàn. Tạm hoãn thiết kế ngoại lệ host. Không cấp ghế phụ mới trong R3. Không hạ sức chứa phòng cũ. Bàn đông dùng thêm cụm ghế, cùng phòng học. Nếu đã ngồi bàn khác, trả `ALREADY_SEATED`, yêu cầu rời rõ ràng trước khi đổi.
3. Sau HTTP thành công, ghế ở trạng thái chờ xác nhận. `room:join` kiểm lại quyền sau khi đăng ký nhận sự kiện, xác nhận lượt rồi trả snapshot. Chỉ lúc đó mới hiện người ngồi và cho xin media. Nếu bị loại giữa hai bước, không dựng avatar hay cấp token. Nếu hủy, chỉ hủy phần giữ chỗ thuộc đúng lần vào chưa xác nhận. Mất ack thì tra kết quả trước khi gửi lại. Quá hạn chưa có tab xác nhận thì dọn theo lần thấy cuối. Không suy diễn thêm phút học.
4. Đề xuất theo [thiết kế dự phòng](resilience.md) giữ xác nhận có hạn 20 giây của từng tab học trong PostgreSQL. Hai tab có chung ghế, một lượt, hai mã kết nối. Heartbeat theo lô 10 giây chỉ cập nhật tab thật sự còn nối và đúng thế hệ. Tab cuối chủ động rời thì đóng ngay khi đã xác minh không còn tab khác, kể cả tab đang vào trên máy khác. Mất mạng giữ ghế tối đa theo mốc 30 giây tính từ `last_seen_at`, hiển thị vắng mặt trong phòng. Sau mốc này dọn trước khi cho vào lại, đóng tại `last_seen_at`. Khi DB trở lại sau gián đoạn dài, dọn lượt hết hạn **trước** heartbeat mới. Chuyển trang hoặc rời cuộc gọi không làm mất ghế.
5. `silent/lurk` không chiếm ghế, mở phiên hoặc ghi điểm danh. Chỉ xem khi phiên đang mở, phòng công khai, cho phép preview và đủ quyền. Kiểm tra tại HTTP, socket, cấp media và nối lại. Mã mời hoặc pass không vượt điều kiện Watch. Thành viên tắt thiết bị vẫn là người ngồi học. Tuần tự hóa cả Watch và Sit theo tài khoản trên mọi gateway. Đề xuất một bản ghi có hạn trong PostgreSQL cho vai trò Watch, tách khỏi điểm danh. Xét cả yêu cầu đang chờ, ngăn đổi bàn hoặc vai trò đến khi xác nhận rời và thu hồi quyền cũ hoặc xác minh hết hạn. Không dùng riêng khóa tab media để bảo vệ điều kiện này. Tính thêm chi phí gia hạn vào ngân sách DB.

**Hai BE cùng nhận kết nối.** Đề xuất dùng [Socket.IO Redis adapter](https://socket.io/docs/v4/redis-adapter/) với kênh nội bộ riêng. `frontend/src/lib/socket.ts` hiện chỉ dùng WebSocket. Nếu sau này thêm HTTP long-polling, cần [định tuyến cùng phiên Engine.IO về cùng máy](https://socket.io/docs/v4/using-multiple-nodes/). Adapter chuyển sự kiện, còn `visible`, `watching`, `tabs`, `controls`, `removeSockets` và `disconnectUser` cần xét toàn cụm. Dùng xác nhận tab cho quyết định đóng lượt. Lấy trạng thái trực tuyến từ hai máy theo lô, gộp theo người và phiên. Tab đã sẵn sàng thắng dữ liệu rejoin cũ, kể cả khi đã xóa hoạt động theo `docs/specs/{062-be-study-presence,067-be-study-rejoin}.md`. Gateway kiểm lại quyền người nhận theo lô trước khi phát nội dung riêng. Không ghi hoạt động vào cache hay log.

Khi BE chết, tab còn lại không bị đóng lượt. Tab mất kết nối làm mới đăng nhập nếu cần, vào máy khỏe, gửi lại `room:join`, thay bằng snapshot rồi áp sự kiện đến xen kẽ. Giữ `clientMessageId` khi thử lại chat. Không phát lại lệnh timer hay bật thiết bị. [Redis Pub/Sub có thể mất tin](https://redis.io/docs/latest/develop/pubsub/). Khi mất kênh, không dùng danh sách socket cục bộ để kết luận ai đã rời, ai có quyền hoặc bầu người điều khiển. Tạm dừng thao tác cần trạng thái toàn cụm, đánh dấu chưa đồng bộ, đối soát quyền và nạp lại snapshot khi kênh hồi phục. Cập nhật heartbeat có DB xác nhận vẫn tiếp tục.

## 5. Hợp đồng giữa các thành phần

**Dự kiến, chưa thay đổi `@nexus/contracts`.** Các trường dưới đây là dữ liệu nghiệp vụ cần trao đổi. HTTP dùng Bearer hiện hành. Socket.IO đi qua `backend/src/platform/pipeline.ts`, ack riêng theo `packages/contracts/src/errors.ts`. ID lệnh `requestId` là UUID, chống lặp theo tài khoản, loại lệnh và đích. Cùng ID khác nội dung trả `INVALID_STATE`. Thử lại luôn kiểm quyền hiện tại. Thời điểm hết hạn ở biên ứng dụng dùng UTC ISO 8601. Các sự kiện nội bộ dùng kênh được xác thực, từ chối phiên bản giao thức không hỗ trợ.

| Biên và hướng | Yêu cầu | Kết quả và xử lý lỗi |
|---|---|---|
| Client → BE · `POST /api/library/entry` | `requestId, tabId, mapVersion` | `worldId, worldEpoch, controlEpoch, mapVersion, expiresAt, reservation` nguyên dạng SDK. Tối đa 3 lần/10 giây/người. `MAP_STALE` nạp lại bản đồ, `WORLD_FULL` hoặc `WORLD_UNAVAILABLE` chuyển danh sách. Không cache phản hồi |
| BE → Colyseus · `reserveWorld` | `worldId, worldRoomId, worldEpoch, actorId, controlEpoch, tabId, nonce, expiresAt`. `actorId` là mã nội bộ tạm | Trả reservation hoặc từ chối khi lệch thế hệ, đầy hoặc đang dừng. `sessionId` trong reservation chỉ thuộc Colyseus |
| Colyseus → BE · `consumeWorld` | `worldId, worldRoomId, worldEpoch, actorId, controlEpoch, tabId, nonce` | Kiểm lại quyền và ràng buộc với đúng máy giữ sảnh, loại nonce đã dùng. Trả `allowed, controlEpoch, pose` hoặc từ chối. Nếu chưa xác nhận, không gửi cảnh. Nối lại ngắn hạn đối chiếu cùng ngữ cảnh qua mã nối lại của SDK |
| Client → Colyseus · `move` | `worldEpoch, controlEpoch, seq, dx, dz`. Số thứ tự tăng trong lần nối, hai trục hữu hạn trong đoạn −1 đến 1, chuẩn hóa độ dài tối đa 1 | Không nhận ID người khác, vai trò hay ghế. Trả `lastSeq` trong cập nhật riêng. Sai thế hệ thì xin lại trạng thái |
| Colyseus → client · snapshot rồi thay đổi AOI | `worldEpoch, tick, lastSeq` và các mục thêm, sửa, bỏ theo `entityId` tạm | Người đi có `x, z, yaw, pose, lookVersion`. Người ngồi có `tableId, seatId, pose, lookVersion`. Mã hiển thị chỉ có hiệu lực trong view. Bỏ thế hệ cũ, lấy lại snapshot khi thiếu trạng thái nền |
| Client → BE · `GET /api/rooms/:slugOrId/preview`, `POST /api/rooms/:roomId/join`, `room:join` | Giữ `inviteCode?`, `silent?` cho HTTP join và `lurk?` cho socket. Đề xuất thêm `requestId` khi vào học có ghế, dùng chung cho hai bước | HTTP join thành viên trả kết quả R2 kèm `seatId, seatRevision, state`. Nhánh xem giữ nguyên R2. Ack và `room:snapshot` cùng thêm `seatRevision` và `seatId` của mỗi thành viên. Chỉ hiển thị khi khớp phòng, phiên, vai trò. Giữ mã lỗi R2 |
| Client → BE · `GET /api/library/entries/:requestId` và `DELETE` cùng đường dẫn | Chỉ chính chủ được tra hoặc hủy thao tác chưa xác nhận | `pending, seated, released` là ba trạng thái, kèm `roomId, sessionId, seatId, seatRevision` khi còn hiệu lực. Hủy lặp vô hại, giữ kết quả hủy để chặn yêu cầu vào đến muộn cùng ID. Khi đã ngồi, dùng `room:leave` |
| BE → Colyseus · `table.changed` sau commit | `worldEpoch, tableId, seatRevision, visibility, occupants`. Chỉ chứa bàn công khai đủ điều kiện, mỗi người có `actorId, seatId, pose, lookVersion` nội bộ. Khi ẩn gửi lệnh gỡ theo ID cũ | Áp bản mới nhất, bỏ trùng hoặc cũ. Thay đổi trang phục hay phạm vi hiển thị cũng tăng phiên bản bản chiếu. Thiếu phiên bản, mất kênh hoặc khởi động lại thì tải lại theo lô qua BE. Ẩn dữ liệu không xác minh được. Không đưa ID nội bộ ra kênh chung |
| BE → Colyseus · `actor.withdrawn` | `worldEpoch, actorId, controlEpoch` khi rời sảnh, vào nơi kín hoặc bị thu hồi | Xóa người khỏi mọi view, vô hiệu reservation và nối lại của thế hệ cũ. Không chuyển lý do ra client |
| Colyseus → BE · `world.snapshot` nội bộ | `worldId, worldEpoch, mapVersion` | Chỉ máy đang giữ sảnh được lấy danh sách bàn đang mở công khai cùng `anchorId`, phiên bản và người ngồi đã lọc như `table.changed`. Giữ các thay đổi đến xen kẽ và áp bản mới hơn sau snapshot |
| BE → client · `table.visibility` | `actorId, displayName, revision, tableId` hoặc bản gỡ nhãn | Chỉ gắn tên khi tài khoản và bàn đều Public. Đối soát lại sau reconnect. Friends chỉ lọc kết quả được phép |
| Client → BE · `media:join` qua socket phòng | `roomId, requestId`. BE tự lấy người dùng, phiên, vai trò, tab sẵn sàng từ ngữ cảnh đã kiểm tra | Ack chỉ cho socket gọi gồm `url, token, expiresAt, mediaEpoch, grantId`. Không phát kèm snapshot. `READ_ONLY`, `NOT_IN_ROOM`, `MEDIA_IN_USE` hoặc `MEDIA_UNAVAILABLE` giữ nguyên phiên học |
| Client → BE · `media:source`, `media:leave` | `roomId, requestId, grantId, mediaEpoch`. Lệnh nguồn thêm `source` (mic là `microphone`, camera là `camera`, màn hình là `screen_share`) và `enabled` kiểu boolean | `pending, active, stopped` kèm `revision` hoặc `SOURCE_FULL`, `READ_ONLY`, `INVALID_STATE`. `media:state` trả `roomId, sessionId, mediaEpoch, revision, userId, sources` cho thành viên đúng phiên sau đối soát. Không tiết lộ token. Rời cuộc gọi lặp an toàn |

Đầu vào mới phải được xác thực và giới hạn kích thước. `tabId`, `roomId`, `grantId` chỉ để đối chiếu. Không có tham số tự cấp quyền hay tự chỉ định phòng LiveKit. Các lỗi mới cần duyệt cùng hợp đồng HTTP, Socket.IO và thông điệp Colyseus trước triển khai. Khi thu hồi, sự kiện nội bộ `access.revoked` mang `eventId, scope, subjectId, accessRevision` và đích bị ảnh hưởng. Mỗi máy loại trạng thái cũ rồi xác nhận bằng `eventId, gatewayBootId, accessRevision`. Thiếu xác nhận thì đối soát lại, không suy ra thành công từ Pub/Sub.

## 6. LiveKit ngay từ bản đầu

**Một đường media cho cả 3D và danh sách.** Khi chuyển một phòng sang R3, khóa đường tín hiệu mesh `webrtc:*` và `screen-share:*` cũ ở BE. Client cũ phải tải lại để gọi. Không chạy song song hai hệ thống phát trong cùng phiên. Khi SFU lỗi, giữ avatar, chat, thời gian học và nút thử lại. Không quay về mesh. Các cờ `participant:media` và `participant:screen-share` do client tự khai không còn quyết định quyền hay số suất đã dùng.

### Ai được nghe, nhìn hoặc phát

| Người hoặc thao tác | Quyết định của BE và SFU |
|---|---|
| Sảnh, xem trước, chỉ có HTTP join, socket thông báo | Không cấp token. Không mở thiết bị |
| Watch silently | [Token LiveKit](https://docs.livekit.io/frontends/reference/tokens-grants/) dùng ID ngẫu nhiên, `hidden=true`, `roomJoin=true`, `canSubscribe=true`, `canPublish=false`, `canPublishData=false`, `canUpdateOwnMetadata=false`. Không metadata nhận diện hay quyền quản trị. BE chỉ gửi tổng số ra phòng. Gửi riêng tên và mã tài khoản người xem cho chủ phòng hiện tại sau khi kiểm quyền, kể cả khi tải lại. Khi đổi chủ, dừng luồng cũ và xóa danh sách phía client cũ. Chặn mọi yêu cầu phát. |
| Thành viên ngồi, kể cả vào yên lặng | Chỉ khi chọn **Join video** mới cấp `roomJoin=true`, đúng `room`, `canSubscribe=true`, `canPublish=false`, `canPublishData=false`, `canUpdateOwnMetadata=false`. Không quyền quản trị, ghi hình hay tạo phòng khác |
| Bật mic hoặc công bố camera sau khi xem thử tại máy | BE xác nhận đúng tab được chọn của thành viên ngồi, giữ suất rồi dùng `UpdateParticipant` với `canPublish=true` và `canPublishSources` chỉ gồm những nguồn đã cấp trong `microphone`, `camera`. Tối đa **4 người có quyền phát camera** mỗi bàn, kể cả đang đợi mở. Giới hạn này hiện ở client trong `frontend/src/features/room/state/entry.ts` |
| Chia sẻ màn hình | Bản đầu cho một thành viên phát `screen_share` mỗi bàn, độc lập bốn camera. Mặc định tắt âm thanh hệ thống. |
| Đổi tab, rời gọi, Deep focus, rời bàn | Dừng capture, hủy hộp xin quyền trả về muộn, rời SFU, thu hồi tại máy chủ. Chuyển quyền tab chỉ sau khi xác nhận ngắt tab cũ. Không tự bật lại sau khi thoát Deep focus hoặc khôi phục |

[LiveKit quy định rõ mặc định của từng grant](https://docs.livekit.io/frontends/reference/tokens-grants/). Phải đặt quyền từ chối tường minh, kể cả dữ liệu. Giới hạn theo nguồn áp dụng cho loại track khai báo. Nó không chứng minh nội dung thực là camera thay vì hình chụp màn hình, cũng không ngăn người nhận tự quay lại.

**Cấp quyền có thể đối soát**

1. `media:join` yêu cầu socket phòng sẵn sàng và phiên còn hiệu lực. Kiểm tra quyền theo vai trò dưới khóa. Người ngồi phải có ghế và lượt hợp lệ. Watch phải có quyền xem hiện hành. Giới hạn một tab media toàn tài khoản, định danh `grantId` ngẫu nhiên. Khi phòng thành riêng tư hoặc tắt preview, tăng phiên bản quyền, chặn cấp mới và thu hồi mọi grant xem, kể cả lần đang cấp. Xác minh việc ngắt tại SFU trước khi báo hoàn tất. Nếu chưa xác nhận, áp dụng quy trình cách ly ở mục thu hồi.
2. BE bảo đảm một `mediaRoom` cho phiên bằng [RoomService](https://docs.livekit.io/reference/other/roomservice-api/). Đề xuất `max_participants` bằng sức chứa cộng hạn mức người xem. Đề xuất thử 5 người xem mỗi bàn, kiểm riêng ở BE để chừa đủ chỗ cho thành viên, vẫn kiểm người ở BE. Sau tác vụ ngoài, kiểm lại phiên bản quyền, chốt grant và thời điểm `nbf`. Ký JWT chỉ ở BE, TTL ban đầu **60 giây**, trả riêng qua WSS. Không đưa khóa ký, JWT, URL có token, SDP hay mã mời vào log, cache hoặc lưu trữ bền ở trình duyệt. Mất ack thì kiểm quyền và cấp lại cùng grant còn hiệu lực với cùng mốc hết hạn hoặc thu hồi trước khi đổi grant.
3. Lệnh bật nguồn phải giữ suất dưới khóa phiên, đếm cả suất chờ và đang thu hồi, rồi gọi SFU sau commit. Dùng hạn 15 giây cho suất chưa phát. Quá hạn, hủy hoặc lỗi thì thu lại quyền, chỉ giải phóng sau xác nhận. So `grantId, mediaEpoch, revision` khi áp kết quả, bỏ phản hồi cũ và thu hồi bù nếu nó đã mở quyền thừa. Khi tắt thiết bị, client dừng track ngay. Khi bỏ một nguồn, cập nhật tập nguồn được phép, đối chiếu lại danh sách track tại SFU và kiểm tra token cũ. Khi không còn nguồn nào, đặt `canPublish=false` để [hủy các track đã phát](https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants/). Nếu không chứng minh được quyền cũ đã mất, loại kết nối cũ và cấp lại quyền nhận sau khi xác minh. Không tự mở lại capture.
4. Ánh xạ `grantId` sang thành viên chỉ cho người trong phòng được phép. Dùng sự kiện SDK để vẽ track và [webhook](https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events/) để đánh thức tác vụ đối soát. Xác minh chữ ký trên thân yêu cầu gốc, loại trùng theo ID, so đúng phòng và lần kết nối. Webhook có thể mất. Khi thiếu, trễ hoặc có nhiều track bất thường, đọc `ListParticipants`, gỡ grant sai và đồng bộ lại. Không mở hoặc đóng lượt học từ webhook.

**Tách màn hình khỏi Watch.** Không giới hạn thời lượng xem khi còn quyền. Đề xuất một phòng LiveKit riêng cho track màn hình cùng phiên, chỉ cấp cho thành viên đang ngồi trong cùng tab media. Phòng mic và camera không cấp quyền phát nguồn màn hình. Watch không được cấp token phòng màn hình. Không dựa vào việc client ẩn video hay bỏ chọn track. Thu hồi cả hai kết nối khi rời, đổi tab hoặc mất quyền. Kiểm thử bằng máy nhận độc lập và tính thêm kết nối vào ngân sách. Trong phương án này, `mediaRoom` chính chỉ dành cho mic và camera.

**Chia sẻ màn hình từ bản đầu.** Chỉ thành viên đang gọi được xin một suất `screen_share` cho cả bàn. Khóa cùng phiên như camera. Người thứ hai nhận `SOURCE_FULL`. Chọn cửa sổ do trình duyệt cung cấp từ thao tác trực tiếp, chỉ phát sau xác nhận quyền, dừng track cục bộ nếu bị từ chối. [LiveKit phát màn hình như một track video riêng](https://docs.livekit.io/transport/media/screenshare/). Không cấp âm thanh hệ thống mặc định. Hiện người đang chia sẻ và nút dừng. Khi người dùng dừng từ trình duyệt, hủy, mất quyền hay đứt kết nối, bỏ nguồn, đối soát và trả suất. Cấm tự chia sẻ lại khi nối lại.

### Thu hồi và sự cố mạng

- **Chốt tại nguồn.** Rời gọi, đổi tab, đổi vai trò sang xem, mất xác nhận tab, kick, ban, rời nhóm, đình chỉ, xóa tài khoản, đóng phòng hoặc hết phiên đều phải vô hiệu đúng grant. Cùng giao dịch đổi quyền ghi việc cần làm với `mediaRoom, grantId, revision`. Giữ đủ ID mờ để thu hồi sau xóa tài khoản. Không phụ thuộc vào sự kiện có `userId` có thể bị `forgetUser` xóa trong `backend/src/platform/events.ts`. Ngay sau commit chặn cấp mới, yêu cầu mọi gateway ngắt đúng phạm vi, gọi `RemoveParticipant` kể cả khi người đó vừa rời. Đóng phiên thì loại các grant và `DeleteRoom`, lần sau dùng tên mới.
- **Cloud.** [Vòng đời token](https://docs.livekit.io/frontends/reference/tokens-grants/) cho phép máy chủ tự làm mới. TTL ban đầu không ngắt cuộc gọi đang chạy. [RemoveParticipant](https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants/) có khoảng đệm mặc định một phút. Đề xuất chỉ định `revoke_token_ts` theo giây Unix lớn hơn `nbf` cũ, ví dụ giây kế tiếp tại lúc gọi với đồng hồ đã đồng bộ, trong giới hạn lệch 60 giây của dịch vụ. Khi thử lại tính mốc hiện hành cho đúng ID đã bỏ. Cloud giữ ngưỡng 10 phút. Kiểm thử token gốc lẫn token được làm mới sát lúc thu hồi, cả trong cùng giây và sau 10 phút. Nếu token cũ còn dùng được sau thu hồi, chưa đưa tính năng vào vận hành.
- **Chưa xác nhận được lệnh ngắt.** Hiện “Đã đổi quyền, đang xác minh ngắt cuộc gọi”. Không giải phóng suất hay báo đã ngắt. Một BE nhận việc có hạn, thử lại có giãn cách, máy kia nhận tiếp nếu máy đầu chết. Đối soát theo lô khi khởi động và định kỳ, ưu tiên thu hồi hơn cấp mới. Nếu không liên hệ được SFU, người còn kết nối có thể vẫn nhận hoặc phát. Tạm dừng cấp quyền cho bàn bị ảnh hưởng, yêu cầu client còn liên lạc dừng media, cảnh báo vận hành. Mở lại sau khi đối soát, đổi thế hệ và phòng media nếu còn nghi ngờ. Không cam kết ngắt tức thì khi đường quản trị bị chia cắt.
- **Kết nối.** Theo [LiveKit Connect](https://docs.livekit.io/intro/basics/connect/), thử ICE/UDP, TURN/UDP, ICE/TCP và TURN/TLS. Cloud có [TURN/TLS qua TCP 443](https://docs.livekit.io/deploy/admin/firewall/). Khi đổi mạng để SDK thử nối tín hiệu và ICE restart. SDK có thể tự phát lại track khi nối lại hoàn toàn. Ngay khi chuyển sang `Reconnecting`, dừng và gỡ track cục bộ. Nếu mất socket học, dừng cuộc gọi. Chỉ cho vào lại sau khi kiểm tab, quyền theo vai trò và thế hệ, với thiết bị tắt. Khi quyền không còn hoặc `PARTICIPANT_REMOVED`, dừng thử lại. Khi SFU hỏng kéo dài, hai BE chỉ được chốt một thế hệ phòng mới, phát lại token theo yêu cầu từng người đã kiểm tra. Hỏng Colyseus không buộc nối lại media. Mọi vòng nối tự động chịu hạn chung 30 giây cho sự cố đó, kể cả SDK. Khi hết hạn phải hủy kết nối đang thử.
- **Tự vận hành.** Cần ít nhất hai SFU đủ tải khi mất một máy, cân bằng tín hiệu, chứng chỉ, [cổng ICE và TURN](https://docs.livekit.io/transport/self-hosting/ports-firewall/), Redis nội bộ dự phòng, giám sát đường truyền và chi phí relay. Theo [mô hình nhiều máy của LiveKit](https://docs.livekit.io/transport/self-hosting/distributed/), một phòng tự vận hành phải vừa một node. Bảo trì thì ngừng nhận phòng mới và chờ phòng cũ kết thúc. Mất node buộc kết nối lại. Bản tự vận hành không có cơ chế thu hồi token Cloud. Chỉ xem xét nếu kiểm thử được phương án cách ly phòng cũ, ngắt người còn lại, đổi tên phòng và cấp lại toàn bộ sau kiểm quyền. TTL ngắn riêng lẻ không đủ.

## 7. Ngân sách tải và chi phí cần đo

**Đơn vị đếm.** 100 CCU là 100 tài khoản đồng thời. Một tab mỗi người có thể tạo 100 socket thông báo, thêm tối đa 100 socket học, tối đa 100 WSS Colyseus và tối đa 100 kết nối người dùng LiveKit. Các cực đại không nhất thiết cùng xảy ra. Một người ngồi có thể đóng kết nối sảnh. Thử riêng trường hợp hai tab mỗi người và trường hợp một máy phải gánh toàn bộ. Không nhân số phòng video theo số vùng 3D.

### Một sảnh đông

Giả sử gói hướng 20 byte, mỗi lô có 16 byte chung và 24 byte cho mỗi người thay đổi, gồm cả mình. Đây là giả định về dữ liệu ứng dụng để lập ngân sách. Phải đo kích thước thực sau mã hóa, khung WebSocket, TLS, snapshot và lượt vào ra AOI.

| Kịch bản | Phép tính | Tải dự kiến |
|---|---|---|
| 40 người đi, 60 người ngồi đã đóng WSS sảnh | 40 máy nhận × 10 lô/giây × (16 + 9 × 24) byte. Trung bình 8 người khác di chuyển trong tầm | 92.800 byte/giây ra, khoảng 0,74 Mb/s. Dáng ngồi chỉ cập nhật khi đổi |
| 100 người cùng đi trong một vùng | 1.000 lệnh/giây vào. 100 × 10 × (16 + 25 × 24) byte ra | 0,16 Mb/s vào, 4,93 Mb/s ra, khoảng 49 kb/s mỗi người nhận. Dự trù gấp đôi cho đợt thử đầu |
| Cùng tình huống nhưng gửi cả 100 người | 100 × 10 × (16 + 100 × 24) byte | 19,33 Mb/s ra. Dùng để so chi phí lọc và mã hóa |

Khi tất cả cùng một ô, chỉ mục không gian vẫn có thể xét 100 × 99 × 10 = 99.000 cặp có hướng/giây nếu chọn lại AOI mỗi lô. Giới hạn danh sách gửi không xóa chi phí tìm láng giềng. Đo CPU, thời gian mỗi bước, độ trễ vòng lặp, bộ nhớ, số lần thêm/bỏ và hàng đợi gửi. Nếu quá tải, giảm cập nhật người ở rìa xuống 5 Hz, giữ người đang ở gần và biển bàn, sau đó mời chuyển 2D. Thêm tiến trình chỉ giúp khi tách được Room.

### Nhiều bàn gọi cùng lúc

Thử camera 360p khoảng 0,35 Mb/s mỗi luồng nhận, mic 0,032 Mb/s khi phát, màn hình 1,2 Mb/s khi phát. Mỗi bàn có bốn camera, tất cả mic hoạt động liên tục. Tính một lớp video gửi tới SFU và mọi người nhận tất cả nguồn của người khác. Với bàn `n` người, tải vào là `4 × 0,35 + n × 0,032` Mb/s, tải ra gấp `n − 1` lần. Uplink thực có thể cao hơn khi dùng nhiều lớp. Chưa tính truyền lại, điều khiển, relay, mất gói hoặc tiết kiệm khi im lặng.

| Phân bố trong 100 CCU | Vào SFU | Ra SFU | Dữ liệu ra mỗi giờ |
|---|---:|---:|---:|
| 100 ở sảnh | 0 | 0 | 0 |
| 40 ở sảnh, 60 ngồi học, chỉ 4 bàn × 4 người tham gia gọi | 6,11 Mb/s | 18,34 Mb/s | 8,25 GB |
| 40 ở sảnh, 10 bàn × 6 người | 15,92 Mb/s | 79,60 Mb/s | 35,82 GB |
| 20 bàn × 5 người | 31,20 Mb/s | 124,80 Mb/s | 56,16 GB |
| 5 phòng cũ × 20 người | 10,20 Mb/s | 193,80 Mb/s | 87,21 GB |

Với hai bàn sáu người cùng chia sẻ màn hình, cộng tối đa 2,4 Mb/s vào và 12 Mb/s ra nếu giữ đủ camera. Đề xuất [chọn track cần nhận](https://docs.livekit.io/transport/media/subscribe/) với `autoSubscribe=false`, tối đa bốn video từ xa trên máy tính, hai trên điện thoại. Ưu tiên màn hình nếu có, bỏ video bị ẩn, giữ âm thanh đã chọn. Thử [simulcast và Dynacast](https://docs.livekit.io/transport/media/advanced/) để giảm lớp không dùng. Việc chọn track ở client giúp tiết kiệm băng thông, quyền xem vẫn do BE và SFU kiểm soát.

**Ví dụ dự toán Cloud.** [Bảng giá LiveKit](https://livekit.com/pricing) tại lúc tra cứu ghi Ship từ 50 USD/tháng, gồm 150.000 phút WebRTC và 250 GB truyền ra, vượt mức lần lượt 0,0005 USD/phút và 0,12 USD/GB. Theo giả định nhẹ của [bản dự phòng](resilience.md), nếu chỉ 16 người gọi trong 4 bàn suốt 2 giờ/ngày × 30 ngày, có 57.600 phút và khoảng 495 GB, tương ứng **79 USD/tháng**. Nếu cả 60 người cùng gọi trong 10 bàn với số giờ như trên, có 216.000 phút và 2.149,2 GB. Tạm tính 50 + 33 + 227,90 ≈ **311 USD/tháng**. Nếu lưu lượng cao hơn 30%, khoảng **388 USD/tháng**. Đây là ví dụ theo giờ sử dụng giả định, chưa gồm thuế, BE, PostgreSQL, Redis, CDN và mạng sảnh. Kiểm tra giá và giới hạn dự án trước khi chọn gói. Gói Build có [giới hạn](https://docs.livekit.io/deploy/admin/quotas-and-limits/) 100 kết nối, 5.000 phút và 50 GB, quá ít dự phòng cho tải này.

Theo cùng tài liệu, Server API giới hạn 1.000 yêu cầu/phút mỗi dự án. Tránh gọi theo từng track mỗi giây. Ví dụ 20 bàn đối soát mỗi 15 giây dùng khoảng 80 lệnh/phút. Gom yêu cầu cùng bàn, dành ưu tiên cho thu hồi và giãn thời gian khi bị giới hạn. Đặt cảnh báo khi mức dùng phút, GB hoặc API chạm 70% và 90% ngân sách đã duyệt. So sánh tự vận hành bằng giá hai máy đủ dự phòng, IP, cân bằng tải, đường ra theo GB, TURN và công trực sự cố.

### Bảo vệ PostgreSQL

- **Đường di chuyển** dùng RAM của Room. Mục tiêu 0 truy vấn PostgreSQL, 0 ghi Redis, 0 gói Socket.IO trên mỗi bước. Một lượt gia hạn chủ sảnh mỗi 2 giây tương đương 0,5 lần cập nhật/giây cho cả sảnh, cần tính thêm vào tải nền nếu chưa gộp vào nhịp kiểm tra quyền. Gom đối soát phiên bản bàn và quyền theo lô với nhịp 2 giây của BE, kể cả khi mất đúng tín hiệu cuối.
- **Đọc lại** theo [ngân sách cache](resilience.md). Danh mục và mô hình tĩnh có phiên bản, tải qua CDN. Gộp yêu cầu trùng tại mỗi BE. 100 người cùng yêu cầu một danh mục lạnh thì mục tiêu tối đa một lượt nạp mỗi máy, số người trực tuyến cũ quá 2 giây hiện chưa cập nhật. Không cache quyết định vào học, ghế trống, quyền xem, token hay snapshot. Redis chết thì tạm ngừng cấp reservation mới, chặn dữ liệu chưa kiểm được, không chuyển thành 100 vòng hỏi DB.
- **100 người nối lại** ưu tiên phòng học theo [ngân sách phục hồi](resilience.md), tối đa 3 tab học/giây/máy, tab đầu của mỗi người trước. Áp dụng hạn chung 30 giây, không tự xin lại cuộc gọi. Dự trù riêng 4 câu SQL cho mỗi lần vào cảnh (xác thực, kiểm trạng thái, kiểm lại khi tiêu thụ và đối chiếu phiên bản) và 16 câu cho một lần xin media gồm hai giao dịch. 100 lượt vào cảnh ở 10 lượt/giây thêm khoảng 40 câu/giây. 100 lượt xin media ở 5 lượt/giây thêm khoảng 80 câu/giây trong 20 giây. Đây là hai đợt thử riêng. Hạ tốc độ hoặc hoãn khi đợt phục hồi phòng đã dùng hết ngân sách chung, không cộng vượt trần. Đếm lại cả lệnh điều khiển giao dịch và lần thử lại. Mất PostgreSQL thì không cấp ghế, gia hạn chủ sảnh hoặc mở media, che dữ liệu riêng, tạm ngắt cuộc gọi không xác minh được và đối chiếu sau phục hồi.

## 8. Cách kiểm chứng sau duyệt

Theo [quy tắc 11](../../agents/_shared.md) và [ranh giới module](../../memory/ARCHITECTURE.md), tách quy tắc chọn AOI, tốc độ, chuyển ghế, quyền theo nguồn, thế hệ và xử lý phản hồi trễ thành hàm thuần. BE đặt trong `policies/`, client dùng TypeScript ngoài component. Truyền thời gian, số ngẫu nhiên và trạng thái vào. Mỗi dịch vụ nhận đúng phần repository, module, đồng hồ, cổng Colyseus và LiveKit cần dùng qua `create...`. Chỉ `main/container.ts` ghép module qua `index.ts`. Tách điều phối khỏi chi tiết từng bước. Không thêm tầng chỉ để phục vụ kiểm thử.

Kiểm tra mọi nhánh bằng dữ liệu thường và đối tượng giả nhỏ, không cần máy chủ, trình duyệt hay DB. Khi được triển khai, kiểm riêng SQL, khóa và giao dịch bằng PostgreSQL cục bộ thật. Các tình huống tích hợp dưới đây cần ít nhất hai tiến trình BE và hai tiến trình Colyseus. Kiểm thử media cần máy nhận độc lập.

| Tình huống chủ động gây lỗi | Điều kiện đạt |
|---|---|
| Dùng lại reservation, sai thế hệ, hai tab mở cùng lúc, spam hướng, qua tường, đổi bản đồ | Một người một avatar, không vượt biên, không nhận cảnh trước xác thực, reservation hết hạn không làm mất ghế học |
| 100 người tụ một ô rồi tách nhóm, đi qua ranh giới liên tục, máy nhận chậm | Không quá 24 người khác trong một view, thấy cả đi và ngồi khi có cả hai, không tăng hàng đợi vô hạn. Đo p95 bước mô phỏng dưới 50 ms và tỷ lệ bước trễ |
| Dừng chủ sảnh, chặn gia hạn rồi cho máy cũ hoạt động lại, xóa chỉ mục Redis | Một thế hệ duy nhất được nhận người. Mục tiêu sảnh sẵn sàng nhận người mới p95 trong 15 giây khi hạ tầng còn lại khỏe. Đo riêng thời gian đón đủ 100 người. Không đổi ID bàn, ghế, lượt, timer hay cuộc gọi |
| Tranh ghế cuối trên hai máy, HTTP thành công nhưng mất ack, hủy và join đua nhau | Không trùng ghế hoặc lượt, không tự chuyển sang xem, tra được kết quả. Người chưa xác nhận không hiện ở bàn |
| Hai tab khác máy, mất một BE, nối lại ở 29 và 31 giây từ lần thấy cuối, DB ngắt quá hạn | Không đóng nhầm tab còn sống. Chỉ giữ lượt nếu xác nhận trước hạn ghế. Sau timeout phải bấm Retry để kiểm tra lại. Lượt đã quá hạn chỉ tính tới lần xác nhận cuối, không khôi phục hoạt động đã xóa |
| Người lạ, bạn vừa tắt chia sẻ, người phòng riêng, người xem và admin pass thử gọi | Kiểm cả payload và kết nối thực. Không lộ nhãn riêng, không nhận token khi bị từ chối, không cấp quyền qua mesh cũ |
| Năm người cùng bật camera, xin nguồn trái phép, thử phát dữ liệu, hai người xin màn hình, hủy hộp thiết bị | Tối đa bốn người có quyền camera. Tối đa một màn hình, từ chối người xem phát. Máy nhận không thấy nguồn bị từ chối |
| Ban trong lúc ký token, chuyển tab khi đang phát, rời nhóm, xóa tài khoản, webhook mất hoặc lặp, BE chết sau commit | Không cấp lại bằng grant cũ. Sau xác nhận thu hồi, cả token cũ và token tự làm mới đều bị chặn. Việc ngắt còn dở được máy khác tiếp nhận. Không báo ngắt xong trước xác nhận |
| Chặn UDP, chỉ còn TCP 443, đổi Wi-Fi, ngắt SFU, lỗi quản trị hoặc vượt hạn mức API | Xác minh đường TURN qua thống kê ICE, đo tỷ lệ kết nối lại. Nếu thất bại còn học ở 2D, không tự phát lại thiết bị. Kiểm tra bàn khác khi chỉ một phòng gặp lỗi và đo phạm vi ảnh hưởng khi mất cả node |
| Tải lạnh, Redis mất kênh, 100 người nối lại, 40 người đi và 60 ở 10 bàn, rồi 100 người gọi tại nhiều bàn | Đo truy vấn, chờ pool, CPU, bộ nhớ, băng thông, phút và GB. Khi bình thường nhắm p95 từ chọn ghế tới snapshot ≤ 2 giây và từ Join video tới hình đầu của nguồn đang phát ≤ 3 giây. Báo riêng kết quả khi mất một máy |

**Cần duyệt** hạn mức người xem đồng thời, phương án tách màn hình, ngân sách LiveKit và cấu hình dự phòng. Các ví dụ tải chưa tính đủ người xem. Cần đo thêm 10 bàn có 6 thành viên và 4 người xem mỗi bàn, bốn camera và một màn hình mỗi bàn. Riêng 40 người xem nhận bốn camera và sáu mic mỗi bàn thêm 40 × (4 × 0,35 + 6 × 0,032) = 63,68 Mb/s đầu ra, khoảng 28,66 GB mỗi giờ trước overhead. Không gửi màn hình cho Watch. Chưa benchmark.
