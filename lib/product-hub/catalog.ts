export const channels = ['Website', 'TikTok Shop', 'Shopee', 'Lazada'] as const;
export type Channel = typeof channels[number];
export type Status = 'draft' | 'review' | 'approved';
export type Sku = { code: string; color: string; size: string; price: number; cost: number; stock: number };
export type Product = {
  id: string; revision: number; name: string; seo: string; description: string;
  images: string[]; skus: Sku[]; status: Status;
};
export type Sale = {
  channel: Channel; reference: string; sku: string; quantity: number;
  revenue: number; fees: number; unitCost: number;
};
export const statusLabel: Record<Status, string> = {
  draft: 'ฉบับร่าง', review: 'รออนุมัติ', approved: 'อนุมัติแล้ว',
};

export const blankSku = (): Sku => ({ code: '', color: '', size: '', price: 0, cost: 0, stock: 0 });
export const blankProduct = (): Product => ({
  id: crypto.randomUUID(), revision: 0, name: '', seo: '', description: '',
  images: [], skus: [blankSku()], status: 'draft',
});

export const sample: Product = {
  id: '580059d5-d8cc-4698-835e-90e80361ef2e', revision: 1, name: 'เสื้อเด็กแขนสั้น รุ่นตัวอย่าง',
  seo: 'เสื้อเด็กแขนสั้น สีครีม', description: 'สินค้าและ SKU สำหรับทดลองจัดการใน Preview',
  images: [], status: 'draft',
  skus: [{ code: 'DEMO-CREAM-90', color: 'ครีม', size: '90', price: 290, cost: 120, stock: 15 }],
};

export function validProduct(product: Product) {
  return typeof product?.id === 'string' && /^[a-f0-9-]{36}$/i.test(product.id)
    && Number.isSafeInteger(product.revision) && product.revision >= 0
    && typeof product.name === 'string' && !!product.name.trim() && product.name.length <= 200
    && typeof product.seo === 'string' && product.seo.length <= 200
    && typeof product.description === 'string' && product.description.length <= 10000
    && Array.isArray(product.images) && product.images.length <= 12
    && product.images.every((url) => {
      if (typeof url !== 'string' || url.length > 2048) return false;
      try { return new URL(url).protocol === 'https:'; } catch { return false; }
    })
    && Array.isArray(product.skus) && product.skus.length > 0 && product.skus.length <= 200
    && product.skus.every((sku) => sku && typeof sku.code === 'string' && !!sku.code.trim() && sku.code.length <= 100
      && typeof sku.color === 'string' && sku.color.length <= 100
      && typeof sku.size === 'string' && sku.size.length <= 100
      && [sku.price, sku.cost, sku.stock].every((value) => Number.isFinite(value) && value >= 0 && value < 1e9)
      && Number.isInteger(sku.stock))
    && new Set(product.skus.map((sku) => sku.code.trim().toUpperCase())).size === product.skus.length;
}

export function profit(sale: Sale) {
  return Math.round((sale.revenue - sale.fees - sale.unitCost * sale.quantity) * 100) / 100;
}
