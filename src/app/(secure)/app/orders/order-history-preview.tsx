import Link from 'next/link';
type Params={dataset?:string;page?:string;channel?:string};
const money=(v:unknown)=>'₱'+Number(v??0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const num=(v:number)=>v.toLocaleString('en-PH');
export default async function OrderHistoryPreview({db,params}:{db:any;params:Params}){
 const mode=params.dataset==='pos'?'pos':params.dataset==='combined'?'combined':'historical';
 const page=Math.min(10000,Math.max(1,Math.floor(Number(params.page)||1)));
 const channel=params.channel==='online'||params.channel==='pos'?params.channel:'all';
 const href=(p:number,ch=channel)=>'/app/orders?dataset='+mode+'&page='+p+'&channel='+ch;
 const showActual=mode!=='historical';
 const historical=await db.rpc('steps_retail_history',{p_kind:'orders',p_page:page,p_branch:'all',p_from:null,p_to:null,p_year:null});
 let actual:any={data:[],count:0,error:null};
 if(showActual){let q=db.from('orders').select('id,order_number,source,branch_id,status,total,created_at',{count:'exact'}).eq('org_id','ORG-002').order('created_at',{ascending:false}).order('id').range((page-1)*50,page*50-1);if(mode==='pos')q=q.eq('source','pos');else if(channel!=='all')q=q.eq('source',channel);actual=await q;}
 const historicalTotal=Number(historical.data?.total??0);
 const historyChannel=mode==='pos'?'pos':channel;
 const rows=(historical.data?.rows||[]) as Record<string,unknown>[];
 const filtered=historyChannel==='all'?rows:rows.filter(r=>r.source===historyChannel);
 const pages=Math.max(1,Math.ceil(historicalTotal/50),Math.ceil(Number(actual.count??0)/50));
 function table(data:Record<string,unknown>[],synthetic:boolean){return <div className="table-wrap"><table><thead><tr><th>Origin</th><th>Order</th><th>Channel</th><th>Branch</th><th>Status</th><th>Total</th><th>Date</th></tr></thead><tbody>{data.map((r,i)=><tr key={String(r.id??r.order_number??i)}><td><span className="badge">{synthetic?'Simulated':'Actual'}</span></td><td>{String(r.order_number??'—')}</td><td>{String(r.source??'—')}</td><td>{String(r.branch_id??'—')}</td><td>{String(r.status??'—')}</td><td>{money(r.total)}</td><td>{r.created_at?new Date(String(r.created_at)).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—'}</td></tr>)}</tbody></table>{!data.length&&<div className="empty">No matching records on this page.</div>}</div>;}
 return <><div className="page-head"><div><h1>{mode==='pos'?'POS records':mode==='combined'?'Combined order records':'Historical order records'}</h1><p className="muted">Manager-only read-only review · ORG-002 · simulated records never enter operational workflows.</p></div></div><nav style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}><Link className="btn" href="/app/orders">Actual online orders</Link><Link className="btn" href="/app/orders?dataset=historical">Historical</Link><Link className="btn" href="/app/orders?dataset=combined">Combined</Link><Link className="btn" href="/app/orders?dataset=pos">POS records</Link></nav>
 {mode!=='pos'&&<nav aria-label="Channel filter" style={{display:'flex',gap:8,marginBottom:16}}>{['all','online','pos'].map(ch=><Link className="btn" key={ch} href={href(1,ch)} aria-current={channel===ch?'page':undefined}>{ch==='all'?'All channels':ch==='pos'?'POS':'Online'}</Link>)}</nav>}
 {showActual&&<section className="panel" style={{marginBottom:16}}><h2>Actual records</h2>{actual.error?<p className="error">Actual records unavailable.</p>:<><p className="muted">{num(Number(actual.count??0))} actual records for the selected channel · up to 50 per page</p>{table(actual.data||[],false)}</>}</section>}
 <section className="panel"><div className="page-head"><div><h2>Simulated historical records</h2><p className="muted">2024–2026 · read-only school demonstration data</p></div><span className="badge">Synthetic</span></div>{historical.error?<p className="error">Historical records unavailable.</p>:<><p>{num(historicalTotal)} historical records across all channels. Page {num(page)} of {num(pages)}.</p>{historyChannel!=='all'&&<p className="muted">Showing {filtered.length} {historyChannel} records from this 50-record historical page. The channel filter applies to the current page only; the total above is for all historical channels.</p>}{table(filtered,true)}</>}
 <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginTop:16}}>{page>1&&<Link className="btn" href={href(page-1)}>Previous</Link>}{page<pages&&<Link className="btn" href={href(page+1)}>Next</Link>}<form action="/app/orders" method="get" style={{display:'flex',gap:8,alignItems:'center'}}><input type="hidden" name="dataset" value={mode}/><input type="hidden" name="channel" value={channel}/><label>Go to page <input type="number" name="page" min={1} max={pages} defaultValue={Math.min(page,pages)} required style={{width:100}}/></label><button className="btn" type="submit">Go</button></form></div></section></>;
}
