import Link from 'next/link';
export type RetailParams={year?:string;branch?:string;from?:string;to?:string;history?:string;page?:string;dataset?:string;view?:string};
const validDate=(s?:string)=>s&&/^20(24|25|26)-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s?s:null;
export function retailArgs(p:RetailParams){return {p_branch:['BRN-004','BRN-005'].includes(p.branch||'')?p.branch!:'all',p_year:['2024','2025','2026'].includes(p.year||'')?Number(p.year):null,p_from:validDate(p.from),p_to:validDate(p.to)};}
const number=(v:unknown)=>Number(v??0).toLocaleString('en-PH');
const money=(v:unknown)=>'₱'+Number(v??0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
type Period={year:number;month?:string;order_count:number;completed_count:number;pending_count:number;cancelled_count:number;completed_revenue:number};
// Operational records and synthetic records remain separate; only their reporting totals are combined.
async function CombinedAllTime({db,historical,args}:{db:any;historical:any;args:ReturnType<typeof retailArgs>}){
 const shared=await db.rpc('steps_manager_combined_report',args);
 const filtered=args.p_branch!=='all'||Boolean(args.p_year||args.p_from||args.p_to);
 if(!shared.error&&shared.data){
  const s=shared.data;
  const cards=[['Total orders',number(s.order_count)],['Completed orders',number(s.completed_orders)],['Pending orders',number(s.pending_orders)],['Cancelled orders',number(s.cancelled_orders)],['Combined completed revenue',money(s.completed_revenue)],['Completion rate',Number(s.completion_rate).toFixed(2)+'%'],['Average completed order',money(s.average_completed_order)],['Combined POS revenue',money(s.pos_revenue)],['Combined online revenue',money(s.online_revenue)]];
  const scope=[args.p_branch==='all'?'All branches':args.p_branch,args.p_year||'All years',args.p_from||args.p_to?[args.p_from||'Beginning',args.p_to||'Present'].join(' – '):null].filter(Boolean).join(' · ');
  return <section className="panel" aria-label="Combined demonstration results"><div className="page-head"><div><h2>Combined demonstration results</h2><p className="muted">{scope} · Simulated and actual orders</p></div><span className="badge">Includes simulated data</span></div><section className="grid analytics-kpis">{cards.map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section><p className="small muted">{number(s.historical_order_count)} simulated orders + {number(s.actual_order_count)} actual orders. Not actual financial revenue. <Link href="/app?view=actual">Actual-only sales</Link>.</p></section>;
 }
 // Allow the existing all-time preview before the reviewed database migration is activated.
 // Do not mask permission, connection or other database errors.
 if(shared.error?.code!=='PGRST202'&&shared.error?.code!=='42883')return <section className="panel"><h2>Combined demonstration results</h2><p className="error">Combined reporting is unavailable. Please contact the organization manager.</p></section>;
 if(filtered)return <section className="panel"><h2>Combined demonstration results</h2><p className="muted">Filtered combined figures require the reviewed database update. Reset filters to view the current all-time preview. Historical filters below remain available.</p></section>;

 const count=(statuses?:string[])=>{
  let q=db.from('orders').select('id',{count:'exact',head:true}).eq('org_id','ORG-002');
  if(statuses)q=q.in('status',statuses);
  return q;
 };
 const [actual,orders,pending,cancelled]=await Promise.all([
  db.rpc('manager_actual_sales_totals'),count(),count(['pending','Pending']),count(['cancelled','Cancelled'])
 ]);
 const live=Array.isArray(actual.data)?actual.data[0]:actual.data;
 const failed=actual.error||orders.error||pending.error||cancelled.error;
 if(failed||!historical||!live||orders.count===null||pending.count===null||cancelled.count===null)return <section className="panel"><h2>Combined demonstration results</h2><p className="error">Combined results unavailable. Actual and simulated data must both load successfully.</p></section>;
 const total=Number(historical.order_count)+orders.count;
 const completed=Number(historical.completed_orders)+Number(live.completed_orders);
 const revenueCents=Math.round(Number(historical.completed_revenue)*100)+Math.round(Number(live.completed_revenue)*100);
 const cards=[['Total orders',number(total)],['Completed orders',number(completed)],['Pending orders',number(Number(historical.pending_orders)+pending.count)],['Cancelled orders',number(Number(historical.cancelled_orders)+cancelled.count)],['Combined completed revenue',money(revenueCents/100)],['Completion rate',total?(completed/total*100).toFixed(2)+'%':'0.00%']];
 return <section className="panel" aria-label="Combined all-time demonstration results"><div className="page-head"><div><h2>Combined demonstration results</h2><p className="muted">All branches · All time · 2024–2026 simulated retail specification plus all actual orders.</p></div><span className="badge">Includes simulated data</span></div><section className="grid analytics-kpis">{cards.map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section><p className="small muted">{number(historical.order_count)} simulated orders + {number(orders.count)} actual orders. Not actual financial revenue. Legacy dataset excluded. <Link href="/app?view=actual">Actual-only sales</Link>.</p></section>;
}
export default async function RetailSpecAnalytics({db,params,report=false}:{db:any;params:RetailParams;report?:boolean}){
 const args=retailArgs(params);
 const [{data,error},{data:proc,error:procError}]=await Promise.all([db.rpc('steps_retail_history',{p_kind:'summary',p_page:1,...args}),db.rpc('steps_retail_history',{p_kind:'procurement',p_page:1,...args})]);
 const yearly=(data?.yearly||[]) as Period[],monthly=(data?.monthly||[]) as Period[],max=Math.max(1,...monthly.map(m=>Number(m.completed_revenue)));
 const completed=Number(data?.completed_orders||0),revenue=Number(data?.completed_revenue||0);
 return <><CombinedAllTime db={db} historical={error?null:data} args={args}/><section className="panel" style={{marginBottom:24}}><div className="page-head"><div><h2>Big Data business results · Retail specification</h2><p className="muted">January 2024 – December 2026 · through 13 December 2026 · synthetic / demonstration.</p></div><span className="badge">Synthetic</span></div>
 <p className="small muted">Not actual payments, balances, or inventory. <Link href="/app?view=actual">Actual sales</Link> · <Link href={report?'/app/reports?dataset=legacy':'/app?view=legacy'}>Legacy 100,000-order dataset</Link></p>
 <form action={report?'/app/reports':'/app'} method="get" className="analytics-dates" style={{display:'flex',flexWrap:'wrap',gap:12,marginBottom:16}}>{report?<input type="hidden" name="history" value={params.history||'orders'}/>:<input type="hidden" name="view" value="demo"/>}<label>Year<select name="year" defaultValue={args.p_year??'all'}><option value="all">All 3 years</option>{[2024,2025,2026].map(y=><option key={y} value={y}>{y}</option>)}</select></label><label>Branch<select name="branch" defaultValue={args.p_branch}><option value="all">All branches</option><option value="BRN-004">BRN-004 · Steps Main</option><option value="BRN-005">BRN-005 · Steps Branch 2</option></select></label><label>From<input type="date" name="from" min="2024-01-01" max="2026-12-31" defaultValue={args.p_from||''}/></label><label>To<input type="date" name="to" min="2024-01-01" max="2026-12-31" defaultValue={args.p_to||''}/></label><button type="submit" className="btn">Apply filters</button><Link href={report?'/app/reports':'/app?view=demo'} className="btn">Reset</Link></form>
 {error||!data?<p className="error">Historical results unavailable: {error?.message||'No data returned'}</p>:<><section className="grid analytics-kpis">{[['Historical orders',number(data.order_count)],['Completed orders',number(completed)],['Simulated completed revenue',money(revenue)],['Simulated POS revenue',money(data.pos_revenue)],['Simulated online revenue',money(data.online_revenue)],['Average completed order',money(completed?revenue/completed:0)],['Units sold',number(data.units_sold)],['Cancelled orders',number(data.cancelled_orders)],['Pending orders',number(data.pending_orders)]].map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section>
 <h3 style={{marginTop:20}}>Monthly simulated sales</h3><div style={{overflowX:'auto'}}><div style={{display:'flex',alignItems:'end',gap:5,height:180,minWidth:600}}>{monthly.map(m=><div key={m.month} title={m.month+': '+money(m.completed_revenue)} style={{flex:1,minWidth:12,height:Math.max(1,Number(m.completed_revenue)/max*100)+'%',background:'#2563eb'}}/>)}</div></div>
 <h3>Yearly breakdown</h3><div className="table-wrap"><table><thead><tr><th>Year</th><th>Orders</th><th>Completed</th><th>Cancelled</th><th>Pending</th><th>Simulated revenue</th></tr></thead><tbody>{yearly.map(y=><tr key={y.year}><td>{y.year}</td><td>{number(y.order_count)}</td><td>{number(y.completed_count)}</td><td>{number(y.cancelled_count)}</td><td>{number(y.pending_count)}</td><td>{money(y.completed_revenue)}</td></tr>)}</tbody></table>{!yearly.length&&<div className="empty">No orders for the selected filters.</div>}</div></>}
 <h3 style={{marginTop:20}}>Modeled procurement</h3>{procError||!proc?<p className="error">Procurement unavailable: {procError?.message||'No data returned'}</p>:<section className="grid analytics-kpis">{[['Purchase orders',number(proc.purchase_orders)],['Line items',number(proc.line_items)],['Units received',number(proc.units_received)],['Modeled cost',money(proc.procurement_cost)]].map(([label,value])=><article key={label} className="stat-card"><div className="label">{label}</div><div className="value">{value}</div></article>)}</section>}
 <p><Link href="/app/reports?history=orders#historical-records">Explore orders, items, payments and stock movements</Link></p></section></>;
}
