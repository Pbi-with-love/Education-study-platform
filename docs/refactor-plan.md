# Education Study Platform: kế hoạch refactor và xây dựng

Dec 24, 2026 · @Tai Mai

## Tóm tắt

Nên thu dự án về một sản phẩm: **phòng học nhóm có nhịp**. Nhóm 3 đến 6 người đặt mục tiêu, focus cùng nhau, thảo luận có khung, rồi nhận quiz và lịch ôn. Cả 34 insight trong doc [Education](https://docs.google.com/document/d/16ATywWhKu59QWUMGakfGByPdz4lYIMTLpAqp92ktIgA/edit) vẫn có chỗ, nhưng chia ra ba bản R1, R2, R3 và một phần để sau.

- **Vì sao đang rối:** mỗi insight đang là một tính năng rời. Trong khi đó phòng học chưa ổn định, và một số số liệu trên dashboard không phải số thật.
- **Cách gỡ:** mọi hành động trong buổi học ghi thành sự kiện. Streak, badge, feed, recap và ranking đều tính từ đó.
- **Kiến trúc:** một backend Express chia theo module, một worker, Postgres và Redis. Frontend React có router, TanStack Query và shadcn/ui.
- **Thứ tự:** dọn nền, sửa phòng và giao diện, ra R1, rồi mới tới AI và cộng đồng. Tổng cộng 24 spec cho tới hết R2.
- **Cần làm ngay:** đổi mật khẩu database đang lộ trong repo public.
- **Cần bạn chốt:** người dùng đầu tiên (Q-01), deadline và số giờ làm mỗi tuần (Q-03).

Mã E1 đến E20 là insight ở phần Education layer của doc gốc (không có số 19), S1 đến S15 là phần Social layer.

## Hiện trạng repo: code đã phân lớp, nhưng trạng thái phòng và số liệu đang sai

Repo không cần viết lại từ đầu. Ở commit `70cd087` (21/12/2026), backend đã là TypeScript, chia routes → controllers → services → repositories. Cả 57 test backend và 55 test frontend đều pass khi chạy lại ngày 24/12/2026.

**Việc gấp, làm trước mọi thứ khác:** `CLAUDE_AlreadyImplement.md` (khoảng dòng 246) ghi mật khẩu database Supabase dạng chữ thường, và repo đang public. Đổi mật khẩu trên Supabase trước, rồi mới xoá file. Chỉ xoá file là chưa đủ, vì mật khẩu vẫn còn trong lịch sử git.

### Lỗi đã tái hiện bằng test

Bộ test hiện có không bắt được các lỗi này. Cột cuối là spec sẽ sửa, xem phần Lộ trình.

| Lỗi | Kết quả chạy thử | Spec |
| --- | --- | --- |
| Người ngoài phòng gửi được chat | Tài khoản không có trong `room_members` vẫn gửi được, cả phòng nhận | 015 |
| Khoá chat ở phase PROBLEM chỉ có trên giao diện | Gửi thẳng qua socket vẫn lọt | 015 |
| Phòng private hoặc đã đầy vẫn vào được | Phòng private, sức chứa 1: người thứ hai join trả về 200 | 016 |
| Host vào lại phòng thì mất vai trò | `role` đổi từ `host` thành `member` | 016 |
| Đóng tab không kết thúc buổi học | `left_at` vẫn trống; sau 10 giờ offline, dashboard báo 600 phút học | 017 |
| Một người mở 2 tab hiện thành 2 người | 2 ô thành viên cho 1 tài khoản | 017 |
| Timer mất khi cả phòng rớt mạng | Rớt 200 ms là mất timer, database vẫn ghi `running` | 018 |
| Phút tập trung là số ước lượng | API trả về 75% tổng thời gian khi không có dữ liệu thật (`userService.ts`) | 019 |

### Vấn đề thấy khi đọc code

- **Ba bảng không có code nào ghi vào:** `user_daily_metrics`, `user_topic_progress`, `activity_feed`. Vì vậy streak luôn bằng 0, còn skill tree và activity feed luôn trống.
- **Rớt mạng thì không tự vào lại phòng.** Frontend không xử lý reconnect, và socket giữ token cũ trong khi token chỉ sống 15 phút.
- **Không có URL.** `App.tsx` đổi trang bằng state, nên F5 là về Landing và không gửi được link phòng cho bạn bè.
- **Trạng thái phòng nằm trong RAM** (`roomStore.ts`), nên restart server là mất và không chạy được 2 server.
- **Video là P2P, chỉ có STUN,** không có TURN cho các mạng chặn kết nối trực tiếp.
- **Landing có số liệu và tên trường chưa có thật** (12,408 người đang học, MIT, Stanford). Cần bỏ trước khi public.
- **Chưa có** CI, migration, rate limit, và kiểm tra dữ liệu đầu vào ở socket.
- **Sản phẩm đang có 3 tên:** Education Online (README), Nexus (giao diện), Education-study-platform (repo).

## Research: sản phẩm đông người dùng xoay quanh một nhịp học đơn giản

StudyStream và YPT đều dựa trên một vòng lặp ngắn: ngồi vào học và thấy người khác cũng đang học. StudyStream mở phòng focus miễn phí khi còn chưa chốt cách kiếm tiền.

| Sản phẩm | Lõi của họ | Bài học cho dự án này |
| --- | --- | --- |
| [StudyStream](https://techcrunch.com/?p=2213744) | Phòng focus 24/7 trên Zoom, tới 1.000 người, khoá mic và chat, có moderator. Việc nói chuyện nằm ở Discord. | Im lặng là mặc định khi focus, trò chuyện có chỗ riêng. Phòng public cần moderation từ bản đầu. |
| [YPT (Yeolpumta)](https://apps.apple.com/kr/app/ypt-yeolpumta/id1441909643?l=en-GB) | Đo giờ học theo môn, nhóm bạn thấy trạng thái của nhau, xếp hạng realtime. Tự công bố 5 triệu người dùng. | Giờ học là dữ liệu lõi, nên phải đúng trước khi làm streak hay ranking. Nhóm cố định quan trọng hơn phòng ngẫu nhiên. |
| [Group chat của ChatGPT](https://www.eweek.com/de/news/openai-launches-group-chats-apac/) (11/2025) | Nhiều người chung một thread, AI chỉ lên tiếng khi được hỏi. | Có AI trong phòng chat không còn là điểm khác biệt. AI phải gắn với buổi học: recap, quiz, nhắc ôn. |

### Bằng chứng cho các insight

| Insight | Bằng chứng tìm được | Ảnh hưởng tới plan |
| --- | --- | --- |
| Học có người bên cạnh (E1) | Bằng chứng còn yếu. Một khảo sát 1.600 sinh viên cho thấy lý do chính là trách nhiệm và niềm vui, [chưa có thử nghiệm lớn](https://www.popsci.com/health/body-doubling-focus-benefits/). | Không quảng cáo là tăng năng suất. Tự đo bằng tỉ lệ hoàn thành buổi học. |
| Kiến thức nhanh quên (E15) | Trong 10 kỹ thuật học, tự kiểm tra và ôn giãn cách được [đánh giá cao nhất](https://scholars.duke.edu/publication/954654), còn tóm tắt bị xếp mức thấp. | Chỉ có AI recap là chưa đủ. Recap phải dẫn tới quiz và lịch ôn. |
| Thi đua tạo động lực (E7, S8) | Kết hợp thi đua với hợp tác [tốt hơn thi đua đơn thuần](https://link.springer.com/article/10.1007/s10648-019-09498-w), nhưng nhóm nghiên cứu còn nhỏ. Badge và leaderboard hay đi kèm [tác dụng ngược](https://arxiv.org/pdf/2305.08346). | Nhóm đấu nhóm trước. Xếp hạng cá nhân chỉ trong nhóm bạn và phải tự bật. |
| Thưởng ngẫu nhiên (E8) | Chưa tìm bằng chứng riêng. | Chỉ là vật trang trí bất ngờ, không bán và không nhân XP. |

### Bài học kỹ thuật

- **Socket.IO có thể khôi phục kết nối ngắn,** nhưng [không phải lần nào cũng thành công](https://socket.io/docs/v4/connection-state-recovery/). Tính năng này chạy với Redis Streams adapter, không chạy với Redis adapter thường. Server vẫn cần gửi lại toàn bộ trạng thái phòng khi client quay lại.
- **Video P2P chỉ hợp với phòng rất nhỏ.** Từ 3 người trở lên, [media server cho chất lượng tốt hơn](https://bloggeek.me/webrtc-p2p-mesh/). [LiveKit](https://docs.livekit.io/concepts/livekit-sfu/) là lựa chọn mã nguồn mở, một node chạy được mà không cần dịch vụ khác.

Phạm vi research: so sánh ở mức sản phẩm và tài liệu công khai. Chưa đọc source code của các dự án mở cùng hướng như `studi.io` hay LionBot.

## Định hướng: làm thật tốt một buổi học nhóm có nhịp

Sản phẩm là phòng học có cấu trúc cho nhóm 3 đến 6 sinh viên IT học DSA và backend. Đối tượng này là giả định, dựa trên các topic đang có trong `seed.ts` (xem Q-01).

*Diagram: Buổi học kết thúc bằng lịch ôn, nên người học có lý do quay lại (vòng lặp cốt lõi · 6 bước)*

+ 1\. Vào phòng · Rejoin một chạm, xem trước · Link mời, vào im lặng · E11, E12, E16, S11
+ 2\. Đặt mục tiêu · Mỗi người 1 đến 3 mục tiêu · Cả phòng nhìn thấy · E1, E4
+ 3\. Focus cùng nhau · Pomodoro chung, chat ẩn đi · Status: coding, reading, stuck · E1, E9
+ 4\. Giải lao và hỏi · Chat mở lại, nói chuyện nhẹ · Câu hỏi ẩn danh, upvote · E2, E3, S10
+ 5\. Thảo luận có khung · Vấn đề, ý tưởng, lời giải · Chọn câu trả lời hay nhất · E5, E17, S6
+ 6\. Recap và quiz (highlighted) · Số phút thật, mục tiêu xong · 3 đến 5 câu quiz từ buổi học · E4, E15
+ Sự kiện của buổi học: nguồn của streak, skill tree, feed, badge, ranking
+ 1\. Vào phòng → 2. Đặt mục tiêu
+ 2\. Đặt mục tiêu → 3. Focus cùng nhau
+ 3\. Focus cùng nhau → 4. Giải lao và hỏi
+ 4\. Giải lao và hỏi → 5. Thảo luận có khung
+ 5\. Thảo luận có khung → 6. Recap và quiz
+ 6\. Recap và quiz → 1. Vào phòng: nhắc ôn sau 1, 3, 7 ngày
+ 5\. Thảo luận có khung → Sự kiện của buổi học: nguồn của streak, skill tree, feed, badge, ranking

Streak, skill tree, feed, badge và ranking không cần nhập dữ liệu riêng. Chúng đều được tính từ sự kiện của buổi học. Nhờ vậy 34 insight thành một hệ thống, thay vì 34 tính năng rời.

### Insight nào làm ở bản nào

| Bản | Đạt được gì | Insight | Tính năng chính |
| --- | --- | --- | --- |
| R1: Phòng học có nhịp | Một nhóm học trọn một buổi, số liệu đúng | E1, E2, E3, E5, E9, E11, E12, S6, S10, S11, S12, S13 | Status, mục tiêu, pomodoro chung, phase, câu hỏi ẩn danh, reaction, Explore, rejoin, dashboard thật |
| R2: Quay lại | Nhóm có lý do học tiếp tuần sau | E4, E6, E13, E15, E16, E17, S3, S14 | AI recap, quiz, lịch ôn, nhóm cố định, group chat, thông báo, ghim khoảnh khắc Aha |
| R3: Cộng đồng | Người học tìm được nhau ngoài nhóm | E7, E8, E10, E20, S1, S2, S4, S5, S7, S8, S9, S15 | Feed, follow, gợi ý bạn học, Q&A, thử thách tuần, bàn học ảo, note và blog |
| Để sau | Chỉ làm khi R1 đến R3 có người dùng thật | E14, E18 | Tutor, tip, SOS bounty, heatmap |

Một số phần nặng của R2 và R3 cũng để sau: speech-to-text (E13), Shadow Replay (E16), AI chấm battle (E7), portfolio PDF và LinkedIn (E20), voice breakout (S13).

### Chỗ nên làm khác doc gốc

- **Vào im lặng (E12):** phòng vẫn thấy “1 người đang xem”, chỉ không thấy tên. Người đang nói có quyền biết có người nghe.
- **Recap (E4):** luôn kèm quiz, vì chỉ đọc tóm tắt thì khó nhớ.
- **Ranking (S8):** mặc định là mục tiêu chung của nhóm, xếp hạng cá nhân phải tự bật.
- **Camera (E1):** là tuỳ chọn, tối đa 4 người bật cùng lúc cho tới khi có LiveKit.
- **Landing 3D:** làm sau R1. Lúc đó mới có số liệu và ảnh chụp thật để kể chuyện.

### Đo thành công

Các mốc dưới đây là đề xuất để có cái so sánh, vì chưa có số liệu nền.

| Chỉ số | Cách đo | Mốc đề xuất |
| --- | --- | --- |
| Hoàn thành buổi học | Tỉ lệ người ở lại hết chu kỳ focus đầu tiên | ≥ 60% |
| Quay lại | Tỉ lệ người có buổi thứ hai trong 7 ngày | ≥ 30% |
| Nhóm còn sống (từ R2) | Tỉ lệ nhóm có ít nhất 2 buổi mỗi tuần | ≥ 40% |

## Yêu cầu chức năng (FR)

R1 có 24 yêu cầu, đều là Must trừ FR-02. R2 có 9 yêu cầu, đủ chi tiết để viết spec khi R1 xong. R3 mới ở mức nhóm tính năng.

### R1: Phòng học có nhịp

**Tài khoản và Explore**

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-01 | Đăng ký, đăng nhập, giữ phiên | F5 vẫn ở đúng trang và vẫn đăng nhập. Refresh token đã dùng thì bị từ chối |  |
| FR-02 (Should) | Onboarding chọn 1 đến 5 topic, trình độ, mục tiêu | Bỏ qua được. Explore ưu tiên phòng đúng topic | S11 |
| FR-03 | Explore lọc phòng theo topic, trình độ, trạng thái | Số người là số đang online thật, trễ tối đa 5 giây | S11 |
| FR-04 | Xem trước phòng | Thấy topic, phase, thời gian còn lại, số người. Không thấy nội dung chat | E12 |
| FR-05 | Smart rejoin | Phòng gần nhất còn mở nằm đầu Explore, bấm một lần là vào | E11 |

**Phòng và quyền**

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-06 | Tạo phòng: tên, topic, trình độ, loại (focus, discussion, chill), public hoặc private, 2 đến 20 người | Tạo xong có link `/rooms/:slug` gửi được cho bạn | S10 |
| FR-07 | Link mời cho phòng private | Không có link hợp lệ thì nhận 403. Link hết hạn sau 7 ngày, host thu hồi được |  |
| FR-08 | Kiểm tra trước khi cho vào phòng | Phòng đóng, phòng đầy và bị ban có thông báo lỗi riêng, không ghi dữ liệu |  |
| FR-09 | Vào im lặng | Phòng thấy số người đang xem. Người xem không gửi được chat, reaction, mic | E12 |
| FR-10 | Vai trò host, moderator, member | Host vắng quá 2 phút thì quyền điều khiển tạm chuyển cho moderator, hoặc người vào sớm nhất. Host quay lại thì nhận lại quyền |  |
| FR-11 | Kick, ban, xoá tin, báo cáo | Người bị ban không vào lại được. Báo cáo lưu kèm tin nhắn gốc |  |

**Nhịp buổi học**

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-12 | Presence và status coding, reading, stuck | Một tài khoản là một ô, dù mở mấy tab. Rớt mạng dưới 30 giây chưa tính là rời | E1 |
| FR-13 | Mục tiêu đầu buổi, 1 đến 3 mục | Tick xong thì cả phòng thấy | E1 |
| FR-14 | Pomodoro chung: start, pause, resume, cancel | Các máy lệch nhau tối đa 1 giây. Restart server không mất timer | E9 |
| FR-15 | Focus Mode | Khi focus chạy: chat thu gọn, tắt mic, ẩn thông báo. Mỗi người tự tắt được | E9 |
| FR-16 | Phase Problem, Discussion, Solution, Summary | Chỉ host hoặc moderator đổi được. Server kiểm tra luật khoá chat | E5 |
| FR-17 | Giờ break và phòng chill | Break thì chat mở ở mọi phase. Phòng chill không có phase | S10 |

**Tương tác**

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-18 | Chat realtime theo phòng | Lưu xong mới phát. Rớt mạng rồi vào lại không mất tin, không trùng tin | S13 |
| FR-19 | Reaction 👍 🤯 ❓ | Bấm lại để bỏ. Mỗi loại tính một lần cho một người | E2 |
| FR-20 | Câu hỏi ẩn danh, có upvote | Không API hay event nào trả tên tác giả cho thành viên. Hệ thống vẫn lưu tác giả để xử lý báo cáo | E2, E3 |
| FR-21 | Chọn câu trả lời hay nhất | Người hỏi hoặc host chọn. Người trả lời được ghi nhận | S6 |

**Tiến bộ**

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-22 | Tổng kết cuối buổi, chưa cần AI | Có số phút focus, mục tiêu đã xong, câu hỏi đã trả lời | S12 |
| FR-23 | Dashboard từ dữ liệu thật | Phút focus là thời gian có mặt trùng với chu kỳ focus. Streak tính theo múi giờ của người dùng | S12 |
| FR-24 | Achievement theo luật | Mỗi achievement cấp đúng một lần, xử lý lại sự kiện cũng không cấp trùng | E1 |

### R2: Quay lại

| ID | Hệ thống phải | Nghiệm thu | Insight |
| --- | --- | --- | --- |
| FR-30 | AI recap sau buổi học | Có trong 60 giây. Mỗi ý dẫn về tin nhắn gốc. Host sửa và xoá được | E4, E13 |
| FR-31 | Quiz 3 đến 5 câu từ buổi học | Người học xem và sửa trước khi lưu thành thẻ ôn | E15 |
| FR-32 | Lịch ôn sau 1, 3, 7 ngày | Trả lời sai thì thẻ quay về mốc 1 ngày | E15 |
| FR-33 | Khởi động khi chờ một mình | Sau 30 giây chưa có ai, hiện thẻ đến hạn và recap buổi trước | E16 |
| FR-34 | AI viết lại câu hỏi cho rõ | Người hỏi thấy cả hai bản và tự chọn trước khi gửi | E3 |
| FR-35 | Ghim khoảnh khắc Aha thành note | Note có tên người đóng góp. Chỉ public khi người đó đồng ý | E17 |
| FR-36 | Nhóm cố định tối đa 12 người, có logo, phòng riêng, streak | Streak tuần tăng khi có ít nhất 2 thành viên học chung một buổi | E6 |
| FR-37 | Group chat còn lại sau buổi học | Recap mới nhất được ghim đầu | S3 |
| FR-38 | Thông báo và mention | Bật tắt theo từng loại. Nhắc ôn tối đa 1 lần mỗi ngày | E15, S14 |

### R3: Cộng đồng

| Nhóm tính năng | Nội dung | Insight |
| --- | --- | --- |
| Feed và follow | Chia sẻ hoạt động học, người dùng tự bật từng loại | S1, S4 |
| Tìm bạn học | Gợi ý theo topic, trình độ và khung giờ hay học | S2 |
| Bảng Q&A | Câu hỏi chưa có lời đáp trong phòng được đưa ra bảng chung | S7 |
| Thử thách tuần | Nhóm đấu nhóm, người xem bình chọn, ranking bạn bè tự bật | E7, S8 |
| Hồ sơ học tập | Badge, bàn học ảo, vật phẩm bất ngờ, chia sẻ thành tích | E8, E20, S5, S9 |
| Note và blog | Biến thảo luận thành bài viết, bài nổi bật trong tuần | S15 |
| AI phản biện | Đưa ra hướng giải ngược lại để nhóm tranh luận, host bật tắt | E10 |

## Yêu cầu phi chức năng (NFR)

Quy mô thiết kế cho R1 là 500 kết nối cùng lúc trong 50 phòng. Đây là giả định để có mốc test, chưa phải dự báo người dùng.

| ID | Nhóm | Yêu cầu | Cách kiểm tra |
| --- | --- | --- | --- |
| NFR-01 | Tốc độ | Tin chat tới người khác trong 200 ms (p95) ở quy mô thiết kế | Load test k6 |
| NFR-02 | Tốc độ | API đọc trả lời trong 300 ms (p95) | Load test k6 |
| NFR-03 | Tốc độ | Trang Explore có LCP tối đa 2,5 giây trên mạng 4G. Hiệu ứng 3D tải riêng | Lighthouse trong CI |
| NFR-04 | Ổn định | Rớt mạng dưới 2 phút: tự vào lại phòng trong 3 giây sau khi có mạng, không mất tin | Playwright ngắt mạng |
| NFR-05 | Ổn định | Restart API không làm mất timer, phase, danh sách thành viên | Test tích hợp |
| NFR-06 | Đúng số liệu | Phút học lệch tối đa 1 phút so với thực tế. Không hiển thị số ước lượng | Test với đồng hồ giả |
| NFR-07 | Mở rộng | Chạy 2 tiến trình API cùng lúc, bộ test socket vẫn pass | CI chạy 2 instance |
| NFR-08 | Bảo mật | Mọi socket event và API đều kiểm tra input và quyền. Mỗi event có test từ chối người ngoài phòng | Test tích hợp |
| NFR-09 | Bảo mật | Giới hạn 5 tin chat mỗi 5 giây cho một người, 10 lần đăng nhập sai mỗi 15 phút cho một IP | Test tích hợp |
| NFR-10 | Bảo mật | Không có mật khẩu hay key trong repo | Quét secret trong CI |
| NFR-11 | Riêng tư | Người dùng tải về và xoá được dữ liệu của mình. AI chỉ đọc phòng đã bật AI, và phòng thấy rõ điều đó | Test và review |
| NFR-12 | Dễ dùng | Đạt WCAG 2.2 mức AA, dùng được bằng bàn phím ở màn hình rộng 375 px | axe và Playwright, đã có sẵn |
| NFR-13 | Dễ sửa | Module không import file bên trong của module khác | ESLint trong CI |
| NFR-14 | Dễ sửa | Phần luật nghiệp vụ có test phủ ít nhất 80% | Vitest coverage |
| NFR-15 | Theo dõi | Mỗi request và socket event có mã theo dõi trong log. Có cảnh báo khi tỉ lệ lỗi vượt 1% | pino, trang health |
| NFR-16 | Chi phí AI (R2) | Có hạn mức mỗi người mỗi ngày. AI lỗi thì phòng học vẫn chạy bình thường | Test tắt AI |

## Kiến trúc: một backend chia theo module, nối nhau bằng sự kiện

Giữ một backend Express và chia theo nghiệp vụ, thay vì chia theo lớp như hiện nay. Tách microservice lúc này chỉ thêm việc vận hành.

*Diagram: API ghi sự kiện cùng dữ liệu, worker tính mọi thứ còn lại (kiến trúc đích · một codebase, hai tiến trình)*

+ Backend Node.js, TypeScript
  + API: Express, Socket.IO · Kiểm tra input và quyền · Các module nghiệp vụ · Ghi dữ liệu kèm sự kiện
  + Worker · Tính streak, badge, feed · Kết thúc timer, nhắc ôn · Gọi AI, gửi email
+ Web app React · Tailwind, shadcn/ui · TanStack Query · Reducer cho phòng
+ LiveKit (R3) · Video và âm thanh · Thay P2P tự viết
+ Redis · Ai đang online · Hàng đợi BullMQ · Nối các server socket
+ PostgreSQL (highlighted) · Nguồn dữ liệu chính · Bảng domain\_events · Timer và phase
+ Dịch vụ ngoài (R2) · AI provider · Email
+ Web app React ↔ API: Express, Socket.IO: HTTP, socket
+ Web app React ⇢ LiveKit (R3): khi bật camera
+ API: Express, Socket.IO → Worker: job BullMQ
+ API: Express, Socket.IO → Redis
+ API: Express, Socket.IO → PostgreSQL
+ Worker ↔ PostgreSQL
+ Worker → Dịch vụ ngoài (R2)

Worker dùng chung codebase với API, chỉ khác file khởi động. Lúc đầu chạy cả hai trên một máy.

### Năm quy tắc

1. **Module chỉ gọi nhau qua `index.ts`.** Không module nào query bảng của module khác.
2. **Dữ liệu và sự kiện được ghi trong cùng một transaction.** Worker đọc `domain_events` rồi cập nhật số liệu, badge, feed. Xử lý lại một sự kiện không làm sai số.
3. **RAM của server không giữ trạng thái phòng.** Presence nằm ở Redis, timer và phase nằm ở Postgres.
4. **Mọi socket event đi qua cùng một chuỗi:** Zod, đang ở trong phòng, đúng vai trò, rate limit, service, trả ack. Lỗi luôn có mã, không im lặng bỏ qua như hiện nay.
5. **HTTP và socket gọi chung một service.** Hiện việc đóng phòng được viết hai lần, ở `roomService` và `realtimeService`.

### Backend

```
packages/contracts/     Zod schema cho HTTP và socket, FE và BE dùng chung
backend/src/
  main/                 api.ts, worker.ts, container.ts
  platform/             db, redis, queue, realtime, http, logger, config
  modules/
    identity/           đăng nhập, hồ sơ, cài đặt
    rooms/              phòng, thành viên, link mời, quyền
    sessions/           buổi học, presence, mục tiêu, phase
    focus/              pomodoro
    discussion/         chat, reaction, câu hỏi, câu trả lời
    progress/           số liệu ngày, streak, achievement, skill
    moderation/         ban, báo cáo
    review/             R2: recap, quiz, lịch ôn
    groups/             R2: nhóm, streak nhóm
    notifications/      R2: thông báo, mention
    ai/                 R2: gọi model, hạn mức
    social/             R3: feed, follow, Q&A
```

Mỗi module có các file `http.ts`, `socket.ts`, `service.ts`, `policy.ts`, `repository.ts`, `events.ts`, `index.ts`. File nào không cần thì bỏ.

### Frontend

```
frontend/src/
  app/                  router, providers, layout
  components/ui/        shadcn
  features/
    auth/  explore/  dashboard/  profile/  landing/
    room/
      state/            roomReducer.ts, RoomProvider.tsx
      media/            WebRTC, sau này là LiveKit
      components/       Timer, Chat, Questions, Goals, Participants
    review/  groups/    R2
  lib/                  http, socket, queryClient
```

| Loại state | Nơi giữ |
| --- | --- |
| Dữ liệu từ API: phòng, hồ sơ, dashboard | TanStack Query |
| Phòng đang học | Một reducer, nhận `room:snapshot` rồi các event sau đó |
| Trang, phòng, bộ lọc | URL, qua React Router |
| Mở đóng panel, form | `useState` trong component |

### Tech stack

| Phần | Chọn | Thay cho | Lý do |
| --- | --- | --- | --- |
| API | Express 5, TypeScript | Express 4 | Lỗi trong hàm async tự tới error handler |
| Database | PostgreSQL, `pg`, SQL trong repository | Giữ nguyên | Đã có test bao phủ, đổi sang ORM chưa có lợi |
| Migration | node-pg-migrate | Chạy lại `schema.sql` | `CREATE TABLE IF NOT EXISTS` không sửa được bảng đã có |
| Kiểm tra input | Zod trong `packages/contracts` | Type viết riêng ở hai bên | Đổi một chỗ, cả FE và BE báo lỗi ngay |
| Realtime | Socket.IO, Redis Streams adapter | Map trong RAM | Khôi phục kết nối và chạy được nhiều server |
| Việc nền | BullMQ | `setTimeout` | Timer và job còn nguyên sau khi restart |
| Routing | React Router | State trong `App.tsx` | Có link phòng và F5 đúng trang |
| Dữ liệu FE | TanStack Query | `useEffect` và fetch | Tự làm mới, sửa luôn lỗi dashboard cũ số trong `IDEAS.md` |
| Giao diện | Tailwind 4, shadcn/ui | Component tự viết | Dialog, menu, tab dùng được bằng bàn phím. Giữ theme glass bằng CSS variables |
| Log, CI | pino, GitHub Actions | `console`, chưa có CI | Theo dõi được lỗi, chặn code hỏng trước khi merge |
| Video | P2P tối đa 4 camera, LiveKit ở R3 | P2P không giới hạn | Phòng học không phụ thuộc video |

### Hai luồng khó nhất

**Kết thúc một chu kỳ focus**

1. Host bấm start. Service lưu giờ kết thúc vào `ends_at` rồi hẹn một job đúng giờ đó.
2. Client tự đếm ngược từ `ends_at`, có bù phần lệch giờ với server.
3. Job chạy. Nếu chu kỳ vẫn đang chạy và đã tới giờ thì đóng lại, ghi `focus.completed`, báo cho phòng.
4. Worker cộng phút focus cho từng người có mặt, rồi xét streak và achievement.

**Rớt mạng rồi quay lại**

1. Socket ngắt. Server giữ chỗ 30 giây trong Redis.
2. Client lấy access token mới, kết nối lại, gửi `room:join` kèm id tin nhắn cuối cùng đã nhận.
3. Server trả `room:snapshot`: thành viên, phase, timer, câu hỏi và các tin bị lỡ.
4. Quá 30 giây thì buổi học của người đó được đóng tại đúng lúc rớt mạng.

## Data model và API

Giữ cả 17 bảng hiện có. R1 sửa 5 bảng và thêm 7 bảng, R2 thêm 8 bảng.

### Sự kiện: nơi các insight nối với nhau

Muốn thêm một tính năng kiểu “cho người học thấy tiến bộ” thì thêm một bên nhận sự kiện, không sửa code phòng học.

| Sự kiện | Ghi khi | R1 dùng để | R2 và R3 dùng để |
| --- | --- | --- | --- |
| `session.joined`, `session.left` | Vào phòng, rời phòng hoặc quá 30 giây rớt mạng | Phút học, số phòng, thời gian theo topic | Gợi ý bạn học theo khung giờ |
| `focus.completed` | Hết một chu kỳ focus | Phút focus, streak, achievement | Streak nhóm, thử thách tuần |
| `goal.completed` | Tick một mục tiêu | Báo cho phòng, achievement | Feed, bàn học ảo |
| `question.asked`, `answer.accepted` | Gửi câu hỏi, chọn câu trả lời hay | Điểm đóng góp | Bảng Q&A, người đóng góp nổi bật |
| `session.ended` | Phòng hết người hoặc host đóng | Tổng kết buổi học | AI recap, quiz, lịch ôn |
| `achievement.unlocked` | Đạt một mốc | Toast | Thông báo, feed |
| `card.reviewed` (R2) | Trả lời một thẻ ôn |  | Skill tree, streak |

Tin chat không tạo sự kiện riêng, vì bảng `room_messages` đã có đủ dữ liệu để đếm.

### Bảng cần sửa ở R1

| Bảng | Thay đổi |
| --- | --- |
| `room_sessions` | Mỗi phòng chỉ có một buổi đang mở (unique index). Thêm `phase` |
| `session_participants` | Mỗi người chỉ có một lượt đang mở trong một buổi. Thêm `last_seen_at` |
| `pomodoro_cycles` | Thêm `ends_at`, `remaining_ms`. Mỗi phòng chỉ có một chu kỳ đang chạy hoặc tạm dừng |
| `room_messages` | `room_id` bắt buộc có. Thêm `client_message_id` để chống trùng, `question_id` để gắn câu trả lời |
| `study_rooms` | Thêm loại phòng `chill` |

Hai ràng buộc “một buổi đang mở”, “một lượt đang mở” và việc bắt buộc có `room_id` đã được đề xuất trong `docs/db-review.md` (D1, D2, D5).

### Bảng mới

| Bảng | Bản | Dùng cho |
| --- | --- | --- |
| `domain_events` | R1 | Lưu sự kiện, chỉ thêm không sửa |
| `event_consumptions` | R1 | Ghi bên nào đã xử lý sự kiện nào, để không tính trùng |
| `session_goals` | R1 | Mục tiêu đầu buổi (FR-13) |
| `questions`, `question_votes` | R1 | Câu hỏi ẩn danh, upvote, câu trả lời được chọn (FR-20, FR-21) |
| `room_invites` | R1 | Link mời (FR-07) |
| `reports` | R1 | Báo cáo vi phạm (FR-11) |
| `groups`, `group_members` | R2 | Nhóm cố định. Group chat dùng luôn chat của phòng riêng của nhóm |
| `session_recaps`, `notes` | R2 | Recap và khoảnh khắc Aha |
| `review_cards`, `review_logs` | R2 | Quiz và lịch ôn |
| `notifications`, `ai_usage` | R2 | Thông báo, hạn mức AI |

### HTTP API thay đổi ở R1

Lỗi có thêm `code` cố định, ví dụ `{ ok: false, code: "ROOM_FULL", message }`. Các endpoint auth giữ nguyên.

| Endpoint | Thay đổi | FR |
| --- | --- | --- |
| `GET /api/rooms` | Thêm lọc `topic`, `level`, `state` và phân trang | FR-03 |
| `GET /api/rooms/:slug/preview` | Mới | FR-04 |
| `POST /api/rooms` | Thêm `visibility`, `maxCapacity`, loại `chill` | FR-06 |
| `POST /api/rooms/:id/invites`, `DELETE /api/invites/:id` | Mới | FR-07 |
| `POST /api/rooms/:id/join` | Nhận `inviteCode`, `silent`. Trả 403 hoặc 409 kèm `code` | FR-08, FR-09 |
| `PATCH /api/rooms/:id/members/:userId` | Mới: đổi vai trò, ban | FR-10, FR-11 |
| `POST /api/reports` | Mới | FR-11 |
| `GET /api/rooms/:id/messages` | Mới: tải tin cũ | FR-18 |
| `GET /api/sessions/:id/summary` | Mới | FR-22 |
| `GET /api/users/metrics` | Bỏ số ước lượng, thêm khoảng ngày | FR-23 |
| `PUT /api/users/onboarding` | Mới | FR-02 |

### Socket event thay đổi ở R1

Mọi event từ client đều nhận ack `{ ok, data }` hoặc `{ ok, code }`. Event `pomodoro:*`, `reaction:*` và `room:phase:set` giữ tên cũ.

| Event | Chiều | Thay đổi |
| --- | --- | --- |
| `room:join` | Client gửi | Thêm `lastMessageId`. Ack trả `room:snapshot` |
| `room:snapshot` | Server gửi | Mới, thay cho `room:joined` và `room:presence` |
| `chat:send` | Client gửi | Thêm `clientMessageId` |
| `goal:set`, `goal:toggle`, `goal:updated` | Hai chiều | Mới |
| `question:ask`, `question:vote`, `question:accept`, `question:updated` | Hai chiều | Mới. Dữ liệu gửi ra không có tác giả nếu ẩn danh |
| `room:viewers` | Server gửi | Mới: số người đang xem im lặng |
| `member:removed` | Server gửi | Mới: bị kick hoặc ban |
| `participant:*` | Hai chiều | Định danh bằng `userId`, không dùng `socketId` |

## Lộ trình: 24 spec cho tới hết R2

Số spec tiếp nối `docs/specs/011` đang có trong repo, để dùng tiếp quy trình spec và agent hiện tại. Giai đoạn 1 và 2 làm song song được, vì một bên chỉ sửa `backend/`, một bên chỉ sửa `frontend/`.

*Diagram: Sửa nền trước, có người học thật rồi mới thêm AI và cộng đồng (lộ trình · hình thoi là điều kiện để sang giai đoạn sau)*

+ 0\. Dọn nền · Spec 012–014 · Bảo mật, CI · Contracts · Migration
+ 1\. Phòng chạy đúng · Spec 015–019, backend
+ 2\. Nền giao diện · Spec 020–022, frontend
+ 3\. R1 (highlighted) · Spec 023–029 · Phòng học · có nhịp
+ 4\. R2 · Spec 030–035 · Quay lại
+ 5\. R3 · Từ spec 036 · Cộng đồng
+ CI xanh, mật khẩu
+ đã đổi · một buổi thật · trong 7 ngày
+ Hết 8 lỗi, link phòng chạy được
+ 5 người học trọn · 30% quay lại

Chưa ghi số tuần vì còn thiếu số giờ làm mỗi tuần và deadline (Q-03).

### Giai đoạn 0: Dọn nền

| Spec | Việc | Xong khi |
| --- | --- | --- |
| 012 security-ci | Đổi mật khẩu Supabase, xoá `CLAUDE_AlreadyImplement.md`, thêm GitHub Actions có Postgres và Redis, quét secret | 112 test hiện có chạy tự động trên mỗi PR |
| 013 contracts | npm workspaces, `packages/contracts` bằng Zod | Xoá được `frontend/src/types/api.ts` và `socket.ts` |
| 014 migrations | node-pg-migrate, lấy `schema.sql` làm mốc đầu, thêm D1, D2, D5 | Database mới và database cũ ra cùng một schema |

Cùng lúc đó sửa hai luật trong `docs/memory/`. `PROJECT.md` đang cấm thêm tính năng, còn `CONVENTIONS.md` đang cấm thêm router.

### Giai đoạn 1: Phòng chạy đúng (backend)

| Spec | Việc | Xong khi |
| --- | --- | --- |
| 015 socket-pipeline | Chuỗi kiểm tra chung và ack cho mọi event (FR-18, FR-19) | Người ngoài phòng bị từ chối ở từng event |
| 016 room-access | Luật vào phòng ở một chỗ: private, đầy, ban, vai trò host (FR-08) | Host vào lại vẫn là host |
| 017 presence | Presence theo người dùng trong Redis, chờ 30 giây, `room:snapshot` (FR-12) | Đóng tab thì buổi học được đóng. 2 tab vẫn là 1 người |
| 018 durable-timer | Timer và phase lưu trong Postgres, kết thúc bằng BullMQ (FR-14) | Restart giữa chừng, timer vẫn đúng |
| 019 events-worker | `domain_events`, worker, tính số liệu ngày và streak | Bỏ được công thức 75%. Chạy lại sự kiện ra cùng kết quả |

### Giai đoạn 2: Nền giao diện (frontend)

| Spec | Việc | Xong khi |
| --- | --- | --- |
| 020 router-query | React Router, TanStack Query (FR-01) | F5 vẫn ở đúng trang, mở link phòng chạy được |
| 021 shadcn | Cài shadcn/ui, chuyển token màu hiện tại sang theme, thay button, dialog, tab, menu | Bộ test a11y vẫn pass |
| 022 room-state | Một reducer cho phòng, tự vào lại khi rớt mạng, làm mới token socket | Ngắt mạng 1 phút rồi vào lại đủ tin |

Spec 022 cần 017 xong trước.

### Giai đoạn 3: R1

| Spec | Việc | FR |
| --- | --- | --- |
| 023 goals-summary | Mục tiêu đầu buổi, tổng kết cuối buổi | FR-13, FR-22 |
| 024 questions | Câu hỏi ẩn danh, upvote, câu trả lời hay nhất | FR-20, FR-21 |
| 025 rhythm | 4 phase, Focus Mode, break, phòng chill | FR-15, FR-16, FR-17 |
| 026 explore | Bộ lọc, xem trước, vào im lặng, rejoin | FR-03, FR-04, FR-05, FR-09 |
| 027 roles-moderation | Tạo phòng private, link mời, vai trò, kick, báo cáo | FR-06, FR-07, FR-10, FR-11 |
| 028 progress-ui | Dashboard, profile, achievement, onboarding từ dữ liệu thật | FR-02, FR-23, FR-24 |
| 029 release-r1 | Landing không còn số liệu bịa, load test, deploy, thử với 5 người | NFR-01 đến NFR-15 |

### Giai đoạn 4: R2

| Spec | Việc | FR |
| --- | --- | --- |
| 030 ai-recap | Lớp gọi AI đổi được nhà cung cấp, hạn mức, recap | FR-30 |
| 031 quiz-review | Quiz từ buổi học, thẻ ôn 1, 3, 7 ngày | FR-31, FR-32 |
| 032 notifications | Thông báo trong app, email, cài đặt | FR-38 |
| 033 groups | Nhóm, phòng riêng, streak nhóm, group chat | FR-36, FR-37 |
| 034 cold-start | Khởi động khi chờ, AI viết lại câu hỏi | FR-33, FR-34 |
| 035 aha-notes | Ghim đoạn hay thành note | FR-35 |

### Code hiện tại chuyển đi đâu

Chuyển từng module một trong lúc làm spec liên quan, không đổi cả repo trong một lần. Sau mỗi spec, toàn bộ test phải pass.

| File hiện tại | Chuyển tới |
| --- | --- |
| `services/roomService.ts` (322 dòng) | `modules/rooms`, `modules/sessions`, phần achievement sang `modules/progress` |
| `repositories/roomRepository.ts` (442 dòng) | Chia theo ba module trên và `modules/discussion` |
| `services/realtimeService.ts` | Bỏ. Việc đóng phòng chỉ còn một bản ở `modules/rooms` |
| `services/pomodoroService.ts` | `modules/focus` |
| `socket/roomStore.ts` | `modules/sessions`, dữ liệu sang Redis và Postgres |
| `socket/handlers/*` | `socket.ts` của từng module |
| `userService.ts`, `userRepository.ts` | `modules/identity` và `modules/progress` |
| `frontend/src/App.tsx` | `app/router.tsx` và `app/providers.tsx` |
| `pages/StudyRoom.tsx`, `useRoomSocket.ts` | `features/room/state` |
| Câu quiz viết sẵn trong `study-room/constants.ts` | Bỏ, làm lại ở spec 031 |

## Rủi ro và quyết định cần chốt

Rủi ro lớn nhất là phạm vi phình lại thành 34 tính năng làm cùng lúc.

| ID | Rủi ro | Cách giảm |
| --- | --- | --- |
| R-01 | Thêm tính năng ngoài R1 giữa chừng | Ý tưởng mới ghi vào `IDEAS.md`, chỉ xét lại khi qua mốc của giai đoạn |
| R-02 | Phòng public vắng người lúc đầu | Mời nhóm quen học bằng link riêng trước, mở Explore rộng sau |
| R-03 | Quấy rối trong phòng public hoặc câu hỏi ẩn danh | FR-11 phải xong trước khi mở cho người lạ |
| R-04 | Refactor làm hỏng phần đang chạy | Mỗi lần một module, 112 test hiện có phải pass sau từng spec |
| R-05 | Lỗi realtime chỉ hiện khi mạng yếu | Test tự động ngắt mạng, đóng tab, restart server |
| R-06 | AI recap sai hoặc tốn tiền | Dẫn về tin nhắn gốc, người dùng sửa được, có hạn mức mỗi ngày |

### Câu hỏi cần trả lời

Plan đang dùng cột “Tạm chọn”. Nếu bạn chọn khác, phần bị ảnh hưởng nằm ở cột cuối.

| ID | Câu hỏi | Tạm chọn | Ảnh hưởng tới |
| --- | --- | --- | --- |
| Q-01 | Người dùng đầu tiên là ai? | Sinh viên IT, nhóm 3 đến 6 người, học DSA và backend | Topic, Explore, quiz |
| Q-02 | Giao diện dùng tiếng gì? | Tiếng Anh như hiện tại, tách sẵn text để thêm tiếng Việt | Spec 020, 021 |
| Q-03 | Deadline là khi nào, mấy người làm, mỗi tuần mấy giờ? | Chưa có | Số spec trong R1 |
| Q-04 | Dùng AI nào, ngân sách mỗi tháng bao nhiêu? | Gemini vì repo từng dùng, viết lớp gọi AI đổi được | R2 |
| Q-05 | Tên sản phẩm là gì? | Nexus | Landing, repo, README |
| Q-06 | Có mở cho người dưới 18 tuổi không? | Chưa, R1 chỉ cho sinh viên đại học | Moderation, quyền riêng tư |
| Q-07 | Deploy ở đâu? | Nơi chạy được tiến trình liên tục cho socket và worker, database giữ ở Supabase | Spec 029 |
