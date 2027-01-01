# Nexus Virtual Library · Từ cửa thư viện đến buổi học

**Đề xuất để duyệt · 29/12/2026 · Đối chiếu mã nguồn tại `2c9da58`.** [Phạm vi R3](README.md) đã xác định thư viện 3D sau đăng nhập, Colyseus và LiveKit ngay từ bản đầu, cùng mục tiêu 100 người đồng thời trên toàn hệ thống. Các lựa chọn tương tác, quyền mới và ngưỡng đo dưới đây còn chờ duyệt. Chưa có bản chạy hay số đo R3. Nhãn giao diện mẫu dùng tiếng Anh như Nexus hiện tại.

**Một buổi học điển hình.** An đăng nhập, thấy vài người đi trên thảm và ba người đang đọc cạnh cửa sổ. Minh đã cho phép bạn bè tìm bàn của mình. An chọn **Friends → Minh → Preview**, thấy bàn English Club đang tập trung, rồi chọn **Sit down**. Ba lô của An chuyển từ vai xuống lưng ghế. Đồng hồ chung còn 24:38. An mở kế hoạch riêng, bắt đầu làm bài, đến giờ nghỉ mới bật video nếu muốn.

**Đi dạo hoặc tìm thẳng đều mở cùng một bản xem trước.** Buộc đi bộ đến từng bàn làm chậm người quay lại và gây khó trên điện thoại. Mở danh sách trước cho mọi người lại bỏ lỡ cảm giác bước vào thư viện có người đang học. Đề xuất mở sảnh 3D trên máy đủ khả năng, đồng thời cho tìm, xem danh sách và quay lại bàn ngay từ lúc tải cảnh. Từ biển bàn đến yêu cầu vào chỉ cần hai thao tác.

Mỗi tài khoản một ghế. Tên gắn với bàn công khai mặc định hiển thị với mọi người trong Nexus. Người học có thể chuyển sang Private.

## Từ đăng nhập đến sảnh

Giữ nguyên trang giới thiệu `/`, không tải cảnh hay kết nối thư viện tại đó. Giữ đích mặc định `/explore` và bổ sung hai cách xem trên cùng trang. Ưu tiên liên kết sâu, kể cả `/rooms/:slug?invite=…`. Đăng ký mới vẫn qua bước chọn môn, trừ liên kết phòng hoặc nhóm. Xem `frontend/src/app/{router,session}.tsx` và `frontend/src/features/onboarding/state.ts`.

Lần đầu, ngay cạnh lối vào có dòng **“Others see an unnamed avatar when you walk · Use list instead”**. Chỉ đưa nhân vật vào lối đi chung khi người học bắt đầu di chuyển. Nút tìm bàn hoạt động ngay, không cần chọn trang phục hoặc cấp quyền thiết bị.

### Sảnh trên máy tính · 1440 × 900

~~~text
[A] Nexus      [B] Find a table or friend     /       [C] Friends  [Avatar]
                   Quick study    My study plan

    cửa sổ vòm          Languages           kệ sách và đèn treo
    nắng xiên          ┌─────────┐
    Minh ngồi [D]      │ lối đi  │   người đeo ba lô đi về phía cửa
    hai người đọc      │    ↑    │              bàn bên phải
    English Club       │    ↓    │              hai người ngồi
    3 online · up to 6 │         │
    [Preview]          │   An    │
                       └─────────┘
[E] Reading Hall     WASD Move   Shift Faster   E Preview   Recenter        [List view]
~~~

- **A–B.** Nexus mở điều hướng quen thuộc, bao gồm Dashboard, Rooms và Profile. Tìm theo tên bàn, mô tả hoặc môn. Trong kết quả, tách **Tables** và **Friends**. Từ khóa tìm bạn chỉ lọc trong danh sách được phép xem, không đưa vào URL tìm phòng. Nếu có bàn gần đây hợp lệ, hiện **Rejoin quietly** kèm tên bàn và lời nhắc sẽ hiện tên, tắt mic và camera. Đây là hành động chủ động một chạm, ẩn khi đang trong phòng.
- **C–D.** Theo [ảnh sảnh](hall.png), giữ trục thảm xanh, cửa vòm bên trái, tầng sách phía trên, đèn bàn xanh và avatar nhìn từ sau. Người đi có bước chân và chuyển hướng, người ngồi tựa ghế đọc hoặc viết. Các tư thế chỉ là minh họa, không suy đoán việc thật họ đang làm. Không thêm người giả lúc sảnh vắng. Chỉ gắn bảng tên bàn đang chọn và tên công khai của người được chọn, tránh phủ nhãn lên mặt hoặc lối đi.
- **E.** Khu và vị trí bàn ổn định trong lượt ghé. Dùng biển môn học để định hướng. Lọc làm nổi bàn phù hợp, không xếp lại đồ đạc theo độ phổ biến. Bàn ngoài tầm nhìn vẫn mở được từ kết quả. Khi chưa có bàn phù hợp, hiện **Clear filters**, **Create room** qua `/rooms` hoặc **Quick study**. Phân biệt “No matching tables” với “Couldn’t load tables · Retry”.

