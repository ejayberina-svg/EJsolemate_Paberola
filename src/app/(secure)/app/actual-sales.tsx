import Link from 'next/link';
const money=(n:unknown)=>'₱'+Number(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
export default async function ActualSales({db}:{db:any}){
 const {data,error}=await db.rpc('manager_actual_sales_totals');
 const row=Array.isArray(data)?data[0]:data;
 return <section className="panel data-section" id="actual-sales"><div className="page-head"><div><h2>Actual business results</h2><p className="muted">All-time completed operational orders · calculated directly in Supabase.</p></div><span className="badge">Actual data</span></div>
 {error?<p className="error">Actual sales unavailable: {error.message}</p>:<section className="grid analytics-kpis">{[['Completed orders',Number(row?.completed_orders||0).toLocaleString('en-PH')],['Completed revenue',money(row?.completed_revenue)],['POS revenue',money(row?.pos_revenue)],['Online revenue',money(row?.online_revenue)]].map(([label,value])=><article className="stat-card" key={label}><div className="label">{label}</div><div className="value">{value}</div></article>)}</section>}
 <p className="small muted">Synthetic history is excluded. <Link className="link" href="/app/reports#historical-records">Explore historical data</Link></p></section>;
}