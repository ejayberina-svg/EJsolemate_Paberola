import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const modes=new Set(['cod','cash_on_pickup','e_wallet']);
const wallets=new Set(['GCash','Maya','QR Ph']);

export async function POST(req:NextRequest){
 let body:{address_id?:string|null;pickup_branch_id?:string|null;payment_mode?:string;ewallet_provider?:string|null};
 try{body=await req.json();}catch{return NextResponse.json({error:'Invalid request.'},{status:400});}

 const mode=String(body.payment_mode||'').toLowerCase();
 const wallet=body.ewallet_provider?String(body.ewallet_provider):null;
 if(!modes.has(mode))return NextResponse.json({error:'Choose COD, Cash on Pickup, or E-wallet.'},{status:400});
 if(mode==='e_wallet'&&(!wallet||!wallets.has(wallet)))return NextResponse.json({error:'Choose GCash, Maya, or QR Ph.'},{status:400});
 if(mode==='cash_on_pickup'&&!body.pickup_branch_id)return NextResponse.json({error:'Choose a pickup branch.'},{status:400});
 if(mode!=='cash_on_pickup'&&!body.address_id)return NextResponse.json({error:'Choose a delivery address.'},{status:400});

 const db=await createClient();
 const {data:{user},error:userError}=await db.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});
 const {data:profile}=await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle();
 if(profile?.role_id!=='ROL-006')return NextResponse.json({error:'Customer account required.'},{status:403});

 const {data,error}=await db.rpc('customer_checkout_order',{
  p_address_id:body.address_id||null,
  p_payment_mode:mode,
  p_ewallet_provider:mode==='e_wallet'?wallet:null,
  p_pickup_branch_id:mode==='cash_on_pickup'?body.pickup_branch_id:null,
  p_cart_item_ids:null
 });
 if(error)return NextResponse.json({error:error.message},{status:400});
 const order=Array.isArray(data)?data[0]:data;
 if(!order?.order_id)return NextResponse.json({error:'Order could not be created.'},{status:500});
 return NextResponse.json({
  ...order,
  redirect_url:'/orders/confirmation?orderId='+encodeURIComponent(order.order_id)
 });
}
