export type Banner = {mode:'image'|'video'|'slideshow';headline:string;description:string;cta:string;images:string[];video:string;poster:string;active:boolean};
export const EMPTY_BANNER:Banner={mode:'image',headline:'Every Step. Every Style.',description:'',cta:'Shop footwear',images:[],video:'',poster:'',active:false};
export const IMAGE_BUCKET='solemate-banner-images';
export const VIDEO_BUCKET='solemate-banner-videos';
const img=/^ORG-002\/[a-f0-9]{64}\.(webp|jpg|png)$/;
const vid=/^ORG-002\/[a-f0-9]{64}\.mp4$/;
export function parseBanner(value:unknown):Banner|null {
 if(!value||typeof value!=='object')return null;
 const b=value as Partial<Banner>;
 if(!['image','video','slideshow'].includes(b.mode||'')||typeof b.active!=='boolean'||typeof b.headline!=='string'||b.headline.length>100||typeof b.description!=='string'||b.description.length>250||typeof b.cta!=='string'||b.cta.length>35||!Array.isArray(b.images)||b.images.length>5||!b.images.every(x=>typeof x==='string'&&img.test(x))||typeof b.poster!=='string'||(b.poster!==''&&!img.test(b.poster))||typeof b.video!=='string'||(b.video!==''&&!vid.test(b.video)))return null;
 return {mode:b.mode!,active:b.active,headline:b.headline,description:b.description,cta:b.cta,images:[...new Set(b.images)],poster:b.poster,video:b.video};
}
export function isPublishable(b:Banner){return !b.active||(b.mode==='video'?Boolean(b.video&&b.poster):b.mode==='slideshow'?b.images.length>=2:b.images.length===1);}
