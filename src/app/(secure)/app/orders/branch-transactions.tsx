import Link from 'next/link';
import type { createClient } from '@/lib/supabase/server';
import OnlineOrdersDashboard, { type OnlineOrder } from './online-orders-dashboard';

type Db = Awaited<ReturnType<typeof createClient>>;
type Params = Record<string, string | string[] | undefined>;
type Transaction = {
  id: string;
  order_number: string;
  created_at: string;
  channel: 'POS' | 'Online';
  is_demo: boolean;
  status: string;
  payment_method: string | null;
  total: number;
};
type Result<T> = {
  rows: T[];
  total: number;
  page: number;
  page_size: number;
  completed_sales: number;
  placed: number;
  confirmed: number;
  packed: number;
  delivered: number;
  cancelled: number;
};

const dateFormat = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
});
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const text = (value: Params[string]) => typeof value === 'string' ? value.trim() : '';
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number(value.slice(0, 4)) >= 1900 && Number(value.slice(0, 4)) <= 2200
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : null;
const choice = (value: string, options: string[]) => options.includes(value) ? value : 'all';

function transactionFilters(params: Params, staff: boolean, recent: boolean) {
  return {
    p_origin: choice(text(params.origin), ['live', 'demo']),
    p_channel: staff ? 'all' : choice(text(params.channel), ['pos', 'online']),
    p_search: text(params.q).slice(0, 120),
    p_from: date(text(params.from)),
    p_to: date(text(params.to)),
    p_payment: choice(text(params.payment), ['cash', 'e-wallet', 'gcash', 'maya', 'qr ph']),
    p_stage: choice(text(params.stage), ['placed', 'confirmed', 'packed', 'delivered', 'cancelled']),
    p_status: staff ? 'all' : choice(text(params.status), ['completed', 'pending', 'cancelled']),
    p_page: Math.min(2147483647, Math.max(1, Math.floor(Number(text(params.page)) || 1))),
    p_size: recent ? 8 : 50,
  };
}

type Filters = ReturnType<typeof transactionFilters>;

function TransactionFilters({ filters, staff }: { filters: Filters; staff: boolean }) {
  return <form className="panel" action="/app/orders" method="get">
    <div className="analytics-dates" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
      <label>Search<input name="q" maxLength={120} defaultValue={filters.p_search}
        placeholder={staff ? 'Order, customer, product, or reference' : 'Order number'}/></label>
      <label>Data<select name="origin" defaultValue={filters.p_origin}>
        <option value="all">All Data</option><option value="live">Live</option><option value="demo">Demo</option>
      </select></label>
      {!staff && <label>Channel<select name="channel" defaultValue={filters.p_channel}>
        <option value="all">All Channels</option><option value="pos">POS</option><option value="online">Online</option>
      </select></label>}
      <label>From<input type="date" name="from" defaultValue={filters.p_from || ''}/></label>
      <label>To<input type="date" name="to" defaultValue={filters.p_to || ''}/></label>
      {staff ? <>
        <label>Payment<select name="payment" defaultValue={filters.p_payment}>
          <option value="all">All Payment Methods</option><option value="cash">Cash</option>
          <option value="e-wallet">E-wallet</option><option value="gcash">GCash</option>
          <option value="maya">Maya</option><option value="qr ph">QR Ph</option>
        </select></label>
        <label>Fulfillment<select name="stage" defaultValue={filters.p_stage}>
          <option value="all">All Fulfillment Stages</option><option value="placed">Placed</option>
          <option value="confirmed">Confirmed</option><option value="packed">Packed</option>
          <option value="delivered">Delivered</option><option value="cancelled">Cancelled</option>
        </select></label>
      </> : <label>Status<select name="status" defaultValue={filters.p_status}>
        <option value="all">All Statuses</option><option value="completed">Completed</option>
        <option value="pending">Pending</option><option value="cancelled">Cancelled</option>
      </select></label>}
      <button className="btn" type="submit">Apply filters</button><Link href="/app/orders" className="btn">Reset</Link>
    </div>
  </form>;
}

