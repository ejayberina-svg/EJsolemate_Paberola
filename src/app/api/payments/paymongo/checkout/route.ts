import {createClient as createSupabaseClient} from '@supabase/supabase-js';
import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const providers:Record<string,string>={GCash:'gcash',Maya:'paymaya',GrabPay:'grab_pay',ShopeePay:'shopeepay'};
export async function POST(req:NextRequest){
 let body:{address_id?:string;provider?:string;payment_method?:string};
 try{body=await req.json();}catch{return NextResponse.json({error:'Invalid request.'},{status:400});}
 const method=String(body.payment_method||'e_wallet');
 if(!body.address_id||!['e_wallet','cod'].includes(method))return NextResponse.json({error:'Choose a delivery address and valid payment method.'},{status:400});
 const userDb=await createClient();
 const {data:{user},error:userError}=await userDb.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});
 const {data:profile}=await userDb.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle();
 if(profile?.role_id!=='ROL-006')return NextResponse.json({error:'Customer account required.'},{status:403});

 if(method==='cod'){
  const {data,error}=await userDb.rpc('customer_place_online_order_checkout',{
   p_address_id:body.address_id,p_payment_method:'cod',p_ewallet_provider:null,p_cart_item_ids:null
  });
  if(error)return NextResponse.json({error:error.message},{status:400});
  const order=Array.isArray(data)?data[0]:data;
  if(!order?.order_id||!order?.order_number)return NextResponse.json({error:'Could not place your COD order.'},{status:500});
  return NextResponse.json({payment_method:'cod',order_number:order.order_number,redirect_url:'/app/orders?cod=placed'});
 }

 const provider=String(body.provider||'');
 if(!providers[provider])return NextResponse.json({error:'Choose a valid E-Wallet.'},{status:400});
 const secret=process.env.PAYMONGO_SECRET_KEY,url=process.env.NEXT_PUBLIC_SUPABASE_URL,serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!secret||!secret.startsWith('sk_test_')||!process.env.PAYMONGO_PUBLIC_KEY||!url||!serviceKey){
  return NextResponse.json({error:'PayMongo Test Mode is not configured. Add the PayMongo test credentials and Supabase service role key in Vercel.'},{status:503});
 }
 const {data:created,error:createError}=await userDb.rpc('customer_place_online_order_checkout',{
  p_address_id:body.address_id,p_payment_method:'e_wallet',p_ewallet_provider:provider,p_cart_item_ids:null
 });
 if(createError)return NextResponse.json({error:createError.message},{status:400});
 const order=Array.isArray(created)?created[0]:created;
 if(!order?.order_id||!order?.order_number)return NextResponse.json({error:'Could not create the order.'},{status:500});
 const admin=createSupabaseClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:items,error:itemError}=await admin.from('order_items').select('product_name,quantity,unit_price,line_total').eq('order_id',order.order_id);
 if(itemError||!items?.length)return NextResponse.json({error:'Order items could not be loaded.'},{status:500});
 const subtotal=items.reduce((sum,item)=>sum+Number(item.line_total),0),shipping=Math.max(0,Number(order.total)-subtotal);
 const lineItems=items.map(item=>({name:String(item.product_name).slice(0,120),amount:Math.round(Number(item.unit_price)*100),currency:'PHP',quantity:Number(item.quantity)}));
 if(shipping>0)lineItems.push({name:'Shipping fee',amount:Math.round(shipping*100),currency:'PHP',quantity:1});
 const origin=new URL(req.url).origin;
 const payload={data:{attributes:{line_items:lineItems,payment_method_types:[providers[provider]],success_url:origin+'/app/orders?payment=processing',cancel_url:origin+'/app/cart?payment=cancelled',reference_number:order.order_number,description:'EJsolemate order '+order.order_number,metadata:{order_id:order.order_id,order_number:order.order_number,org_id:'ORG-002'}}}};
 const response=await fetch('https://api.paymongo.com/v2/checkout_sessions',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(secret+':').toString('base64'),'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
 const result=await response.json().catch(()=>({})),sessionId=String(result?.data?.id||''),checkoutUrl=String(result?.data?.attributes?.checkout_url||'');
 if(!response.ok||!sessionId||!checkoutUrl){
  await admin.rpc('process_paymongo_webhook',{p_order_id:order.order_id,p_event_type:'payment.failed',p_event_id:'checkout_creation_failed_'+order.order_id,p_payload:{reason:'PayMongo checkout session creation failed',http_status:response.status}});
  return NextResponse.json({error:result?.errors?.[0]?.detail||'PayMongo could not create a checkout session. Your order was not confirmed.'},{status:502});
 }
 const {data:payment}=await admin.from('payments').select('id').eq('order_id',order.order_id).order('created_at',{ascending:false}).limit(1).maybeSingle();
 if(payment){const {error:saveError}=await admin.from('payments').update({provider_payment_id:sessionId,updated_at:new Date().toISOString()}).eq('id',payment.id);if(saveError)return NextResponse.json({error:'Checkout session created but could not be linked. Contact store support before retrying.'},{status:500});}
 return NextResponse.json({checkout_url:checkoutUrl,order_number:order.order_number});
}
