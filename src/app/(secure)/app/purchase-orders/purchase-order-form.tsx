'use client';

import {useMemo, useState} from 'react';

type Product = {id:string;name:string};
type Variant = {id:string;product_id:string;size_label?:string;color_name?:string};
type Branch = {branch_id:string;branch_name:string};
type Stock = {branch_id:string;product_id:string;colorway_id:string;size_id:string;quantity:number};
type Props = {
  action:(formData:FormData)=>void|Promise<void>;
  suppliers:{id:string;supplier_name:string}[];
  branches:Branch[];
  products:Product[];
  sizes:Variant[];
  colors:Variant[];
  stock:Stock[];
};

export default function PurchaseOrderForm({action,suppliers,branches,products,sizes,colors,stock}:Props){
  const [productId,setProductId]=useState(products[0]?.id??'');
  const [branchId,setBranchId]=useState(branches[0]?.branch_id??'');
  const productSizes=useMemo(()=>sizes.filter(x=>x.product_id===productId),[sizes,productId]);
  const productColors=useMemo(()=>colors.filter(x=>x.product_id===productId),[colors,productId]);
  const [sizeId,setSizeId]=useState(productSizes[0]?.id??'');
  const [colorwayId,setColorwayId]=useState(productColors[0]?.id??'');

  const currentSizeId=productSizes.some(x=>x.id===sizeId)?sizeId:(productSizes[0]?.id??'');
  const currentColorwayId=productColors.some(x=>x.id===colorwayId)?colorwayId:(productColors[0]?.id??'');
  const selectedSize=productSizes.find(x=>x.id===currentSizeId);
  const selectedColor=productColors.find(x=>x.id===currentColorwayId);
  const stockFor=(colorId:string,size:string=currentSizeId)=>stock.find(x=>
    x.branch_id===branchId&&x.product_id===productId&&x.colorway_id===colorId&&x.size_id===size
  )?.quantity??0;
  const selectedStock=selectedColor?stockFor(selectedColor.id):0;

  return <form action={action} className="form">
    <label className="field">Supplier<select name="supplier_id" required defaultValue={suppliers[0]?.id??''}>{suppliers.map(s=><option key={s.id} value={s.id}>{s.supplier_name}</option>)}</select></label>
    <label className="field">Destination branch<select name="branch_id" required value={branchId} onChange={e=>setBranchId(e.target.value)}>{branches.map(b=><option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}</select></label>
    <label className="field">Product<select name="product_id" required value={productId} onChange={e=>{
      const next=e.target.value;
      setProductId(next);
      setSizeId(sizes.find(x=>x.product_id===next)?.id??'');
      setColorwayId(colors.find(x=>x.product_id===next)?.id??'');
    }}>{products.map(p=><option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select></label>
    <label className="field">Size<select name="size_id" required value={currentSizeId} onChange={e=>setSizeId(e.target.value)}>{productSizes.map(s=><option key={s.id} value={s.id}>{s.size_label}</option>)}</select></label>
    <label className="field">Colorway<select name="colorway_id" required value={currentColorwayId} onChange={e=>setColorwayId(e.target.value)}>{productColors.map(c=><option key={c.id} value={c.id}>{c.color_name} · {stockFor(c.id)} in stock</option>)}</select><span className="small muted">Remaining stock for this colorway and size at the selected branch.</span></label>
    <label className="field">Quantity<input name="quantity" type="number" min="1" defaultValue="10" required/></label>
    <label className="field">Unit cost (₱)<input name="unit_cost" type="number" min="0" step=".01" defaultValue="0" required/></label>
    <label className="field">Expected delivery<input name="expected_at" type="date"/></label>
    <div className="small muted" style={{gridColumn:'1/-1'}}>
      Current stock: <strong>{selectedStock} pair{selectedStock===1?'':'s'}</strong>
      {selectedSize?.size_label?<> · Size {selectedSize.size_label}</>:null}
      {selectedColor?.color_name?<> · {selectedColor.color_name}</>:null}
      {branches.find(b=>b.branch_id===branchId)?.branch_name?<> · {branches.find(b=>b.branch_id===branchId)?.branch_name}</>:null}
    </div>
    <label className="field" style={{gridColumn:'1/-1'}}>Notes<input name="notes" placeholder="Supplier instructions or delivery notes"/></label>
    <div style={{gridColumn:'1/-1'}}><button className="btn" type="submit" disabled={!suppliers.length||!branches.length||!products.length||!productSizes.length||!productColors.length}>Create draft purchase order</button></div>
  </form>;
}
