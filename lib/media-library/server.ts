import { createHash } from 'node:crypto';
import { supabaseRest, createSignedObjectUrl } from '../member/supabase';
import { getSupabaseConfig } from '../member/config';
import type { Media } from './model';

export type StoredMedia = Media & { object_path: string; file_type: string };
export const mediaBucket = () => getSupabaseConfig().privateBucket;
export const digestToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const mediaFields = 'id,title,description,tags,sku,category,origin,rights,uploaded_at';
export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function findMedia(id: string) {
  return (await supabaseRest<StoredMedia[]>(`hub_media?id=eq.${id}&limit=1`))[0];
}

export async function requirePrivateBucket() {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const response = await fetch(`${url.replace(/\/$/, '')}/storage/v1/bucket/${encodeURIComponent(mediaBucket())}`, {
    headers: { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || (await response.json()).public !== false) throw new Error('Private bucket required');
}

export async function checkedSignedUrl(media: StoredMedia, seconds: number) {
  await requirePrivateBucket();
  const url = await createSignedObjectUrl(mediaBucket(), media.object_path, seconds);
  const { url: root } = getSupabaseConfig();
  if (new URL(url).origin !== new URL(root).origin) throw new Error('Invalid storage origin');
  const response = await fetch(url, { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== media.file_type) {
    throw new Error('Media file is unavailable');
  }
  return url;
}

export async function removeUploadedObject(path: string) {
  const { url, serviceRoleKey } = getSupabaseConfig();
  await fetch(`${url.replace(/\/$/, '')}/storage/v1/object/${mediaBucket()}`, {
    method: 'DELETE',
    headers: { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ prefixes: [path] }),
  });
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  return !!origin && !!host && (origin === `https://${host}` || (
    process.env.NODE_ENV === 'development' && origin === `http://${host}`
  ));
}
