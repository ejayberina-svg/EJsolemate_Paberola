'use client';
import {useState} from 'react';

type Address={id:string;label:string;recipient_name:string;address_line:string;barangay:string|null;city:string;province:string;phone:string};
type PaymentMethod='cod'|'cash_on_pickup'|'gcash'|'bank_transfer';

const methodHelp:Record<PaymentMethod,string>={
 cod:'Pay in cash when your delivery arrives. Payment remains Unpaid until store staff records collection.',
 cash_on_pickup:'Pay in cash when you pick up the order. Payment remains Unpaid until store staff records collection.',
 gcash:'Use the generated reference code when paying by GCash. The order remains Pending verification until staff verifies payment.',
 bank_transfer:'Use the generated reference code when paying by bank transfer. The order remains Pending verification until staff verifies payment.'
};

export default function CheckoutForm({addresses}:{addresses:Address[]}){
 const [address,setAddress]=useState(addresses.find(a=>a.id)?.id||'');
 const [method,setMethod]=useState<PaymentMethod>('cod');
 const [loading,setLoading]=useState(false),[error,setError]=useState('');

 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');
  if(!address){setError('Please select a saved contact or delivery address.');return;}
  setLoading(true);
  try{
   const response=await fetch('/api/orders/checkout',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({address_id:address,payment_method:method})
   });
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Unable to place your order.');
   const params=new URLSearchParams({
    placed:'1',
    order:String(data.order_number||''),
    ref:String(data.reference_code||''),
    payment_status:String(data.payment_status||'')
   });
   window.location.assign('/app/orders?'+params.toString());
  }catch(err){
   setError(err instanceof Error?err.message:'Unable to place your order.');
   setLoading(false);
  }
 }

 return <form className="panel form" onSubmit={submit}>
  <label className="field" style={{gridColumn:'1/-1'}}>Contact / delivery address
   <select value={address} onChange={e=>setAddress(e.target.value)} required>
    <option value="">Select address</option>
    {addresses.map(a=><option key={a.id} value={a.id}>{a.label||'Address'} · {a.recipient_name} · {a.address_line}, {a.city}</option>)}
   </select>
  </label>
  <label className="field" style={{gridColumn:'1/-1'}}>Payment method
   <select value={method} onChange={e=>setMethod(e.target.value as PaymentMethod)}>
    <option value="cod">Cash on Delivery</option>
    <option value="cash_on_pickup">Cash on Pickup</option>
    <option value="gcash">Manual GCash</option>
    <option value="bank_transfer">Manual Bank Transfer</option>
   </select>
  </label>
  <p className="small muted" style={{gridColumn:'1/-1'}}>{methodHelp[method]}</p>
  {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
  <div style={{gridColumn:'1/-1'}}>
   <button className="btn block" type="submit" disabled={loading||!addresses.length}>{loading?'Placing order…':'Place order'}</button>
  </div>
  <p className="small muted" style={{gridColumn:'1/-1'}}>Orders are created directly in Supabase. No external payment gateway or redirect is used.</p>
 </form>;
}
