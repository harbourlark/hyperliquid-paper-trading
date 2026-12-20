import { randomUUID } from 'node:crypto';
import type {
  BookFillResult,
  BookLevel,
  TradePrint,
  OrderType,
  PaperAccount,
  PaperFill,
  PaperPosition,
  PortfolioSummary,
  PositionValuation,
  RestingOrder,
  Side,
} from './types.js';

export function createPaperAccount(options: {
  balanceUsd: number;
  feeBps: number;
  defaultLeverage: number;
  now?: string;
}): PaperAccount {
  const now = options.now ?? new Date().toISOString();
  return {
    version: 1,
    createdAt: now,
    updatedAt: now,
    initialBalanceUsd: options.balanceUsd,
    cashBalanceUsd: options.balanceUsd,
    feeBps: options.feeBps,
    defaultLeverage: options.defaultLeverage,
    realisedPnlUsd: 0,
    totalFeesUsd: 0,
    positions: {},
    openOrders: [],
    fills: [],
  };
}

/**
 * Walks live L2 order book depth to simulate a realistic market fill VWAP and slippage.
 */
export function simulateBookFill(
  side: Side,
  size: number,
  bids: BookLevel[],
  asks: BookLevel[],
): BookFillResult {
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('Order size must be a positive number.');
  }
  const levels = side === 'buy' ? asks : bids;
  if (levels.length === 0) {
    throw new Error(`Order book has no ${side === 'buy' ? 'ask' : 'bid'} liquidity.`);
  }
  const bestBid = bids[0]?.price ?? levels[0]!.price;
  const bestAsk = asks[0]?.price ?? levels[0]!.price;
  const midPrice = (bestBid + bestAsk) / 2;
  const bestPrice = levels[0]!.price;

  let remaining = size;
  let totalNotional = 0;
  let filledSize = 0;
  let levelsUsed = 0;

  for (const level of levels) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, level.size);
    totalNotional += take * level.price;
    filledSize += take;
    remaining -= take;
    levelsUsed += 1;
  }

  let depthExhausted = false;
  if (remaining > 1e-12) {
    depthExhausted = true;
    const worstPrice = levels[levels.length - 1]!.price;
    totalNotional += remaining * worstPrice;
    filledSize += remaining;
  }

  const fillPrice = totalNotional / filledSize;
  const rawSlippageBps =
    side === 'buy'
      ? ((fillPrice - midPrice) / midPrice) * 10_000
      : ((midPrice - fillPrice) / midPrice) * 10_000;

  return {
    fillPrice,
    bestPrice,
    midPrice,
    slippageBps: Math.max(0, rawSlippageBps),
    levelsUsed,
    filledSize,
    depthExhausted,
  };
}

export interface ApplyFillInput {
  coin: string;
  side: Side;
  size: number;
  fillPrice: number;
  midPrice: number;
  slippageBps: number;
  orderType: OrderType | 'stop-loss' | 'take-profit';
  reduceOnly?: boolean;
  stopLoss?: number;
  takeProfit?: number;
  mode?: 'paper' | 'live';
  note?: string;
  now?: string;
}

/**
 * Applies a fill to a paper account, updating position size, average entry,
 * realised PnL, fees, cash balance, and fill history.
 */
