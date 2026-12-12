import Link from 'next/link';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function updateQuantity(formData:FormData){
 'use server';await requireRoles([ROLE.CUSTOMER]);const id=String(formData.get('item_id')||''),quantity=Number(formData.get('quantity'));
 if(!id||!Number.isInteger(quantity)||quantity<1||quantity>20)throw new Error('Quantity must be between 1 and 20.');
 const db=await createClient();const {error}=await db.from('cart_items').update({quantity,updated_at:new Date().toISOString()}).eq('id',id);
 if(error)throw new Error(error.message);revalidatePath('/app/cart');
}
async function removeItem(formData:FormData){
 'use server';await requireRoles([ROLE.CUSTOMER]);const id=String(formData.get('item_id')||'');if(!id)throw new Error('Cart item not found.');
 const db=await createClient();const {error}=await db.from('cart_items').update({status:'Inactive',is_active:false,updated_at:new Date().toISOString()}).eq('id',id);
 if(error)throw new Error(error.message);revalidatePath('/app/cart');
}
export const dynamic='force-dynamic';
export default async function CartPage(){
 const {profile}=await requireRoles([ROLE.CUSTOMER]);const db=await createClient();
 const {data:customer}=await db.from('customers').select('id').eq('user_id',profile.user_id).maybeSingle();
 const {data:cart}=customer?await db.from('carts').select('id').eq('customer_id',customer.id).maybeSingle():{data:null};
 const {data:items,error}=cart?await db.from('cart_items').select('id,quantity,products(id,name,brand,retail_price,status),product_sizes(size_label),product_colorways(color_name)').eq('cart_id',cart.id).eq('status','Active').eq('is_active',true).is('deleted_at',null).order('created_at',{ascending:false}):{data:[],error:null};
 const total=(items||[]).reduce((sum:any,item:any)=>sum+Number(item.products?.retail_price||0)*Number(item.quantity),0);
 return <><div className="page-head"><div><h1>Shopping Cart</h1><p className="muted">Review selected footwear models, sizes, colorways, and quantities.</p></div><span className="badge">{items?.length||0} line items</span></div>
 {error?<p className="error">{error.message}</p>:!items?.length?<section className="panel"><div className="empty">Your cart is empty. <a className="link" href="/shop">Browse the footwear catalog.</a></div></section>:<>
 <section className="panel"><div className="table-wrap"><table><thead><tr><th>Product</th><th>Size</th><th>Colorway</th><th>Unit price</th><th>Quantity</th><th>Line total</th><th>Remove</th></tr></thead><tbody>{items.map((item:any)=><tr key={item.id}><td><strong>{item.products?.name||'Unavailable product'}</strong><div className="small muted">{item.products?.brand||''}</div></td><td>{item.product_sizes?.size_label||'—'}</td><td>{item.product_colorways?.color_name||'—'}</td><td>₱{Number(item.products?.retail_price||0).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><form action={updateQuantity} style={{display:'flex',gap:6}}><input type="hidden" name="item_id" value={item.id}/><input name="quantity" type="number" min="1" max="20" defaultValue={item.quantity} style={{width:70}}/><button className="btn" type="submit">Update</button></form></td><td>₱{(Number(item.products?.retail_price||0)*item.quantity).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><form action={removeItem}><input type="hidden" name="item_id" value={item.id}/><button className="btn" type="submit">Remove</button></form></td></tr>)}</tbody></table></div></section>
 <section className="panel" style={{maxWidth:480,marginLeft:'auto'}}><h2>Order summary</h2><div className="page-head"><span>Subtotal</span><strong>₱{total.toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div><p className="small muted">Shipping and final payment totals are calculated during checkout.</p><Link className="btn block" href="/app/checkout">Proceed to checkout</Link><p className="small muted">Choose COD, Cash on Pickup, or E-wallet (GCash, Maya, QR Ph). Orders are saved directly to Supabase.</p></section>
 </>}
 </>;
}