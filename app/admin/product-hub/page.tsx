import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '../../../lib/member/auth';
import { MemberBackendSetupError } from '../../../lib/member/supabase';
import ProductHub from './ProductHub';

export const dynamic = 'force-dynamic';

export default async function ProductHubPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const demo = (await searchParams).demo === '1' &&
    (process.env.VERCEL_ENV === 'preview' || process.env.NODE_ENV === 'development');
  if (!demo) {
    let context;
    try {
      context = await getAuthContext();
    } catch (error) {
      if (!(error instanceof MemberBackendSetupError)) throw error;
      return <main className="mx-auto max-w-xl p-6">กรุณาตั้งค่า Supabase สำหรับระบบผู้ดูแล</main>;
    }
    if (!context) redirect('/member-login?next=/admin/product-hub');
    if (context.user.role !== 'admin') notFound();
  }

  return (
    <main className="min-h-screen bg-[#f8f5f1] text-[#302725]">
      <header className="border-b border-[#e9e0db] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <Link href="/" className="font-bold">Babycheepy</Link>
          <span className="text-sm text-[#745e59]">{demo ? 'ข้อมูลทดสอบในเบราว์เซอร์' : 'ผู้ดูแลร้าน'}</span>
        </div>
      </header>
      <ProductHub demo={demo} />
    </main>
  );
}
