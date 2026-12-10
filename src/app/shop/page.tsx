import Link from 'next/link';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
async function addToCart(formData:FormData){
 'use server';await requireRoles([ROLE.CUSTOMER]);
 const product=String(formData.get('product_id')||''),size=String(formData.get('size_id')||''),color=String(formData.get('colorway_id')||''),quantity=Number(formData.get('quantity')||1);
 if(!product||!size||!color||!Number.isInteger(quantity)||quantity<1||quantity>20)throw new Error('Choose a valid size, colorway, and quantity.');
 const db=await createClient();const {error}=await db.rpc('customer_add_to_cart',{p_product_id:product,p_size_id:size,p_colorway_id:color,p_quantity:quantity});
 if(error)throw new Error(error.message);revalidatePath('/app/cart');redirect('/app/cart');
}
export const dynamic='force-dynamic';
export default async function ShopPage(){
 const db=await createClient();
 const [{data:products,error},{data:sizes},{data:colors},{data:images},{data:{user}}]=await Promise.all([
  db.from('products').select('id,name,brand,category,description,retail_price').eq('status','active').order('created_at',{ascending:false}),
  db.from('product_sizes').select('id,product_id,size_label').order('sort_order'),
  db.from('product_colorways').select('id,product_id,color_name').order('color_name'),
  db.from('product_images').select('product_id,storage_path,is_primary').order('is_primary',{ascending:false}),
  db.auth.getUser()
 ]);
 const {data:account}=user?await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle():{data:null};
 const isCustomer=account?.role_id==='ROL-006';
 const photo=new Map<string,string>();for(const im of images||[])if(!photo.has(im.product_id))photo.set(im.product_id,db.storage.from('product-images').getPublicUrl(im.storage_path).data.publicUrl);
 return <main className="shop-page"><header className="shop-header"><div className="brand">EJ<span>solemate</span></div><nav><Link href="/login">Sign in</Link><Link className="btn" href={user?'/app/cart':'/login'}>My Cart</Link></nav></header>
 <section className="shop-hero"><p className="small">PABEROLA STEPS · FOOTWEAR</p><h1>Find your next pair.</h1><p>Everyday comfort. Store-ready style. Explore the footwear catalog.</p></section>
 {error?<p className="error">{error.message}</p>:!products?.length?<div className="empty">The catalog is being prepared. Please check back soon.</div>:<section className="shop-grid">{products.map(p=>{
  const ps=(sizes||[]).filter(s=>s.product_id===p.id),pc=(colors||[]).filter(c=>c.product_id===p.id);
  return <article className="shop-card" key={p.id}><div className="shop-photo">{photo.has(p.id)?<img src={photo.get(p.id)} alt={p.name}/>:<span>{p.brand.slice(0,1)}</span>}</div><div className="shop-card-body"><p className="small muted">{p.brand} · {p.category}</p><h2>{p.name}</h2><p className="muted small">{p.description||'PABEROLA Steps footwear collection'}</p><strong className="shop-price">₱{Number(p.retail_price).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong>
  {isCustomer?<form action={addToCart} className="shop-add"><input type="hidden" name="product_id" value={p.id}/><label className="field">Size<select name="size_id" required defaultValue={ps[0]?.id||''}>{ps.map(s=><option key={s.id} value={s.id}>{s.size_label}</option>)}</select></label><label className="field">Colorway<select name="colorway_id" required defaultValue={pc[0]?.id||''}>{pc.map(c=><option key={c.id} value={c.id}>{c.color_name}</option>)}</select></label><label className="field">Qty<input name="quantity" type="number" min="1" max="20" defaultValue="1"/></label><button className="btn block" type="submit" disabled={!ps.length||!pc.length}>Add to cart</button></form> :<Link className="btn block" href="/login">{user?'Sign in as a customer':'Sign in to shop'}</Link>}
  </div></article>
 })}</section>}
 <footer className="shop-footer">PABEROLA Steps · ORG-002 · Bacolod City</footer></main>;
}