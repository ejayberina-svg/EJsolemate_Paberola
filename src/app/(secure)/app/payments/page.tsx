import Link from 'next/link';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';

import {readAll} from '@/lib/supabase/read-all';
export const dynamic='force-dynamic';

const pretty=(value:string)=>String(value||'').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());

export default async function PaymentsPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);
 const db=await createClient();
 const {data,error}=await readAll<any>((from,to)=>db.from('payment_logs')
  .select('id,event_type,status,payment_reference,verified,created_at,orders(order_number,payment_method,payment_reference,ewallet_provider,delivery_method)')
  .order('created_at',{ascending:false})
  .order('id').range(from,to));
 return <><div className="page-head"><div><h1>Payment Logs</h1><p className="muted">Actual Supabase payment lifecycle events. Historical demonstration logs are separate.</p></div></div>
 {profile.role_id===ROLE.MANAGER&&<section className="panel" style={{marginBottom:16}}><p className="muted">Actual payment logs are shown below. <Link href="/app/reports?history=payment_logs#historical-records">Browse the synthetic historical payment logs</Link>.</p></section>}
 {error?<p className="error">{error.message}</p>:<div className="table-wrap"><table><thead><tr><th>Order</th><th>Event</th><th>Reference</th><th>Status</th><th>Recorded</th></tr></thead><tbody>
 {data?.map((p:any)=>{const order=Array.isArray(p.orders)?p.orders[0]:p.orders;return <tr key={p.id}>
  <td>{order?.order_number||'—'}<div className="small muted">{order?.payment_method||'—'}{order?.ewallet_provider?' · '+order.ewallet_provider:order?.delivery_method?' · '+order.delivery_method:''}</div></td>
  <td>{pretty(p.event_type)}</td>
  <td>{p.payment_reference||order?.payment_reference||'—'}</td>
  <td><span className="badge">{p.status||'Legacy event'}</span></td>
  <td>{new Date(p.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</td>
 </tr>})}
 </tbody></table>{!data?.length&&<div className="empty">No payment events have been recorded.</div>}</div>}</>;
}