**Góc nhìn và thao tác.** Đặt avatar ở giữa phần ba dưới, thấy đường phía trước và hai dãy bàn. Máy quay theo sau, hơi nhìn xuống, không lắc theo bước chân. Gặp kệ thì kéo góc nhìn lại gần. Người khác không chặn lối. Bàn đang chọn giữ nguyên cho tới khi đổi đích hoặc bỏ chọn.

| Ý định | Chuột và bàn phím | Cảm ứng |
|---|---|---|
| Đi, nhìn quanh | Bấm sàn để đi hoặc dùng WASD/phím mũi tên khi vùng 3D có tiêu điểm. Đi thường 1,6 m/giây, giữ **Shift** để đi nhanh 2,8 m/giây. Kéo nền để xoay ngang, bấm Recenter để về trục thảm. | Chạm sàn để đi, chạm lại để đổi đích. Đẩy cần hết cỡ để đi nhanh. Vuốt ngang trên cảnh để xoay. Có nút xoay trái, phải và đặt lại góc trong View. |
| Chọn bàn | Bấm biển hoặc ghế mở Preview. Khi đến gần, E mở đúng bàn có biển. Phím / trong cảnh chuyển đến ô tìm. | Chạm biển hoặc ghế mở cùng bản xem trước. Khi đích chồng nhau, hiện tên các bàn gần nhất để chọn. |
| Dừng và thoát | Esc dừng đi hoặc đóng lớp trên cùng. Tab rời cảnh. Enter chọn kết quả. Không bắt phím khi nhập chữ. | Mở bảng thì dừng đi. Nút Back đóng bảng trước, trả về đúng góc nhìn. Không cần giữ, kéo hay dùng hai ngón để tìm bàn. |

### Điện thoại · 375 × 812

~~~text
Sảnh                             Sau khi chọn bàn
Nexus        Friends   Avatar    Reading Hall         [List]
[Find a table or friend]         · giữ cảnh phía trên ·
[Quick study]     [List view]    ┌──────────────────────────┐
                                 │ English Club       Close │
   đèn       lối đi    kệ        │ Languages · Public       │
   Minh      người đi ↓          │ 3 online · up to 6       │
   ngồi                          │ Focus · 24:38 left       │
     [English Club]              │ Name visible at table.   │
         An                      │ Table visibility: Public │
                                 │ Mic and camera off.      │
[View]     [Preview]             │ [Sit down]               │
                                 │ [Watch silently]         │
                                 │ Host sees your name.     │
                                 └──────────────────────────┘
~~~

Trên màn hình hẹp, đưa hành động gần ngón cái và giữ lối đi giữa khung hình. Bảng dưới cuộn riêng, có thể mở hết chiều cao. Bàn phím ảo không che kết quả đang chọn. Chỉ mở một bảng mỗi lúc. Tiêu điểm chuyển vào bảng khi mở và trở về nút gọi khi đóng. Ở 768 px dùng cùng cách mở bảng, từ 1024 px có thể đặt bảng bên phải. Luôn có lối **List view** trước vùng 3D theo thứ tự bàn phím.

## Gặp bạn mà vẫn giữ riêng tư

Hiện tại, spec [042](../../specs/042-be-follow-and-feed.md) tách quyền chia sẻ hoạt động, [043](../../specs/043-be-study-buddies.md) là gợi ý bạn học và [050](../../specs/050-be-friends-ranking.md) dùng quan hệ theo dõi hai chiều. Đề xuất dùng cùng định nghĩa **Friends**, độc lập với việc tham gia bảng xếp hạng. Cần thêm quyền chia sẻ vị trí có giới hạn. Không suy ra vị trí từ feed, trạng thái học, gợi ý hay lịch sử.

~~~text
Friends                                        [Close]
[Search my friends]                     [Find study buddies]
Minh        English Club                [Preview]
Linh                                     [Profile]
──────────────────────────────────────────────────────────
My table visibility                  [Public ▾]
Anyone in Nexus can find my public table.
~~~

| Ai đang nhìn | Thông tin được thấy theo đề xuất |
|---|---|
| Người cùng sảnh | Thấy avatar đi bộ không tên. Chỉ gắn tên người ngồi và cho tìm bàn khi cả bàn lẫn người đều công khai. Người ẩn vị trí dùng hình trung tính. |
| Bạn theo dõi nhau | Friends giúp tìm nhanh theo cùng quyền như tìm kiếm chung. Không theo dõi tọa độ hoặc lịch sử đi lại. |
| Người đã vào phòng | Thấy tên thành viên, avatar, mục tiêu chung và hoạt động mà thành viên chủ động chia sẻ trong phòng. Người xem chỉ hiện dưới dạng tổng số. Chỉ chủ tài khoản mở được kế hoạch riêng. Quyền xem và phát video tách riêng bên dưới. |

