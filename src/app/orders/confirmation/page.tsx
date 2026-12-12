import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';

export const dynamic='force-dynamic';

export default async function OrderConfirmationPage({searchParams}:{searchParams:Promise<{orderId?:string}>}){
 const {profile}=await requireRoles([ROLE.CUSTOMER]);
 const {orderId}=await searchParams;
 if(!orderId)notFound();
 const db=await createClient();
 const {data:customer}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();
 if(!customer)notFound();
 const {data:order}=await db.from('orders')
  .select('id,order_number,customer_id,branch_id,channel,status,fulfillment_status,subtotal,total,payment_method,payment_reference,ewallet_provider,delivery_method,delivery_address,created_at,order_items(product_name,color_name,size_label,quantity,unit_price,line_total),branches(branch_name)')
  .eq('id',orderId).eq('customer_id',customer.id).maybeSingle();
 if(!order)notFound();
 const shipping=Math.max(0,Number(order.total)-Number(order.subtotal));
 const branch=Array.isArray((order as any).branches)?(order as any).branches[0]:(order as any).branches;
 const fulfillmentText=order.delivery_method==='Pickup'
  ?'Pickup branch: '+(branch?.branch_name||order.branch_id)+'.'
  :'Delivery stock has been reserved at '+(branch?.branch_name||order.branch_id)+'.';
 return <main className="shell" style={{maxWidth:900,margin:'32px auto'}}>
  <section className="panel">
   <div className="page-head"><div><h1>Order confirmed</h1><p className="muted">Your order was saved directly to the store database.</p></div><span className="badge">{order.fulfillment_status}</span></div>
   <div className="grid">
    <article className="stat-card"><div className="label">Order</div><div className="value" style={{fontSize:20}}>{order.order_number}</div></article>
    <article className="stat-card"><div className="label">Payment</div><div className="value" style={{fontSize:20}}>{order.payment_method}</div><div className="small muted">{order.ewallet_provider||order.delivery_method}</div></article>
    <article className="stat-card"><div className="label">Reference</div><div className="value" style={{fontSize:16,overflowWrap:'anywhere'}}>{order.payment_reference||'—'}</div></article>
   </div>
   <div className="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Line total</th></tr></thead><tbody>
    {(order.order_items||[]).map((i:any,n:number)=><tr key={n}><td><strong>{i.product_name}</strong><div className="small muted">{i.color_name||'—'} · {i.size_label}</div></td><td>{i.quantity}</td><td>₱{Number(i.unit_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>₱{Number(i.line_total).toLocaleString('en-PH',{minimumFractionDigits:2})}</td></tr>)}
   </tbody></table></div>
   <div className="pos-summary">
    <div><span>Subtotal</span><strong>₱{Number(order.subtotal).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>
    <div><span>Shipping</span><strong>{shipping===0?'Free':'₱'+shipping.toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>
    <div><span>Total</span><strong>₱{Number(order.total).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>
   </div>
   <p className="small muted">{fulfillmentText} Your payment log is Pending until the order is completed.</p>
   <div style={{display:'flex',gap:10,flexWrap:'wrap'}}><Link className="btn" href="/app/orders">View my orders</Link><Link className="btn" href="/shop">Continue shopping</Link></div>
  </section>
 </main>;
}
