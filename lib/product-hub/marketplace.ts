import type { Channel, Product, Sale } from './catalog';

// Implementations must use seller-authorized official credentials server-side.
export interface MarketplaceAdapter {
  channel: Channel;
  prepareListing(product: Product): Promise<{ warnings: string[]; payload: unknown }>;
  readOrders(cursor?: string): Promise<{ lines: Omit<Sale, 'unitCost'>[]; nextCursor?: string }>;
}
