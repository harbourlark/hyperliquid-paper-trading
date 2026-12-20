import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCliArgs, UsageError } from '../src/args.js';
import {
  addRestingOrder,
  applyFill,
  computePortfolioSummary,
  createPaperAccount,
  evaluateTriggers,
  computeQueueAhead,
  processTradesForRestingOrders,
  simulateBookFill,
} from '../src/engine.js';
import { formatPerpPrice, formatPerpSize } from '../src/hyperliquid.js';

describe('simulateBookFill', () => {
  const bids = [
    { price: 47000, size: 1.0 },
    { price: 46990, size: 2.0 },
  ];
  const asks = [
    { price: 47002, size: 0.5 },
    { price: 47010, size: 1.5 },
  ];

  it('walks multiple ask levels and computes VWAP and slippage', () => {
    const result = simulateBookFill('buy', 1.0, bids, asks);
    // 0.5 @ 47002 + 0.5 @ 47010 = 47006
    assert.equal(result.fillPrice, 47006);
    assert.equal(result.midPrice, 47001);
    assert.equal(result.levelsUsed, 2);
    assert.equal(result.depthExhausted, false);
    assert.ok(result.slippageBps > 1.0 && result.slippageBps < 1.2);
  });

  it('flags depthExhausted when order exceeds visible book depth', () => {
    const result = simulateBookFill('sell', 5.0, bids, asks);
    assert.equal(result.depthExhausted, true);
    assert.equal(result.filledSize, 5.0);
  });
});

describe('paper account lifecycle', () => {
  it('opens, averages, partially closes, and realises PnL accurately', () => {
    const account = createPaperAccount({
      balanceUsd: 10_000,
      feeBps: 5,
      defaultLeverage: 10,
      now: '2026-12-20T12:00:00.000Z',
    });

    // Buy 0.1 BTC at 50,000 (notional 5,000, fee 2.5)
    const open = applyFill(account, {
      coin: 'BTC',
      side: 'buy',
      size: 0.1,
      fillPrice: 50_000,
      midPrice: 50_000,
      slippageBps: 0,
      orderType: 'market',
      stopLoss: 48_000,
      takeProfit: 55_000,
    });
    assert.equal(open.position?.size, 0.1);
    assert.equal(open.position?.entryPrice, 50_000);
    assert.equal(open.fill.feeUsd, 2.5);

    // Mark-to-market at 52,000 -> +200 unrealised PnL
    const summary = computePortfolioSummary(account, { BTC: 52_000 });
    assert.equal(summary.unrealisedPnlUsd, 200);
    assert.equal(summary.equityUsd, 10_000 - 2.5 + 200);

    // Partial close 0.05 BTC at 52,000 -> +100 realised PnL, fee 1.3
    const partial = applyFill(account, {
      coin: 'BTC',
      side: 'sell',
      size: 0.05,
      fillPrice: 52_000,
      midPrice: 52_000,
      slippageBps: 0,
      orderType: 'market',
      reduceOnly: true,
    });
    assert.equal(partial.fill.realisedPnlUsd, 100);
    assert.equal(partial.position?.size, 0.05);
    assert.equal(account.realisedPnlUsd, 100);
  });

  it('rejects reduce-only orders when no opposing position exists', () => {
    const account = createPaperAccount({ balanceUsd: 10_000, feeBps: 3.5, defaultLeverage: 10 });
    assert.throws(() => {
      applyFill(account, {
        coin: 'ETH',
        side: 'sell',
        size: 1,
        fillPrice: 2000,
        midPrice: 2000,
        slippageBps: 0,
        orderType: 'market',
        reduceOnly: true,
      });
    }, /Reduce-only/);
  });

  it('triggers resting limit orders and stop-loss / take-profit exits on live ticks', () => {
    const account = createPaperAccount({ balanceUsd: 10_000, feeBps: 0, defaultLeverage: 10 });
    addRestingOrder(account, {
      coin: 'ETH',
      side: 'buy',
      size: 2,
      limitPrice: 1500,
      reduceOnly: false,
      stopLoss: 1450,
      takeProfit: 1600,
    });

    // Not crossed yet
    assert.equal(evaluateTriggers(account, { ETH: 1520 }).length, 0);
    assert.equal(account.openOrders.length, 1);

    // Crossed limit buy at 1495
    const fills1 = evaluateTriggers(account, { ETH: 1495 });
    assert.equal(fills1.length, 1);
    assert.equal(account.openOrders.length, 0);
    assert.equal(account.positions['ETH']?.size, 2);

    // Crossed take-profit at 1610
    const fills2 = evaluateTriggers(account, { ETH: 1610 });
    assert.equal(fills2.length, 1);
    assert.equal(fills2[0]?.orderType, 'take-profit');
    assert.equal(account.positions['ETH'], undefined);
    assert.equal(account.realisedPnlUsd, 220);
  });
});