Đề xuất lưu **Table visibility · Public / Private** theo tài khoản, mặc định Public. Hiện rõ trước khi ngồi lần đầu và cho đổi ngay ở hồ sơ hoặc tại bàn. Khi tắt, rời bàn, đổi phòng sang riêng tư hoặc mất quyền thì gỡ liên kết và nhãn ở mọi tab, kể cả kết quả đang mở. Mất kết nối thì ẩn nhãn cho đến khi xác minh lại. Nếu chưa lưu được, báo “Couldn’t confirm. Retry”. Private ẩn liên kết tên với bàn bên ngoài phòng. Thành viên trong bàn vẫn thấy nhau.

Phòng riêng, phòng nhóm và người xem không để lại dấu hiệu trong sảnh hoặc Friends. Mọi trường hợp không có vị trí được phép đều chỉ hiện **Profile** như Linh. Không có bạn thì dẫn đến gợi ý hiện có tại `/people`, giữ các điều kiện chia sẻ cũ. Không có nhắn tin riêng, gọi ngoài bàn hay thông báo thúc giục tham gia. Nguồn đối chiếu gồm `backend/src/modules/social/repositories/repository.ts` và `frontend/src/features/social/rules.ts`.

**Avatar và góc học.** Chọn chân dung → **Edit avatar** để thử màu da, tóc, áo và tai nghe từ bộ mẫu giới hạn. Xem trước tư thế đứng, ngồi hoặc hình tĩnh 2D rồi **Save** hoặc **Cancel**. Trước khi lưu, giải thích rằng mình và những người đã vào phòng thấy trang phục cá nhân. Nếu lưu lỗi, giữ bản thử trong bảng, người khác vẫn thấy bản đã xác nhận. Trong **My desk**, chọn đồ đã sở hữu cho sáu ô hiện có, chẳng hạn cây hoặc cốc. Góc riêng hiện cạnh vở của mình, không tự công khai bàn trên hồ sơ. Sáu ô trang trí độc lập với số ghế. Xem [051](../../specs/051-be-study-profile.md), `frontend/src/features/profile/Desk.tsx` và `backend/src/modules/progress/policies/desk.ts`.

## Tìm chỗ và ngồi xuống

**Một bàn ứng với một phòng học.** “3 online · up to 6” cho biết ba thành viên đang kết nối và sức chứa danh nghĩa là sáu. `participantCount` đếm người trực tuyến, còn kiểm tra chỗ dựa vào lượt tham gia chưa đóng. Một người vừa mất mạng có thể vẫn giữ ghế. Vì vậy không hứa còn ba chỗ. Khi xem trước, chỉ hiện **Full** nếu chính máy chủ trả `ROOM_FULL` cho người này. Kiểm tra lượt cũ khi quay lại. Giữ phòng 2–20 chỗ hiện có, thêm cụm ghế cùng bàn khi đông. **People** luôn liệt kê đủ thành viên.

1. **Xem trước.** Biển bàn, kết quả và Friends đều mở `/rooms/:slug`. Hiện môn, chủ phòng, quyền truy cập, nhịp học và trạng thái mic/camera. Chưa tham gia, không giữ ghế, không cho xem chat, danh sách thành viên hay video. Nếu `preview` rỗng, chỉ hiện lý do và nút quay lại. Back trả đúng bộ lọc, vị trí cuộn và tiêu điểm.
2. **Chọn vai trò.** Sit down dùng `join.allowed`, hiện tên trong phòng, mic và camera tắt. Watch silently chỉ hiện khi `silent.allowed`, phòng công khai và cho xem trước. Sau khi chọn mới nhận tiếng và hình, không phát, không có ghế hay phút học. Phòng riêng và phòng tắt xem trước không có Watch ngay cả với link mời. Trước khi xem, báo **“The host can see your name. You can hear audio and see cameras only.”** Không giới hạn thời gian xem khi còn quyền. Nếu đang ở bàn khác hoặc muốn đổi vai trò, yêu cầu Leave rồi chờ xác nhận. Hủy thì giữ nguyên bàn cũ.
3. **Chờ xác nhận.** Khóa gửi lặp, ghi **“Joining English Club…”**. Theo luồng hiện có, HTTP join có thể đã mở lượt tham gia trước khi Socket.IO trả bản trạng thái đầy đủ (snapshot) cho `room:join`. Chỉ chuyển sang tư thế ngồi khi máy chủ xác nhận đúng phòng, phiên, tài khoản và vai trò. Hệ thống xếp ghế trống, giữ ghế cũ nếu lượt học còn hiệu lực. Không để cùng một người vừa đi vừa ngồi hoặc chiếm hai ghế vì mở hai tab.
4. **Nếu ghế cuối vừa có người.** Giữ bản xem trước, báo **“That seat was taken”**, làm mới một lần. Cho chọn **Other tables** cùng môn hoặc Watch nếu còn quyền. Không tự chuyển sang xem. Nếu chưa rõ kết quả, hiện **“Checking your seat…”**, đối chiếu với máy chủ trước khi thử tiếp. Khi hủy, chỉ giải phóng chỗ chờ của lần vào này, bỏ qua phản hồi muộn.

