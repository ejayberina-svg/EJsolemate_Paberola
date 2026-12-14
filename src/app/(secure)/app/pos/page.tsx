import {Suspense} from 'react';
import {CashierTransactions} from '../orders/branch-transactions';
import {requireRoles} from '@/lib/auth';
import {ROLE} from '@/lib/roles';
import {createClient} from '@/lib/supabase/server';
import PosTerminal from './pos-terminal';
import {readAll} from '@/lib/supabase/read-all';

export const dynamic='force-dynamic';

export default async function PosPage(){
 const {profile}=await requireRoles([ROLE.CASHIER]);
 const db=await createClient();
 const {data,error}=await readAll((from,to)=>db.from('inventory')
  .select('branch_id,product_id,colorway_id,size_id,quantity,reserved_qty,products(name,retail_price,status),product_sizes(size_label),product_colorways(color_name)')
  .eq('branch_id',profile.branch_id||'')
  
  .order('id')
  .range(from,to));
 const variants=(data||[])
  .filter((r:any)=>r.products?.status==='active')
  .map((r:any)=>({
   key:r.product_id+'|'+r.colorway_id+'|'+r.size_id,
   product_id:r.product_id,colorway_id:r.colorway_id,size_id:r.size_id,
   name:r.products?.name||r.product_id,color:r.product_colorways?.color_name||'—',
   size:r.product_sizes?.size_label||'—',price:Number(r.products?.retail_price||0),
   stock:Math.max(0,Number(r.quantity)-Number(r.reserved_qty||0))
  }));
 return <><div className="page-head"><div><h1>POS Terminal</h1><p className="muted">Cash or E-wallet sales for your assigned branch · {profile.branch_id}</p></div><span className="badge">Cashier only</span></div>{error?<p className="error">{error.message}</p>:<PosTerminal variants={variants}/>}<Suspense fallback={<p role="status">Loading recent transactions…</p>}><CashierTransactions db={db} branch={profile.branch_id} recent/></Suspense></>;
}
