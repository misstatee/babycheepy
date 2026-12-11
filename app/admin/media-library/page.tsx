import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '../../../lib/member/auth';
import { MemberBackendSetupError } from '../../../lib/member/supabase';
import MediaLibrary from './MediaLibrary';

export const dynamic = 'force-dynamic';

export default async function MediaLibraryPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const demo = (await searchParams).demo === '1' &&
    (process.env.VERCEL_ENV === 'preview' || process.env.NODE_ENV === 'development');

  if (!demo) {
    try {
      const context = await getAuthContext();
      if (!context) redirect('/member-login?next=/admin/media-library');
      if (context.user.role !== 'admin') notFound();
    } catch (error) {
      if (!(error instanceof MemberBackendSetupError)) throw error;
      return <main className="mx-auto max-w-xl p-6">กรุณาตั้งค่า Supabase สำหรับระบบผู้ดูแล</main>;
    }
  }
  return <main className="min-h-screen bg-[#f8f5f1] text-[#302725]">
    <header className="border-b border-[#e9e0db] bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
        <Link className="font-bold" href={'/admin/product-hub' + (demo ? '?demo=1' : '')}>← Product Hub</Link>
        <span className="text-sm">{demo ? 'โหมดทดสอบในแท็บนี้' : 'ผู้ดูแลร้าน'}</span>
      </div>
    </header>
    <MediaLibrary demo={demo} />
  </main>;
}
