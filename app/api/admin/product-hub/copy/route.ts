import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { requireAdminApi } from '../../../../../lib/member/auth';

export async function POST(request: Request) {
  if (request.headers.get('origin') !== `https://${request.headers.get('host')}`
    && process.env.NODE_ENV !== 'development') return new Response(null, { status: 403 });
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const key = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (!key || process.env.PRODUCT_HUB_AI_ENABLED !== 'true') {
    return NextResponse.json({ error: 'ฟังก์ชัน AI ยังไม่ได้เปิดใช้งาน' }, { status: 503 });
  }
  try {
    const { name, facts } = await request.json();
    if (typeof name !== 'string' || !name.trim() || name.length > 200 ||
        typeof facts !== 'string' || facts.length > 4000) {
      return NextResponse.json({ error: 'กรุณาตรวจชื่อและข้อมูลสินค้า' }, { status: 400 });
    }
    const model = new GoogleGenerativeAI(key).getGenerativeModel({
      model: process.env.PRODUCT_HUB_GEMINI_MODEL || 'gemini-2.5-flash',
      generationConfig: { responseMimeType: 'application/json' },
    });
    const result = await model.generateContent(
      'ร่างข้อความสินค้าแฟชั่นภาษาไทย ตอบ JSON ที่มี seo (ชื่อสินค้า SEO ไม่เกิน 200 ตัวอักษร) และ description (รายละเอียดสินค้า) ใช้ข้อเท็จจริงที่ระบุเท่านั้น ห้ามแต่งคุณสมบัติหรือการรับรอง ข้อมูลสินค้า: ' +
      JSON.stringify({ name, facts }),
    );
    const { seo, description } = JSON.parse(result.response.text());
    if (typeof seo !== 'string' || !seo.trim() || typeof description !== 'string' || !description.trim()) {
      throw new Error('Invalid copy');
    }
    return NextResponse.json({ seo: seo.slice(0, 200), description: description.slice(0, 10000) });
  } catch {
    return NextResponse.json({ error: 'สร้างข้อความไม่สำเร็จ กรุณาลองใหม่' }, { status: 502 });
  }
}