Nguồn hiện hành gồm [hợp đồng phòng](../../memory/CONTRACTS.md#get-apirooms), [025](../../specs/025-be-rhythm-and-explore.md), [074](../../specs/074-fe-quiet-entry.md), `backend/src/modules/rooms/{policies/policy,services/entry}.ts`, `backend/src/modules/sessions/repositories/attendance.ts` và `frontend/src/features/room/state/RoomProvider.tsx`. Theo [đề xuất nhiều người cùng học](multiplayer.md), Colyseus phụ trách di chuyển. Quyền vào, ghế và điểm danh thuộc `rooms` và `sessions`.

## Học tại bàn

### Sau khi An chọn xem video · 1440 × 900

~~~text
[A] English Club        [B] 24:38 · Focus          [2D] │ [C] Study together   [Fold]
    4 online · up to 6       Problem                    │ 4 in call     [Leave call]
                                                        │ Minh   video · Mic off
                                                        │
    cửa sổ      Minh đọc sách      ghế trống            │ Linh   video · Mic off
            đèn xanh        đèn xanh                    │
    Mai gõ máy     sách và vở          Linh viết        │ Mai    video · Mic off
                                                        │
    ghế trống      An ngồi, ba lô trên ghế              │ You    avatar · Mic off
                                                        │
[D] Deep focus   [Mic off] [Cam off] [Plan] [Chat] [More] [Leave]
~~~

- **A–B.** Theo [ảnh bàn](table.png), cắt sang góc chéo cao khoảng 35° sau vai An. Giữ cửa sổ cùng phía, đèn xanh và ba lô làm mốc. Góc nhìn đứng yên, người đi ngoài sảnh không lấn vào bàn. Đồng hồ dùng chữ số thẳng cột, dựa trên thời gian máy chủ. Khi chưa chạy, chỉ người có quyền điều khiển thấy **Start timer** và chọn lượt 25, 50 hoặc 90 phút. Hết lượt hiện **Focus complete** khi có xác nhận. Người điều khiển có thể bắt đầu giờ nghỉ. Phòng Chill không hiện pha.
- **C.** Cột phải 304 px, cảnh còn 1.136 px. Thứ tự theo chỗ ngồi, không nhảy theo người nói. Trước khi chọn nhận media, cột hiện avatar và **Join video**. Sau đó hiện hình thật của người đã phát, tên và trạng thái mic. Người tắt camera vẫn ở bàn. Thu cột thì dừng nhận video ẩn, vẫn chỉ rõ âm thanh và thiết bị nào đang bật.
- **D.** **Plan** mở *My study plan · Private* theo yêu cầu. Mục tiêu chia sẻ nằm riêng trong **People → Room goals**. Không tự điền kế hoạch vào mục tiêu, trạng thái hoặc chat. **More** mở People, Questions, Friends, Invite và quản lý theo quyền. Có thể tắt tiếng người khác ở máy mình, báo cáo từ People và truy cập công cụ điều hành hiện có. Pha Problem ngoài giờ nghỉ khóa chat và ghi lúc nào được trò chuyện.

~~~text
Điện thoại tại bàn                 Tập trung sâu, cùng phiên
English Club            [Leave]    English Club            [Leave]
4 online · 1 watching             24:38   Focus · Problem
24:38  Focus            [2D]       Mic off · Camera off
 ┌──────────────────────────┐
 │ An, vở và đèn xanh       │          vở, đèn và đồng hồ
 └──────────────────────────┘          cảnh tĩnh, không video
 [Minh · video] [Linh · video]
 [More people]   [Deep focus]      [My study plan]   [Exit focus]
 [Mic] [Cam] [Plan] [Chat] [More]  [Room controls]
~~~

Điện thoại hiển thị tối đa hai video đang xem, đổi cặp bằng nút, giữ Leave và trạng thái phát dễ thấy. Số người xem xuống hàng khi tên dài. **Fold** chỉ thu giao diện. **Deep focus** dừng thu và phát mic/camera/màn hình, rời cuộc gọi, thu chat, ẩn gợi ý bạn và giữ thông báo thường đến khi thoát. Nếu đang gọi thì báo trước **“Leave the call and focus?”**. Vẫn hiện lỗi, thay đổi phiên và quyền truy cập. Mở lại bảng không làm mất nháp. Thoát chế độ này không tự bật lại thiết bị.

Giữ **Focus Mode** tự động theo nhịp phòng như hiện tại (thu cột, tắt mic một lần, hoãn thông báo). **Deep focus** là lựa chọn riêng kéo dài tới khi người học thoát, kể cả qua giờ nghỉ. Cả hai không tự đổi trạng thái chia sẻ hay dừng đồng hồ chung. Xem `frontend/src/features/room/state/{rhythm,useFocusMode}.ts`, [063](../../specs/063-fe-study-presence.md), [073](../../specs/073-fe-room-plan.md) và [081](../../specs/081-fe-room-header.md).

### LiveKit và quyền từng lần vào

**Thay đổi cần duyệt.** Hiện [028](../../specs/028-fe-rhythm-and-explore.md) cho phép người xem nhận tiếng và hình, Rejoin có thể dùng thiết bị đã nhớ. `frontend/src/features/room/media/useWebRtc.ts` dùng kết nối ngang hàng, `constants.ts` có `VIEWERS_SEE_VIDEO` và `state/entry.ts` giới hạn bốn camera ở máy khách. Đề xuất R3 dùng LiveKit ngay bản đầu với quy tắc sau cho cả 3D và 2D.

| Thời điểm | Cách giao diện giải thích và thực thi lựa chọn |
|---|---|
| Sảnh hoặc xem trước | Chỉ hiện thông tin được phép. Không cấp token hay mở thiết bị. |
| Watch silently | Chủ phòng luôn có danh sách tên người đang xem. Người khác chỉ thấy tổng số. Không hiển thị màn hình chia sẻ cho Watch. Khi chủ phòng khóa xem, dừng nhận và thoát Watch. |
| Ngồi hoặc Rejoin | Bắt đầu bằng avatar, không dùng lại lựa chọn bật cũ. **Join video** giải thích “Viewers can hear you and see your camera when preview is enabled. Your mic and camera stay off.” Chọn xong mới kết nối để nghe và xem trong đúng phiên. Nếu trình duyệt chặn âm thanh, có **Play audio**. |
| Muốn phát | Các nút riêng **Turn on mic** và **Preview camera**. Chỉ xin quyền đúng thiết bị vừa chọn. Hình xem thử chỉ mình thấy cho tới **Share camera**. Ghi rõ thành viên vào cuộc gọi sau cũng có thể nghe và xem. Chỉ báo đang phát sau xác nhận. Tắt, hủy hoặc rời thì dừng thu tương ứng, kể cả khi hộp xin quyền trả lời muộn. |
| Hết chỗ video, từ chối quyền hoặc thiết bị bận | Đề xuất máy chủ giới hạn bốn suất camera mỗi bàn, tính cả suất đang chờ bật. Người thứ năm thấy **“No camera slots available · Keep listening”**. Giữ ghế và học tiếp. Hiện Retry ngay bên thiết bị lỗi, không lặp hộp xin quyền. |
| Khi đang phát | Hiện số người đang xem, trạng thái thiết bị, Leave call và Leave. Chỉ một tab do người dùng chọn được tham gia media. Thu hồi tab cũ trước khi chuyển. Share screen cho một người mỗi bàn, nút Stop sharing luôn hiện. Ưu tiên nội dung chia sẻ trên điện thoại. |

Máy chủ xác minh lại thành viên và phiên, cấp quyền nhận, phát theo nguồn được phép và thu hồi khi mất quyền. Không dùng việc ẩn nút làm cơ chế bảo vệ. Tắt tự nhận mọi track, chỉ nhận video đang hiển thị. Cần thử riêng việc dùng lại token sau khi bị loại vì cách thu hồi của LiveKit Cloud và bản tự vận hành khác nhau. Xem [quyền LiveKit](https://docs.livekit.io/frontends/reference/tokens-grants/), [phát](https://docs.livekit.io/transport/media/publish/), [nhận có chọn lọc](https://docs.livekit.io/transport/media/subscribe/), [quyền thiết bị của W3C](https://www.w3.org/TR/mediacapture-streams/#dom-mediadevices-getusermedia) và [chặn phát tự động](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay).

**Kết thúc.** Đổi qua Dashboard vẫn giữ phiên học như `frontend/src/app/layout.tsx`. Đề xuất thanh cố định có tên bàn, trạng thái phát, nút tắt thiết bị và **Return** khi ở trang khác. Rời bàn ngắt media ngay ở tab này. Nếu còn tab đang học, báo **“Still seated in another tab”**. Nếu mất mạng lúc rời, dừng tự nối lại và báo chưa xác nhận trả ghế.

Khi tab cuối rời bình thường hoặc phòng đóng, thành viên xem tổng kết, tách phút học, phút tập trung và mục tiêu cá nhân. Chỉ hiển thị số máy chủ trả về. Người xem, người bị loại hoặc bị từ chối quay về danh sách, không hiện tổng kết. Xem `frontend/src/features/room/state/afterStay.ts` và [066](../../specs/066-fe-session-recap.md).

## Cùng một buổi học trong 2D

~~~text
Explore                         [3D hall]     English Club                [3D table]
[Find a table or friend] [Friends]             4 online · Focus 24:38         [Leave]
[Quick study] [My study plan]                  [People] [Video] [Chat] [Questions]
[Filters · 1]  Languages   [Clear]             Minh   Mic off       [Actions]
English Club                   [Preview]      Linh   Mic off       [Actions]
3 online · up to 6 · Focusing                 Mai    Mic off       [Actions]
                                               You    Mic off       [My study plan]
                                               [Mic] [Camera] [Deep focus] [More]
~~~

Dùng lại Explore và phòng hiện có. 2D không cần WebGL hay kết nối di chuyển. Người học vẫn chỉnh được avatar qua hình tĩnh, trang trí góc học, tìm bạn, xem trước, xem im lặng, gọi video, điều khiển theo vai trò và báo cáo. Nhớ lựa chọn hiển thị trên máy, không tự chuyển lại 3D khi người học đang thao tác.

| Khi chuyển sang 2D | Người học giữ lại gì | Người khác thấy gì |
|---|---|---|
| Đang đi trong sảnh | Bộ lọc và bàn đang chọn. Tiêu điểm tới kết quả tương ứng hoặc ô tìm nếu bàn đã đóng. | Nhân vật ngừng đi và rời lối đi. |
| Đã ngồi tại bàn công khai | Ghế, đồng hồ, nháp, cuộc gọi và lựa chọn chia sẻ. Không gửi lại yêu cầu vào phòng. | Vẫn có người ngồi ở ghế đó. Tên bên ngoài chỉ hiện khi người ngồi và bàn đều công khai. |
| Đang xem im lặng hoặc trong phòng riêng, phòng nhóm | Giữ nguyên vai trò và phạm vi truy cập. | Không xuất hiện thêm nhân vật hay nhãn trong sảnh. |

**Quick study** vẫn là đồng hồ cá nhân trên Explore, không điểm danh hay cộng tiến độ. Đổi cách xem và lọc không dừng đồng hồ. Báo trước khi mở Preview vì rời Explore kết thúc lượt cá nhân. Xem [076](../../specs/076-fe-explore-resume.md), [077](../../specs/077-fe-quick-study.md) và [079](../../specs/079-fe-mobile-discovery.md).

**Học lâu và quay lại.** Không hỏi xác nhận khi người học để yên tab, chuyển nền hay kết thúc Pomodoro. Nếu trình duyệt ngừng liên lạc thì áp dụng hạn kết nối như mất mạng. Khi mở lại, gợi ý khu yêu thích và Rejoin sau khi kiểm quyền, nếu không thì về sảnh. Xem [plan B, E và F](README.md) cho quy tắc treo tab, vị trí và tài sản 3D.

**Khả năng tiếp cận.** Giữ hệ [Study lamp](../../../frontend/docs/style-guide.md), nền điều khiển đặc màu than, chữ kem, nút chính màu vàng nhạt, xanh lá và gỗ dành cho cảnh. Dùng Work Sans 16 px cho nút, 14 px cho nội dung, Bricolage Grotesque 20 px cho tên bàn, số đồng hồ thẳng cột. Vùng chạm ít nhất 44 × 44 px, cách nhau 8 px, viền tiêu điểm 2 px. Dùng chữ kèm biểu tượng cho trạng thái. Mục tiêu tương phản 4,5:1 cho chữ và 3:1 cho điều khiển. Nút và danh sách có tên truy cập được, không phụ thuộc điểm ảnh trong cảnh. Trình đọc màn hình báo đổi pha, lỗi và nối lại một lần, không đọc từng giây hay bước chân. Với giảm chuyển động, ưu tiên 2D, cho phép 3D với góc cố định và chuyển cảnh tức thời. Đối chiếu [WCAG 2.2 về phím tắt](https://www.w3.org/TR/WCAG22/#character-key-shortcuts) và [thao tác kéo](https://www.w3.org/TR/WCAG22/#dragging-movements).

## Khi kết nối bị gián đoạn

[Chính sách nối lại](resilience.md#kết-nối-lại) dùng chung hạn 30 giây tính từ lúc phát hiện đứt kết nối. Luôn có **Cancel**. Hết hạn hiện **“Connection timed out · Retry / Leave”**. Chỉ Retry chủ động mở lượt mới. Giữ nháp trong tab, không tự phát lại thiết bị.

~~~text
Mất kết nối phòng · 375 px          Cùng phiên đã được xác nhận
Study room             [Leave]      English Club           [Leave]
Reconnecting…                       Back at your table
Seat and time unconfirmed           Focus · 24:15 left
Last confirmed timer · 24:38        Mic off · Camera off
Mic off · Camera off                [Rejoin call]
Draft kept in this tab              [Review draft]
~~~

Hai mốc giờ minh họa hai lần máy chủ trả lời. Khi chờ, chỉ giữ nháp trong bộ nhớ của tab, không đưa nội dung lên màn hình chưa xác thực. Nếu phiên đã đổi, thay **Back at your table** bằng **“A new session has started”**. Nếu bàn đã đầy và người học mất ghế, quay lại bản xem trước sau khi kiểm quyền và cho tìm bàn khác.

Khi có nhiều lỗi cùng lúc, ưu tiên thông báo mất quyền, rồi trạng thái phòng, sau cùng mới đến cuộc gọi và cảnh. **Mic off · Camera off** chỉ xác nhận thiết bị tại máy đã tắt. Nếu máy chủ chưa xác nhận ngắt kết nối cũ, hiện **“Checking previous call…”** và chưa cho vào lại cuộc gọi.

| Sự cố | Người học thấy gì và tiếp tục thế nào |
|---|---|
| WebGL lỗi, mất cảnh hoặc Colyseus dừng | **“3D unavailable · Continue in 2D”**. Bỏ nhân vật cũ, mở danh sách hoặc bàn 2D tại chỗ, giữ phiên và cuộc gọi nếu vẫn hợp lệ. Khi trở lại có thể phải vào sảnh mới từ đầu thảm. Mỗi phòng Colyseus thuộc một tiến trình, việc [nối lại](https://docs.colyseus.io/room/reconnection) tùy vào tiến trình [đang giữ phòng](https://docs.colyseus.io/scalability). |
| LiveKit mất kết nối | **“Call interrupted · Study session active”** chỉ khi phòng học còn kết nối. Thay video đứng hình bằng avatar. Ngừng phát khi kết nối lại toàn phần, hủy ý định bật cũ và cho **Rejoin call** với thiết bị tắt. Phải kiểm thử vì [LiveKit có thể phát lại track cục bộ](https://docs.livekit.io/intro/basics/connect/). |
| Mất mạng, Socket.IO đứt hoặc chuyển máy chủ | **“Reconnecting · Seat and time unconfirmed”**. Ngắt media, giữ nháp trong bộ nhớ của tài khoản hiện tại. Hiện mốc cuối đã xác nhận, khóa điều khiển và gửi mới. Chỉ mở lại phòng khi xác thực và snapshot mới khớp. Cùng phiên thì khôi phục từ máy chủ, gộp tin theo ID và dùng lại `clientMessageId` khi thử gửi lại. Phiên khác thì báo một lần, không chuyển mục tiêu hoặc gửi nháp cũ sang. Không hứa giữ ghế bằng đồng hồ đếm ngược. |
| Redis lỗi, dữ liệu sảnh hết hạn | **“Updating…”** thay số không rõ, ẩn nhãn bạn. Chỉ hiện bàn còn xác minh được là công khai. Nếu mất đồng bộ giữa các máy, báo **“Sync interrupted”** cạnh chat, đồng hồ và nút vào cuộc gọi. Tạm khóa thao tác cần xác nhận liên máy. Vẫn cho rời bàn, dừng chia sẻ và lưu kế hoạch riêng nếu máy chủ xác thực và ghi được. |
| PostgreSQL gián đoạn hoặc mất phản hồi ghi | **“Save unconfirmed · Check again”**. Không nhận ghế mới, cấp media hay tính thêm phút từ máy. Không báo Saved, không ghi đè nháp bằng bản cũ. Khi phục hồi, đọc lại kết quả rồi mới đề nghị thử lại nếu cần. Nếu không thể xác minh quyền, che dữ liệu riêng và ngắt media. Khi còn ở Explore có thể học cá nhân. |
| Bị loại, bị cấm, mất quyền nhóm hoặc hết đăng nhập | Dừng thu và nhận media, gỡ tên, xóa dữ liệu phòng và hủy lần thử đang chờ. Không tự vào lại. Trở về danh sách hoặc đăng nhập tùy lý do. Không để liên kết đã mở hay phản hồi trễ khôi phục quyền. |

## Ngân sách đề xuất và cách kiểm tra

Các con số sau là **mục tiêu cần đo sau khi duyệt**. Đo riêng tải lạnh và tải lại trên máy tính đồ họa tích hợp và điện thoại Android tầm trung, ghi rõ thiết bị, trình duyệt, độ phân giải. Dùng mạng thử 10 Mb/s, RTT 80 ms, tối thiểu 30 lượt mỗi cấu hình cho p95.

| Phép đo | Mục tiêu và cách giảm tải |
|---|---|
| Từ lúc vào Explore sau xác thực | Tìm và dùng danh sách ở p95 ≤ 2,5 giây. Cảnh đầu điều khiển được ở p95 ≤ 6 giây, phần tải thêm cho 3D đầu tiên ≤ 4 MB truyền nén. Tải vật liệu xa sau, cache tài nguyên tĩnh theo phiên bản. Nếu quá 6 giây giữ 2D và cho thử 3D khi muốn. |
| Đi 60 giây qua bàn đông rồi học 10 phút | P95 thời gian mỗi khung ≤ 33 ms ở cấu hình 3D thường. Nếu dưới 24 khung/giây liên tục 5 giây, giảm độ phân giải, bóng và chi tiết nhân vật xa. Nếu vẫn chậm thêm 5 giây, đề nghị 2D. Ngừng vẽ cảnh ở tab nền và khi tập trung sâu. |
| Từ Sit down đến snapshot xác nhận | P95 ≤ 2 giây khi dịch vụ bình thường, độc lập tải cảnh và LiveKit. Từ Join video đến khung hình đầu của luồng đã phát, p95 ≤ 3 giây. Tối đa 4 video từ xa đang hiển thị trên máy tính và 2 trên điện thoại. Đo phút kết nối và lưu lượng ra theo từng bàn. |
| Tải PostgreSQL | Mục tiêu 0 truy vấn do bước chân, xoay góc, đổi tư thế hoặc xem thử trang phục. Không truy vấn riêng từng người hay từng bàn. Dùng chung một lần đọc theo bộ lọc giữa hai cách xem. Chỉ làm mới bản xem trước đang mở, ngừng truy vấn nền không cần thiết khi ẩn. |

Hiện `frontend/src/pages/Explore.tsx` và `frontend/src/services/queries.ts` có nhịp tải lại 5 giây cho danh sách và bản xem trước. Tránh nhân nhịp này theo số bàn. Theo [ngân sách PostgreSQL đề xuất](resilience.md), thử làm mới danh sách nền mỗi 30 giây khi đang xem, cập nhật số người từ thay đổi đã xác nhận. Chỉ cache chung tài nguyên và danh sách mã bàn công khai để kiểm tra lại. Tách lịch sử, tìm bạn và quyền cá nhân. Khi mất cache, giới hạn lượt làm mới đồng thời để bảo vệ PostgreSQL. Đối chiếu [kiến trúc hiện tại](../../memory/ARCHITECTURE.md).

**Tách logic theo [quy tắc 11](../../agents/_shared.md).** Quyết định nhãn, trạng thái ghế, chuyển chế độ và phản hồi đến trễ dùng hàm thuần trong tệp TypeScript ngoài giao diện. Truyền thời gian, quyền và trạng thái kết nối vào. Quy tắc máy chủ ở `policies/`, dịch vụ nhận đúng các phụ thuộc cần dùng qua hàm tạo. Tách điều phối khỏi từng thao tác. Kiểm tra mọi nhánh bằng dữ liệu mẫu hoặc đối tượng giả nhỏ, không cần trình duyệt, máy chủ hay cơ sở dữ liệu. Kiểm tra riêng giao dịch và khóa trên PostgreSQL cục bộ ở giai đoạn triển khai.

### Tiêu chí duyệt bằng tình huống

- [ ] **Nhận ra ngay việc cần làm.** Cho năm người mới nhìn sảnh trong năm giây. Ít nhất bốn người chỉ ra cách tìm bàn. Với cùng dữ liệu có người đi và người ngồi, nhận ra cả hai tư thế và chọn được bàn bằng hai thao tác từ biển. Sảnh trống không có người giả.
- [ ] **Tìm Minh.** Thử người lạ và bạn bè, đổi Public sang Private từ tab khác, phòng kín và mất quyền khi đang xem trước. Chỉ hiện tên gắn với bàn khi cả hai công khai. Kiểm tra payload và kết quả đang mở.
- [ ] **Tranh ghế.** Hai thành viên mới ở hai máy chủ cùng chọn ghế cuối. Một người ngồi, người kia nhận lựa chọn tiếp theo. Mở thêm tab rồi ngắt máy chủ thứ nhất. Không nhân đôi người, thiết bị, phút học hay tin nhắn. Kiểm tra cả lượt HTTP thành công trước khi mất snapshot.
- [ ] **Quyền media.** Thử Watch, từ chối mic, hủy xem thử camera, bật camera thứ năm, rời lúc chờ quyền, Deep focus và thu hồi quyền giữa cuộc gọi. Không phát ngoài ý muốn kể cả sau kết nối lại. Xác minh độc lập bằng máy nhận.
- [ ] **Khôi phục.** Ngắt riêng cảnh, cuộc gọi rồi kết nối phòng. Thử trở lại đúng phiên, sang phiên mới, mất ghế và đổi tài khoản lúc chờ. Nháp chỉ hiện lại cho đúng chủ trong đúng phiên. Sự cố cảnh riêng lẻ không làm ngắt cuộc gọi. Mất quyền phòng không được hiện thông báo đang học bình thường.
- [ ] **Học trọn lượt bằng 2D.** Dùng bàn phím, trình đọc màn hình và cảm ứng ở 320, 375, 768, 1024 và 1440 px. Thử tên dài, nhiều người xem, bàn phím ảo và giảm chuyển động. Ở 375 × 812 thấy tên bàn đầu trong danh sách trước khi cuộn. Không tràn ngang, mất tiêu điểm hay che Leave. Đổi cách xem giữa phiên rồi hoàn tất và đối chiếu tổng kết.
- [ ] **100 người toàn hệ thống.** Thử 100 người đi trong một sảnh. Thử tiếp 40 người đi và 60 người ngồi ở 10 bàn sáu chỗ. Bắt đầu với 4 bàn có video, tăng đến cả 10 bàn, mỗi bàn phát 4 camera. Lặp với cache lạnh, mất Redis, hỏng một máy chủ, 100 người nối lại và gián đoạn PostgreSQL. Ghi p95, số truy vấn, lưu lượng video và thời gian phục hồi. Bất kỳ lần lộ dữ liệu sai quyền hoặc báo đã lưu nhầm nào cũng khiến kiểm tra thất bại.
