'use client';
import {useMemo,useState} from 'react';
import {completeSale} from './actions';
import ReceiptModal,{type ReceiptData} from './receipt-modal';
type Variant={key:string;product_id:string;colorway_id:string;size_id:string;name:string;color:string;size:string;price:number;stock:number};
export default function PosTerminal({variants}:{variants:Variant[]}){
 const [selected,setSelected]=useState(variants[0]?.key||'');
 const [qty,setQty]=useState(1);
 const [cart,setCart]=useState<{variant:Variant;quantity:number}[]>([]);
 const [cash,setCash]=useState('');
 const [method,setMethod]=useState<'cash'|'e_wallet'>('cash');
 const [wallet,setWallet]=useState('GCash');
 const [reference,setReference]=useState('');
 const [customer,setCustomer]=useState('');
 const [phone,setPhone]=useState('');
 const [receipt,setReceipt]=useState<ReceiptData|null>(null);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const chosen=variants.find(v=>v.key===selected);
 const subtotal=useMemo(()=>cart.reduce((n,x)=>n+x.variant.price*x.quantity,0),[cart]);
 const received=Number(cash||0);
 const add=()=>{if(!chosen||qty<1||qty>chosen.stock)return;setCart(prev=>{const found=prev.find(x=>x.variant.key===chosen.key);if(found)return prev.map(x=>x.variant.key===chosen.key?{...x,quantity:Math.min(chosen.stock,x.quantity+qty)}:x);return [...prev,{variant:chosen,quantity:qty}];});};
 const items=cart.map(x=>({product_id:x.variant.product_id,colorway_id:x.variant.colorway_id,size_id:x.variant.size_id,quantity:x.quantity}));
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');
  if(!cart.length){setError('Add at least one item to the sale.');return;}
  if(method==='cash'&&(!Number.isFinite(received)||received<subtotal)){setError('Cash received must be equal to or greater than the total due.');return;}
  if(method==='e_wallet'&&!reference.trim()){setError('Enter the E-Wallet reference number.');return;}
  setSaving(true);
  try{
   const form=new FormData(e.currentTarget);
   form.set('items_json',JSON.stringify(items));form.set('payment_method',method);
   const result=await completeSale(form);setReceipt(result as ReceiptData);setCart([]);setCash('');setReference('');setCustomer('');setPhone('');
  }catch(err){setError(err instanceof Error?err.message:'Unable to complete POS sale.');}
  finally{setSaving(false);}
 }
 return <>
 <div className="pos-layout">
 <section className="panel"><h2>Select footwear</h2>{!variants.length?<div className="empty">There is no available stock in your assigned branch. Record stock-in before processing sales.</div>:<>
 <label className="field">Product / variant<select value={selected} onChange={e=>setSelected(e.target.value)}>{variants.map(v=><option key={v.key} value={v.key}>{v.name} · {v.color} · {v.size} · {v.stock} in stock</option>)}</select></label>
 <div className="form"><label className="field">Quantity<input type="number" min="1" max={chosen?.stock||1} value={qty} onChange={e=>setQty(Number(e.target.value))}/></label><div className="field"><label>Unit price</label><div className="value">₱{(chosen?.price||0).toLocaleString('en-PH',{minimumFractionDigits:2})}</div></div></div>
 <button className="btn" type="button" onClick={add} disabled={!chosen||qty<1||qty>chosen.stock}>Add item to sale</button></>}</section>
 <section className="panel"><h2>Current sale</h2>{!cart.length?<div className="empty">No items in this sale yet.</div>:<div className="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th><th></th></tr></thead><tbody>{cart.map(x=><tr key={x.variant.key}><td>{x.variant.name}<div className="small muted">{x.variant.color} · {x.variant.size}</div></td><td>{x.quantity}</td><td>₱{x.variant.price.toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td>₱{(x.variant.price*x.quantity).toLocaleString('en-PH',{minimumFractionDigits:2})}</td><td><button type="button" className="btn" onClick={()=>setCart(prev=>prev.filter(y=>y.variant.key!==x.variant.key))}>Remove</button></td></tr>)}</tbody></table></div>}
 <div className="pos-summary"><div><span>Subtotal</span><strong>₱{subtotal.toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>{method==='cash'&&<div><span>Change due</span><strong>₱{Math.max(0,received-subtotal).toLocaleString('en-PH',{minimumFractionDigits:2})}</strong></div>}</div>
 <form onSubmit={submit} className="form">
 <input type="hidden" name="items_json" value={JSON.stringify(items)}/>
 <label className="field">Customer name (optional)<input name="customer_name" value={customer} onChange={e=>setCustomer(e.target.value)}/></label><label className="field">Customer phone (optional)<input name="customer_phone" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
 <label className="field" style={{gridColumn:'1/-1'}}>Payment method<select value={method} onChange={e=>setMethod(e.target.value as 'cash'|'e_wallet')}><option value="cash">Cash</option><option value="e_wallet">E-Wallet</option></select></label>
 {method==='cash'?<label className="field" style={{gridColumn:'1/-1'}}>Cash received (₱)<input name="amount_received" type="number" min={subtotal} step=".01" required value={cash} onChange={e=>setCash(e.target.value)}/></label>:<>
 <label className="field">Wallet provider<select name="wallet_provider" value={wallet} onChange={e=>setWallet(e.target.value)}><option>GCash</option><option>Maya</option></select></label>
 <label className="field">Reference number<input name="payment_reference" value={reference} onChange={e=>setReference(e.target.value)} required/></label>
 </>}
 {error&&<p className="error" style={{gridColumn:'1/-1'}}>{error}</p>}
 <div style={{gridColumn:'1/-1'}}><button className="btn block" type="submit" disabled={!cart.length||saving||(method==='cash'&&received<subtotal)||(method==='e_wallet'&&!reference.trim())}>{saving?'Completing sale…':method==='cash'?'Complete cash sale':'Complete E-Wallet sale'}</button></div>
 </form><p className="small muted">Sale, payment tender, receipt identifiers, inventory deduction, stock movement, and audit log are recorded in the database transaction.</p>
 </section></div>
 {receipt&&<ReceiptModal receipt={receipt} onClose={()=>setReceipt(null)}/>}
 </>;
}