describe('queue-ahead tracking for resting limit orders', () => {
  const book = {
    bids: [
      { price: 2000, size: 1 },
      { price: 1999, size: 4 },
    ],
    asks: [{ price: 2001, size: 3 }],
  };

  function restingBuy(queueAhead: number) {
    const account = createPaperAccount({ balanceUsd: 10_000, feeBps: 0, defaultLeverage: 10 });
    addRestingOrder(account, {
      coin: 'ETH',
      side: 'buy',
      size: 1,
      limitPrice: 1999,
      reduceOnly: false,
      queueAhead,
      initialQueueAhead: queueAhead,
    });
    return account;
  }

  it('records the size resting at the limit price as queue ahead', () => {
    assert.equal(computeQueueAhead('buy', 1999, book.bids, book.asks), 4);
    assert.equal(computeQueueAhead('buy', 1998, book.bids, book.asks), 0);
    assert.equal(computeQueueAhead('sell', 2001, book.bids, book.asks), 3);
  });

  it('does not fill on a touch while queue ahead remains', () => {
    const account = restingBuy(4);
    assert.equal(evaluateTriggers(account, { ETH: 1999 }).length, 0);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1999, size: 1.5 }]).length, 0);
    assert.equal(account.openOrders.length, 1);
    assert.equal(account.openOrders[0]?.queueAhead, 2.5);
  });

  it('drains queue ahead across trades at the limit price and then fills', () => {
    const account = restingBuy(4);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1999, size: 2 }]).length, 0);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1999, size: 2 }]).length, 0);
    assert.equal(account.openOrders[0]?.queueAhead, 0);
    const fills = processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1999, size: 0.5 }]);
    assert.equal(fills.length, 1);
    assert.equal(fills[0]?.fillPrice, 1999);
    assert.equal(account.openOrders.length, 0);
    assert.equal(account.positions['ETH']?.size, 1);
  });

  it('fills when one trade at the limit price is larger than the queue ahead', () => {
    const account = restingBuy(4);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1999, size: 5 }]).length, 1);
  });

  it('fills immediately when a trade prints through the limit price', () => {
    const account = restingBuy(4);
    const fills = processTradesForRestingOrders(account, [{ coin: 'ETH', price: 1998.5, size: 0.1 }]);
    assert.equal(fills.length, 1);
    assert.equal(fills[0]?.fillPrice, 1999);
    assert.equal(account.openOrders.length, 0);
  });

  it('applies the same rules to resting sell limits and ignores other coins', () => {
    const account = createPaperAccount({ balanceUsd: 10_000, feeBps: 0, defaultLeverage: 10 });
    addRestingOrder(account, { coin: 'ETH', side: 'sell', size: 1, limitPrice: 2001, reduceOnly: false, queueAhead: 3, initialQueueAhead: 3 });
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'BTC', price: 90000, size: 9 }]).length, 0);
    assert.equal(evaluateTriggers(account, { ETH: 2001 }).length, 0);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 2001, size: 1 }]).length, 0);
    assert.equal(processTradesForRestingOrders(account, [{ coin: 'ETH', price: 2001.5, size: 0.1 }]).length, 1);
    assert.equal(account.positions['ETH']?.size, -1);
  });

  it('still fills on a mid cross through the level when queue ahead remains', () => {
    const account = restingBuy(4);
    assert.equal(evaluateTriggers(account, { ETH: 1998 }).length, 1);
  });
});

describe('CLI parsing and Hyperliquid formatting', () => {
  it('parses order flags cleanly and enforces limit price requirement', () => {
    const parsed = parseCliArgs(['order', 'BTC', 'buy', '0.1', '--sl', '45000', '--tp', '52000']);
    assert.equal(parsed.command, 'order');
    if (parsed.command === 'order') {
      assert.equal(parsed.coin, 'BTC');
      assert.equal(parsed.stopLoss, 45000);
      assert.equal(parsed.takeProfit, 52000);
      assert.equal(parsed.live, false);
    }

    assert.throws(() => parseCliArgs(['order', 'BTC', 'buy', '0.1', '--type', 'limit']), UsageError);
  });

  it('formats perpetual prices and sizes within Hyperliquid precision rules', () => {
    assert.equal(formatPerpPrice(47004.567, 5), '47005');
    assert.equal(formatPerpPrice(1.234567, 2), '1.2346');
    assert.equal(formatPerpSize(0.123456, 4), '0.1235');
  });
});
