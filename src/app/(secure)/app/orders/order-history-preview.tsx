import Link from 'next/link';
type Params={dataset?:string;page?:string;channel?:string};
type RecordRow=Record<string,unknown>;
const SIZE=50;
const money=(v:unknown)=>'₱'+Number(v??0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const num=(v:number)=>v.toLocaleString('en-PH');
export default async function OrderHistoryPreview({db,params}:{db:any;params:Params}){
 const requested=Math.min(2147483647,Math.max(1,Math.floor(Number(params.page)||1)));
 const count=await db.from('orders').select('id',{count:'exact',head:true}).eq('org_id','ORG-002');
 const unavailable=()=> <><div className="page-head"><h1>Order records</h1><Link className="btn" href="/app/orders?dataset=fulfillment">Manage online fulfillment</Link></div><p className="error">Order records are unavailable.</p></>;
 if(count.error||count.count===null)return unavailable();
 const total=count.count,pages=Math.max(1,Math.ceil(total/SIZE)),page=Math.min(requested,pages),start=(page-1)*SIZE;
 const {data,error}=await db.from('orders').select('id,order_number,channel,branch_id,status,total,created_at,is_demo')
  .eq('org_id','ORG-002').order('is_demo').order('created_at',{ascending:false}).order('id').range(start,start+SIZE-1);
 if(error)return unavailable();
 const rows=(data||[]).map((r:RecordRow)=>({r,synthetic:r.is_demo===true}));
 const href=(n:number)=>'/app/orders?page='+n;
 return <><div className="page-head"><div><h1>Order records</h1><p className="muted">Online and POS orders for ORG-002.</p></div><Link className="btn" href="/app/orders?dataset=fulfillment">Manage online fulfillment</Link></div><section className="panel"><div className="page-head"><div><h2>{num(total)} orders</h2><p className="muted">Operational orders appear first. Demo orders are marked and read-only.</p></div></div><p>Showing {num(rows.length?start+1:0)}–{num(start+rows.length)} of {num(total)} · Page {num(page)} of {num(pages)}</p><div className="table-wrap"><table><thead><tr><th>Order</th><th>Origin</th><th>Channel</th><th>Branch</th><th>Status</th><th>Total</th><th>Date</th></tr></thead><tbody>{rows.map(({r,synthetic},i)=><tr key={(synthetic?'demo-':'actual-')+String(r.id??r.order_number??i)}><td><strong>{String(r.order_number??'—')}</strong></td><td><span className="badge">{synthetic?'Simulated':'Actual'}</span></td><td>{String(r.channel??'—')}</td><td>{String(r.branch_id??'—')}</td><td>{String(r.status??'—')}</td><td>{money(r.total)}</td><td>{r.created_at?new Date(String(r.created_at)).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—'}</td></tr>)}</tbody></table>{!rows.length&&<div className="empty">No orders found.</div>}</div><div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginTop:16}}>{page>1&&<Link className="btn" href={href(page-1)}>Previous</Link>}{page<pages&&<Link className="btn" href={href(page+1)}>Next</Link>}<form action="/app/orders" method="get" style={{display:'flex',gap:8,alignItems:'center'}}><label>Go to page <input type="number" name="page" min={1} max={pages} defaultValue={page} required style={{width:100}}/></label><button className="btn" type="submit">Go</button></form></div></section></>;
}
