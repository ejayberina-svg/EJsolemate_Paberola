'use client';
import {useEffect,useState} from 'react';
import type {Banner} from '@/lib/banner';
export default function BannerMedia({mode,images,video,poster,label}:{mode:Banner['mode'];images:string[];video:string;poster:string;label:string}){
 const [motion,setMotion]=useState(false),[index,setIndex]=useState(0),[failed,setFailed]=useState(false);
 useEffect(()=>{const mq=window.matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setMotion(!mq.matches);update();mq.addEventListener('change',update);return()=>mq.removeEventListener('change',update);},[]);
 const fallback=mode==='video'?(poster||images[0]):(images[0]||poster);
 const display=images[index]||fallback;
 if(mode==='video'&&video&&motion&&!failed)return <video className="banner-media" src={video} poster={fallback||undefined} muted autoPlay loop playsInline controls preload="none" aria-label={label} onError={()=>setFailed(true)}/>;
 if(mode==='slideshow'&&images.length>1)return <div className="banner-slides"><img className="banner-media" src={display} alt={label}/><div className="banner-slide-controls"><button type="button" className="btn" aria-label="Previous image" onClick={()=>setIndex(i=>(i+images.length-1)%images.length)}>Previous</button><span aria-live="polite">{index+1} / {images.length}</span><button type="button" className="btn" aria-label="Next image" onClick={()=>setIndex(i=>(i+1)%images.length)}>Next</button></div></div>;
 return fallback?<img className="banner-media" src={fallback} alt={label}/>:<span>SOLEMATE by PABEROLA</span>;
}
