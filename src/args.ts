import { parseArgs, type ParseArgsConfig } from 'node:util';
import type { OrderType, Side, TimeInForce } from './types.js';

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export type MarketSort = 'volume' | 'funding' | 'oi';

export interface InitOptions {
  command: 'init';
  balance: number;
  feeBps: number;
  leverage: number;
  state?: string;
  json: boolean;
}

export interface MarketsOptions {
  command: 'markets';
  top: number;
  sort: MarketSort;
  json: boolean;
  testnet: boolean;
}

export interface OrderOptions {
  command: 'order';
  coin: string;
  side: Side;
  size: number;
  type: OrderType;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  tif: TimeInForce;
  reduceOnly: boolean;
  live: boolean;
  testnet: boolean;
  state?: string;
  json: boolean;
}

export interface CloseOptions {
  command: 'close';
  coin: string;
  size?: number;
  live: boolean;
  testnet: boolean;
  state?: string;
  json: boolean;
}

export interface StatusOptions {
  command: 'status';
  state?: string;
  json: boolean;
  testnet: boolean;
}

export interface WatchOptions {
  command: 'watch';
  coins?: string[];
  duration?: number;
  state?: string;
  json: boolean;
  testnet: boolean;
}

export interface HistoryOptions {
  command: 'history';
  limit: number;
  coin?: string;
  state?: string;
  json: boolean;
}

export interface HelpRequest {
  command: 'help';
  topic?: string;
}

export interface VersionRequest {
  command: 'version';
}

export type ParsedCommand =
  | InitOptions
  | MarketsOptions
  | OrderOptions
  | CloseOptions
  | StatusOptions
  | WatchOptions
  | HistoryOptions
  | HelpRequest
  | VersionRequest;

