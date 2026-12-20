import type { MarketsOptions } from '../args.js';
import { formatCompactUsd, formatPct, formatPrice, renderTable } from '../format.js';
import { createRestClient, loadPerpMarkets } from '../hyperliquid.js';

export async function runMarkets(opts: MarketsOptions): Promise<void> {
  const client = createRestClient(opts.testnet, false);
  const markets = await loadPerpMarkets(client);

  const enriched = markets.map((m) => {
    const mid = Number(m.context.midPx ?? m.context.markPx);
    const vol = Number(m.context.dayNtlVlm);
    const oi = Number(m.context.openInterest);
    const oiUsd = oi * mid;
    const fundingAnn = Number(m.context.funding) * 24 * 365 * 100;
    return {
      coin: m.asset.name,
      mid,
      vol,
      oi,
      oiUsd,
      fundingAnn,
      maxLeverage: m.asset.maxLeverage,
    };
  });

  enriched.sort((a, b) => {
    if (opts.sort === 'funding') return Math.abs(b.fundingAnn) - Math.abs(a.fundingAnn);
    if (opts.sort === 'oi') return b.oiUsd - a.oiUsd;
    return b.vol - a.vol;
  });

  const sliced = enriched.slice(0, opts.top);
  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          network: opts.testnet ? 'testnet' : 'mainnet',
          totalMarkets: enriched.length,
          markets: sliced,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(
    `Hyperliquid perpetuals (${opts.testnet ? 'testnet' : 'mainnet'}), top ${sliced.length} of ${enriched.length} by ${opts.sort}\n`,
  );

  const rows = sliced.map((m, idx) => [
    String(idx + 1),
    m.coin,
    formatPrice(m.mid),
    formatCompactUsd(m.vol),
    formatCompactUsd(m.oiUsd),
    formatPct(m.fundingAnn, true),
    `${m.maxLeverage}x`,
  ]);

  console.log(
    renderTable(
      ['#', 'Coin', 'Mid price', '24h vol (USD)', 'OI (USD)', 'Funding (ann.)', 'Max lev.'],
      rows,
      [true, false, true, true, true, true, true],
    ),
  );
}
