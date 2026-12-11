import { supabaseRest } from '../../../../../lib/member/supabase';
import { checkedSignedUrl, digestToken, findMedia } from '../../../../../lib/media-library/server';

export const dynamic = 'force-dynamic';

async function asset(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) return new Response(null, { status: 404 });
  try {
    const hash = digestToken(token);
    const now = encodeURIComponent(new Date().toISOString());
    const queue = await supabaseRest<{ media_id: string }[]>(`hub_marketing_queue?select=media_id&status=eq.handoff&token_hash=eq.${hash}&token_expires_at=gt.${now}`);
    const id = queue[0]?.media_id;
    const media = id && await findMedia(id);
    if (!media || media.rights !== 'publishable') return new Response(null, { status: 404 });
    const url = await checkedSignedUrl(media, 60);
    return new Response(null, { status: 307, headers: {
      Location: url, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
    } });
  } catch {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}

export const GET = asset;
export const HEAD = asset;
