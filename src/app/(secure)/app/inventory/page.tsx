import Link from 'next/link';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function adjustStock(formData:FormData){
 'use server';const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const db=await createClient();
 const branch=profile.role_id===ROLE.STAFF?profile.branch_id:String(formData.get('branch_id')||'');
 const product=String(formData.get('product_id')||''),color=String(formData.get('colorway_id')||''),size=String(formData.get('size_id')||'');
 const movement=String(formData.get('movement_type')||''),qty=Number(formData.get('quantity')),reorder=Number(formData.get('reorder_level')),notes=String(formData.get('notes')||'').trim();
 if(!branch||!product||!color||!size||!['stock_in','stock_out','return'].includes(movement)||!Number.isInteger(qty)||qty<=0||!Number.isInteger(reorder)||reorder<0||!notes)throw new Error('Complete all stock movement fields.');
 const change=movement==='stock_out'?-qty:qty;
 const {error}=await db.rpc('adjust_inventory',{p_branch_id:branch,p_product_id:product,p_colorway_id:color,p_size_id:size,p_movement_type:movement,p_quantity_change:change,p_notes:notes,p_reorder_level:reorder});
 if(error)throw new Error(error.message);revalidatePath('/app/inventory');
}
export const dynamic='force-dynamic';
export default async function InventoryPage(){
 const {profile}=await requireRoles([ROLE.MANAGER,ROLE.STAFF]);const db=await createClient();
 let q=db.from('inventory').select('id,branch_id,product_id,colorway_id,size_id,quantity,reorder_level,updated_at,products(name),product_sizes(size_label),product_colorways(color_name)').order('updated_at',{ascending:false}).limit(500);
 let m=db.from('inventory_movements').select('id,branch_id,product_id,colorway_id,size_id,movement_type,quantity_change,notes,created_at,products(name),product_sizes(size_label),product_colorways(color_name)').order('created_at',{ascending:false}).limit(100);
 if(profile.role_id===ROLE.STAFF&&profile.branch_id){q=q.eq('branch_id',profile.branch_id);m=m.eq('branch_id',profile.branch_id);}
 const [{data:stock,error},{data:movements},{data:products},{data:branches},{data:sizes},{data:colors}]=await Promise.all([q,m,db.from('products').select('id,name').eq('status','active').order('name'),db.from('branches').select('branch_id,branch_name').eq('status','active').order('branch_name'),db.from('product_sizes').select('id,product_id,size_label').order('sort_order'),db.from('product_colorways').select('id,product_id,color_name').order('color_name')]);
 const manager=profile.role_id===ROLE.MANAGER;
 return <>
 <div className="page-head"><div><h1>Inventory</h1><p className="muted">Branch stock levels, reorder alerts, and traceable stock movements.</p></div><span className="badge">{manager?'Organization-wide':'Assigned branch only'}</span></div>
 {manager&&<section className="panel" style={{marginBottom:16}}><p className="muted">Actual stock is shown below. <Link href="/app/reports?history=stock_movements#historical-records">Browse three years of synthetic stock movements</Link>.</p></section>}
 <section className="grid"><article className="stat-card"><div className="label">Tracked variants</div><div className="value">{stock?.length||0}</div></article><article className="stat-card"><div className="label">Units on hand</div><div className="value">{(stock||[]).reduce((n,r)=>n+Number(r.quantity),0)}</div></article><article className="stat-card"><div className="label">Low / out of stock</div><div className="value">{(stock||[]).filter(r=>Number(r.quantity)<=Number(r.reorder_level)).length}</div></article><article className="stat-card"><div className="label">Recent movements</div><div className="value">{movements?.length||0}</div></article></section>
 <section className="panel"><h2>Record stock movement</h2><p className="muted small">Stock quantity, movement history, and audit log are updated together in one database transaction.</p><form action={adjustStock} className="form">
 {manager?<label className="field">Branch<select name="branch_id" required>{branches?.map(b=><option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}</select></label>:<div className="field"><label>Assigned branch</label><input readOnly value={profile.branch_id||''}/><input type="hidden" name="branch_id" value={profile.branch_id||''}/></div>}
 <label className="field">Product<select name="product_id" required>{products?.map(p=><option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select></label>
 <label className="field">Colorway<select name="colorway_id" required>{colors?.map(c=><option key={c.id} value={c.id}>{c.color_name}</option>)}</select></label>
 <label className="field">Size<select name="size_id" required>{sizes?.map(s=><option key={s.id} value={s.id}>{s.size_label}</option>)}</select></label>
 <label className="field">Movement<select name="movement_type"><option value="stock_in">Stock In</option><option value="stock_out">Stock Out</option><option value="return">Customer Return</option></select></label>
 <label className="field">Quantity<input name="quantity" type="number" min="1" step="1" defaultValue="1" required/></label>
 <label className="field">Reorder level<input name="reorder_level" type="number" min="0" step="1" defaultValue="5" required/></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Reason / reference<input name="notes" required placeholder="Supplier delivery, damaged item, stock count, return…"/></label>
 <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit" disabled={!products?.length||!sizes?.length||!colors?.length}>Save stock movement</button></div></form></section>
 <section className="panel"><h2>Stock levels</h2>{error?<p className="error">{error.message}</p>:!stock?.length?<div className="empty">No inventory variants yet. Add products, sizes, and colorways, then record stock-in.</div>:<div className="table-wrap"><table><thead><tr><th>Branch</th><th>Product</th><th>Color</th><th>Size</th><th>On hand</th><th>Reorder at</th><th>Status</th></tr></thead><tbody>{stock.map((r:any)=><tr key={r.id}><td>{r.branch_id}</td><td>{r.products?.name||r.product_id}</td><td>{r.product_colorways?.color_name||'—'}</td><td>{r.product_sizes?.size_label||'—'}</td><td><strong>{r.quantity}</strong></td><td>{r.reorder_level}</td><td><span className="badge">{Number(r.quantity)===0?'Out of stock':Number(r.quantity)<=Number(r.reorder_level)?'Low stock':'In stock'}</span></td></tr>)}</tbody></table></div>}</section>
 <section className="panel"><h2>Recent stock movements</h2>{!movements?.length?<div className="empty">No stock movements recorded yet.</div>:<div className="table-wrap"><table><thead><tr><th>Date</th><th>Branch</th><th>Product</th><th>Color</th><th>Size</th><th>Type</th><th>Qty change</th><th>Reason</th></tr></thead><tbody>{movements.map((x:any)=><tr key={x.id}><td>{new Date(x.created_at).toLocaleString('en-PH')}</td><td>{x.branch_id}</td><td>{x.products?.name||x.product_id}</td><td>{x.product_colorways?.color_name||'—'}</td><td>{x.product_sizes?.size_label||'—'}</td><td>{x.movement_type}</td><td>{x.quantity_change>0?'+':''}{x.quantity_change}</td><td>{x.notes||'—'}</td></tr>)}</tbody></table></div>}</section>
 </>;
}