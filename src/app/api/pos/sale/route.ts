import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(req:NextRequest){
 let body:any;
 try{body=await req.json();}catch{return NextResponse.json({error:'Invalid request.'},{status:400});}
 if(!Array.isArray(body.items)||!body.items.length)return NextResponse.json({error:'Add at least one item to the sale.'},{status:400});
 const method=String(body.payment_method||'');
 if(!['cash','e_wallet'].includes(method))return NextResponse.json({error:'Choose Cash or E-wallet.'},{status:400});
 if(method==='e_wallet'&&!['GCash','Maya','QR Ph'].includes(String(body.ewallet_provider||'')))return NextResponse.json({error:'Choose GCash, Maya, or QR Ph.'},{status:400});

 const db=await createClient();
 const {data:{user},error:userError}=await db.auth.getUser();
 if(userError||!user)return NextResponse.json({error:'Please sign in again.'},{status:401});
 const {data:profile}=await db.from('profiles').select('role_id,full_name,branch_id').eq('user_id',user.id).maybeSingle();
 if(profile?.role_id!=='ROL-004')return NextResponse.json({error:'Cashier access required.'},{status:403});

 const {data,error}=await db.rpc('pos_complete_sale_direct',{
  p_items:body.items,
  p_payment_method:method,
  p_amount_received:method==='cash'?Number(body.amount_received):null,
  p_ewallet_provider:method==='e_wallet'?String(body.ewallet_provider):null,
  p_customer_name:String(body.customer_name||''),
  p_customer_phone:String(body.customer_phone||'')
 });
 if(error)return NextResponse.json({error:error.message},{status:400});
 const result=data as any;
 if(!result?.order_id)return NextResponse.json({error:'Sale could not be completed.'},{status:500});

 const {data:order,error:orderError}=await db.from('orders')
  .select('id,order_number,txn_id,receipt_no,subtotal,discount,total,payment_method,payment_reference,ewallet_provider,created_at,customer_name,branch_id,order_items(product_name,color_name,size_label,quantity,unit_price),payments(wallet_provider,provider_reference,cash_received,change_given)')
  .eq('id',result.order_id).single();
 if(orderError)return NextResponse.json({error:'Sale completed but receipt lookup failed: '+orderError.message},{status:500});
 const payment=(Array.isArray(order.payments)?order.payments[0]:order.payments) as any;
 const receipt={
  txn_id:order.txn_id,receipt_no:order.receipt_no,order_number:order.order_number,
  date_time:new Date(order.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}),
  cashier_name:profile.full_name||'POS Cashier',branch_id:order.branch_id||profile.branch_id||'BRN-004',
  customer_name:order.customer_name||'Walk-in POS Customer',
  items:(order.order_items||[]).map((x:any)=>({name:x.product_name,color:x.color_name||'—',size:x.size_label||'—',quantity:Number(x.quantity),unitPrice:Number(x.unit_price)})),
  subtotal:Number(order.subtotal),discount:Number(order.discount||0),total:Number(order.total),
  payment_method:method,wallet_provider:order.ewallet_provider||payment?.wallet_provider||null,
  reference_no:order.payment_reference||payment?.provider_reference||null,
  cash_received:payment?.cash_received===null?null:Number(payment?.cash_received??body.amount_received??0),
  change_given:Number(payment?.change_given??result.change_due??0)
 };
 return NextResponse.json({receipt});
}
