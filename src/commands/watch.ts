import type { WatchOptions } from '../args.js';
import { computePortfolioSummary, evaluateTriggers, processTradesForRestingOrders } from '../engine.js';
import { formatPct, formatPrice, formatUsd } from '../format.js';
import { createRestClient, createWebsocketClient } from '../hyperliquid.js';
import { loadAccount, resolveStatePath, saveAccount } from '../state.js';

export async function runWatch(opts: WatchOptions): Promise<void> {
  const network = opts.testnet ? 'testnet' : 'mainnet';
  const statePath = resolveStatePath(opts.state);
  const account = loadAccount(statePath);

  const rest = createRestClient(opts.testnet, false);
  const rawInitialMids = await rest.getAllMids();
  const mids: Record<string, number> = {};
  for (const [coin, px] of Object.entries(rawInitialMids)) {
    const n = Number(px);
    if (Number.isFinite(n)) mids[coin] = n;
  }

  const trackedSet = new Set<string>([
    ...(opts.coins ?? []).map((c) => c.toUpperCase()),
    ...Object.keys(account.positions),
    ...account.openOrders.map((o) => o.coin),
  ]);
  if (trackedSet.size === 0) {
    trackedSet.add('BTC');
    trackedSet.add('ETH');
  }
  const trackedCoins = Array.from(trackedSet);

  const ws = createWebsocketClient(opts.testnet, opts.json);
  let updates = 0;
  let tradePrints = 0;
  let stopping = false;

  if (!opts.json) {
    console.log(
      `Streaming live Hyperliquid L2 mids (${network}) for ${trackedCoins.join(', ')}${opts.duration !== undefined ? ` for ${opts.duration}s` : ', press Ctrl+C to stop'}`,
    );
  }

  const done = new Promise<void>((resolve) => {
    const stop = (): void => {
      if (!stopping) {
        stopping = true;
        resolve();
      }
    };
    if (opts.duration !== undefined) {
      setTimeout(stop, opts.duration * 1000);
    }
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });

  ws.on('message', (event) => {
    if (event.channel === 'trades') {
      const prints = event.data.map((t) => ({ coin: t.coin, price: Number(t.px), size: Number(t.sz) }));
      tradePrints += prints.length;
      const tradeFills = processTradesForRestingOrders(account, prints, mids);
      if (prints.length > 0) saveAccount(statePath, account);
      for (const fill of tradeFills) {
        if (opts.json) {
          console.log(JSON.stringify({ type: 'limitFill', network, fill }));
        } else {
          console.log(
            `[LIMIT] ${fill.side} ${fill.size} ${fill.coin} @ ${formatPrice(fill.fillPrice)}   ${fill.note ?? ''}`,
          );
        }
      }
      return;
    }
    if (event.channel !== 'l2Book') return;
    const coin = event.data.coin;
    const bid = event.data.levels[0]?.[0];
    const ask = event.data.levels[1]?.[0];
    if (!bid || !ask) return;
    const mid = (Number(bid.px) + Number(ask.px)) / 2;
    if (!Number.isFinite(mid)) return;

    mids[coin] = mid;
    const triggered = evaluateTriggers(account, mids);
    if (triggered.length > 0) {
      saveAccount(statePath, account);
    }

    updates += 1;
    const summary = computePortfolioSummary(account, mids);
    const quotes: Record<string, number> = {};
    for (const c of trackedCoins) {
      if (mids[c] !== undefined) quotes[c] = mids[c];
    }

    if (opts.json) {
      console.log(
        JSON.stringify({
          type: 'tick',
          seq: updates,
          coin,
          mid: Number(mid.toFixed(6)),
          network,
          equityUsd: Number(summary.equityUsd.toFixed(2)),
          unrealisedPnlUsd: Number(summary.unrealisedPnlUsd.toFixed(2)),
          realisedPnlUsd: Number(summary.realisedPnlUsd.toFixed(2)),
          returnPct: Number(summary.returnPct.toFixed(3)),
          quotes,
          triggeredFills: triggered,
        }),
      );
      return;
    }

    for (const fill of triggered) {
      console.log(
        `[TRIGGER] ${fill.orderType.toUpperCase()} ${fill.side} ${fill.size} ${fill.coin} @ ${formatPrice(fill.fillPrice)}   Realised PnL: ${formatUsd(fill.realisedPnlUsd, true)}`,
      );
    }

    const quoteParts = trackedCoins
      .slice(0, 4)
      .filter((c) => mids[c] !== undefined)
      .map((c) => `${c} ${formatPrice(mids[c]!)}`)
      .join('  ');

    console.log(
      `#${String(updates).padStart(3)}  Equity ${formatUsd(summary.equityUsd)} (${formatPct(summary.returnPct, true)})  Unreal. ${formatUsd(summary.unrealisedPnlUsd, true)}  ${quoteParts}`,
    );
  });

  if (!opts.json) {
    ws.on('exception', (event) => {
      console.error('WebSocket notice:', JSON.stringify(event.event ?? event));
    });
  }

  try {
    await Promise.all(
      trackedCoins.flatMap((coin) => [
        ws.subscribe({ type: 'l2Book', coin, fast: true }),
        ws.subscribe({ type: 'trades', coin }),
      ]),
    );
    await done;
  } finally {
    ws.close();
  }

  if (!opts.json) {
    console.log(
      `Stream closed after ${updates} book update${updates === 1 ? '' : 's'} and ${tradePrints} trade print${tradePrints === 1 ? '' : 's'}.`,
    );
  }
}
