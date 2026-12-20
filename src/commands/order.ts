import type { OrderOptions } from '../args.js';
import { addRestingOrder, applyFill, computeQueueAhead, simulateBookFill } from '../engine.js';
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

export async function runOrder(opts: OrderOptions): Promise<void> {
  const network = opts.testnet ? 'testnet' : 'mainnet';
  const client = createRestClient(opts.testnet, opts.live);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, opts.coin);
  const coin = market.asset.name;

  const book = await client.getOrderBook({ coin });
  if (!book) {
    throw new Error(`No order book available for ${coin} on ${network}.`);
  }
  const { bids, asks } = parseOrderBookLevels(book);
  const bestBid = bids[0]?.price;
  const bestAsk = asks[0]?.price;
  if (!bestBid || !bestAsk) {
    throw new Error(`Order book for ${coin} on ${network} returned no bids or asks.`);
  }
  const midPrice = (bestBid + bestAsk) / 2;

  if (opts.live) {
    requirePrivateKey();
    const limitPriceRaw =
      opts.type === 'limit' && opts.price !== undefined
        ? opts.price
        : opts.side === 'buy'
          ? bestAsk * 1.005
          : bestBid * 0.995;

    const priceStr = formatPerpPrice(limitPriceRaw, market.asset.szDecimals);
    const sizeStr = formatPerpSize(opts.size, market.asset.szDecimals);

    const response = await client.submitOrder({
      orders: [
        {
          a: coin,
          b: opts.side === 'buy',
          p: priceStr,
          s: sizeStr,
          r: opts.reduceOnly,
          t: { limit: { tif: opts.tif } },
        },
      ],
      grouping: 'na',
    });

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            mode: 'live',
            network,
            coin,
            side: opts.side,
            size: sizeStr,
            price: priceStr,
            tif: opts.tif,
            response,
          },
          null,
          2,
        ),
      );
      return;
    }

    console.log(
      `[live ${network}] Submitted ${opts.side} ${sizeStr} ${coin} at ${priceStr} (${opts.tif})`,
    );
    console.log(JSON.stringify(response));
    return;
  }

  // Paper trading mode (zero API key required, filled against live L2 depth)
  const statePath = resolveStatePath(opts.state);
  const account = loadAccount(statePath);

  if (opts.type === 'limit' && opts.price !== undefined) {
    const isMarketable =
      (opts.side === 'buy' && opts.price >= bestAsk) ||
      (opts.side === 'sell' && opts.price <= bestBid);

    if (!isMarketable) {
      const restingInput: Parameters<typeof addRestingOrder>[1] = {
        coin,
        side: opts.side,
        size: opts.size,
        limitPrice: opts.price,
        reduceOnly: opts.reduceOnly,
        queueAhead: 0,
        initialQueueAhead: 0,
      };
      const queueAhead = computeQueueAhead(opts.side, opts.price, bids, asks);
      restingInput.queueAhead = queueAhead;
      restingInput.initialQueueAhead = queueAhead;
      if (opts.stopLoss !== undefined) restingInput.stopLoss = opts.stopLoss;
      if (opts.takeProfit !== undefined) restingInput.takeProfit = opts.takeProfit;
      const resting = addRestingOrder(account, restingInput);
      saveAccount(statePath, account);

      if (opts.json) {
        console.log(
          JSON.stringify({ mode: 'paper', status: 'resting', network, order: resting }, null, 2),
        );
        return;
      }

      console.log(
        `[paper ${network}] Resting limit ${opts.side} ${opts.size} ${coin} at ${formatPrice(opts.price)} (id ${resting.id})`,
      );
      console.log(`Queue ahead: ${queueAhead} ${coin} resting at ${formatPrice(opts.price)} on the live L2 book`);
      console.log(
        `Live mid: ${formatPrice(midPrice)}   Run "hl-paper watch" to drain the queue from live trades and fill when it reaches you.`,
      );
      return;
    }
  }

  const simulated = simulateBookFill(opts.side, opts.size, bids, asks);
  const fillInput: Parameters<typeof applyFill>[1] = {
    coin,
    side: opts.side,
    size: opts.size,
    fillPrice: simulated.fillPrice,
    midPrice: simulated.midPrice,
    slippageBps: simulated.slippageBps,
    orderType: opts.type,
    reduceOnly: opts.reduceOnly,
    mode: 'paper',
  };
  if (opts.stopLoss !== undefined) fillInput.stopLoss = opts.stopLoss;
  if (opts.takeProfit !== undefined) fillInput.takeProfit = opts.takeProfit;

  const { fill, position } = applyFill(account, fillInput);
  saveAccount(statePath, account);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'paper',
          status: 'filled',
          network,
          fill,
          bookImpact: {
            bestPrice: simulated.bestPrice,
            levelsUsed: simulated.levelsUsed,
            depthExhausted: simulated.depthExhausted,
          },
          position: position ?? null,
          cashBalanceUsd: account.cashBalanceUsd,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`[paper ${network}] Filled ${fill.side} ${fill.size} ${coin} (${fill.orderType}) against live L2 book`);
  console.log(
    `Fill VWAP: ${formatPrice(fill.fillPrice)}   Live mid: ${formatPrice(fill.midPrice)}   Slippage: ${fill.slippageBps.toFixed(2)} bps (${simulated.levelsUsed} book level${simulated.levelsUsed === 1 ? '' : 's'})`,
  );
  console.log(
    `Notional: ${formatUsd(fill.size * fill.fillPrice)}   Fee: ${formatUsd(fill.feeUsd)}   Realised PnL: ${formatUsd(fill.realisedPnlUsd, true)}`,
  );
  if (position) {
    const dir = position.size > 0 ? 'LONG' : 'SHORT';
    const guards = [
      position.stopLoss !== undefined ? `SL ${formatPrice(position.stopLoss)}` : null,
      position.takeProfit !== undefined ? `TP ${formatPrice(position.takeProfit)}` : null,
    ]
      .filter(Boolean)
      .join('   ');
    console.log(
      `Position: ${dir} ${Math.abs(position.size)} ${coin} @ ${formatPrice(position.entryPrice)}${guards ? '   ' + guards : ''}`,
    );
  } else {
    console.log(`Position: FLAT (${coin} closed)`);
  }
  console.log(`Paper cash balance: ${formatUsd(account.cashBalanceUsd)}`);
}
