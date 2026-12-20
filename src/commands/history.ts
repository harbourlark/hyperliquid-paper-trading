import type { HistoryOptions } from '../args.js';
import { formatPrice, formatUsd, renderTable } from '../format.js';
import { loadAccount, resolveStatePath } from '../state.js';

export async function runHistory(opts: HistoryOptions): Promise<void> {
  const statePath = resolveStatePath(opts.state);
  const account = loadAccount(statePath);

  let fills = account.fills;
  if (opts.coin) {
    const target = opts.coin.toLowerCase();
    fills = fills.filter((f) => f.coin.toLowerCase() === target);
  }
  const recent = fills.slice(-opts.limit).reverse();

  if (opts.json) {
    console.log(JSON.stringify({ statePath, totalFills: fills.length, fills: recent }, null, 2));
    return;
  }

  if (recent.length === 0) {
    console.log('No fills recorded yet. Run "hl-paper order BTC buy 0.05" to place a paper trade.');
    return;
  }

  console.log(`Paper fill history (showing ${recent.length} of ${fills.length} fills)\n`);
  const rows = recent.map((f) => [
    f.id,
    f.coin,
    f.side.toUpperCase(),
    f.orderType,
    String(f.size),
    formatPrice(f.fillPrice),
    `${f.slippageBps.toFixed(2)} bps`,
    formatUsd(f.feeUsd),
    formatUsd(f.realisedPnlUsd, true),
  ]);

  console.log(
    renderTable(
      ['ID', 'Coin', 'Side', 'Type', 'Size', 'Fill px', 'Slippage', 'Fee', 'Realised PnL'],
      rows,
      [false, false, false, false, true, true, true, true, true],
    ),
  );
}
