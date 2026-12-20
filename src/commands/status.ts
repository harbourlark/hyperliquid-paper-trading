import type { StatusOptions } from '../args.js';
import { computePortfolioSummary } from '../engine.js';
import { formatPct, formatPrice, formatUsd, renderTable } from '../format.js';
import { createRestClient } from '../hyperliquid.js';
import { loadAccount, resolveStatePath } from '../state.js';

export async function runStatus(opts: StatusOptions): Promise<void> {
  const network = opts.testnet ? 'testnet' : 'mainnet';
  const statePath = resolveStatePath(opts.state);
  const account = loadAccount(statePath);

  const client = createRestClient(opts.testnet, false);
  const rawMids = await client.getAllMids();
  const mids: Record<string, number> = {};
  for (const [coin, px] of Object.entries(rawMids)) {
    const n = Number(px);
    if (Number.isFinite(n)) mids[coin] = n;
  }

  const summary = computePortfolioSummary(account, mids);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          network,
          statePath,
          summary,
          openOrders: account.openOrders,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`Hyperliquid paper account (${network})   State: ${statePath}`);
  console.log(
    `Equity: ${formatUsd(summary.equityUsd)} (${formatPct(summary.returnPct, true)})   Cash: ${formatUsd(summary.cashBalanceUsd)}   Avail. margin: ${formatUsd(summary.availableMarginUsd)}`,
  );
  console.log(
    `Unrealised PnL: ${formatUsd(summary.unrealisedPnlUsd, true)}   Realised PnL: ${formatUsd(summary.realisedPnlUsd, true)}   Fees: ${formatUsd(summary.totalFeesUsd)}   Fills: ${summary.fillsCount}`,
  );

  if (summary.positions.length > 0) {
    console.log('\nOpen positions:');
    const rows = summary.positions.map((p) => [
      p.coin,
      p.side.toUpperCase(),
      String(p.size),
      formatPrice(p.entryPrice),
      formatPrice(p.markPrice),
      formatUsd(p.unrealisedPnlUsd, true),
      formatPct(p.roePct, true),
      p.stopLoss !== undefined ? formatPrice(p.stopLoss) : '-',
      p.takeProfit !== undefined ? formatPrice(p.takeProfit) : '-',
    ]);
    console.log(
      renderTable(
        ['Coin', 'Side', 'Size', 'Entry', 'Mark', 'Unreal. PnL', 'ROE', 'SL', 'TP'],
        rows,
        [false, false, true, true, true, true, true, true, true],
      ),
    );
  } else {
    console.log('\nOpen positions: none');
  }

  if (account.openOrders.length > 0) {
    console.log('\nResting limit orders:');
    const orderRows = account.openOrders.map((o) => [
      o.id,
      o.coin,
      o.side.toUpperCase(),
      String(o.size),
      formatPrice(o.limitPrice),
      `${o.queueAhead ?? 0} ${o.coin}`,
      o.reduceOnly ? 'yes' : 'no',
    ]);
    console.log(
      renderTable(
        ['ID', 'Coin', 'Side', 'Size', 'Limit px', 'Queue ahead', 'Reduce-only'],
        orderRows,
        [false, false, false, true, true, true, false],
      ),
    );
  }
}