export function applyFill(
  account: PaperAccount,
  input: ApplyFillInput,
): { fill: PaperFill; position: PaperPosition | undefined } {
  const now = input.now ?? new Date().toISOString();
  const signedDelta = input.side === 'buy' ? input.size : -input.size;
  const existing = account.positions[input.coin];

  if (input.reduceOnly) {
    if (!existing || Math.sign(existing.size) === Math.sign(signedDelta)) {
      throw new Error(`Reduce-only ${input.side} rejected: no opposing position in ${input.coin}.`);
    }
    if (input.size > Math.abs(existing.size) + 1e-12) {
      throw new Error(
        `Reduce-only size ${input.size} exceeds open ${input.coin} position size ${Math.abs(existing.size)}.`,
      );
    }
  }

  const notionalUsd = input.size * input.fillPrice;
  const feeUsd = (notionalUsd * account.feeBps) / 10_000;
  let realisedPnlUsd = 0;
  let updatedPosition: PaperPosition | undefined;

  if (!existing) {
    const pos: PaperPosition = {
      coin: input.coin,
      size: signedDelta,
      entryPrice: input.fillPrice,
      openedAt: now,
      updatedAt: now,
    };
    if (input.stopLoss !== undefined) pos.stopLoss = input.stopLoss;
    if (input.takeProfit !== undefined) pos.takeProfit = input.takeProfit;
    account.positions[input.coin] = pos;
    updatedPosition = pos;
  } else if (Math.sign(existing.size) === Math.sign(signedDelta)) {
    const newSize = existing.size + signedDelta;
    const weightedEntry =
      (Math.abs(existing.size) * existing.entryPrice + input.size * input.fillPrice) /
      Math.abs(newSize);
    existing.size = newSize;
    existing.entryPrice = weightedEntry;
    existing.updatedAt = now;
    if (input.stopLoss !== undefined) existing.stopLoss = input.stopLoss;
    if (input.takeProfit !== undefined) existing.takeProfit = input.takeProfit;
    updatedPosition = existing;
  } else {
    const existingAbs = Math.abs(existing.size);
    const closedSize = Math.min(existingAbs, input.size);
    const direction = Math.sign(existing.size); // +1 for long, -1 for short
    realisedPnlUsd = direction * (input.fillPrice - existing.entryPrice) * closedSize;

    const remainingSigned = existing.size + signedDelta;
    if (Math.abs(remainingSigned) < 1e-12) {
      delete account.positions[input.coin];
      updatedPosition = undefined;
    } else if (Math.sign(remainingSigned) === Math.sign(existing.size)) {
      existing.size = remainingSigned;
      existing.updatedAt = now;
      if (input.stopLoss !== undefined) existing.stopLoss = input.stopLoss;
      if (input.takeProfit !== undefined) existing.takeProfit = input.takeProfit;
      updatedPosition = existing;
    } else {
      const flipped: PaperPosition = {
        coin: input.coin,
        size: remainingSigned,
        entryPrice: input.fillPrice,
        openedAt: now,
        updatedAt: now,
      };
      if (input.stopLoss !== undefined) flipped.stopLoss = input.stopLoss;
      if (input.takeProfit !== undefined) flipped.takeProfit = input.takeProfit;
      account.positions[input.coin] = flipped;
      updatedPosition = flipped;
    }
  }

  account.realisedPnlUsd += realisedPnlUsd;
  account.totalFeesUsd += feeUsd;
  account.cashBalanceUsd += realisedPnlUsd - feeUsd;
  account.updatedAt = now;

  const fill: PaperFill = {
    id: randomUUID().slice(0, 8),
    timestamp: now,
    coin: input.coin,
    side: input.side,
    orderType: input.orderType,
    size: input.size,
    fillPrice: input.fillPrice,
    midPrice: input.midPrice,
    slippageBps: input.slippageBps,
    feeUsd,
    realisedPnlUsd,
    mode: input.mode ?? 'paper',
  };
  if (input.note !== undefined) {
    fill.note = input.note;
  }
  account.fills.push(fill);

  return { fill, position: updatedPosition };
}

export function addRestingOrder(
  account: PaperAccount,
  order: Omit<RestingOrder, 'id' | 'createdAt'>,
  now = new Date().toISOString(),
): RestingOrder {
  const created: RestingOrder = {
    ...order,
    id: randomUUID().slice(0, 8),
    createdAt: now,
  };
  account.openOrders.push(created);
  account.updatedAt = now;
  return created;
}

const PRICE_EPSILON = 1e-9;

export function pricesEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= PRICE_EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * Size resting on the book at exactly limitPrice on the order's own side.
 * That size has time priority over a new order joining the same level.
 */
