import { useSettings } from '../../contexts/SettingsContext';
import { useFinance } from '../../hooks/useFinance';

function fmt(price: number): string {
  if (price >= 1000) return '$' + price.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (price >= 1) return '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return '$' + price.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
}

function LoadingRow() {
  return (
    <div className="finance-dashboard-empty" style={{ opacity: 0.4 }}>
      Loading…
    </div>
  );
}

function ErrorRow() {
  return (
    <div className="finance-dashboard-empty" style={{ color: 'var(--error-solid)' }}>
      Unable to load
    </div>
  );
}

interface Row {
  key: string;
  symbol: string;
  price: number;
  /** Percent change: the day's for a stock, 24 hours for a coin. */
  change: number;
}

/** One watchlist's rows, or why there are none. */
function BoardRows({ rows, loading, failed }: { rows: Row[]; loading: boolean; failed: boolean }) {
  if (loading) return <LoadingRow />;
  if (failed && rows.length === 0) return <ErrorRow />;
  if (rows.length === 0) return <div className="finance-dashboard-empty">No data</div>;
  return rows.map((r) => {
    const positive = r.change >= 0;
    return (
      <div key={r.key} className="finance-dashboard-row">
        <span className="finance-dashboard-sym">{r.symbol}</span>
        <span className="finance-dashboard-price">{fmt(r.price)}</span>
        <span className={`finance-dashboard-change${positive ? ' positive' : ' negative'}`}>
          {positive ? '+' : ''}
          {r.change.toFixed(2)}%
        </span>
      </div>
    );
  });
}

function Board({ title, ...body }: { title: string; rows: Row[]; loading: boolean; failed: boolean }) {
  return (
    <div className="finance-dashboard">
      <div className="finance-dashboard-header">
        <span className="finance-dashboard-title">{title}</span>
      </div>
      <div className="finance-dashboard-scroll">
        <BoardRows {...body} />
      </div>
    </div>
  );
}

export function FinanceDashboards() {
  const { settings } = useSettings();
  const { finance } = settings.integrations;
  const { stocks, crypto, loading, error } = useFinance();

  const wantsStocks = finance.showStocks && finance.watchlistTickers.length > 0;
  const wantsCrypto = finance.showCrypto && finance.cryptoWatchlist.length > 0;

  if (!wantsStocks && !wantsCrypto) return null;

  const isFirstLoad = loading && stocks.length === 0 && crypto.length === 0;

  return (
    <div className="finance-dashboards">
      {wantsStocks && (
        <Board
          title="Stocks"
          rows={stocks.map((q) => ({ key: q.symbol, symbol: q.symbol, price: q.price, change: q.changePercent }))}
          loading={isFirstLoad}
          failed={!!error}
        />
      )}
      {wantsCrypto && (
        <Board
          title="Crypto"
          rows={crypto.map((c) => ({ key: c.id, symbol: c.symbol, price: c.price, change: c.change24h }))}
          loading={isFirstLoad}
          failed={!!error}
        />
      )}
    </div>
  );
}
