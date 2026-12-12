'use server';
import {revalidatePath} from 'next/cache';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';

export async function completeSale(formData:FormData){
 const {profile}=await requireRoles([ROLE.CASHIER]);
 let items:any[];
 try{items=JSON.parse(String(formData.get('items_json')||'[]'));}catch{throw new Error('Sale cart is invalid.');}
 if(!Array.isArray(items)||!items.length)throw new Error('Add at least one item to the sale.');
 const method=String(formData.get('payment_method')||'cash');
 const cash=method==='cash'?Number(formData.get('amount_received')):0;
 const wallet=String(formData.get('wallet_provider')||'');
 const reference=String(formData.get('payment_reference')||'').trim();
 if(method==='cash'&&(!Number.isFinite(cash)||cash<0))throw new Error('Enter the cash received amount.');
 if(method==='e_wallet'&&(!['GCash','Maya'].includes(wallet)||!reference))throw new Error('Choose GCash or Maya and enter the reference number.');
 const db=await createClient();
 const {data,error}=await db.rpc('cashier_complete_sale_with_receipt',{
  p_items:items,p_payment_method:method,p_amount_received:method==='cash'?cash:null,
  p_wallet_provider:method==='e_wallet'?wallet:null,p_payment_reference:method==='e_wallet'?reference:null,
  p_customer_name:String(formData.get('customer_name')||''),p_customer_phone:String(formData.get('customer_phone')||'')
 });
 if(error)throw new Error(error.message);
 const result=data as any;
 if(!result?.order_id||!result?.receipt_no)throw new Error('Sale completed but receipt details could not be returned. Please reprint from Sales History.');
 const {data:order,error:orderError}=await db.from('orders').select('id,order_number,txn_id,receipt_no,subtotal,discount,total,payment_method,payment_reference,created_at,customer_name,branch_id,order_items(product_name,color_name,size_label,quantity,unit_price),payments(provider,wallet_provider,provider_reference,cash_received,change_given)').eq('id',result.order_id).single();
 if(orderError)throw new Error('Sale completed. Receipt lookup failed: '+orderError.message);
 const payment=(Array.isArray(order.payments)?order.payments[0]:order.payments) as any;
 const receipt={
  txn_id:order.txn_id,receipt_no:order.receipt_no,order_number:order.order_number,
  date_time:new Date(order.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}),
  cashier_name:profile.full_name||'POS Cashier',branch_id:order.branch_id||profile.branch_id||'BRN-004',
  customer_name:order.customer_name||'Walk-in POS Customer',
  items:(order.order_items||[]).map((x:any)=>({name:x.product_name,color:x.color_name||'—',size:x.size_label||'—',quantity:Number(x.quantity),unitPrice:Number(x.unit_price)})),
  subtotal:Number(order.subtotal),discount:Number(order.discount||0),total:Number(order.total),
  payment_method:method,wallet_provider:payment?.wallet_provider||wallet||null,
  reference_no:payment?.provider_reference||reference||null,
  cash_received:payment?.cash_received===null?null:Number(payment?.cash_received??cash),
  change_given:Number(payment?.change_given??result.change_due??0)
 };
 revalidatePath('/app');revalidatePath('/app/orders');revalidatePath('/app/inventory');revalidatePath('/app/reports');
 return receipt;
}