export function computeQueueAhead(
  side: Side,
  limitPrice: number,
  bids: BookLevel[],
  asks: BookLevel[],
): number {
  const levels = side === 'buy' ? bids : asks;
  let total = 0;
  for (const level of levels) {
    if (pricesEqual(level.price, limitPrice)) total += level.size;
  }
  return total;
}

function fillRestingOrder(
  account: PaperAccount,
  order: RestingOrder,
  midPrice: number,
  now: string,
  reason: string,
): PaperFill | null {
  try {
    const fillInput: ApplyFillInput = {
      coin: order.coin,
      side: order.side,
      size: order.size,
      fillPrice: order.limitPrice,
      midPrice,
      slippageBps: 0,
      orderType: 'limit',
      reduceOnly: order.reduceOnly,
      note: `Limit order ${order.id} filled (${reason})`,
      now,
    };
    if (order.stopLoss !== undefined) fillInput.stopLoss = order.stopLoss;
    if (order.takeProfit !== undefined) fillInput.takeProfit = order.takeProfit;
    return applyFill(account, fillInput).fill;
  } catch {
    // Drop stale reduce-only orders if the position was already closed.
    return null;
  }
}

/**
 * Drains queue-ahead size for resting limit orders from live trade prints.
 * A print through the limit price fills the order. A print at the limit price
 * consumes queue ahead first, and the order fills once that queue is used up.
 */
export function processTradesForRestingOrders(
  account: PaperAccount,
  trades: TradePrint[],
  mids: Record<string, number> = {},
  now = new Date().toISOString(),
): PaperFill[] {
  const fills: PaperFill[] = [];
  for (const trade of trades) {
    if (!Number.isFinite(trade.price) || !Number.isFinite(trade.size) || trade.size <= 0) continue;
    const remaining: RestingOrder[] = [];
    for (const order of account.openOrders) {
      if (order.coin !== trade.coin) {
        remaining.push(order);
        continue;
      }
      const atLevel = pricesEqual(trade.price, order.limitPrice);
      const through =
        !atLevel &&
        ((order.side === 'buy' && trade.price < order.limitPrice) ||
          (order.side === 'sell' && trade.price > order.limitPrice));
      let shouldFill = through;
      if (atLevel) {
        const queue = order.queueAhead ?? 0;
        if (queue <= 0) {
          shouldFill = true;
        } else {
          order.queueAhead = Math.max(0, queue - trade.size);
          // Volume beyond the queue ahead reaches this order.
          shouldFill = trade.size > queue;
        }
      }
      if (!shouldFill) {
        remaining.push(order);
        continue;
      }
      order.queueAhead = 0;
      const fill = fillRestingOrder(
        account,
        order,
        mids[order.coin] ?? trade.price,
        now,
        through ? 'traded through' : 'queue ahead drained',
      );
      if (fill) fills.push(fill);
    }
    account.openOrders = remaining;
  }
  if (fills.length > 0) account.updatedAt = now;
  return fills;
}

/**
 * Evaluates resting limit orders and stop-loss / take-profit triggers against live mids.
 */
