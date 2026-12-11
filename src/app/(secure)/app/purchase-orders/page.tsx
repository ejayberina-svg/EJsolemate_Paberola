import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function createPO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const db=await createClient();
 const quantity=Number(formData.get('quantity')),cost=Number(formData.get('unit_cost')),expected=String(formData.get('expected_at')||'');
 const {error}=await db.rpc('manager_create_purchase_order',{p_supplier_id:String(formData.get('supplier_id')||''),p_branch_id:String(formData.get('branch_id')||''),p_product_id:String(formData.get('product_id')||''),p_colorway_id:String(formData.get('colorway_id')||''),p_size_id:String(formData.get('size_id')||''),p_quantity:quantity,p_unit_cost:cost,p_expected_at:expected?new Date(expected+'T00:00:00').toISOString():null,p_notes:String(formData.get('notes')||'')});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');revalidatePath('/app/inventory');
}
async function sendPO(formData:FormData){
 'use server';const {profile}=await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {data,error}=await db.from('purchase_orders').update({status:'pending',updated_at:new Date().toISOString()}).eq('id',id).eq('status','draft').select('id,po_number').maybeSingle();
 if(error)throw new Error(error.message);if(!data)throw new Error('This purchase order is no longer in Draft status.');
 await db.from('audit_logs').insert({org_id:profile.org_id,actor_id:profile.user_id,action:'purchase_order_submitted',entity_type:'purchase_order',entity_id:id,details:{po_number:data.po_number}});
 revalidatePath('/app/purchase-orders');
}
async function approvePO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {error}=await db.from('purchase_orders').update({status:'approved',updated_at:new Date().toISOString()}).eq('id',id).eq('status','pending');
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function orderPO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER]);const id=String(formData.get('id')||'');const db=await createClient();
 const {error}=await db.from('purchase_orders').update({status:'ordered',updated_at:new Date().toISOString()}).eq('id',id).eq('status','approved');
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function supplierUpdate(formData:FormData){
 'use server';await requireRoles([ROLE.SUPPLIER]);const id=String(formData.get('id')||''),status=String(formData.get('status')||'');
 const db=await createClient();const {error}=await db.rpc('supplier_update_purchase_order',{p_id:id,p_next_status:status});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');
}
async function receivePO(formData:FormData){
 'use server';await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const id=String(formData.get('id')||'');
 const db=await createClient();const {error}=await db.rpc('receive_purchase_order',{p_id:id});
 if(error)throw new Error(error.message);revalidatePath('/app/purchase-orders');revalidatePath('/app/inventory');
}
export const dynamic='force-dynamic';
export default async function PurchaseOrdersPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF,ROLE.SUPPLIER]);const db=await createClient();
 let q=db.from('purchase_orders').select('id,po_number,branch_id,status,expected_at,created_at,suppliers(supplier_name),purchase_order_items(product_id,quantity_ordered,quantity_received,unit_cost,products(name),product_sizes(size_label),product_colorways(color_name))').order('created_at',{ascending:false});
 if(profile.role_id===ROLE.STAFF&&profile.branch_id)q=q.eq('branch_id',profile.branch_id);
 if(profile.role_id===ROLE.SUPPLIER){const {data:s}=await db.from('suppliers').select('id').eq('user_id',profile.user_id).maybeSingle();q=q.eq('supplier_id',s?.id||'');}
 const [{data:orders,error},{data:suppliers},{data:branches},{data:products},{data:sizes},{data:colors}]=await Promise.all([q,db.from('suppliers').select('id,supplier_name').eq('status','active').order('supplier_name'),db.from('branches').select('branch_id,branch_name').eq('status','active'),db.from('products').select('id,name').eq('status','active').order('name'),db.from('product_sizes').select('id,product_id,size_label').order('sort_order'),db.from('product_colorways').select('id,product_id,color_name').order('color_name')]);
 const manager=profile.role_id===ROLE.MANAGER,staff=profile.role_id===ROLE.STAFF,supplier=profile.role_id===ROLE.SUPPLIER;
 return <>
 <div className="page-head"><div><h1>{supplier?'Supplier Portal':'Purchase Orders'}</h1><p className="muted">{supplier?'Review orders assigned to your supplier account and update delivery progress.':'Create, send, and receive supplier purchase orders.'}</p></div><span className="badge">{manager?'Manager':staff?'Assigned branch staff':'Supplier portal'}</span></div>
 {manager&&<section className="panel"><h2>Create purchase order</h2><p className="muted small">One product-size-color variant per purchase order. Receiving adds the accepted quantity to branch inventory automatically.</p>
 <form action={createPO} className="form">
 <label className="field">Supplier<select name="supplier_id" required>{suppliers?.map(s=><option key={s.id} value={s.id}>{s.supplier_name}</option>)}</select></label>
 <label className="field">Destination branch<select name="branch_id" required>{branches?.map(b=><option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}</select></label>
 <label className="field">Product<select name="product_id" required>{products?.map(p=><option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select></label>
 <label className="field">Size<select name="size_id" required>{sizes?.map(s=><option key={s.id} value={s.id}>{s.product_id} · {s.size_label}</option>)}</select></label>
 <label className="field">Colorway<select name="colorway_id" required>{colors?.map(c=><option key={c.id} value={c.id}>{c.product_id} · {c.color_name}</option>)}</select></label>
 <label className="field">Quantity<input name="quantity" type="number" min="1" defaultValue="10" required/></label>
 <label className="field">Unit cost (₱)<input name="unit_cost" type="number" min="0" step=".01" defaultValue="0" required/></label>
 <label className="field">Expected delivery<input name="expected_at" type="date"/></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Notes<input name="notes" placeholder="Supplier instructions or delivery notes"/></label>
 <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit" disabled={!suppliers?.length||!products?.length||!sizes?.length||!colors?.length}>Create draft purchase order</button></div></form></section>}
 <section className="panel"><h2>Purchase order register</h2>{error?<p className="error">{error.message}</p>:!orders?.length?<div className="empty">No purchase orders found for this account.</div>:<div className="table-wrap"><table><thead><tr><th>PO number</th><th>Supplier</th><th>Branch</th><th>Ordered variant</th><th>Qty</th><th>Received</th><th>Expected</th><th>Status</th><th>Action</th></tr></thead><tbody>{orders.map((p:any)=>{const item=p.purchase_order_items?.[0];return <tr key={p.id}><td><strong>{p.po_number}</strong></td><td>{p.suppliers?.supplier_name||'—'}</td><td>{p.branch_id}</td><td>{item?.products?.name||item?.product_id||'—'}<div className="small muted">{item?.product_colorways?.color_name||''} · {item?.product_sizes?.size_label||''}</div></td><td>{item?.quantity_ordered??'—'}</td><td>{item?.quantity_received??0}</td><td>{p.expected_at?new Date(p.expected_at).toLocaleDateString('en-PH'):'—'}</td><td><span className="badge">{p.status}</span></td><td>
 {manager&&p.status==='draft'&&<form action={sendPO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Submit PO</button></form>}
 {manager&&p.status==='pending'&&<form action={approvePO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Approve</button></form>}
 {manager&&p.status==='approved'&&<form action={orderPO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Mark Ordered</button></form>}
 {supplier&&p.status==='ordered'&&<form action={supplierUpdate}><input type="hidden" name="id" value={p.id}/><input type="hidden" name="status" value="received"/><button className="btn" type="submit">Mark Received</button></form>}
 {(manager||staff)&&['ordered','received'].includes(p.status)&&<form action={receivePO}><input type="hidden" name="id" value={p.id}/><button className="btn" type="submit">Receive &amp; add stock</button></form>}
 </td></tr>})}</tbody></table></div>}</section>
 </>;
}