function parsePositiveNumber(raw: string | undefined, name: string): number {
  if (raw === undefined) {
    throw new UsageError(`Missing value for ${name}`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new UsageError(`${name} must be a positive number (received "${raw}")`);
  }
  return value;
}

function parseNonNegativeNumber(raw: string | undefined, name: string): number {
  if (raw === undefined) {
    throw new UsageError(`Missing value for ${name}`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new UsageError(`${name} must be zero or positive (received "${raw}")`);
  }
  return value;
}

function parseOptions(
  argv: string[],
  options: ParseArgsConfig['options'],
): { values: Record<string, string | boolean | undefined>; positionals: string[] } {
  try {
    const parsed = parseArgs({
      args: argv,
      options: {
        ...options,
        help: { type: 'boolean', short: 'h' },
      },
      allowPositionals: true,
      strict: true,
    });
    return {
      values: parsed.values as Record<string, string | boolean | undefined>,
      positionals: parsed.positionals,
    };
  } catch (err) {
    throw new UsageError(err instanceof Error ? err.message : String(err));
  }
}

export function parseCliArgs(argv: string[]): ParsedCommand {
  const [first, ...rest] = argv;
  if (!first || first === '-h' || first === '--help' || first === 'help') {
    const req: HelpRequest = { command: 'help' };
    if (first === 'help' && rest[0]) req.topic = rest[0];
    return req;
  }
  if (first === '-v' || first === '--version') {
    return { command: 'version' };
  }

  switch (first) {
    case 'init': {
      const { values } = parseOptions(rest, {
        balance: { type: 'string' },
        'fee-bps': { type: 'string' },
        leverage: { type: 'string' },
        state: { type: 'string' },
        json: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'init' };
      const out: InitOptions = {
        command: 'init',
        balance: values.balance ? parsePositiveNumber(String(values.balance), '--balance') : 10_000,
        feeBps: values['fee-bps'] ? parseNonNegativeNumber(String(values['fee-bps']), '--fee-bps') : 3.5,
        leverage: values.leverage ? parsePositiveNumber(String(values.leverage), '--leverage') : 10,
        json: Boolean(values.json),
      };
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    case 'markets': {
      const { values } = parseOptions(rest, {
        top: { type: 'string' },
        sort: { type: 'string' },
        json: { type: 'boolean' },
        testnet: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'markets' };
      const sortRaw = typeof values.sort === 'string' ? values.sort : 'volume';
      if (sortRaw !== 'volume' && sortRaw !== 'funding' && sortRaw !== 'oi') {
        throw new UsageError('--sort must be one of: volume, funding, oi');
      }
      return {
        command: 'markets',
        top: values.top ? Math.floor(parsePositiveNumber(String(values.top), '--top')) : 15,
        sort: sortRaw,
        json: Boolean(values.json),
        testnet: Boolean(values.testnet),
      };
    }

    case 'order': {
      const { values, positionals } = parseOptions(rest, {
        type: { type: 'string' },
        price: { type: 'string' },
        sl: { type: 'string' },
        tp: { type: 'string' },
        tif: { type: 'string' },
        'reduce-only': { type: 'boolean' },
        live: { type: 'boolean' },
        testnet: { type: 'boolean' },
        state: { type: 'string' },
        json: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'order' };
      const [coin, sideRaw, sizeRaw] = positionals;
      if (!coin || !sideRaw || !sizeRaw) {
        throw new UsageError('Usage: hl-paper order <COIN> <buy|sell> <SIZE> [options]');
      }
      const sideLower = sideRaw.toLowerCase();
      if (sideLower !== 'buy' && sideLower !== 'sell') {
        throw new UsageError('Side must be "buy" or "sell"');
      }
      const typeRaw = typeof values.type === 'string' ? values.type.toLowerCase() : 'market';
      if (typeRaw !== 'market' && typeRaw !== 'limit') {
        throw new UsageError('--type must be "market" or "limit"');
      }
      const tifRaw = typeof values.tif === 'string' ? values.tif : typeRaw === 'market' ? 'Ioc' : 'Gtc';
      if (tifRaw !== 'Ioc' && tifRaw !== 'Gtc' && tifRaw !== 'Alo') {
        throw new UsageError('--tif must be Ioc, Gtc or Alo');
      }
      if (typeRaw === 'limit' && !values.price) {
        throw new UsageError('--price is required when --type limit');
      }
      const out: OrderOptions = {
        command: 'order',
        coin,
        side: sideLower,
        size: parsePositiveNumber(sizeRaw, 'SIZE'),
        type: typeRaw,
        tif: tifRaw,
        reduceOnly: Boolean(values['reduce-only']),
        live: Boolean(values.live),
        testnet: Boolean(values.testnet),
        json: Boolean(values.json),
      };
      if (typeof values.price === 'string') out.price = parsePositiveNumber(values.price, '--price');
      if (typeof values.sl === 'string') out.stopLoss = parsePositiveNumber(values.sl, '--sl');
      if (typeof values.tp === 'string') out.takeProfit = parsePositiveNumber(values.tp, '--tp');
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    case 'close': {
      const { values, positionals } = parseOptions(rest, {
        size: { type: 'string' },
        live: { type: 'boolean' },
        testnet: { type: 'boolean' },
        state: { type: 'string' },
        json: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'close' };
      const [coin] = positionals;
      if (!coin) {
        throw new UsageError('Usage: hl-paper close <COIN> [--size N] [--live] [--testnet]');
      }
      const out: CloseOptions = {
        command: 'close',
        coin,
        live: Boolean(values.live),
        testnet: Boolean(values.testnet),
        json: Boolean(values.json),
      };
      if (typeof values.size === 'string') out.size = parsePositiveNumber(values.size, '--size');
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    case 'status': {
      const { values } = parseOptions(rest, {
        state: { type: 'string' },
        json: { type: 'boolean' },
        testnet: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'status' };
      const out: StatusOptions = {
        command: 'status',
        json: Boolean(values.json),
        testnet: Boolean(values.testnet),
      };
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    case 'watch': {
      const { values } = parseOptions(rest, {
        coins: { type: 'string' },
        duration: { type: 'string' },
        state: { type: 'string' },
        json: { type: 'boolean' },
        testnet: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'watch' };
      const out: WatchOptions = {
        command: 'watch',
        json: Boolean(values.json),
        testnet: Boolean(values.testnet),
      };
      if (typeof values.coins === 'string') {
        out.coins = values.coins
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c.length > 0);
      }
      if (typeof values.duration === 'string') {
        out.duration = parsePositiveNumber(values.duration, '--duration');
      }
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    case 'history': {
      const { values } = parseOptions(rest, {
        limit: { type: 'string' },
        coin: { type: 'string' },
        state: { type: 'string' },
        json: { type: 'boolean' },
      });
      if (values.help) return { command: 'help', topic: 'history' };
      const out: HistoryOptions = {
        command: 'history',
        limit: values.limit ? Math.floor(parsePositiveNumber(String(values.limit), '--limit')) : 20,
        json: Boolean(values.json),
      };
      if (typeof values.coin === 'string') out.coin = values.coin;
      if (typeof values.state === 'string') out.state = values.state;
      return out;
    }

    default:
      throw new UsageError(`Unknown command "${first}". Run "hl-paper --help" for usage.`);
  }
}
