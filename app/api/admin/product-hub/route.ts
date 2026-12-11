import { NextResponse } from 'next/server';
import { requireAdminApi } from '../../../../lib/member/auth';
import { supabaseRest, supabaseRpc, SupabaseRequestError } from '../../../../lib/member/supabase';
import { channels, validProduct, type Product, type Sale } from '../../../../lib/product-hub/catalog';

const failure = (error: string, status: number) => NextResponse.json({ error }, { status });

async function readAll<T>(query: string) {
  const rows: T[] = [];
  const size = 200;
  for (let offset = 0; ; offset += size) {
    const page = await supabaseRest<T[]>(`${query}&limit=${size}&offset=${offset}`);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const [catalog, sales] = await Promise.all([
      readAll<Omit<Product, 'skus'> & { hub_skus: Product['skus'] }>(
        'hub_products?select=id,name,seo,description,images,status,revision,hub_skus(code,color,size,price,cost,stock)&order=id&hub_skus.order=code',
      ),
      readAll<Sale>('hub_sales?select=channel,reference,sku,quantity,revenue,fees,unitCost:unit_cost&order=id.desc'),
    ]);
    return NextResponse.json({
      products: catalog.map(({ hub_skus, ...product }) => ({ ...product, skus: hub_skus })),
      sales,
    });
  } catch {
    return failure('เปิดฐานข้อมูล Product Hub ไม่สำเร็จ กรุณาตรวจสอบการตั้งค่าและ migration', 503);
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host || (origin !== `https://${host}` && !(process.env.NODE_ENV === 'development' && origin === `http://${host}`))) {
    return failure('คำขอไม่ถูกต้อง', 403);
  }
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const action = body?.action;
    if (action === 'sale') {
      const sale = body.sale as Sale;
      if (!sale || !channels.includes(sale.channel) || typeof sale.reference !== 'string' || !sale.reference.trim()
        || sale.reference.length > 120 || typeof sale.sku !== 'string' || !sale.sku.trim() || sale.sku.length > 100
        || !Number.isSafeInteger(sale.quantity) || sale.quantity <= 0 || sale.quantity > 1e6
        || ![sale.revenue, sale.fees].every((num) => Number.isFinite(num) && num >= 0 && num < 1e12)) {
        return failure('กรุณาตรวจข้อมูลออเดอร์', 400);
      }
      const saved = await supabaseRpc('hub_record_sale', { line: sale });
      return NextResponse.json(saved);
    }
    const product = body?.product as Product;
    if (!['save', 'review', 'approve', 'reopen'].includes(action) || !validProduct(product)) {
      return failure('ตรวจชื่อสินค้า รหัส SKU ราคา สต็อก และลิงก์รูปภาพ', 400);
    }
    const saved = await supabaseRpc('hub_save_product', {
      item: product, action, actor: auth.context.user.id,
    });
    return NextResponse.json(saved);
  } catch (error) {
    if (error instanceof SyntaxError) return failure('รูปแบบข้อมูลไม่ถูกต้อง', 400);
    if (error instanceof SupabaseRequestError && [400, 409].includes(error.status)) {
      return failure('ข้อมูลซ้ำ มีการแก้ไขจากหน้าต่างอื่น หรือสถานะไม่ตรง กรุณาโหลดหน้าใหม่', 409);
    }
    return failure('บันทึกไม่สำเร็จ กรุณาตรวจสอบฐานข้อมูล Product Hub', 503);
  }
}
