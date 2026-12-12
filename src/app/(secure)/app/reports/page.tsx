import Link from 'next/link';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import HistoricalAnalytics from '../historical-analytics';

export const dynamic='force-dynamic';
const datasets={
 orders:{label:'Orders',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',channel:'Channel',status:'Status',payment_method:'Method',ewallet_provider:'Wallet',delivery_method:'Fulfillment type',total:'Total',payment_reference:'Reference'}},
 order_items:{label:'Order items',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',product_name:'Product',category:'Category',color_name:'Color',size_label:'Size',quantity:'Quantity',unit_price:'Unit price',line_total:'Line total'}},
 payments:{label:'Payments',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',provider:'Method',wallet_provider:'Wallet',amount:'Amount',status:'Status',provider_reference:'Reference'}},
 payment_logs:{label:'Payment logs',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',event_type:'Event',status:'Status',payment_reference:'Reference'}},
 stock_movements:{label:'Stock movements',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',product_id:'Product ID',product_name:'Product',color_name:'Color',size_label:'Size',movement_type:'Movement',quantity_delta:'Quantity change'}},
 order_status_history:{label:'Fulfillment history',columns:{order_number:'Order',created_at:'Date',branch_id:'Branch',old_status:'Previous stage',new_status:'New stage'}},
 customers:{label:'Synthetic customers',columns:{customer_code:'Customer code',segment:'Segment',region:'Region'}},
 variants:{label:'Product variants',columns:{branch_id:'Branch',product_id:'Product ID',product_name:'Product',category:'Category',brand:'Brand',color_name:'Color',size_label:'Size',retail_price:'Retail price',cost_price:'Cost price'}}
} as const;
type Kind=keyof typeof datasets;
const number=(v:number)=>v.toLocaleString('en-PH');
const peso=(v:number)=>'₱'+v.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const moneyKeys=new Set(['total','amount','unit_price','line_total','retail_price','cost_price']);
function cell(key:string,value:unknown){
 if(value===null||value===undefined||value==='')return '—';
 if(key==='created_at')return new Date(String(value)).toLocaleString('en-PH',{timeZone:'Asia/Manila'});
 if(moneyKeys.has(key))return peso(Number(value));
 return String(value);
}
function historyUrl(kind:Kind,page:number){return '/app/reports?history='+kind+'&page='+page+'#historical-records';}
export default async function ReportsPage({searchParams}:{searchParams:Promise<{history?:string;page?:string}>}){
 const {profile}=await requireRoles([ROLE.MANAGER]);
 const params=await searchParams;
 const kind:Kind=params.history&&Object.prototype.hasOwnProperty.call(datasets,params.history)?params.history as Kind:'orders';
 const page=Math.min(10000,Math.max(1,Math.floor(Number(params.page)||1)));
 const db=await createClient();
 const [{data:actual,error:actualError},{data:records,error:recordsError}]=await Promise.all([
  db.rpc('manager_actual_sales_totals'),
  db.rpc('manager_demo_records',{p_kind:kind,p_page:page})
 ]);
 const a=Array.isArray(actual)?actual[0]:actual;
 const rows=(records?.rows||[]) as Record<string,unknown>[];
 const total=Number(records?.total||0),pages=Math.max(1,Math.ceil(total/50));
 const columns=Object.entries(datasets[kind].columns);
 return <>
 <div className="page-head"><div><h1>Reports</h1><p className="muted">Live Supabase source · historical demonstration data and actual business results are reported separately.</p></div><Link href="/app" className="btn">Dashboard</Link></div>
 <HistoricalAnalytics db={db} org={profile.org_id}/>
 <section className="panel" id="historical-records" style={{marginBottom:24}}>
 <div className="page-head"><div><h2>Historical record explorer</h2><p className="muted">Read-only synthetic records from Supabase. Not real transactions or inventory changes.</p></div><span className="badge">Synthetic / demonstration</span></div>
 <nav aria-label="Historical datasets" style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:16}}>{(Object.keys(datasets) as Kind[]).map(k=><Link key={k} href={historyUrl(k,1)} className="btn" aria-current={k===kind?'page':undefined} style={k===kind?{fontWeight:700,outline:'2px solid #2563eb'}:{}}>{datasets[k].label}</Link>)}</nav>
 {recordsError?<p className="error">Historical records could not be loaded: {recordsError.message}</p>:<>
 <p className="muted">{number(total)} {datasets[kind].label.toLowerCase()} · Page {number(page)} of {number(pages)} · {rows.length} records displayed</p>
 <div className="table-wrap"><table><thead><tr>{columns.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{columns.map(([key])=><td key={key} style={key.endsWith('reference')?{overflowWrap:'anywhere',minWidth:160}:{}}>{cell(key,r[key])}</td>)}</tr>)}</tbody></table>{!rows.length&&<div className="empty">No records on this page.</div>}</div>
 <div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center',marginTop:14}}>{page>1&&<Link className="btn" href={historyUrl(kind,page-1)}>Previous</Link>}{page<pages&&<Link className="btn" href={historyUrl(kind,page+1)}>Next</Link>}<form action="/app/reports#historical-records" method="get" style={{display:'flex',gap:8,alignItems:'center'}}><input type="hidden" name="history" value={kind}/><label>Go to page <input type="number" name="page" min={1} max={pages} defaultValue={Math.min(page,pages)} required style={{width:110}}/></label><button className="btn" type="submit">Go</button></form></div></>}
 </section>
 <section className="panel"><div className="page-head"><div><h2>Actual business reports</h2><p className="muted">All completed real orders, calculated in PostgreSQL without a row limit. Synthetic records are excluded.</p></div><span className="badge">Actual / operational</span></div>
 {actualError?<p className="error">{actualError.message}</p>:<section className="grid">{[{label:'Completed orders',value:number(Number(a?.completed_orders||0))},{label:'Completed revenue',value:peso(Number(a?.completed_revenue||0))},{label:'POS revenue',value:peso(Number(a?.pos_revenue||0))},{label:'Online revenue',value:peso(Number(a?.online_revenue||0))}].map(x=><article className="stat-card" key={x.label}><div className="label">{x.label}</div><div className="value">{x.value}</div></article>)}</section>}
 </section></>;
}
