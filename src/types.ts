export type Side = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';
export type TimeInForce = 'Ioc' | 'Gtc' | 'Alo';

export interface PaperPosition {
  coin: string;
  /** Signed size: positive for long, negative for short. */
  size: number;
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  openedAt: string;
  updatedAt: string;
}

export interface RestingOrder {
  id: string;
  coin: string;
  side: Side;
  size: number;
  limitPrice: number;
  reduceOnly: boolean;
  stopLoss?: number;
  takeProfit?: number;
  /** Resting size queued ahead of this order at its limit price, still to trade before it fills. */
  queueAhead?: number;
  /** Size that was queued ahead at the limit price when the order was placed. */
  initialQueueAhead?: number;
  createdAt: string;
}

export interface TradePrint {
  coin: string;
  price: number;
  size: number;
}

export interface PaperFill {
  id: string;
  timestamp: string;
  coin: string;
  side: Side;
  orderType: OrderType | 'stop-loss' | 'take-profit';
  size: number;
  fillPrice: number;
  midPrice: number;
  slippageBps: number;
  feeUsd: number;
  realisedPnlUsd: number;
  mode: 'paper' | 'live';
  note?: string;
}

export interface PaperAccount {
  version: 1;
  createdAt: string;
  updatedAt: string;
  initialBalanceUsd: number;
  cashBalanceUsd: number;
  feeBps: number;
  defaultLeverage: number;
  realisedPnlUsd: number;
  totalFeesUsd: number;
  positions: Record<string, PaperPosition>;
  openOrders: RestingOrder[];
  fills: PaperFill[];
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface BookFillResult {
  fillPrice: number;
  bestPrice: number;
  midPrice: number;
  slippageBps: number;
  levelsUsed: number;
  filledSize: number;
  depthExhausted: boolean;
}

export interface PositionValuation {
  coin: string;
  side: 'long' | 'short';
  size: number;
  entryPrice: number;
  markPrice: number;
  notionalUsd: number;
  marginUsedUsd: number;
  unrealisedPnlUsd: number;
  roePct: number;
  estLiqPrice: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface PortfolioSummary {
  initialBalanceUsd: number;
  cashBalanceUsd: number;
  marginUsedUsd: number;
  availableMarginUsd: number;
  unrealisedPnlUsd: number;
  realisedPnlUsd: number;
  totalFeesUsd: number;
  equityUsd: number;
  returnPct: number;
  positions: PositionValuation[];
  openOrdersCount: number;
  fillsCount: number;
}
