import { randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { requireAdminApi } from '../../../../lib/member/auth';
import { supabaseRest, supabaseRpc, uploadPrivateObject } from '../../../../lib/member/supabase';
import { bangkokSlot, categories, fileTypes, imageType, maxFileBytes, type Media, type QueueItem } from '../../../../lib/media-library/model';
import { checkedSignedUrl, digestToken, findMedia, isSameOrigin, mediaFields, removeUploadedObject, requirePrivateBucket, uuid } from '../../../../lib/media-library/server';
import { verifyFacebookPost } from '../../../../lib/media-library/facebook';
import { channels } from '../../../../lib/product-hub/catalog';

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const queueFields = 'id,media_id,caption,scheduled_at,status,reason,owner_id,provider_post_id';
type OwnedQueue = QueueItem & { owner_id: string };

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const id = new URL(request.url).searchParams.get('preview');
    if (id !== null) {
      if (!uuid.test(id)) return fail('รหัสรูปภาพไม่ถูกต้อง');
      const item = await findMedia(id);
      if (!item) return fail('ไม่พบรูปภาพ', 404);
      return NextResponse.json({ url: await checkedSignedUrl(item, 120) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [media, queue, audit, skus] = await Promise.all([
      supabaseRest<Media[]>(`hub_media?select=${mediaFields}&order=uploaded_at.desc,id&limit=500`),
      supabaseRest<OwnedQueue[]>(`hub_marketing_queue?select=${queueFields}&order=scheduled_at.desc&limit=500`),
      supabaseRest<unknown[]>('hub_marketing_audit?order=id.desc&limit=100'),
      supabaseRest<{ code: string }[]>('hub_skus?select=code&order=code&limit=1000'),
    ]);
    return NextResponse.json({ media, queue, audit, skus, owner: auth.context.user.id });
  } catch {
    return fail('เปิด Media Library ไม่สำเร็จ กรุณาตรวจ migration และ Storage สำหรับทดสอบ', 503);
  }
}

async function metadata(body: Record<string, unknown>) {
  const { category, origin, rights } = body;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const sku = typeof body.sku === 'string' ? body.sku.trim().toUpperCase() || null : null;
  const tags = typeof body.tags === 'string' ? [...new Set(body.tags.split(',').map((tag) => tag.trim()).filter(Boolean))] : [];
  if (!title || title.length > 200 || description.length > 5000 || tags.length > 30 ||
      tags.some((tag) => tag.length > 60) || !categories.includes(category as Media['category']) ||
      !['real', 'ai'].includes(String(origin)) || !['internal', 'publishable'].includes(String(rights))) return null;
  if (sku && (sku.length > 100 || !(await supabaseRest<unknown[]>(`hub_skus?select=code&code=eq.${encodeURIComponent(sku)}&limit=1`)).length)) {
    return null;
  }
  return { title, description, tags, sku, category, origin, rights };
}

async function upload(request: Request, actor: string) {
  if (Number(request.headers.get('content-length')) > maxFileBytes + 128_000) return fail('ไฟล์เกิน 4 MB', 413);
  const fields = await request.formData();
  const file = fields.get('file');
  if (!(file instanceof File) || !file.size || file.size > maxFileBytes) return fail('กรุณาเลือกไฟล์ขนาดไม่เกิน 4 MB');
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!fileTypes.includes(file.type as typeof fileTypes[number]) || imageType(bytes) !== file.type) {
    return fail('รองรับเฉพาะรูป JPG, PNG และ WEBP');
  }
  const fieldsToSave = await metadata(Object.fromEntries(fields));
  if (!fieldsToSave) return fail('ตรวจชื่อภาพ หมวด Tags หรือ SKU');
  const id = randomUUID();
  const path = `product-hub/media/${id}`;
  await requirePrivateBucket();
  const { path: objectPath } = await uploadPrivateObject({ path, contentType: file.type, buffer: bytes });
  try {
    const [saved] = await supabaseRest<Media[]>(`hub_media?select=${mediaFields}`, {
      method: 'POST', body: JSON.stringify({ ...fieldsToSave, id, object_path: objectPath, file_type: file.type, uploaded_by: actor }),
    });
    return NextResponse.json(saved, { status: 201 });
  } catch (error) {
    await removeUploadedObject(objectPath).catch(() => undefined);
    throw error;
  }
}

async function transition(id: string, action: string, actor: string, digest: string | null, problem: string | null) {
  return supabaseRpc<OwnedQueue>('hub_transition_marketing', { entry: id, action, actor, digest, problem });
}

function publicUrl(request: Request, token: string) {
  const base = process.env.MEDIA_LIBRARY_PUBLIC_ORIGIN ||
    (process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`) ||
    (process.env.NODE_ENV === 'development' ? new URL(request.url).origin : '');
  return new URL(`/api/media-library/asset/${token}`, base).href;
}

async function preflightExternalUrl(url: string, expectedType: string) {
  const response = await fetch(url, { cache: 'no-store', method: 'HEAD', signal: AbortSignal.timeout(10000) });
  return response.ok && response.headers.get('content-type')?.split(';')[0] === expectedType;
}

async function suggest(topic: unknown, origin: unknown) {
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 300) return fail('กรุณาระบุหัวข้อไม่เกิน 300 ตัวอักษร');
  const key = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (!key || process.env.PRODUCT_HUB_AI_ENABLED !== 'true') return fail('AI ยังไม่ได้เปิดใช้งาน', 503);
  const originFilter = origin === 'real' || origin === 'ai' ? `&origin=eq.${origin}` : '';
  const assets = await supabaseRest<Media[]>(`hub_media?select=${mediaFields}&rights=eq.publishable${originFilter}&order=uploaded_at.desc,id&limit=100`);
  if (!assets.length) return NextResponse.json([]);
  const model = new GoogleGenerativeAI(key).getGenerativeModel({
    model: process.env.PRODUCT_HUB_GEMINI_MODEL || 'gemini-2.5-flash',
    generationConfig: { responseMimeType: 'application/json' },
  });
  const result = await model.generateContent(
    'เลือกภาพที่เกี่ยวข้องกับหัวข้อ จากข้อมูลกำกับภาพที่ให้เท่านั้น ตอบ JSON array ของ id ไม่เกิน 5 รายการ เรียงตามความเกี่ยวข้อง ' +
    JSON.stringify({ topic, assets }),
  );
  const ids: unknown = JSON.parse(result.response.text());
  if (!Array.isArray(ids)) return fail('AI ส่งผลลัพธ์ไม่ครบ', 502);
  const known = new Set(assets.map(({ id }) => id));
  return NextResponse.json([...new Set(ids.filter((id) => typeof id === 'string' && known.has(id)))].slice(0, 5));
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail('คำขอไม่ถูกต้อง', 403);
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const actor = auth.context.user.id;
  try {
    if (request.headers.get('content-type')?.startsWith('multipart/form-data;')) return await upload(request, actor);
    const body = await request.json();
    const id = typeof body?.id === 'string' && uuid.test(body.id) ? body.id as string : null;
    if (body?.action === 'suggest') return await suggest(body.topic, body.origin);
    if (body?.action === 'edit' && id) {
      const fields = await metadata(body);
      if (!fields) return fail('ตรวจชื่อภาพ หมวด Tags หรือ SKU');
      const [saved] = await supabaseRest<Media[]>(`hub_media?id=eq.${id}&select=${mediaFields}`, {
        method: 'PATCH', body: JSON.stringify(fields),
      });
      return saved ? NextResponse.json(saved) : fail('ไม่พบรูปภาพ', 404);
    }
    if (body?.action === 'queue') {
      const slot = typeof body.date === 'string' && bangkokSlot(body.date);
      const caption = typeof body.caption === 'string' ? body.caption.trim() : '';
      if (!slot || slot <= new Date() || !caption || caption.length > 5000 ||
        (body.id && !id) || (body.media_id && (typeof body.media_id !== 'string' || !uuid.test(body.media_id) || !await findMedia(body.media_id)))) {
        return fail('ตรวจวันที่ ภาพ และแคปชั่นก่อนส่งอนุมัติ');
      }
      const saved = await supabaseRpc<OwnedQueue>('hub_queue_change', {
        entry: id, image: body.media_id || null, copy: caption, slot: slot.toISOString(), actor,
      });
      return NextResponse.json(saved, { status: 201 });
    }
    if (body?.action === 'export' && id && channels.includes(body.channel)) {
      const item = await findMedia(id);
      if (!item || item.rights !== 'publishable') return fail('ภาพนี้ยังไม่ได้รับสิทธิ์เผยแพร่', 409);
      const url = await checkedSignedUrl(item, 24 * 3600);
      await supabaseRest('hub_marketing_audit', {
        method: 'POST', body: JSON.stringify({ media_id: id, actor, event: 'asset_export', detail: body.channel }),
      });
      return NextResponse.json({ url });
    }
    if (body?.action === 'verify' && id && typeof body.providerId === 'string' && /^\d{5,30}_\d{5,30}$/.test(body.providerId)) {
      const [post] = await supabaseRest<OwnedQueue[]>(`hub_marketing_queue?id=eq.${id}&select=${queueFields}&limit=1`);
      if (!post || post.status !== 'handoff' || Date.parse(post.scheduled_at) > Date.now()) {
        return fail('ตรวจได้หลังเวลาโพสต์และหลังเตรียมส่ง Metricool', 409);
      }
      if (!process.env.FACEBOOK_PAGE_ACCESS_TOKEN || process.env.MEDIA_LIBRARY_FACEBOOK_VERIFICATION !== 'true') {
        return fail('ยังไม่ได้เปิดการตรวจผลผ่าน Facebook Graph API', 503);
      }
      const verified = await verifyFacebookPost(body.providerId, post).catch(() => false);
      if (!verified) {
        await supabaseRest('hub_marketing_audit', { method: 'POST',
          body: JSON.stringify({ queue_id: id, media_id: post.media_id, actor, event: 'facebook_verification_inconclusive',
            detail: body.providerId }),
        });
        return fail('ยังยืนยันโพสต์บน Facebook ไม่ได้ ตรวจรหัสโพสต์ สิทธิ์ของบัญชี ข้อความ เวลา และรูปภาพ', 409);
      }
      const saved = await supabaseRpc<OwnedQueue>('hub_verify_marketing', { entry: id, actor, provider_id: body.providerId });
      return NextResponse.json(saved);
    }
    if (id && ['approve', 'handoff', 'block'].includes(body?.action)) {
      const post = (await supabaseRest<OwnedQueue[]>(`hub_marketing_queue?id=eq.${id}&select=${queueFields}&limit=1`))[0];
      if (!post) return fail('ไม่พบโพสต์', 404);
      if (body.action === 'block') {
        return NextResponse.json({ post: await transition(id, 'block', actor, null, 'ระงับโดยผู้ดูแล') });
      }
      if (body.action === 'approve' && !['review', 'blocked'].includes(post.status)) return fail('สถานะไม่พร้อมอนุมัติ', 409);
      if (body.action === 'handoff' && !['approved', 'handoff'].includes(post.status)) return fail('กรุณาอนุมัติก่อนเตรียมส่ง', 409);
      const item = post.media_id && await findMedia(post.media_id);
      const reason = !item || item.rights !== 'publishable' ? 'ไม่มีภาพที่ได้รับสิทธิ์เผยแพร่' : '';
      try {
        if (item && !reason) await checkedSignedUrl(item, 120);
      } catch {
        return NextResponse.json({ post: await transition(id, 'block', actor, null, 'เปิดไฟล์ภาพไม่ได้') });
      }
      if (reason) return NextResponse.json({ post: await transition(id, 'block', actor, null, reason) });
      if (body.action === 'approve') return NextResponse.json({ post: await transition(id, 'approve', actor, null, null) });

      const token = randomBytes(32).toString('base64url');
      const url = publicUrl(request, token);
      const saved = await transition(id, 'handoff', actor, digestToken(token), null);
      if (saved.status === 'blocked') return NextResponse.json({ post: saved });
      const accessible = item && await preflightExternalUrl(url, item.file_type).catch(() => false);
      if (!accessible) return NextResponse.json({
        post: await transition(id, 'block', actor, null, 'URL ภาพเข้าถึงจากภายนอกไม่ได้'),
      });
      return NextResponse.json({ post: saved, url }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return fail('คำขอไม่ถูกต้อง');
  } catch (error) {
    const status = (error as { status?: number })?.status;
    return fail(status === 409 ? 'มีรายการในช่วงเวลานี้แล้ว หรือสถานะเปลี่ยนระหว่างบันทึก' : 'ดำเนินการไม่สำเร็จ กรุณาตรวจฐานข้อมูลหรือ Storage', status === 409 ? 409 : 503);
  }
}
