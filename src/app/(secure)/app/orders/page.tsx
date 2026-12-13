import Link from 'next/link';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import {readAll,readOrderItems} from '@/lib/supabase/read-all';
import OrderHistoryPreview from './order-history-preview';
import OnlineOrdersDashboard from './online-orders-dashboard';

export const dynamic='force-dynamic';

export default async function OrdersPage({searchParams}:{searchParams:Promise<{dataset?:string;page?:string;channel?:string}>}){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.CASHIER,ROLE.CUSTOMER]);
 const db=await createClient();
 const staff=profile.role_id===ROLE.STAFF;
 const manager=profile.role_id===ROLE.MANAGER;
 const cashier=profile.role_id===ROLE.CASHIER;
 const customer=profile.role_id===ROLE.CUSTOMER;
 const params=await searchParams;
 if(manager&&profile.org_id==='ORG-002'&&(params.dataset==='historical'||params.dataset==='combined'||params.dataset==='pos'))return <OrderHistoryPreview db={db} params={params}/>;

 const customerResult=customer?await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle():null;
 const query=(from:number,to:number)=>{let q=db.from('orders').select('id,order_number,txn_id,receipt_no,source,channel,status,fulfillment_status,payment_status,payment_method,payment_reference,ewallet_provider,delivery_method,total,subtotal,discount,delivery_address,created_at,branch_id,customer_name,customer_phone,created_by,courier,tracking_number,order_status_history(new_status,note,created_at),payments(provider,wallet_provider,provider_reference,cash_received,change_given,status)').order('created_at',{ascending:false}).order('id').range(from,to);
 if(staff)q=q.eq('branch_id',profile.branch_id||'__unassigned__').eq('source','online');
 else if(manager)q=q.eq('org_id',profile.org_id).eq('source','online');
 else if(cashier&&profile.branch_id)q=q.eq('branch_id',profile.branch_id).eq('source','pos');
 if(customer)q=q.eq('customer_id',customerResult?.data?.id||'00000000-0000-0000-0000-000000000000');
 return q;};

 const [{data:orderData,error:ordersError},{data:branches}]=await Promise.all([
  readAll<any>(query),
  db.from('branches').select('branch_id,branch_name').eq('org_id',profile.org_id)
 ]);
 const {byOrder,error:itemsError}=await readOrderItems(db,(orderData||[]).map((o:any)=>o.id));
 const error=ordersError||itemsError||customerResult?.error;
 const data=(orderData||[]).map((o:any)=>({...o,order_items:byOrder.get(o.id)||[]}));

 if(customer||cashier){
  const rows=data||[];
  return <><div className="page-head"><div><h1>{customer?'My Orders':'Sales History'}</h1><p className="muted">{customer?'Track reserved, fulfilled, delivered, and cancelled orders.':'Completed POS sales for your assigned branch.'}</p></div></div>
   {error?<p className="error">{error.message}</p>:!rows.length?<div className="panel"><div className="empty">No orders found.</div></div>:<section className="panel"><div className="table-wrap"><table><thead><tr><th>Order</th><th>Items</th><th>Channel</th><th>Order status</th><th>Fulfillment</th><th>Payment</th><th>Reference</th><th>Total</th><th>Date</th></tr></thead><tbody>
    {rows.map((o:any)=><tr key={o.id}>
     <td><strong>{o.order_number}</strong><div className="small muted">{o.customer_name||o.branch_id||'—'}</div></td>
     <td>{(o.order_items||[]).map((i:any,n:number)=><div key={n}>{i.product_name} · {i.color_name||''} {i.size_label} × {i.quantity}</div>)}</td>
     <td>{o.channel||o.source}</td>
     <td><span className="badge">{o.status}</span></td>
     <td><span className="badge">{o.fulfillment_status||'—'}</span></td>
     <td>{o.payment_method||'—'}<div className="small muted">{o.ewallet_provider||o.delivery_method||''}</div></td>
     <td><span className="small">{o.payment_reference||'—'}</span></td>
     <td>₱{Number(o.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td>
     <td>{new Date(o.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})}</td>
    </tr>)}
   </tbody></table></div></section>}
  </>;
 }

 const rows=(data||[]).filter((o:any)=>o.source==='online').map((o:any)=>({
  ...o,
  branch_name:(branches||[]).find((b:any)=>b.branch_id===o.branch_id)?.branch_name||o.branch_id
 }));
 const completedSales=rows.filter((o:any)=>String(o.status).toLowerCase()==='completed').reduce((sum:number,o:any)=>sum+Number(o.total||0),0);
 return <>{manager&&<section className="panel" style={{marginBottom:16}}><p className="muted">Actual online orders are operational records. Synthetic history is read-only and never enters fulfillment.</p>{profile.org_id==='ORG-002'&&<nav style={{display:'flex',gap:8,flexWrap:'wrap'}}><Link className="btn" href="/app/orders?dataset=historical">Historical orders</Link><Link className="btn" href="/app/orders?dataset=combined">Combined records</Link><Link className="btn" href="/app/orders?dataset=pos">POS records</Link></nav>}</section>}{error?<p className="error">{error.message}</p>:<OnlineOrdersDashboard orders={rows} staff={staff} manager={manager} completedSales={completedSales}/>}</>;
}
