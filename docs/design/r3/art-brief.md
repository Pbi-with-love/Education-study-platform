# Đề bài mỹ thuật · Bước 0

29/12/2026 · Người làm: Opus 5.6 xhigh · Người duyệt: người dùng. Chỉ design, không sửa `frontend/` hay `backend/`.

Ảnh định hướng: [sảnh](hall.png), [bàn học](table.png). Bố cục chi tiết và nội dung giao diện ở [experience.md](experience.md). Phải dựng được bằng Blender và chạy được trên web, không chỉ đẹp trong ảnh render.

## Phong cách

Thư viện gỗ cổ điển, nắng chiều xiên qua cửa vòm, cách điệu tròn trịa, chi tiết ít nhưng có chủ ý. Gỗ nâu mật ong, xanh lá rêu, kem, viền đồng. Nhân vật đầu to vừa phải, mặt đơn giản, không giống người thật. Giao diện phủ lên dùng hệ Study lamp trong `frontend/docs/style-guide.md`: nền than, chữ kem, nút chính vàng nhạt. Xanh và gỗ dành cho cảnh, không dùng cho nút.

## Cần dựng

| Nhóm | Món |
|---|---|
| Sảnh mô-đun | Sàn gỗ, thảm xanh hoa văn, tường, cột, vòm, cửa sổ vòm, trần, lan can tầng trên (chỉ để nhìn), kệ sách kèm 3 biến thể hàng sách |
| Bàn học | Bàn 6 chỗ, ghế gỗ đệm xanh, đèn đồng chụp xanh, biển tên bàn |
| Đồ vật | Sách mở, chồng sách, vở và bút, laptop, cốc, ba lô, tai nghe, đèn cầu treo, biển môn học, chậu cây, dây leo |
| Avatar | Một bộ xương, 3 dáng người, 5 tông da, 6 kiểu tóc, 4 áo, 2 quần/váy, kính, mũ, tai nghe, ba lô. Hoạt ảnh: đứng, đi, ngồi xuống, ngồi đọc, ngồi viết, ngồi gõ máy |

Logo trên laptop, sách và biển là của Nexus hoặc để trống, không dùng thương hiệu thật.

## Ngân sách

Đây là mức đề xuất để đo ở bước 1.

| Mục | Laptop | Điện thoại |
|---|---:|---:|
| Tải đầu, đã nén | 4 MB | 4 MB |
| Tam giác trong khung hình | 200.000 | 100.000 |
| Lệnh vẽ | 100 | 60 |

Tam giác và lệnh vẽ tính cả lượt vẽ bóng đổ. Avatar tối đa 6.000 tam giác khi gần, 1.500 khi xa, đã gồm phụ kiện, 40 xương, một vật liệu. Chậu cây tối đa 1.500. Dùng chung bảng màu 512 px. Ánh sáng tĩnh được bake vào lightmap tối đa 2048 px cho mỗi cảnh. Chỉ một đèn đổ bóng động. Đồ lặp lại phải dùng chung mesh để instancing. Đơn vị mét, gốc tọa độ ở sàn, trước mặt là −Y trong Blender, tên theo mẫu `Hall_`, `Table_`, `Prop_`, `Avatar_`.

## Nộp để duyệt

1. Render từ file GLB đã xuất, không phải từ file nguồn: sảnh 1440 × 900, bàn 1440 × 900, cả hai ở 375 × 812, bảng avatar, bảng đồ vật.
2. Cùng các góc đó chụp trong three.js, có giao diện phủ lên. Đây là ảnh dùng để duyệt chất lượng thật.
3. Trang xem thử đứng riêng, đi được trong sảnh, chuyển sang bàn, đổi trang phục avatar, có chế độ giảm chuyển động.
4. Script Blender, file `.blend`, GLB, và bảng số đo thật so với ngân sách.
5. Danh sách chỗ chưa đạt so với ảnh concept, nói thẳng.

Để ngoài repo tại `~/Documents/Anh_Tai/nexus-r3-design/`. Chỉ chép bản đã duyệt vào repo.

## Bổ sung · Skin, kiểu tóc, màu tóc

Người dùng duyệt design ở trên ngày 29/12/2026 và yêu cầu thêm phần này. Phong cách, bộ xương và ngân sách avatar giữ nguyên.

| Nhóm | Cần có |
|---|---|
| Skin (bộ đồ trọn gói: áo, quần hoặc váy, giày, phụ kiện riêng) | 8 bộ: áo dài và khăn đóng, đồng phục học viện, học giả áo choàng, phi hành gia, đồ liền thân hình mèo, áo mưa vàng, thợ làm vườn, mùa đông. Mỗi bộ 3 phối màu |
| Kiểu tóc | Thêm 6, thành 12: đuôi ngựa, hai bím, afro, two-block, wolf cut, nửa búi |
| Màu tóc | 12 màu: 6 tự nhiên, 6 nổi bật. Thêm lựa chọn nhuộm ngọn |

- Skin nào cũng mặc được với mọi dáng người, tông da và kiểu tóc, và phải đúng khi đi, ngồi đọc, ngồi viết, ngồi gõ máy. Đồ thường vẫn phối lẻ như cũ.
- Thiết kế gốc, không theo nhân vật hay thương hiệu có thật.
- Phần thêm được tải riêng khi cần. Tải đầu không tăng quá 100 KB.
- Mọi skin mở sẵn cho mọi người. Mở khóa, độ hiếm, điểm hay mua bán không thuộc phần này.
- Tên, màu và nút trong bảng chọn dùng được bằng bàn phím, không chỉ phân biệt bằng màu.
