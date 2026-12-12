import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';

export const dynamic='force-dynamic';

const pretty=(value:string)=>value.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());

export default async function PaymentsPage(){
 await requireRoles([ROLE.MANAGER,ROLE.STAFF]);
 const db=await createClient();
 const {data,error}=await db.from('payment_logs')
  .select('id,event_type,provider_event_id,verified,created_at,orders(order_number,payment_method,payment_status,payment_reference)')
  .order('created_at',{ascending:false})
  .limit(100);
 return <><div className="page-head"><div><h1>Payment Logs</h1><p className="muted">Direct payment events, reference codes, and staff verification history.</p></div></div>
 {error?<p className="error">{error.message}</p>:<div className="table-wrap"><table><thead><tr><th>Order</th><th>Event</th><th>Reference</th><th>Payment status</th><th>Verified</th><th>Recorded</th></tr></thead><tbody>
 {data?.map((p:any)=>{const order=Array.isArray(p.orders)?p.orders[0]:p.orders;return <tr key={p.id}><td>{order?.order_number||'—'}<div className="small muted">{order?.payment_method||'—'}</div></td><td>{pretty(p.event_type)}</td><td>{order?.payment_reference||p.provider_event_id||'—'}</td><td>{pretty(order?.payment_status||'pending')}</td><td>{p.verified?'Yes':'No'}</td><td>{new Date(p.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</td></tr>})}
 </tbody></table>{!data?.length&&<div className="empty">No payment events have been recorded.</div>}</div>}</>;
}
