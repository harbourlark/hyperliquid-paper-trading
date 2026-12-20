import type { CloseOptions } from '../args.js';
import { applyFill, simulateBookFill } from '../engine.js';
import { formatPrice, formatUsd } from '../format.js';
import {
  createRestClient,
  findMarket,
  formatPerpPrice,
  formatPerpSize,
  loadPerpMarkets,
  parseOrderBookLevels,
  requirePrivateKey,
} from '../hyperliquid.js';
import { loadAccount, resolveStatePath, saveAccount } from '../state.js';

export async function runClose(opts: CloseOptions): Promise<void> {
  const network = opts.testnet ? 'testnet' : 'mainnet';
  const statePath = resolveStatePath(opts.state);
  const account = loadAccount(statePath);

  const client = createRestClient(opts.testnet, opts.live);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, opts.coin);
  const coin = market.asset.name;

  const pos = account.positions[coin];
  if (!pos || Math.abs(pos.size) < 1e-12) {
    throw new Error(`No open paper position in ${coin}.`);
  }

  const closeSize = opts.size ? Math.min(opts.size, Math.abs(pos.size)) : Math.abs(pos.size);
  const closeSide = pos.size > 0 ? 'sell' : 'buy';

  const book = await client.getOrderBook({ coin });
  if (!book) {
    throw new Error(`No order book available for ${coin} on ${network}.`);
  }
  const { bids, asks } = parseOrderBookLevels(book);
  const simulated = simulateBookFill(closeSide, closeSize, bids, asks);

  if (opts.live) {
    requirePrivateKey();
    const limitPx = closeSide === 'buy' ? simulated.bestPrice * 1.005 : simulated.bestPrice * 0.995;
    const priceStr = formatPerpPrice(limitPx, market.asset.szDecimals);
    const sizeStr = formatPerpSize(closeSize, market.asset.szDecimals);
    const response = await client.submitOrder({
      orders: [
        {
          a: coin,
          b: closeSide === 'buy',
          p: priceStr,
          s: sizeStr,
          r: true,
          t: { limit: { tif: 'Ioc' } },
        },
      ],
      grouping: 'na',
    });

    if (opts.json) {
      console.log(JSON.stringify({ mode: 'live', network, coin, side: closeSide, size: sizeStr, price: priceStr, response }, null, 2));
      return;
    }
    console.log(`[live ${network}] Submitted reduce-only ${closeSide} ${sizeStr} ${coin} at ${priceStr}`);
    console.log(JSON.stringify(response));
    return;
  }

  const { fill, position } = applyFill(account, {
    coin,
    side: closeSide,
    size: closeSize,
    fillPrice: simulated.fillPrice,
    midPrice: simulated.midPrice,
    slippageBps: simulated.slippageBps,
    orderType: 'market',
    reduceOnly: true,
    mode: 'paper',
    note: 'Closed via hl-paper close',
  });
  saveAccount(statePath, account);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'paper',
          network,
          fill,
          remainingPosition: position ?? null,
          cashBalanceUsd: account.cashBalanceUsd,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`[paper ${network}] Closed ${fill.size} ${coin} (${closeSide}) at ${formatPrice(fill.fillPrice)}`);
  console.log(
    `Realised PnL: ${formatUsd(fill.realisedPnlUsd, true)}   Fee: ${formatUsd(fill.feeUsd)}   Slippage: ${fill.slippageBps.toFixed(2)} bps`,
  );
  console.log(`Paper cash balance: ${formatUsd(account.cashBalanceUsd)}`);
}
