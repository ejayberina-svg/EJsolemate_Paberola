'use client';
import {useMemo,useState} from 'react';
import {useRouter} from 'next/navigation';
import ReceiptModal,{type ReceiptData} from './receipt-modal';

type Variant={key:string;product_id:string;colorway_id:string;size_id:string;name:string;color:string;size:string;price:number;stock:number};
type Wallet='GCash'|'Maya'|'QR Ph';

export default function PosTerminal({variants}:{variants:Variant[]}){
 const router=useRouter();
 const [search,setSearch]=useState('');
 const [product,setProduct]=useState('');
 const [color,setColor]=useState('');
 const [selected,setSelected]=useState('');
 const [qty,setQty]=useState(1);
 const [cart,setCart]=useState<{variant:Variant;quantity:number}[]>([]);
 const [cash,setCash]=useState('');
 const [method,setMethod]=useState<'cash'|'e_wallet'>('cash');
 const [wallet,setWallet]=useState<Wallet>('GCash');
 const [customer,setCustomer]=useState('');
 const [phone,setPhone]=useState('');
 const [receipt,setReceipt]=useState<ReceiptData|null>(null);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const matches=variants.filter(v=>[v.name,v.product_id,v.color,v.size,v.key].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 const products=[...new Map(matches.map(v=>[v.product_id,v.name])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
 const colors=[...new Map(matches.filter(v=>v.product_id===product).map(v=>[v.colorway_id,v.color])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
 const sizes=matches.filter(v=>v.product_id===product&&v.colorway_id===color).sort((a,b)=>a.size.localeCompare(b.size,undefined,{numeric:true}));
 const chosen=sizes.find(v=>v.key===selected);
 const remaining=(v:Variant)=>Math.max(0,v.stock-(cart.find(x=>x.variant.key===v.key)?.quantity||0));
 const available=chosen?remaining(chosen):0;
 const subtotal=useMemo(()=>cart.reduce((n,x)=>n+x.variant.price*x.quantity,0),[cart]);
 const received=Number(cash||0);
 const add=()=>{if(!chosen||!Number.isInteger(qty)||qty<1||qty>available)return;setCart(prev=>{const found=prev.find(x=>x.variant.key===chosen.key);if(found)return prev.map(x=>x.variant.key===chosen.key?{...x,quantity:Math.min(chosen.stock,x.quantity+qty)}:x);return [...prev,{variant:chosen,quantity:qty}];});};
 const items=cart.map(x=>({product_id:x.variant.product_id,colorway_id:x.variant.colorway_id,size_id:x.variant.size_id,quantity:x.quantity}));

 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');
  if(!cart.length){setError('Add at least one item to the sale.');return;}
  if(method==='cash'&&(!Number.isFinite(received)||received<subtotal)){setError('Cash received must be equal to or greater than the total due.');return;}
  setSaving(true);
  try{
   const response=await fetch('/api/pos/sale',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
     items,payment_method:method,amount_received:method==='cash'?received:null,
     ewallet_provider:method==='e_wallet'?wallet:null,
     customer_name:customer,customer_phone:phone
    })
   });
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Unable to complete POS sale.');
   setReceipt(data.receipt as ReceiptData);
   router.refresh();
   setCart([]);setCash('');setCustomer('');setPhone('');
  }catch(err){setError(err instanceof Error?err.message:'Unable to complete POS sale.');}
  finally{setSaving(false);}
 }

 return <>
 <div className="pos-layout">
 <section className="panel"><h2>Select footwear</h2>{!variants.length?<div className="empty">There is no unreserved stock available in your assigned branch.</div>:<>
 <label className="field">Search footwear<input value={search} placeholder="Name, product code, color or size" onChange={e=>{setSearch(e.target.value);setProduct('');setColor('');setSelected('');setQty(1);}}/></label>
 <label className="field">Product<select value={product} onChange={e=>{setProduct(e.target.value);setColor('');setSelected('');setQty(1);}}><option value="">Select product</option>{products.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 <label className="field">Colorway<select disabled={!product} value={color} onChange={e=>{setColor(e.target.value);setSelected('');setQty(1);}}><option value="">Select color</option>{colors.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 <label className="field">Size<select disabled={!color} value={selected} onChange={e=>{setSelected(e.target.value);setQty(1);}}><option value="">Select size</option>{sizes.map(v=><option key={v.key} value={v.key} disabled={remaining(v)===0}>{v.size} · {remaining(v)} available</option>)}</select></label>
 {chosen&&<p className="small muted">{available} units available for this sale</p>}
 <div className="form"><label className="field">Quantity<input type="number" min="1" max={available||1} value={qty} onChange={e=>setQty(Number(e.target.value))}/></label><div className="field"><label>Unit price</label><div className="value">₱{(chosen?.price||0).toLocaleString('en-PH',{minimumFractionDigits:2})}</div></div></div>
 <button className="btn" type="button" onClick={add} disabled={!chosen||!Number.isInteger(qty)||qty<1||qty>available}>Add item to sale</button></>}</section>
 <section className="panel"><h2>Current sale</h2>{!cart.length?<div className="empty">No items in this sale yet.</div>:<div className="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th><th></th></tr></thead><tbody>{cart.map(x=><tr key={x.variant.key}><td>{x.variant.name}<div className="small muted">{x.variant.color} · {x.variant.size}</div></td><td>{x.quantity}</td><td>₱{x.variant.price.toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>₱{(x.variant.price*x.quantity).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><button type="button" className="btn" onClick={()=>setCart(prev=>prev.filter(y=>y.variant.key!==x.variant.key))}>Remove</button></td></tr>)}</tbody></table></div>}
 <div className="pos-summary"><div><span>Subtotal</span><strong>₱{subtotal.toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>{method==='cash'&&<div><span>Change due</span><strong>₱{Math.max(0,received-subtotal).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>}</div>
 <form onSubmit={submit} className="form">
 <label className="field">Customer name (optional)<input value={customer} onChange={e=>setCustomer(e.target.value)}/></label>
 <label className="field">Customer phone (optional)<input value={phone} onChange={e=>setPhone(e.target.value)}/></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Payment method<select value={method} onChange={e=>setMethod(e.target.value as 'cash'|'e_wallet')}><option value="cash">Cash</option><option value="e_wallet">E-wallet</option></select></label>
 {method==='cash'?<label className="field" style={{gridColumn:'1/-1'}}>Cash received (₱)<input type="number" min={subtotal} step=".01" required value={cash} onChange={e=>setCash(e.target.value)}/></label>:
 <label className="field" style={{gridColumn:'1/-1'}}>Wallet provider<select value={wallet} onChange={e=>setWallet(e.target.value as Wallet)}><option>GCash</option><option>Maya</option><option>QR Ph</option></select></label>}
 {method==='e_wallet'&&<p className="small muted" style={{gridColumn:'1/-1'}}>The E-wallet reference code is generated automatically when the sale is completed.</p>}
 {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
 <div style={{gridColumn:'1/-1'}}><button className="btn block" type="submit" disabled={!cart.length||saving||(method==='cash'&&received<subtotal)}>{saving?'Completing sale…':method==='cash'?'Complete cash sale':'Complete E-wallet sale'}</button></div>
 </form><p className="small muted">Sale, payment log, receipt identifiers, inventory deduction, and OUT stock movements are committed in one Supabase transaction.</p>
 </section></div>
 {receipt&&<ReceiptModal receipt={receipt} onClose={()=>setReceipt(null)}/>}
 </>;
}