function TransactionPages({ params, page, total, pageSize }: {
  params: Params; page: number; total: number; pageSize: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  function href(next: number) {
    const query = new URLSearchParams();
    for (const key of ['q', 'origin', 'channel', 'from', 'to', 'payment', 'stage', 'status']) {
      const value = text(params[key]);
      if (value) query.set(key, value);
    }
    query.set('page', String(next));
    return '/app/orders?' + query;
  }
  return <nav className="data-nav" aria-label="Transaction pages">
    {page > 1 && <Link className="btn" href={href(page - 1)}>Previous</Link>}
    <span>Page {page} of {pages}</span>
    {page < pages && <Link className="btn" href={href(page + 1)}>Next</Link>}
  </nav>;
}

export async function StaffOnlineOrders({ db, branch, params = {} }: { db: Db; branch: string | null; params?: Params }) {
  const filters = transactionFilters(params, true, false);
  const form = <TransactionFilters filters={filters} staff/>;
  const { data, error } = await db.rpc('steps_branch_transactions', filters);
  if (error || !data) {
    return <><div className="page-head"><h1>Online Orders</h1></div>{form}
      <p role="alert" className="error">{!branch || error?.code === '42501'
        ? 'A valid branch assignment is required to view Online Orders.' : 'Online orders could not be loaded.'}</p></>;
  }
  const result = data as Result<OnlineOrder>;
  const { rows, completed_sales, ...summary } = result;
  return <OnlineOrdersDashboard orders={rows} staff manager={false}
    completedSales={completed_sales}
    history={{ ...summary, origin: filters.p_origin, filters: form,
      pagination: <TransactionPages params={params} page={result.page} total={result.total} pageSize={result.page_size}/> }}/>;
}

export async function CashierTransactions({ db, branch, params = {}, recent = false }: {
  db: Db; branch: string | null; params?: Params; recent?: boolean;
}) {
  const filters = transactionFilters(params, false, recent);
  const { data, error } = await db.rpc('steps_branch_transactions', filters);
  const result = data as Result<Transaction> | null;
  return <section className="panel" aria-labelledby="cashier-transactions-title">
    <div className="page-head"><div>
      <h2 id="cashier-transactions-title">{recent ? 'Recent Transactions' : 'Transaction History'}</h2>
      <p className="muted">{branch ? branch + ' · POS and Online transactions' : 'Assigned branch transactions'}</p>
    </div>
    <Link className="btn" href={recent ? '/app/orders' : '/app/pos'}>{recent ? 'View all transactions' : 'Back to POS'}</Link></div>
    {!recent && <TransactionFilters filters={filters} staff={false}/>}
    {error || !result ? <p role="alert" className="error">{!branch || error?.code === '42501'
      ? 'A valid branch assignment is required to view transactions.' : 'Transactions could not be loaded.'}</p>
      : result.rows.length === 0 ? <p className="empty">No matching transactions.</p>
      : <><div className="table-wrap"><table>
        <thead><tr><th>Order</th><th>Date</th><th>Channel</th><th>Data</th><th>Payment</th><th>Status</th><th>Total</th></tr></thead>
        <tbody>{result.rows.map(row => <tr key={row.id}>
          <td>{row.order_number}</td><td>{dateFormat.format(new Date(row.created_at))}</td><td>{row.channel}</td>
          <td><span className="badge">{row.is_demo ? 'Demo' : 'Live'}</span></td>
          <td>{row.payment_method || '—'}</td><td>{row.status}</td><td>{peso.format(Number(row.total))}</td>
        </tr>)}</tbody>
      </table></div>
      {!recent && <><p className="small muted">{result.total.toLocaleString('en-PH')} matching transactions</p>
        <TransactionPages params={params} page={result.page} total={result.total} pageSize={result.page_size}/></>}
    </>}
  </section>;
}
