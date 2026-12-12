import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const methods=new Set(['cod','cash_on_pickup','gcash','bank_transfer']);

export async function POST(req:NextRequest){
 let body:{address_id?:string;payment_method?:string};
 try{body=await req.json();}catch{return NextResponse.json({error:'Invalid request.'},{status:400});}
 const method=String(body.payment_method||'').toLowerCase();
 if(!body.address_id||!methods.has(method)){
  return NextResponse.json({error:'Choose a saved address and valid payment method.'},{status:400});
 }

 const db=await createClient();
 const {data:{user},error:userError}=await db.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});

 const {data:profile}=await db.from('profiles').select('role_id').eq('user_id',user.id).maybeSingle();
 if(profile?.role_id!=='ROL-006')return NextResponse.json({error:'Customer account required.'},{status:403});

 const {data,error}=await db.rpc('customer_place_basic_order',{
  p_address_id:body.address_id,
  p_payment_method:method,
  p_cart_item_ids:null
 });
 if(error)return NextResponse.json({error:error.message},{status:400});

 const order=Array.isArray(data)?data[0]:data;
 if(!order?.order_id||!order?.order_number||!order?.payment_reference){
  return NextResponse.json({error:'Order could not be created.'},{status:500});
 }
 return NextResponse.json({
  order_id:order.order_id,
  order_number:order.order_number,
  reference_code:order.payment_reference,
  payment_status:['cod','cash_on_pickup'].includes(method)?'unpaid':'pending_verification'
 });
}
