'use client';
import {useState} from 'react';

type Address={id:string;label:string;recipient_name:string;address_line:string;barangay:string|null;city:string;province:string;phone:string};
type Branch={branch_id:string;branch_name:string};
type Mode='cod'|'cash_on_pickup'|'e_wallet';
type Wallet='GCash'|'Maya'|'QR Ph';

export default function CheckoutForm({addresses,branches}:{addresses:Address[];branches:Branch[]}){
 const [address,setAddress]=useState(addresses[0]?.id||'');
 const [branch,setBranch]=useState(branches[0]?.branch_id||'');
 const [mode,setMode]=useState<Mode>('cod');
 const [wallet,setWallet]=useState<Wallet>('GCash');
 const [loading,setLoading]=useState(false),[error,setError]=useState('');

 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');
  if(mode!=='cash_on_pickup'&&!address){setError('Please select a delivery address.');return;}
  if(mode==='cash_on_pickup'&&!branch){setError('Please select a pickup branch.');return;}
  setLoading(true);
  try{
   const response=await fetch('/api/checkout',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
     address_id:mode==='cash_on_pickup'?null:address,
     pickup_branch_id:mode==='cash_on_pickup'?branch:null,
     payment_mode:mode,
     ewallet_provider:mode==='e_wallet'?wallet:null
    })
   });
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Unable to place your order.');
   window.location.assign(data.redirect_url||('/orders/confirmation?orderId='+encodeURIComponent(data.order_id)));
  }catch(err){
   setError(err instanceof Error?err.message:'Unable to place your order.');
   setLoading(false);
  }
 }

 return <form className="panel form" onSubmit={submit}>
  <label className="field" style={{gridColumn:'1/-1'}}>Payment mode
   <select value={mode} onChange={e=>setMode(e.target.value as Mode)}>
    <option value="cod">Cash on Delivery (COD)</option>
    <option value="cash_on_pickup">Cash on Pickup</option>
    <option value="e_wallet">E-wallet</option>
   </select>
  </label>

  {mode==='cash_on_pickup'?<label className="field" style={{gridColumn:'1/-1'}}>Pickup branch
   <select value={branch} onChange={e=>setBranch(e.target.value)} required>
    <option value="">Select pickup branch</option>
    {branches.map(b=><option key={b.branch_id} value={b.branch_id}>{b.branch_name} · {b.branch_id}</option>)}
   </select>
  </label>:<label className="field" style={{gridColumn:'1/-1'}}>Delivery address
   <select value={address} onChange={e=>setAddress(e.target.value)} required>
    <option value="">Select delivery address</option>
    {addresses.map(a=><option key={a.id} value={a.id}>{a.label||'Address'} · {a.recipient_name} · {a.address_line}, {a.city}</option>)}
   </select>
  </label>}

  {mode==='e_wallet'&&<label className="field" style={{gridColumn:'1/-1'}}>E-wallet provider
   <select value={wallet} onChange={e=>setWallet(e.target.value as Wallet)}>
    <option>GCash</option><option>Maya</option><option>QR Ph</option>
   </select>
  </label>}

  <div className="small muted" style={{gridColumn:'1/-1'}}>
   {mode==='cod'&&<>Pay cash upon delivery. Shipping is free for subtotals of ₱1,500 or more; otherwise shipping is ₱120.</>}
   {mode==='cash_on_pickup'&&<>Pick up and pay at your selected branch. Shipping fee is ₱0.</>}
   {mode==='e_wallet'&&<>A payment reference is generated automatically by the server. No manual reference entry is required. Delivery shipping is free from ₱1,500; otherwise ₱120.</>}
  </div>

  {mode!=='cash_on_pickup'&&!addresses.length&&<p className="error" style={{gridColumn:'1/-1'}}>Add a delivery address before using COD or E-wallet checkout.</p>}
  {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
  <div style={{gridColumn:'1/-1'}}><button className="btn block" type="submit" disabled={loading||(mode==='cash_on_pickup'?!branches.length:!addresses.length)}>{loading?'Placing order…':'Place order'}</button></div>
  <p className="small muted" style={{gridColumn:'1/-1'}}>Order, reservation, stock movement, and payment log are written directly to Supabase in one database transaction.</p>
 </form>;
}