export function evaluateTriggers(
  account: PaperAccount,
  mids: Record<string, number>,
  now = new Date().toISOString(),
): PaperFill[] {
  const triggeredFills: PaperFill[] = [];

  // 1. Evaluate resting limit orders
  const remainingOrders: RestingOrder[] = [];
  for (const order of account.openOrders) {
    const mid = mids[order.coin];
    if (mid === undefined || !Number.isFinite(mid)) {
      remainingOrders.push(order);
      continue;
    }
    // With size still queued ahead, a touch is not enough: mid must move through the level.
    const queued = (order.queueAhead ?? 0) > 0;
    const triggered = queued
      ? (order.side === 'buy' && mid < order.limitPrice && !pricesEqual(mid, order.limitPrice)) ||
        (order.side === 'sell' && mid > order.limitPrice && !pricesEqual(mid, order.limitPrice))
      : (order.side === 'buy' && mid <= order.limitPrice) ||
        (order.side === 'sell' && mid >= order.limitPrice);
    if (!triggered) {
      remainingOrders.push(order);
      continue;
    }
    const fill = fillRestingOrder(account, order, mid, now, 'mid crossed');
    if (fill) triggeredFills.push(fill);
  }
  account.openOrders = remainingOrders;

  // 2. Evaluate position stop-loss and take-profit triggers
  for (const pos of Object.values(account.positions)) {
    const mid = mids[pos.coin];
    if (mid === undefined || !Number.isFinite(mid)) continue;
    const isLong = pos.size > 0;

    let triggerType: 'stop-loss' | 'take-profit' | null = null;
    if (pos.stopLoss !== undefined) {
      if ((isLong && mid <= pos.stopLoss) || (!isLong && mid >= pos.stopLoss)) {
        triggerType = 'stop-loss';
      }
    }
    if (!triggerType && pos.takeProfit !== undefined) {
      if ((isLong && mid >= pos.takeProfit) || (!isLong && mid <= pos.takeProfit)) {
        triggerType = 'take-profit';
      }
    }

    if (triggerType) {
      const closeSide: Side = isLong ? 'sell' : 'buy';
      const { fill } = applyFill(account, {
        coin: pos.coin,
        side: closeSide,
        size: Math.abs(pos.size),
        fillPrice: mid,
        midPrice: mid,
        slippageBps: 0,
        orderType: triggerType,
        reduceOnly: true,
        note: `Auto ${triggerType} triggered at ${mid}`,
        now,
      });
      triggeredFills.push(fill);
    }
  }

  return triggeredFills;
}

export function computePortfolioSummary(
  account: PaperAccount,
  mids: Record<string, number>,
): PortfolioSummary {
  let unrealisedPnlUsd = 0;
  let marginUsedUsd = 0;
  const positions: PositionValuation[] = [];

  for (const pos of Object.values(account.positions)) {
    const markPrice = mids[pos.coin] ?? pos.entryPrice;
    const absSize = Math.abs(pos.size);
    const isLong = pos.size > 0;
    const notionalUsd = absSize * markPrice;
    const marginUsd = notionalUsd / Math.max(1, account.defaultLeverage);
    const pnl = (isLong ? 1 : -1) * (markPrice - pos.entryPrice) * absSize;
    const roePct = marginUsd > 0 ? (pnl / marginUsd) * 100 : 0;
    const estLiqMove = 0.9 / Math.max(1, account.defaultLeverage);
    const estLiqPrice = isLong
      ? Math.max(0, pos.entryPrice * (1 - estLiqMove))
      : pos.entryPrice * (1 + estLiqMove);

    unrealisedPnlUsd += pnl;
    marginUsedUsd += marginUsd;

    const val: PositionValuation = {
      coin: pos.coin,
      side: isLong ? 'long' : 'short',
      size: absSize,
      entryPrice: pos.entryPrice,
      markPrice,
      notionalUsd,
      marginUsedUsd: marginUsd,
      unrealisedPnlUsd: pnl,
      roePct,
      estLiqPrice,
    };
    if (pos.stopLoss !== undefined) val.stopLoss = pos.stopLoss;
    if (pos.takeProfit !== undefined) val.takeProfit = pos.takeProfit;
    positions.push(val);
  }

  positions.sort((a, b) => b.notionalUsd - a.notionalUsd);
  const equityUsd = account.cashBalanceUsd + unrealisedPnlUsd;
  const availableMarginUsd = Math.max(0, equityUsd - marginUsedUsd);
  const returnPct =
    account.initialBalanceUsd > 0
      ? ((equityUsd - account.initialBalanceUsd) / account.initialBalanceUsd) * 100
      : 0;

  return {
    initialBalanceUsd: account.initialBalanceUsd,
    cashBalanceUsd: account.cashBalanceUsd,
    marginUsedUsd,
    availableMarginUsd,
    unrealisedPnlUsd,
    realisedPnlUsd: account.realisedPnlUsd,
    totalFeesUsd: account.totalFeesUsd,
    equityUsd,
    returnPct,
    positions,
    openOrdersCount: account.openOrders.length,
    fillsCount: account.fills.length,
  };
}
