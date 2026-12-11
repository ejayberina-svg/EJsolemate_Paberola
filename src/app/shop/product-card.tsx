"use client";

import type {CSSProperties} from "react";
import {useEffect, useMemo, useState} from "react";

type Colorway = {id:string;color_name:string;color_hex:string|null};
type ProductImage = {url:string;colorway_id:string|null;alt_text:string|null;is_primary:boolean;sort_order:number};
type Product = {id:string;name:string;brand:string;category:string;description:string|null;retail_price:number|string};
type Props = {
  product:Product;
  colorways:Colorway[];
  images:ProductImage[];
  sizes:{id:string;size_label:string}[];
  isCustomer:boolean;
  signedIn:boolean;
  action:(formData:FormData)=>void;
};

export default function ShopProductCard({product,colorways,images,sizes,isCustomer,signedIn,action}:Props){
  const [selectedColorway,setSelectedColorway]=useState<string|null>(null);
  const [hovered,setHovered]=useState(false);
  const [slideIndex,setSlideIndex]=useState(0);

  const defaultColorway=colorways[0]?.id??null;
  const activeColorway=selectedColorway??defaultColorway;
  const orderedImages=useMemo(()=>[...images].sort((a,b)=>Number(b.is_primary)-Number(a.is_primary)||a.sort_order-b.sort_order),[images]);
  const primaryByColorway=useMemo(()=>colorways.map(c=>{
    const matching=orderedImages.filter(im=>im.colorway_id===c.id);
    const generic=orderedImages.filter(im=>im.colorway_id===null);
    return matching.find(im=>im.is_primary)??matching[0]??generic.find(im=>im.is_primary)??generic[0]??null;
  }),[colorways,orderedImages]);
  const activeImages=useMemo(()=>orderedImages.filter(im=>im.colorway_id===activeColorway),[orderedImages,activeColorway]);
  const activePrimary=activeImages.find(im=>im.is_primary)??activeImages[0]??null;
  const slideshowImages=primaryByColorway.filter((im):im is ProductImage=>Boolean(im));
  const displayedImage=selectedColorway
    ? activePrimary
    : hovered && slideshowImages.length
      ? slideshowImages[slideIndex%slideshowImages.length]
      : activePrimary;

  useEffect(()=>{
    if(!hovered||selectedColorway||slideshowImages.length<2)return;
    const timer=window.setInterval(()=>setSlideIndex(i=>(i+1)%slideshowImages.length),1200);
    return ()=>window.clearInterval(timer);
  },[hovered,selectedColorway,slideshowImages.length]);

  const selectColorway=(id:string)=>{
    setSelectedColorway(id);
    setHovered(false);
    setSlideIndex(0);
  };

  return <article className="shop-card">
    <div className="shop-photo" onMouseEnter={()=>{if(!selectedColorway){setHovered(true);setSlideIndex(0);}}} onMouseLeave={()=>{setHovered(false);setSlideIndex(0);}}>
      {displayedImage
        ? <img key={displayedImage.url} src={displayedImage.url} alt={displayedImage.alt_text||product.name}/>
        : <span>{product.brand.slice(0,1)}</span>}
      {hovered&&!selectedColorway&&slideshowImages.length>1&&<span className="shop-photo-hint">Colorway preview</span>}
    </div>
    <div className="shop-card-body">
      <p className="small muted">{product.brand} · {product.category}</p>
      <h2>{product.name}</h2>
      <p className="muted small">{product.description||"PABEROLA Steps footwear collection"}</p>
      <strong className="shop-price">₱{Number(product.retail_price).toLocaleString("en-PH",{minimumFractionDigits:2})}</strong>
      {colorways.length>0&&<div className="shop-colorways">
        <div className="shop-colorway-label"><span>Colorway</span><strong>{colorways.find(c=>c.id===activeColorway)?.color_name}</strong></div>
        <div className="shop-swatches" role="group" aria-label={"Choose colorway for "+product.name}>
          {colorways.map(c=><button key={c.id} type="button" className={"shop-swatch"+(activeColorway===c.id?" is-selected":"")} style={{"--swatch-color":c.color_hex||"#d1d5db"} as CSSProperties} title={c.color_name} aria-label={"Select "+c.color_name} aria-pressed={activeColorway===c.id} onClick={()=>selectColorway(c.id)}/>)}
        </div>
      </div>}
      {isCustomer
        ? <form action={action} className="shop-add">
            <input type="hidden" name="product_id" value={product.id}/>
            <input type="hidden" name="colorway_id" value={activeColorway??""}/>
            <label className="field">Size<select name="size_id" required defaultValue={sizes[0]?.id||""}>{sizes.map(s=><option key={s.id} value={s.id}>{s.size_label}</option>)}</select></label>
            <label className="field">Qty<input name="quantity" type="number" min="1" max="20" defaultValue="1"/></label>
            <button className="btn block" type="submit" name="intent" value="add_to_cart" disabled={!sizes.length||!activeColorway}>Add to cart</button>
            <button className="btn block shop-buy-now" type="submit" name="intent" value="buy_now" disabled={!sizes.length||!activeColorway}>Buy now</button>
          </form>
        : <a className="btn block" href="/login">{signedIn?"Sign in as a customer":"Sign in to shop"}</a>}
    </div>
  </article>;
}
