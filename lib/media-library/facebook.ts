import type { QueueItem } from './model';

interface FacebookPost {
  id: string;
  message?: string;
  created_time?: string;
  is_published?: boolean;
  attachments?: { data?: { media?: { image?: { src?: string } } }[] };
}

export async function verifyFacebookPost(providerId: string, queued: QueueItem) {
  if (!/^\d{5,30}_\d{5,30}$/.test(providerId)) return false;
  const token = process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
  const version = process.env.MEDIA_LIBRARY_GRAPH_VERSION || 'v24.0';
  if (!token || !/^v\d+\.\d+$/.test(version)) return false;
  const base = `https://graph.facebook.com/${version}`;
  const init: RequestInit = {
    cache: 'no-store', redirect: 'error', headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  };
  const me = await fetch(base + '/me?fields=id', init);
  if (!me.ok || (await me.json()).id !== providerId.split('_')[0]) return false;
  const fields = encodeURIComponent('id,message,created_time,is_published,attachments{media}');
  const result = await fetch(`${base}/${providerId}?fields=${fields}`, init);
  if (!result.ok) return false;
  const post = await result.json() as FacebookPost;
  const difference = Date.parse(post.created_time || '') - Date.parse(queued.scheduled_at);
  const hasImage = post.attachments?.data?.some(({ media }) => !!media?.image?.src);
  return post.id === providerId && post.is_published === true && post.message?.trim() === queued.caption.trim()
    && difference >= -60000 && difference <= 3600000 && !!hasImage;
}
