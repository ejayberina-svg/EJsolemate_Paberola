'use server';
import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
export async function completeSale(formData:FormData){
 await requireRoles([ROLE.CASHIER]);
 let items:any[];
 try{items=JSON.parse(String(formData.get('items_json')||'[]'));}catch{throw new Error('Sale cart is invalid.');}
 if(!Array.isArray(items)||!items.length)throw new Error('Add at least one item to the sale.');
 const amount=Number(formData.get('amount_received'));
 if(!Number.isFinite(amount)||amount<0)throw new Error('Enter the cash received amount.');
 const db=await createClient();
 const {data,error}=await db.rpc('cashier_complete_sale',{
  p_items:items,
  p_amount_received:amount,
  p_customer_name:String(formData.get('customer_name')||''),
  p_customer_phone:String(formData.get('customer_phone')||''),
  p_discount:0,
  p_payment_method:'cash',
  p_ewallet_provider:null,
  p_payment_reference:null,
  p_webhook_verified:true,
  p_branch_id:null
 });
 if(error)throw new Error(error.message);
 const result=Array.isArray(data)?data[0]:data;
 revalidatePath('/app');revalidatePath('/app/orders');revalidatePath('/app/inventory');revalidatePath('/app/reports');
 redirect('/app/orders?receipt='+encodeURIComponent(result?.order_number||''));
}