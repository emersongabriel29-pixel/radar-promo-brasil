// Coletor seco Mercado Livre (dry-run): descoberta oficial de mais vendidos
// via /highlights, preco oficial via /items/{id}. Nunca publica, nunca grava.
// Link de afiliado nao tem endpoint publico: portal oficial, safeToAutoPublish=false.
const num=(v)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export const MELI_DEFAULT_CATEGORIES=['MLB1051','MLB1648','MLB5726','MLB1276','MLB1000'];
export function normalizeHighlightContent(body){
  const content=Array.isArray(body?.content)?body.content:[];
  return content.map((x,i)=>({position:num(x?.position)??i+1,type:String(x?.type||'').toUpperCase(),id:String(x?.id||'')})).filter(x=>x.id);
}
export function normalizeMeliItem(item,position=null){
  const price=num(item?.price),stock=num(item?.available_quantity);
  return {source:'MERCADOLIVRE',itemId:String(item?.id||''),title:String(item?.title||''),
    price:price>0?price:null,originalPrice:num(item?.original_price),
    availableQuantity:stock,salesCount:num(item?.sold_quantity),
    rating:null,officialStore:Boolean(item?.official_store_id),
    imageUrl:String(item?.thumbnail||item?.pictures?.[0]?.secure_url||'').replace(/^http:\/\//i,'https://'),
    productUrl:String(item?.permalink||''),condition:String(item?.condition||''),
    status:String(item?.status||''),highlightPosition:position,
    priceStatus:price>0?'OFFICIAL_LISTING_PRICE':'NO_PRICE',priceSource:'/items/'+String(item?.id||''),
    affiliateLink:null,affiliateLinkRoute:'portal oficial de afiliados (sem endpoint publico de geracao)',
    safeToAutoPublish:false};
}
// Mais vendidas primeiro; venda desconhecida neutro 99 (ranking v724+), posicao highlights desempata.
export function rankMeliOffers(offers){
  return [...offers].sort((a,b)=>{
    const sa=a.salesCount??99,sb=b.salesCount??99;
    if(sb!==sa)return sb-sa;
    const pa=a.highlightPosition??999,pb=b.highlightPosition??999;
    if(pa!==pb)return pa-pb;
    return String(a.itemId).localeCompare(String(b.itemId));
  });
}
export async function collectMeliDryRun({meliGet,accountId,categories=MELI_DEFAULT_CATEGORIES,maxItems=10}){
  const evidence=[],offers=[];
  for(const categoryId of categories.slice(0,5)){
    const hl=await meliGet(accountId,'/highlights/MLB/category/'+encodeURIComponent(categoryId));
    const entries=normalizeHighlightContent(hl.body);evidence.push({route:'/highlights/MLB/category/'+categoryId,status:hl.status,code:String(hl.body?.code||hl.body?.error||'').slice(0,80),count:entries.length,types:[...new Set(entries.map(e=>e.type))]});let deniedStreak=0;
    if(hl.status<200||hl.status>=300)continue;
    for(const entry of entries){if(deniedStreak>=3)break;
      if(offers.length>=maxItems)break;
      if(entry.type==='ITEM'&&/^MLB\d+$/i.test(entry.id)){
        const r=await meliGet(accountId,'/items/'+encodeURIComponent(entry.id));
        evidence.push({route:'/items/{id}',status:r.status,code:String(r.body?.code||r.body?.error||'').slice(0,80)});
        if(r.status>=200&&r.status<300&&r.body?.id)offers.push(normalizeMeliItem(r.body,entry.position));
      }else if(entry.type==='PRODUCT'){
        const linked=await meliGet(accountId,'/products/'+encodeURIComponent(entry.id)+'/items',{site_id:'MLB'});
        evidence.push({route:'/products/{id}/items',status:linked.status,code:String(linked.body?.code||linked.body?.error||'').slice(0,80)});deniedStreak=linked.status===403?deniedStreak+1:0;
        const raw=Array.isArray(linked.body)?linked.body:(linked.body?.results||linked.body?.items||[]);
        const itemId=raw.map(x=>typeof x==='string'?x:String(x.item_id||x.id||x.item?.id||'')).find(x=>/^MLB\d+$/i.test(x));
        if(itemId){
          const r=await meliGet(accountId,'/items/'+encodeURIComponent(itemId));
          evidence.push({route:'/items/{id}',status:r.status,code:String(r.body?.code||r.body?.error||'').slice(0,80)});
          if(r.status>=200&&r.status<300&&r.body?.id)offers.push(normalizeMeliItem(r.body,entry.position));
        }
      }
    }
    if(offers.length>=maxItems)break;
  }
  const ranked=rankMeliOffers(offers.filter(o=>o.price>0&&o.status==='active'));
  return {dryRun:true,published:false,queued:false,offers:ranked,evidence,
    blocker:ranked.length?null:'HIGHLIGHTS_SEM_OFERTA_COM_PRECO_OFICIAL',
    affiliatePortalUrl:'https://www.mercadolivre.com.br/l/afiliados-gerar-link'};
}
