import type { Channel, Product } from './catalog';

export async function downloadCatalog(products: Product[], channel: Channel) {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(channel);
  sheet.addRow(['ช่องทาง', 'ชื่อสินค้า', 'ชื่อ SEO', 'รายละเอียด', 'SKU', 'สี', 'ไซส์', 'ราคา (บาท)', 'สต็อก', 'ลิงก์รูปภาพ']);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const widths = [15, 30, 30, 50, 20, 15, 12, 15, 12, 45];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  for (const product of products) {
    if (product.status !== 'approved') continue;
    for (const sku of product.skus) {
      sheet.addRow([channel, product.name, product.seo, product.description, sku.code, sku.color,
        sku.size, sku.price, sku.stock, product.images.join('\n')]);
    }
  }
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  const url = URL.createObjectURL(new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `babycheepy-${channel.toLowerCase().replaceAll(' ', '-')}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
