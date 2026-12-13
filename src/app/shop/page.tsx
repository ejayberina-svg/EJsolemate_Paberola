
import Link from 'next/link';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import ShopProductCard from './product-card';
import ThemeToggle from '@/components/theme-toggle';
import BannerMedia from '@/components/banner-media';
import {parseBanner,isPublishable,IMAGE_BUCKET,VIDEO_BUCKET} from '@/lib/banner';

async function addToCart(formData:FormData){
 'use server';await requireRoles([ROLE.CUSTOMER]);
 const product=String(formData.get('product_id')||''),size=String(formData.get('size_id')||''),color=String(formData.get('colorway_id')||''),quantity=Number(formData.get('quantity')||1);
 if(!product||!size||!color||!Number.isInteger(quantity)||quantity<1||quantity>20)throw new Error('Choose a valid size, colorway, and quantity.');
 const db=await createClient();const {error}=await db.rpc('customer_add_to_cart',{p_product_id:product,p_size_id:size,p_colorway_id:color,p_quantity:quantity});
 if(error)throw new Error(error.message);revalidatePath('/app/cart');
 const intent=String(formData.get('intent')||'add_to_cart');
 redirect(intent==='buy_now'?'/app/checkout':'/app/cart');
}

async function signOut(){
 'use server';
 const db=await createClient();
 await db.auth.signOut();
 revalidatePath('/shop');
 redirect('/shop');
}

export const dynamic='force-dynamic';

export default async function ShopPage(){
 const db=await createClient();
 const [{data:products,error},{data:sizes},{data:colors},{data:images},{data:{user}}]=await Promise.all([
  db.from('products').select('id,name,brand,category,description,retail_price').eq('status','active').order('created_at',{ascending:false}),
  db.from('product_sizes').select('id,product_id,size_label').order('sort_order'),
  db.from('product_colorways').select('id,product_id,color_name,color_hex').order('color_name'),
  db.from('product_images').select('id,product_id,colorway_id,storage_path,alt_text,is_primary,sort_order').order('sort_order'),
  db.auth.getUser()
 ]);
 const {data:account}=user?await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle():{data:null};
 const isCustomer=account?.role_id==='ROL-006';
 const imageRows=(images||[]).map(im=>({...im,url:db.storage.from('product-images').getPublicUrl(im.storage_path).data.publicUrl}));
 const {data:bannerRow}=await db.from('solemate_banners').select('config').eq('org_id','ORG-002').eq('slot','published').maybeSingle();
 const published=parseBanner(bannerRow?.config);
 const banner=published?.active&&isPublishable(published)?published:null;
 const mediaUrl=(bucket:string,path:string)=>path?db.storage.from(bucket).getPublicUrl(path).data.publicUrl:'';
 const activeIds=new Set((products||[]).map(p=>p.id));
 const heroImage=imageRows.find(im=>im.is_primary&&activeIds.has(im.product_id))??imageRows.find(im=>activeIds.has(im.product_id));

 return <main className="shop-page"><header className="shop-header"><div className="brand">SOLE<span>MATE</span> by PABEROLA</div><nav><ThemeToggle/>
  {user?(
   <form action={signOut} style={{display:'inline'}}>
    <button type="submit" style={{background:'none',border:0,padding:0,margin:0,font:'inherit',color:'inherit',cursor:'pointer',textDecoration:'inherit'}}>
     Sign out
    </button>
   </form>
  ):(
   <Link href="/login">Sign in</Link>
  )}
  <Link className="btn" href={user?(isCustomer?'/app/cart':'/app'):'/login'}>{user&&!isCustomer?'Dashboard':'My Cart'}</Link>
 </nav></header>
 <section className="shop-hero" aria-label="SOLEMATE featured footwear"><div className="shop-hero-copy"><p className="small">PABEROLA STEPS · FOOTWEAR</p><h1>{banner?.headline||'Every Step. Every Style.'}</h1><p>{banner?banner.description:'Find your next pair. Explore footwear for everyday comfort and personal style.'}</p>{products?.length&&(!banner||banner.cta)?<a className="btn" href="#catalog">{banner?.cta||'Shop footwear'}</a>:null}</div><div className="shop-hero-visual">{banner?<BannerMedia key={JSON.stringify(banner)} mode={banner.mode} images={banner.images.map(p=>mediaUrl(IMAGE_BUCKET,p))} video={mediaUrl(VIDEO_BUCKET,banner.video)} poster={mediaUrl(IMAGE_BUCKET,banner.poster)} label={banner.headline||'SOLEMATE advertising'}/>:heroImage?<img src={heroImage.url} alt={heroImage.alt_text||products?.find(p=>p.id===heroImage.product_id)?.name||"Featured SOLEMATE footwear"} fetchPriority="high"/>:<span>SOLEMATE by PABEROLA</span>}</div></section>
 {error?<p className="error">{error.message}</p>:!products?.length?<div className="empty">The catalog is being prepared. Please check back soon.</div>:<section id="catalog" className="shop-grid">{products.map(p=>{
  const ps=(sizes||[]).filter(s=>s.product_id===p.id);
  const pc=(colors||[]).filter(c=>c.product_id===p.id);
  const pi=imageRows.filter(im=>im.product_id===p.id);
  return <ShopProductCard key={p.id} product={p} sizes={ps} colorways={pc} images={pi} isCustomer={isCustomer} signedIn={Boolean(user)} action={addToCart}/>;
 })}</section>}
 <footer className="shop-footer">SOLEMATE by PABEROLA · Bacolod City</footer></main>;
}
