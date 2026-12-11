# babycheepy
## Product Hub

- หน้าแอดมินอยู่ที่ `/admin/product-hub` และใช้บัญชีแอดมิน Brand Club เดิม
- Vercel Preview และโหมดพัฒนาทดลองได้ที่ `/admin/product-hub?demo=1` ข้อมูลตัวอย่างอยู่ใน sessionStorage ของแท็บและไม่ส่งไป Supabase หรือ AI
- สำหรับทดสอบแบบบันทึกลงฐานข้อมูล ให้ตั้งตัวแปร Supabase และ Auth ของระบบสมาชิกและรัน migration ของ Product Hub ในฐานข้อมูลทดสอบที่มีบัญชีแอดมิน
- ตั้ง `PRODUCT_HUB_AI_ENABLED=true` เฉพาะเมื่อต้องการให้แอดมินใช้ Gemini ด้วยคีย์เดิม กำหนดโมเดลได้ด้วย `PRODUCT_HUB_GEMINI_MODEL`
- รูปภาพใช้ลิงก์ HTTPS, Excel ส่งออกเฉพาะสินค้าที่อนุมัติแล้ว และจัดเป็นไฟล์กลางตามช่องทางเพื่อนำไปลงเทมเพลตของ Seller Center ต่อ
- ออเดอร์กรอกทีละ SKU กำไรใช้ยอดขายลบค่าใช้จ่ายและต้นทุน ณ เวลาที่บันทึก การบันทึกออเดอร์ไม่ตัดสต็อกอัตโนมัติ
- `lib/product-hub/marketplace.ts` กำหนด interface สำหรับตัวเชื่อม Official API ยังไม่มีการส่งสินค้า ดึงออเดอร์ หรือเผยแพร่ไปยัง Website หรือ Marketplace
