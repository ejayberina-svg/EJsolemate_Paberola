import Link from 'next/link';
const number=(n:unknown)=>Number(n??0).toLocaleString('en-PH');
const peso=(n:unknown)=>'₱'+Number(n??0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
type Row={month:string;purchase_orders:number;units_received:number;procurement_cost:number};
type Supplier={supplier_code:string;supplier_name:string;purchase_orders:number;units_received:number;procurement_cost:number};
export default async function ProcurementAnalytics({db}:{db:any}){
 const {data,error}=await db.rpc('steps_procurement_report',{p_kind:'summary',p_page:1});
 if(error||!data)return <section className="panel"><h2>Historical procurement</h2><p className="error">Procurement data unavailable: {error?.message||'No data returned'}</p></section>;
 const monthly=(data.monthly||[]) as Row[],suppliers=(data.suppliers||[]) as Supplier[];
 return <section className="panel" style={{marginBottom:24}}><div className="page-head"><div><h2>Historical procurement analytics</h2><p className="muted">Synthetic replacement purchasing, December 2023 – December 2026.</p></div><span className="badge">Synthetic / demonstration</span></div>
 <p className="small muted">Modeled monthly replacement of units sold at catalog costs. Not actual invoices, supplier payments or stock receipts.</p>
 <section className="grid analytics-kpis">{[['Purchase orders',number(data.purchase_orders)],['Line items',number(data.line_items)],['Modeled suppliers',number(data.supplier_count)],['Modeled units received',number(data.units_received)],['Modeled procurement cost',peso(data.procurement_cost)]].map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section>
 <h3>Supplier breakdown</h3><div className="table-wrap"><table><thead><tr><th>Supplier</th><th>Orders</th><th>Units</th><th>Modeled cost</th></tr></thead><tbody>{suppliers.map(s=><tr key={s.supplier_code}><td>{s.supplier_name}</td><td>{number(s.purchase_orders)}</td><td>{number(s.units_received)}</td><td>{peso(s.procurement_cost)}</td></tr>)}</tbody></table></div>
 <details style={{marginTop:16}}><summary>Monthly procurement ({monthly.length} months)</summary><div className="table-wrap"><table><thead><tr><th>Month</th><th>Orders</th><th>Units</th><th>Modeled cost</th></tr></thead><tbody>{monthly.map(m=><tr key={m.month}><td>{m.month.slice(0,7)}</td><td>{number(m.purchase_orders)}</td><td>{number(m.units_received)}</td><td>{peso(m.procurement_cost)}</td></tr>)}</tbody></table></div></details>
 <p><Link href="/app/reports?history=purchase_orders#historical-records">Browse synthetic purchase orders</Link> · <Link href="/app/reports?history=purchase_order_items#historical-records">Browse line items</Link></p></section>;
}
