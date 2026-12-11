'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { categories, imageType, maxFileBytes, type AuditItem, type Media, type QueueItem, bangkokSlot } from '../../../lib/media-library/model';
import { channels, sample } from '../../../lib/product-hub/catalog';

type Data = { media: Media[]; queue: (QueueItem & { owner_id: string })[]; audit: AuditItem[]; skus: { code: string }[]; owner: string };
type Packet = { url: string; caption: string; scheduled_at?: string };
const section = 'rounded-2xl border border-[#eaded8] bg-white p-4 sm:p-6';
const field = 'mt-1 block w-full rounded-xl border border-[#cdbeb7] bg-white px-3 py-2 text-sm';
const primary = 'rounded-xl bg-[#842e4a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const button = 'rounded-xl border border-[#cdbeb7] px-3 py-2 text-sm font-semibold disabled:opacity-50';
const dateTime = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
const dateInput = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });
const queueStatus = { review: 'รออนุมัติ', approved: 'อนุมัติแล้ว', blocked: 'ระงับ', handoff: 'เตรียมส่งแล้ว · รอยืนยันผล', verified: 'ยืนยันโพสต์บน Facebook แล้ว' };

async function api(body?: object | FormData, query = '') {
  const response = await fetch('/api/admin/media-library' + query, body && {
    method: 'POST',
    ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'ดำเนินการไม่สำเร็จ');
  return data;
}

export default function MediaLibrary({ demo }: { demo: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'library' | 'queue' | 'audit'>('library');
  const [category, setCategory] = useState('');
  const [origin, setOrigin] = useState('');
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('');
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [editing, setEditing] = useState<Media | null>(null);
  const [editingPost, setEditingPost] = useState<QueueItem | null>(null);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({});
  const [packet, setPacket] = useState<Packet | null>(null);
  const [channel, setChannel] = useState<typeof channels[number]>('Website');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (demo) setData({ media: [], queue: [], audit: [], skus: sample.skus, owner: 'demo' });
    else api().then(setData).catch((error: Error) => setNotice(error.message));
  }, [demo]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try { await work(); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'ดำเนินการไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  function saveMedia(media: Media) {
    setData((old) => old && ({ ...old, media: [media, ...old.media.filter((item) => item.id !== media.id)] }));
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const files = fields.getAll('file').filter((file): file is File => file instanceof File && file.size > 0);
    if (!files.length || files.length > 20) { setNotice('เลือกไฟล์ 1–20 รูปต่อครั้ง'); return; }
    await run(async () => {
      let count = 0;
      const failures: string[] = [];
      for (const file of files) {
        const title = (String(fields.get('title')).trim() || file.name.replace(/\.[^./]+$/, '')).slice(0, 200);
        try {
          if (file.size > maxFileBytes) throw new Error('ไฟล์เกิน 4 MB');
          const uploadFields = new FormData();
          for (const name of ['description', 'tags', 'sku', 'category', 'origin', 'rights']) {
            uploadFields.set(name, String(fields.get(name) ?? ''));
          }
          uploadFields.set('title', title);
          uploadFields.set('file', file);
          if (demo) {
            if (imageType(new Uint8Array(await file.arrayBuffer())) !== file.type) throw new Error('ตรวจสอบชนิดไฟล์');
            const media = {
              ...Object.fromEntries(uploadFields), id: crypto.randomUUID(),
              title, uploaded_at: new Date().toISOString(), tags: String(fields.get('tags')).split(',').map((tag) => tag.trim()).filter(Boolean),
            } as unknown as Media;
            saveMedia(media);
            const url = URL.createObjectURL(file);
            setLocalUrls((old) => ({ ...old, [media.id]: url }));
          } else {
            saveMedia(await api(uploadFields));
          }
          count++;
        } catch (error) {
          failures.push(file.name + ' · ' + (error instanceof Error ? error.message : 'อัปโหลดไม่ได้'));
        }
      }
      if (!failures.length) form.reset();
      setNotice(`บันทึก ${count} จาก ${files.length} ภาพ${failures.length ? ' · ' + failures.join(' / ') : ''}`);
    });
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const id = editing.id;
    await run(async () => {
      const saved = demo ? {
        ...editing, ...fields, tags: String(fields.tags).split(',').map((tag) => tag.trim()).filter(Boolean),
      } as Media : await api({ ...fields, id, action: 'edit' });
      saveMedia(saved);
      setEditing(null);
      setPacket(null);
      setNotice('บันทึกข้อมูลภาพแล้ว');
    });
  }

  function savePost(post: Data['queue'][number], event: string) {
    setData((old) => old && ({
      ...old, queue: [post, ...old.queue.filter((item) => item.id !== post.id)],
      audit: demo ? [{ id: Date.now(), event, actor: old.owner, detail: post.reason, queue_id: post.id, media_id: post.media_id,
        created_at: new Date().toISOString() }, ...old.audit] : old.audit,
    }));
  }

  async function queuePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const slot = bangkokSlot(String(fields.date));
    if (!slot || slot <= new Date()) { setNotice('เลือกวันที่ที่ยังไม่ผ่านเวลา 19:00 น.'); return; }
    await run(async () => {
      const id = editingPost?.id;
      if (demo && data.queue.some((post) => post.id !== id && post.scheduled_at === slot.toISOString())) {
        throw new Error('มีโพสต์ Facebook ในช่วงเวลานี้แล้ว');
      }
      const post = demo ? {
        id: id ?? crypto.randomUUID(), owner_id: data.owner, media_id: String(fields.media_id) || null,
        caption: String(fields.caption).trim(), scheduled_at: slot.toISOString(), status: 'review' as const, reason: null,
      } : await api({ ...fields, id, action: 'queue' });
      savePost(post, id ? 'resubmitted' : 'submitted');
      setEditingPost(null);
      form.reset();
      setNotice('ส่งเข้า Approval Center แล้ว');
    });
  }

  async function review(post: Data['queue'][number], action: 'approve' | 'block' | 'handoff') {
    await run(async () => {
      setPacket(null);
      const item = data?.media.find(({ id }) => id === post.media_id);
      const reason = action === 'block' ? 'ระงับโดยผู้ดูแล' :
        item?.rights !== 'publishable' || !localUrls[item.id] ? 'ไม่มีภาพที่ได้รับสิทธิ์เผยแพร่' :
        new Date(post.scheduled_at) <= new Date() ? 'เลยเวลาที่ตั้งไว้' : null;
      const result = demo ? { post: { ...post, status: reason ? 'blocked' : 'approved', reason } }
        : await api({ id: post.id, action });
      savePost(result.post, result.post.status);
      if (result.url) setPacket({ url: result.url, caption: post.caption, scheduled_at: post.scheduled_at });
      setNotice(result.post.status === 'blocked' ? `ระงับโพสต์ · ${result.post.reason}` : queueStatus[result.post.status as QueueItem['status']]);
    });
  }

  async function verify(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const providerId = new FormData(event.currentTarget).get('providerId');
    await run(async () => {
      const saved = await api({ id, providerId, action: 'verify' });
      savePost(saved, 'facebook_verified');
      setNotice('ตรวจพบโพสต์และภาพแนบบน Facebook แล้ว');
    });
  }

  async function chooseImages() {
    await run(async () => {
      if (demo) throw new Error('โหมดทดสอบเก็บภาพในแท็บนี้ ฟังก์ชัน AI ใช้ได้หลังตั้งค่าบัญชีและ Gemini');
      const ids = await api({ action: 'suggest', topic, origin });
      setSuggestions(ids);
      setNotice(ids.length ? `AI แนะนำ ${ids.length} ภาพ` : 'ไม่พบภาพที่เกี่ยวข้อง');
    });
  }

  const selected = data?.media.filter((item) =>
    (!category || item.category === category) && (!origin || item.origin === origin) &&
    (!suggestions || suggestions.includes(item.id)) &&
    [item.title, item.description, item.sku, ...item.tags].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  ).sort((a, b) => suggestions ? suggestions.indexOf(a.id) - suggestions.indexOf(b.id) : 0);

  const nav = [
    { id: 'library', label: 'คลังภาพ' }, { id: 'queue', label: 'Approval Center' }, { id: 'audit', label: 'Audit Log' },
  ] as const;

  function metadataFields(item?: Media) {
    return <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">ชื่อภาพ<input name="title" className={field} maxLength={200} required={!!item} defaultValue={item?.title} placeholder="เว้นว่างเพื่อใช้ชื่อไฟล์" /></label>
      <label className="text-sm">หมวดหมู่<select name="category" className={field} defaultValue={item?.category ?? 'Product Photos'}>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="text-sm">รายละเอียด<textarea name="description" className={field} maxLength={5000} defaultValue={item?.description} /></label>
      <label className="text-sm">Tags (คั่นด้วยจุลภาค)<input name="tags" className={field} maxLength={1800} defaultValue={item?.tags.join(', ')} /></label>
      <label className="text-sm">รหัส SKU<select name="sku" className={field} defaultValue={item?.sku ?? ''}><option value="">ไม่ผูกสินค้า</option>
        {item?.sku && !data?.skus.some(({ code }) => code === item.sku) && <option>{item.sku}</option>}
        {data?.skus.map(({ code }) => <option key={code}>{code}</option>)}
      </select></label>
      <label className="text-sm">ประเภทภาพ<select name="origin" className={field} defaultValue={item?.origin ?? 'real'}><option value="real">ภาพจริง</option><option value="ai">ภาพ AI</option></select></label>
      <label className="text-sm">สิทธิ์เผยแพร่<select name="rights" className={field} defaultValue={item?.rights ?? 'internal'}><option value="internal">ใช้ภายใน</option><option value="publishable">อนุญาตให้เผยแพร่</option></select></label>
    </div>;
  }

  return <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:py-10">
    <h1 className="text-3xl font-extrabold sm:text-4xl">Babycheepy Media Library</h1>
    {demo && <p className="text-sm">เลือกเฉพาะไฟล์ทดสอบ ภาพและคิวจะหายเมื่อโหลดหน้าใหม่</p>}
    <nav className="flex flex-wrap gap-2" aria-label="Media Library">{nav.map(({ id, label }) => (
      <button key={id} aria-pressed={tab === id} className={tab === id ? primary : button} disabled={busy} onClick={() => {
        setTab(id);
        setPacket(null);
        if (id === 'audit' && !demo) void run(async () => setData(await api()));
      }}>{label}</button>
    ))}</nav>
    <p role="status" className="min-h-5 break-words text-sm font-medium text-[#842e4a]">{busy ? 'กำลังดำเนินการ…' : notice || (!data ? 'กำลังโหลด…' : '')}</p>
    {data && data.queue.some(({ status, owner_id }) => status === 'blocked' && owner_id === data.owner) &&
      <button className={button} onClick={() => setTab('queue')}>แจ้งเตือนเจ้าของ · มีโพสต์ถูกระงับ</button>}
    {data && tab === 'library' && <>
      <form onSubmit={upload} className={section + ' space-y-4'}>
        <h2 className="text-xl font-bold">อัปโหลดภาพ</h2>
        <fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm">ไฟล์ JPG, PNG หรือ WEBP (ไม่เกิน 4 MB ต่อรูป)
            <input name="file" type="file" multiple accept="image/jpeg,image/png,image/webp" required className="mt-2 block w-full text-sm" /></label>
          {metadataFields()}
          <button className={primary}>อัปโหลดเข้า Media Library</button>
        </fieldset>
      </form>
      <section className={section + ' space-y-4'}>
        <h2 className="text-xl font-bold">ค้นหาภาพ</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">ชื่อ รายละเอียด Tag หรือ SKU<input className={field} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="text-sm">กรองหมวด<select className={field} value={category} onChange={(event) => setCategory(event.target.value)}><option value="">ทั้งหมด</option>{categories.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="text-sm">กรองประเภทภาพ<select className={field} value={origin} onChange={(event) => setOrigin(event.target.value)}><option value="">ทั้งหมด</option><option value="real">ภาพจริง</option><option value="ai">ภาพ AI</option></select></label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-sm">หัวข้อคอนเทนต์<input className={field} maxLength={300} value={topic} onChange={(event) => setTopic(event.target.value)} /></label>
          <button className={button} disabled={busy || !topic.trim()} onClick={chooseImages}>ให้ AI ช่วยเลือกภาพ</button>
          {suggestions && <button className={button} onClick={() => setSuggestions(null)}>ดูผลทั้งหมด</button>}
        </div>
        <label className="block max-w-xs text-sm">ช่องทางนำภาพไปใช้<select className={field} value={channel} onChange={(event) => setChannel(event.target.value as typeof channel)}>{channels.map((value) => <option key={value}>{value}</option>)}</select></label>
        {!selected?.length && <p className="text-sm">ไม่พบภาพ</p>}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {selected?.map((item) => <li key={item.id} className="min-w-0 space-y-2 rounded-xl border border-[#eaded8] p-3 text-sm">
            <strong className="block break-words">{item.title}</strong>
            <p>{item.category} · {item.origin === 'real' ? 'ภาพจริง' : 'ภาพ AI'}</p>
            <p>{item.rights === 'publishable' ? 'อนุญาตให้เผยแพร่' : 'ใช้ภายใน'}{item.sku ? ' · ' + item.sku : ''}</p>
            <p>{dateTime.format(new Date(item.uploaded_at))}</p>
            {item.description && <p className="break-words">{item.description}</p>}
            {!!item.tags.length && <p className="break-words">{item.tags.join(' · ')}</p>}
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={() => run(async () => {
                const url = demo ? localUrls[item.id] : (await api(undefined, '?preview=' + item.id)).url;
                setPreview({ title: item.title, url });
              })}>ดูภาพ</button>
              <button className={button} disabled={busy} onClick={() => setEditing(item)}>แก้ไขข้อมูล</button>
              {item.rights === 'publishable' && !demo && <button className={button} disabled={busy} onClick={() => run(async () => {
                const { url } = await api({ action: 'export', id: item.id, channel }); setPacket({ url, caption: '' });
              })}>สร้างลิงก์ชั่วคราว</button>}
            </div>
          </li>)}
        </ul>
      </section>
      {editing && <form key={editing.id} onSubmit={update} className={section + ' space-y-4'}>
        <h2 className="text-xl font-bold">แก้ไขข้อมูลภาพ</h2>
        {metadataFields(editing)}
        <button className={primary} disabled={busy}>บันทึกการแก้ไข</button>{' '}
        <button type="button" className={button} onClick={() => setEditing(null)}>ปิด</button>
      </form>}
    </>}
    {data && tab === 'queue' && <>
      <form key={editingPost?.id ?? 'new'} onSubmit={queuePost} className={section + ' space-y-4'}>
        <h2 className="text-xl font-bold">คิวเผยแพร่ Facebook · 19:00 น. Asia/Bangkok</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">วันที่โพสต์<input name="date" className={field} type="date" required defaultValue={editingPost ? dateInput.format(new Date(editingPost.scheduled_at)) : ''} /></label>
          <label className="text-sm">ภาพสำหรับโพสต์<select name="media_id" className={field} defaultValue={editingPost?.media_id || ''}>
            <option value="">ยังไม่มีภาพ</option>{data.media.map(({ id, title, rights }) => <option value={id} key={id}>{title}{rights === 'internal' ? ' (ใช้ภายใน)' : ''}</option>)}
          </select></label>
        </div>
        <label className="block text-sm">แคปชั่น<textarea name="caption" className={field} rows={4} maxLength={5000} required defaultValue={editingPost?.caption} /></label>
        <button className={primary} disabled={busy}>ส่งอนุมัติโพสต์</button>{' '}
        {editingPost && <button type="button" className={button} onClick={() => setEditingPost(null)}>ยกเลิกแก้ไข</button>}
      </form>
      <section className={section}>
        <h2 className="text-xl font-bold">Approval Center</h2>
        <ul className="mt-3 space-y-3">
          {[...data.queue].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)).map((post) => <li key={post.id} className="space-y-2 rounded-xl border border-[#eaded8] p-4 text-sm">
            <strong>{dateTime.format(new Date(post.scheduled_at))} · {queueStatus[post.status]}</strong>
            <p>ภาพ: {data.media.find(({ id }) => id === post.media_id)?.title ?? 'ยังไม่มีภาพ'}</p>
            <p className="whitespace-pre-wrap break-words">{post.caption}</p>
            {post.status === 'handoff' && !demo && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => verify(event, post.id)}>
              <label className="min-w-0 flex-1">รหัสโพสต์ Facebook จาก Metricool
                <input className={field} name="providerId" required pattern="[0-9]{5,30}_[0-9]{5,30}" placeholder="Page ID_Post ID" />
              </label>
              <button className={button} disabled={busy}>ตรวจผลจริง</button>
            </form>}
            {post.provider_post_id && <p>รหัสโพสต์ {post.provider_post_id}</p>}
            {post.reason && <p className="font-semibold text-[#842e4a]">{post.reason}</p>}
            <div className="flex flex-wrap gap-2">
              {['review','blocked'].includes(post.status) && <>
                <button className={primary} disabled={busy} onClick={() => review(post, 'approve')}>ตรวจภาพและอนุมัติ</button>
                <button className={button} disabled={busy} onClick={() => setEditingPost(post)}>แก้ไขโพสต์</button>
              </>}
              {['approved','handoff'].includes(post.status) && !demo &&
                <button className={primary} disabled={busy} onClick={() => review(post, 'handoff')}>เตรียมข้อมูลส่ง Metricool</button>}
              {post.status !== 'blocked' && post.status !== 'verified' && <button className={button} disabled={busy} onClick={() => review(post, 'block')}>ระงับโพสต์</button>}
            </div>
          </li>)}
        </ul>
      </section>
    </>}
    {data && tab === 'audit' && <section className={section}>
      <h2 className="text-xl font-bold">ประวัติการดำเนินการ</h2>
      {!data.audit.length && <p className="mt-3 text-sm">ยังไม่มีรายการ</p>}
      <ul className="mt-3 space-y-3 text-sm">{data.audit.map((entry) => <li key={entry.id} className="break-words rounded-xl border border-[#eaded8] p-3">
        <strong>{entry.event}</strong> · {dateTime.format(new Date(entry.created_at))}
        {entry.detail && <p>{entry.detail}</p>}
        <p>ผู้ดำเนินการ {entry.actor}</p>
        <p>{entry.queue_id || entry.media_id}</p>
      </li>)}</ul>
    </section>}
    {preview && <section className={section + ' space-y-3'}>
      <h2 className="font-bold">{preview.title}</h2>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={preview.url} alt={preview.title} className="max-h-80 rounded-lg" referrerPolicy="no-referrer" />
      <button className={button} onClick={() => setPreview(null)}>ปิดภาพ</button>
    </section>}
    {packet && <section className={section + ' space-y-3'}>
      <h2 className="font-bold">{packet.scheduled_at ? 'ข้อมูลสำหรับ Metricool' : 'ลิงก์ภาพชั่วคราว 24 ชั่วโมง'}</h2>
      {packet.scheduled_at && <p className="text-sm">Facebook · {dateTime.format(new Date(packet.scheduled_at))} · ยังไม่ได้ส่งหรือยืนยันผลการเผยแพร่</p>}
      <label className="block text-sm">URL ภาพ<input className={field} value={packet.url} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      {packet.caption && <label className="block text-sm">แคปชั่น<textarea className={field} value={packet.caption} readOnly /></label>}
      <button className={button} onClick={() => setPacket(null)}>ปิดรายละเอียด</button>
    </section>}
  </div>;
}
