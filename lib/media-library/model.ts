export const categories = ['Brand Assets', 'Product Photos', 'Factory & Production', 'Fabric & Materials',
  'Quality Control', 'Stock & Warehouse', 'OEM Portfolio', 'AI Creative'] as const;
export const fileTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const maxFileBytes = 4_000_000;
export type Media = {
  id: string; title: string; description: string; tags: string[]; sku: string | null;
  category: typeof categories[number]; origin: 'real' | 'ai'; rights: 'internal' | 'publishable';
  uploaded_at: string;
};
export type QueueItem = {
  id: string; media_id: string | null; caption: string; scheduled_at: string;
  status: 'review' | 'approved' | 'blocked' | 'handoff' | 'verified'; provider_post_id?: string; reason: string | null;
};
export type AuditItem = {
  id: number; event: string; actor: string; detail: string | null; created_at: string;
  queue_id: string | null; media_id: string | null;
};

export function bangkokSlot(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const slot = new Date(date + 'T19:00:00+07:00');
  if (!Number.isFinite(slot.valueOf()) || slot.toISOString().slice(0, 10) !== date) return null;
  return slot;
}

export function imageType(bytes: Uint8Array) {
  const has = (at: number, expected: number[]) => expected.every((value, index) => bytes[at + index] === value);
  if (has(0, [255, 216, 255])) return 'image/jpeg';
  if (has(0, [137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png';
  if (has(0, [82, 73, 70, 70]) && has(8, [87, 69, 66, 80])) return 'image/webp';
  return null;
}
