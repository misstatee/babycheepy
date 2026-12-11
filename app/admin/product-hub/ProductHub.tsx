'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { blankProduct, blankSku, channels, profit, sample, statusLabel, validProduct, type Channel, type Product, type Sale, type Sku } from '../../../lib/product-hub/catalog';
import { downloadCatalog } from '../../../lib/product-hub/workbook';

const endpoint = '/api/admin/product-hub';
const demoKey = 'babycheepy-product-hub-demo-v1';
const card = 'rounded-2xl border border-[#eaded8] bg-white p-4 sm:p-6';
const input = 'mt-1 block w-full rounded-xl border border-[#cdbeb7] bg-white px-3 py-2 text-sm text-[#302725]';
const button = 'rounded-xl border border-[#cdbeb7] px-4 py-2 text-sm font-semibold disabled:opacity-50';
const primary = 'rounded-xl bg-[#842e4a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const money = new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB' });
type Data = { products: Product[]; sales: Sale[] };
type Action = 'save' | 'review' | 'approve' | 'reopen';

async function api(path = '', body?: object) {
  const response = await fetch(endpoint + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'ดำเนินการไม่สำเร็จ');
  return data;
}

export default function ProductHub({ demo }: { demo: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Product | null>(null);
  const [tab, setTab] = useState<'catalog' | 'sales'>('catalog');
  const [channel, setChannel] = useState<Channel>('Website');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (demo) {
      try {
        const stored = sessionStorage.getItem(demoKey);
        setData(stored ? JSON.parse(stored) : { products: [sample], sales: [] });
      } catch {
        setData({ products: [sample], sales: [] });
      }
    } else {
      api().then(setData).catch((error: Error) => setNote(error.message));
    }
  }, [demo]);

  function updateData(next: Data) {
    if (demo) sessionStorage.setItem(demoKey, JSON.stringify(next));
    setData(next);
  }

  function edit(next: Product) {
    setForm(next);
    setDirty(true);
  }

  function select(next: Product | null) {
    if (dirty && !window.confirm('ละทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่')) return;
    setForm(next);
    setDirty(false);
    setNote('');
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote('');
    try { await work(); }
    catch (error) { setNote(error instanceof Error ? error.message : 'ดำเนินการไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function save(action: Action) {
    if (!form || !data) return;
    if (!validProduct({ ...form, images: form.images.map((url) => url.trim()).filter(Boolean) })) {
      setNote('ตรวจชื่อ รหัส SKU ที่ไม่ซ้ำ ราคา ต้นทุน สต็อก และลิงก์รูปภาพ HTTPS');
      return;
    }
    const product = { ...form, images: form.images.map((url) => url.trim()).filter(Boolean), skus: form.skus.map((sku) => ({ ...sku, code: sku.code.trim().toUpperCase() })) };
    await run(async () => {
      let saved: Product;
      if (demo) {
        const existing = data.products.find((item) => item.id === form.id);
        if (data.products.some((item) => item.id !== form.id &&
          item.skus.some((sku) => product.skus.some((next) => next.code === sku.code)))) {
          throw new Error('รหัส SKU นี้อยู่ในสินค้าอื่นแล้ว');
        }
        const statuses = { save: 'draft', review: 'review', approve: 'approved', reopen: 'draft' } as const;
        saved = {
          ...(action === 'approve' || action === 'reopen' ? existing! : product),
          status: statuses[action], revision: form.revision + 1,
        };
      } else {
        saved = await api('', { action, product });
      }
      updateData({ ...data, products: [...data.products.filter((item) => item.id !== saved.id), saved] });
      setForm(saved);
      setDirty(false);
      setNote(statusLabel[saved.status] + ' · บันทึกแล้ว');
    });
  }

  async function generate() {
    if (!form?.name.trim()) { setNote('กรอกชื่อสินค้าก่อนร่างข้อความ'); return; }
    const product = form;
    await run(async () => {
      const details = product.skus.map(({ color, size }) => [color, size].filter(Boolean).join(' / ')).filter(Boolean);
      const facts = [product.description, ...details].filter(Boolean).join('\n').slice(0, 4000);
      const copy = demo
        ? { seo: product.name.slice(0, 200), description: [product.description || product.name, details.length ? 'ตัวเลือก ' + details.join(', ') : ''].filter(Boolean).join('\n').slice(0, 10000) }
        : await api('/copy', { name: product.name, facts });
      edit({ ...product, seo: copy.seo, description: copy.description });
      setNote(demo ? 'สร้างข้อความตัวอย่างแล้ว' : 'ร่างข้อความแล้ว กรุณาตรวจรายละเอียดก่อนส่งอนุมัติ');
    });
  }

  async function recordSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const element = event.currentTarget;
    const fields = new FormData(element);
    const sku = String(fields.get('sku'));
    const matched = data.products.flatMap((item) => item.skus).find((item) => item.code === sku);
    if (!matched) { setNote('กรุณาเลือก SKU'); return; }
    const sale: Sale = { channel: fields.get('channel') as Channel, reference: String(fields.get('reference')).trim(),
      sku, quantity: Number(fields.get('quantity')), revenue: Number(fields.get('revenue')),
      fees: Number(fields.get('fees')), unitCost: matched.cost };
    await run(async () => {
      if (!sale.reference) throw new Error('กรอกเลขออเดอร์');
      if (data.sales.some((item) => item.channel === sale.channel && item.reference === sale.reference && item.sku === sku)) {
        throw new Error('บันทึกออเดอร์และ SKU นี้แล้ว');
      }
      const saved = demo ? sale : await api('', { action: 'sale', sale });
      updateData({ ...data, sales: [saved, ...data.sales] });
      element.reset();
      setNote('บันทึกรายการออเดอร์แล้ว');
    });
  }

  const imageLinks = form?.images.filter((url) => /^https:\/\/[^\s]+$/.test(url.trim())) ?? [];
  const editable = form?.status === 'draft' && !busy;
  const approved = data?.products.filter((item) => item.status === 'approved').length ?? 0;
  const skuText = [{ key: 'code', label: 'รหัส SKU' }, { key: 'color', label: 'สี' }, { key: 'size', label: 'ไซส์' }] as const;
  const skuNumbers = [{ key: 'price', label: 'ราคา (บาท)' }, { key: 'cost', label: 'ต้นทุน (บาท)' }, { key: 'stock', label: 'สต็อก' }] as const;

  function editSku(index: number, patch: Partial<Sku>) {
    if (!form) return;
    edit({ ...form, images: form.images.map((url) => url.trim()).filter(Boolean), skus: form.skus.map((sku, at) => at === index ? { ...sku, ...patch } : sku) });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:py-10">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Babycheepy Product Hub</h1>
        <p className="mt-2 text-sm text-[#745e59]">จัดการสินค้าและออเดอร์ Website, TikTok Shop, Shopee และ Lazada</p>
      </div>
      <nav aria-label="Product Hub" className="flex flex-wrap gap-2">
        <button className={tab === 'catalog' ? primary : button} aria-pressed={tab === 'catalog'} disabled={busy} onClick={() => setTab('catalog')}>สินค้ากลาง</button>
        <button className={tab === 'sales' ? primary : button} aria-pressed={tab === 'sales'} disabled={busy} onClick={() => setTab('sales')}>ออเดอร์และกำไร</button>
      </nav>
      <p role="status" className="min-h-5 text-sm font-medium text-[#842e4a]">{busy ? 'กำลังดำเนินการ…' : note || (!data ? 'กำลังโหลด…' : '')}</p>
      {data && tab === 'catalog' && (
        <div className="grid items-start gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
          <aside className="space-y-4">
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold">สินค้า ({data.products.length})</h2>
                <button className={primary} disabled={busy} onClick={() => select(blankProduct())}>เพิ่มสินค้า</button>
              </div>
              <ul className="mt-3 space-y-2">
                {data.products.map((item) => (
                  <li key={item.id}>
                    <button disabled={busy} aria-pressed={form?.id === item.id} className="w-full break-words rounded-xl border border-[#eaded8] px-3 py-2 text-left text-sm aria-pressed:bg-[#f6e8ed]" onClick={() => select(item)}>
                      <strong className="block">{item.name}</strong>
                      <span className="text-[#745e59]">{statusLabel[item.status]} · {item.skus.length} SKU</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className={card + ' space-y-3'}>
              <h2 className="font-bold">ส่งออก Excel</h2>
              <label className="block text-sm">ช่องทาง<select className={input} value={channel} onChange={(event) => setChannel(event.target.value as Channel)}>
                {channels.map((value) => <option key={value}>{value}</option>)}
              </select></label>
              <p className="text-sm text-[#745e59]">ส่งออกสินค้าอนุมัติแล้ว {approved} รายการ เพื่อใช้จัดข้อมูลลงเทมเพลต Seller Center</p>
              <button className={button} disabled={!approved || busy} onClick={() => run(() => downloadCatalog(data.products, channel))}>ดาวน์โหลด .xlsx</button>
            </section>
          </aside>
          <section className={card}>
            {!form ? <p className="text-sm text-[#745e59]">เลือกสินค้าจากรายการหรือกดเพิ่มสินค้า</p> : (
              <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save('save'); }}>
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xl font-bold">ข้อมูลสินค้า</h2>
                  <span className="rounded-full bg-[#f6e8ed] px-3 py-1 text-xs font-semibold text-[#842e4a]">{statusLabel[form.status]}</span>
                </header>
                <fieldset disabled={!editable} className="space-y-4 disabled:opacity-75">
                  <label className="block text-sm font-medium">ชื่อสินค้า<input className={input} required maxLength={200} value={form.name} onChange={(event) => edit({ ...form, name: event.target.value })} /></label>
                  <label className="block text-sm font-medium">ชื่อสินค้า SEO<input className={input} maxLength={200} value={form.seo} onChange={(event) => edit({ ...form, seo: event.target.value })} /></label>
                  <label className="block text-sm font-medium">รายละเอียดสินค้า<textarea className={input} rows={4} maxLength={10000} value={form.description} onChange={(event) => edit({ ...form, description: event.target.value })} /></label>
                  <button type="button" className={button} onClick={generate}>{demo ? 'ลองร่างข้อความตัวอย่าง' : 'ร่างชื่อ SEO และรายละเอียดด้วย AI'}</button>
                  <label className="block text-sm font-medium">ลิงก์รูปภาพ HTTPS (หนึ่งลิงก์ต่อบรรทัด)<textarea className={input} rows={3} value={form.images.join('\n')} onChange={(event) => edit({ ...form, images: event.target.value.split('\n') })} /></label>
                  {imageLinks.length > 0 && <ul className="flex flex-wrap gap-2" aria-label="รูปสินค้า">
                    {imageLinks.slice(0, 12).map((url, index) => (
                      <li key={index}>
                        {/* Image URLs are external and render directly in the administrator's browser. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url.trim()} alt={`รูปสินค้า ${index + 1}`} referrerPolicy="no-referrer" loading="lazy" className="h-20 w-20 rounded-lg border border-[#eaded8] object-cover" />
                      </li>
                    ))}
                  </ul>}
                  <h3 className="font-bold">ตัวเลือกสินค้าและสต็อก</h3>
                  {form.skus.map((sku, index) => (
                    <fieldset key={index} className="grid gap-3 rounded-xl border border-[#eaded8] p-3 sm:grid-cols-3">
                      <legend className="px-1 text-sm font-semibold">SKU {index + 1}</legend>
                      {skuText.map(({ key, label }) => <label key={key} className="min-w-0 text-sm">{label}
                        <input className={input} required={key === 'code'} maxLength={100} value={sku[key]} onChange={(event) => editSku(index, { [key]: event.target.value })} />
                      </label>)}
                      {skuNumbers.map(({ key, label }) => <label key={key} className="min-w-0 text-sm">{label}
                        <input className={input} type="number" required min="0" step={key === 'stock' ? '1' : '0.01'} value={sku[key]} onChange={(event) => editSku(index, { [key]: Number(event.target.value) })} />
                      </label>)}
                      {form.skus.length > 1 && <button type="button" className={button} onClick={() => edit({ ...form, skus: form.skus.filter((_, at) => at !== index) })}>ลบ SKU นี้</button>}
                    </fieldset>
                  ))}
                  <button type="button" className={button} disabled={form.skus.length >= 200} onClick={() => edit({ ...form, skus: [...form.skus, blankSku()] })}>เพิ่ม SKU</button>
                </fieldset>
                <div className="flex flex-wrap gap-2 border-t border-[#eaded8] pt-4">
                  {form.status === 'draft' && <>
                    <button className={button} disabled={busy}>บันทึกฉบับร่าง</button>
                    <button type="button" className={primary} disabled={busy} onClick={(event) => { if (event.currentTarget.form?.reportValidity()) void save('review'); }}>ส่งอนุมัติ</button>
                  </>}
                  {form.status === 'review' && <button type="button" className={primary} disabled={busy} onClick={() => save('approve')}>อนุมัติให้ส่งออก</button>}
                  {form.status !== 'draft' && <button type="button" className={button} disabled={busy} onClick={() => save('reopen')}>เปิดแก้ไขฉบับร่าง</button>}
                </div>
              </form>
            )}
          </section>
        </div>
      )}
      {data && tab === 'sales' && <>
        <section className={card}>
          <h2 className="text-xl font-bold">บันทึกรายการออเดอร์</h2>
          <form onSubmit={recordSale} className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-sm">ช่องทาง<select name="channel" className={input}>{channels.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="text-sm">เลขออเดอร์<input name="reference" className={input} required maxLength={120} /></label>
            <label className="text-sm">รหัส SKU<select name="sku" className={input} required defaultValue=""><option value="" disabled>เลือก SKU</option>
              {data.products.flatMap((item) => item.skus.map((sku) => <option key={sku.code}>{sku.code}</option>))}
            </select></label>
            <label className="text-sm">จำนวน<input name="quantity" className={input} type="number" defaultValue={1} min={1} max={1e6} required /></label>
            <label className="text-sm">ยอดขายรวม (บาท)<input name="revenue" className={input} type="number" min={0} step="0.01" required /></label>
            <label className="text-sm">ค่าธรรมเนียมและค่าใช้จ่าย (บาท)<input name="fees" className={input} type="number" min={0} step="0.01" defaultValue={0} required /></label>
            <button className={primary} disabled={busy}>บันทึกออเดอร์</button>
          </form>
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">กำไรตามช่องทาง</h2>
          <p className="mt-1 text-sm text-[#745e59]">ยอดขาย หักค่าใช้จ่ายและต้นทุน ณ เวลาที่บันทึก</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {channels.map((item) => <div key={item} className="rounded-xl bg-[#f8f5f1] p-3">
              <dt className="text-sm">{item}</dt>
              <dd className="break-words text-lg font-bold">{money.format(data.sales.filter((sale) => sale.channel === item).reduce((total, sale) => total + profit(sale), 0))}</dd>
            </div>)}
          </dl>
          <ul className="mt-4 divide-y divide-[#eaded8]">
            {data.sales.map((sale) => <li key={JSON.stringify([sale.channel, sale.reference, sale.sku])} className="flex flex-wrap justify-between gap-2 break-all py-3 text-sm">
              <span>{sale.channel} · {sale.reference} · {sale.sku} × {sale.quantity}</span>
              <strong>{money.format(profit(sale))}</strong>
            </li>)}
          </ul>
        </section>
      </>}
    </div>
  );
}
