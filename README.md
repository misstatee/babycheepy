# babycheepy
## Product Hub

- หน้าแอดมินอยู่ที่ `/admin/product-hub` และใช้บัญชีแอดมิน Brand Club เดิม
- Vercel Preview และโหมดพัฒนาทดลองได้ที่ `/admin/product-hub?demo=1` ข้อมูลตัวอย่างอยู่ใน sessionStorage ของแท็บและไม่ส่งไป Supabase หรือ AI
- สำหรับทดสอบแบบบันทึกลงฐานข้อมูล ให้ตั้งตัวแปร Supabase และ Auth ของระบบสมาชิกและรัน migration ของ Product Hub ในฐานข้อมูลทดสอบที่มีบัญชีแอดมิน
- ตั้ง `PRODUCT_HUB_AI_ENABLED=true` เฉพาะเมื่อต้องการให้แอดมินใช้ Gemini ด้วยคีย์เดิม กำหนดโมเดลได้ด้วย `PRODUCT_HUB_GEMINI_MODEL`
- รูปภาพใช้ลิงก์ HTTPS, Excel ส่งออกเฉพาะสินค้าที่อนุมัติแล้ว และจัดเป็นไฟล์กลางตามช่องทางเพื่อนำไปลงเทมเพลตของ Seller Center ต่อ
- ออเดอร์กรอกทีละ SKU กำไรใช้ยอดขายลบค่าใช้จ่ายและต้นทุน ณ เวลาที่บันทึก การบันทึกออเดอร์ไม่ตัดสต็อกอัตโนมัติ
- `lib/product-hub/marketplace.ts` กำหนด interface สำหรับตัวเชื่อม Official API ยังไม่มีการส่งสินค้า ดึงออเดอร์ หรือเผยแพร่ไปยัง Website หรือ Marketplace

## Media Library และ Marketing Publish Queue

- เปิดจาก Product Hub หรือ `/admin/media-library` ด้วยบัญชีแอดมิน Brand Club
- ใน Vercel Preview ใช้ `/admin/media-library?demo=1` เพื่อทดสอบด้วยไฟล์ตัวอย่าง คลังและคิวในโหมดนี้อยู่ในหน่วยความจำของหน้าและรีเซ็ตเมื่อโหลดใหม่
- โหมดจริงใช้ private bucket เดิมที่ระบุใน `SUPABASE_PRIVATE_BUCKET` (ค่าเริ่มต้น `babycheepy-private`) รับ JPG, PNG และ WEBP สูงสุด 20 รูปต่อชุดและไม่เกิน 4 MB ต่อรูป
- AI เลือกภาพจากข้อมูลกำกับของภาพที่มีสิทธิ์เผยแพร่ ใช้การตั้งค่า AI เดียวกับ Product Hub
- Facebook มีหนึ่งช่วงเวลาต่อวัน เวลา 19:00 น. `Asia/Bangkok` เจ้าของรายการเห็นแจ้งเตือนโพสต์ระงับใน Admin
- หลังอนุมัติ ระบบตรวจภาพใน Storage และตรวจ URL แบบไม่ส่ง credentials ก่อนแสดง URL, แคปชั่น และวันเวลาเพื่อส่งต่อให้ Metricool ตัวแอปยังไม่ตั้งโพสต์ใน Metricool อัตโนมัติ
- `MEDIA_LIBRARY_PUBLIC_ORIGIN` เป็น HTTPS origin ของแอปที่ให้ Metricool เข้าถึง URL ภาพได้ ลิงก์สำหรับคิวหมดอายุหลังเวลาโพสต์ 24 ชั่วโมง หรือเมื่อระงับรายการ/เปลี่ยนสิทธิ์ภาพ ลิงก์ที่ออกให้แต่ละช่องทางด้วย Supabase Storage มีอายุ 24 ชั่วโมง
- หลัง Metricool รายงานผล ใช้ Facebook Page ID_Post ID ตรวจโพสต์กับ Graph API และลง Audit Log เมื่อพบโพสต์ที่เผยแพร่แล้วพร้อมภาพแนบ เปิดด้วย `MEDIA_LIBRARY_FACEBOOK_VERIFICATION=true` และคีย์เดิมที่มีสิทธิ์อ่านโพสต์บนเพจ กำหนดเวอร์ชันด้วย `MEDIA_LIBRARY_GRAPH_VERSION`
