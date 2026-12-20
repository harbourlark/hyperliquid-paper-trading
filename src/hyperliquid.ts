import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import {
  RestClient,
  WebsocketClient,
  type OrderBookResponse,
  type PerpAsset,
  type PerpAssetContext,
} from '@siebly/hyperliquid-api';
import type { BookLevel } from './types.js';

export function loadDotEnv(): void {
  if (existsSync('.env')) {
    try {
      loadEnvFile('.env');
    } catch {
      // Ignore unreadable .env files; process.env still applies.
    }
  }
}

export function createRestClient(testnet: boolean, withSigner = false): RestClient {
  const privateKey = process.env.HYPERLIQUID_PRIVATE_KEY?.trim();
  const accountAddress = process.env.HYPERLIQUID_ACCOUNT_ADDRESS?.trim();
  return new RestClient({
    testnet,
    ...(withSigner && privateKey ? { privateKey } : {}),
    ...(accountAddress ? { accountAddress } : {}),
  });
}

const silentLogger = {
  trace: (): void => {},
  info: (): void => {},
  error: (): void => {},
};

const stderrLogger = {
  trace: (): void => {},
  info: (): void => {},
  error: (...params: unknown[]): void => {
    console.error(...params);
  },
};

export function createWebsocketClient(testnet: boolean, silent = false): WebsocketClient {
  return new WebsocketClient(
    { testnet, connectionTimeout: 10_000 },
    silent ? silentLogger : stderrLogger,
  );
}

export function requirePrivateKey(): string {
  const key = process.env.HYPERLIQUID_PRIVATE_KEY?.trim();
  if (!key) {
    throw new Error(
      'HYPERLIQUID_PRIVATE_KEY is required with --live. Use a dedicated Hyperliquid API Wallet (Agent Wallet), never your main wallet.',
    );
  }
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('HYPERLIQUID_PRIVATE_KEY must be a 32-byte hex private key');
  }
  return key;
}

export interface PerpMarket {
  index: number;
  asset: PerpAsset;
  context: PerpAssetContext;
}

export async function loadPerpMarkets(client: RestClient): Promise<PerpMarket[]> {
  const [meta, contexts] = await client.getPerpAssetContexts();
  const markets: PerpMarket[] = [];
  meta.universe.forEach((asset, index) => {
    const context = contexts[index];
    if (context && !asset.isDelisted) {
      markets.push({ index, asset, context });
    }
  });
  return markets;
}

export function findMarket(markets: PerpMarket[], coin: string): PerpMarket {
  const exact = markets.find((m) => m.asset.name === coin);
  if (exact) {
    return exact;
  }
  const lower = coin.toLowerCase();
  const matches = markets.filter((m) => m.asset.name.toLowerCase() === lower);
  if (matches.length === 1 && matches[0]) {
    return matches[0];
  }
  throw new Error(`Unknown perpetual "${coin}". Run "hl-paper markets" to list available coins.`);
}

export function parseOrderBookLevels(book: OrderBookResponse): {
  bids: BookLevel[];
  asks: BookLevel[];
} {
  const [rawBids = [], rawAsks = []] = book.levels;
  const bids: BookLevel[] = [];
  const asks: BookLevel[] = [];
  for (const lvl of rawBids) {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
      bids.push({ price, size });
    }
  }
  for (const lvl of rawAsks) {
    const price = Number(lvl.px);
    const size = Number(lvl.sz);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
      asks.push({ price, size });
    }
  }
  return { bids, asks };
}

/**
 * Formats a perpetual order price according to Hyperliquid's 5 significant figures
 * and max (6 - szDecimals) decimal places rule.
 */
export function formatPerpPrice(price: number, szDecimals: number): string {
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`Invalid price: ${String(price)}`);
  }
  if (Number.isInteger(price)) {
    return String(price);
  }
  const maxDecimals = Math.max(0, 6 - szDecimals);
  const sig = Number(price.toPrecision(5));
  const fixed = sig.toFixed(maxDecimals);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function formatPerpSize(size: number, szDecimals: number): string {
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error(`Invalid size: ${String(size)}`);
  }
  const fixed = size.toFixed(Math.max(0, szDecimals));
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
