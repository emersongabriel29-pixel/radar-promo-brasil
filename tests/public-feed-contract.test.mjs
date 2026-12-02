import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createFeedHandler,feedQuery,buildOffersQuery} from '../supabase/functions/radar-offers-feed/handler.js';
let db,handler;
const request=(query='')=>handler(new Request('https://example.invalid/feed?'+query));
before(async()=>{
 db=new PGlite();
 await db.exec(`CREATE TABLE accounts(id text,slug text,status text);
 CREATE TABLE categories(id text,account_id text,name text,icon text);
 CREATE TABLE offers(id text,account_id text,title text,source text,status text,current_price integer,original_price integer,image_url text,affiliate_url text,discount_percent integer,radar_score integer,score integer,coupon_code text,created_at timestamptz,category_id text,subcategory text);
 CREATE TABLE offer_price_history(account_id text,offer_id text,price integer,original_price integer,source_type text,verified_at timestamptz);
 INSERT INTO accounts VALUES('a','emersongabriel29-888956','ACTIVE'),('other','different-account','ACTIVE');
 INSERT INTO categories VALUES('tech','a','Tecnologia',''),('home','a','Casa',''),('othercat','other','Privado','');`);
 const fixtures=[['one','a','Fone contrato Amazon','AMAZON','tech'],['two','a','Fone contrato Shopee','SHOPEE','tech'],['three','a','Fone contrato Shopee 2','SHOPEE','tech'],['home','a','Luminária contrato','AMAZON','home'],['hidden','other','Fone privado','SHOPEE','othercat'],['expired','a','Fone expirado','SHOPEE','tech']];
 for(const [id,account,title,source,category] of fixtures){
  await db.query("INSERT INTO offers VALUES($1,$2,$3,$4,'APPROVED',19990,24990,'https://example.invalid/image.png','https://example.invalid/item?subid=a%2Fb',20,10,10,'',now(),$5,'')",[id,account,title,source,category]);
  await db.query("INSERT INTO offer_price_history VALUES($1,$2,19990,24990,'OFFICIAL_API',now()-($3||' hours')::interval)",[account,id,id==='expired'?'48':'0']);
 }
 handler=createFeedHandler({getDb:()=>({unsafe:async(sql,params)=>(await db.query(sql,params)).rows})});
});
after(async()=>{await db?.close();});
test('legado preserva preços em centavos e links/SubIDs; metadados explícitos são aditivos',async()=>{
 const result=await request();assert.equal(result.status,200);const data=await result.json();assert.equal(data.total,4);assert.equal(data.priceUnit,'BRL_CENTS');assert.equal(data.contractVersion,4);assert.equal(data.offers[0].currentPrice,19990);assert.equal(data.offers[0].affiliateUrl,'https://example.invalid/item?subid=a%2Fb');
});
test('filtro por loja é aplicado no banco antes da paginação',async()=>{
 const first=await(await request('store=Shopee&limit=1')).json();const second=await(await request('store=Shopee&limit=1&page=2')).json();const beyond=await(await request('store=Shopee&limit=1&page=99')).json();
 assert.equal(first.total,2);assert.equal(first.hasMore,true);assert.notEqual(first.offers[0].id,second.offers[0].id);assert.equal(second.hasMore,false);assert.equal(beyond.total,2);assert.deepEqual(beyond.offers,[]);
});
test('multiloja, termo e categoria se combinam sem vazamento entre contas',async()=>{
 const data=await(await request('store=Amazon&store=Shopee&q=Fone&category=Tecnologia')).json();assert.equal(data.total,3);assert.ok(data.offers.every(o=>!['hidden','expired','home'].includes(o.id)));
});
test('loja é parâmetro; caracteres especiais não modificam SQL',async()=>{
 const malicious="Shopee' OR 1=1 --";const parsed=feedQuery(new URL('https://example.invalid?store='+encodeURIComponent(malicious)));const query=buildOffersQuery(parsed);assert.ok(!query.rows.includes(malicious));assert.equal((await(await request('store='+encodeURIComponent(malicious))).json()).total,0);
});
test('catálogo usa a mesma conta e contrato, sem expor categorias de outras contas',async()=>{
 const data=await(await request('catalog=1')).json();assert.deepEqual(data.categories,['Casa','Tecnologia']);assert.deepEqual(data.stores,['AMAZON','SHOPEE']);assert.equal(data.contractVersion,4);
});
test('consultas inválidas e métodos de escrita não alcançam o banco',async()=>{
 let calls=0;const noDb=createFeedHandler({getDb:()=>{calls++;throw new Error('unexpected');}});
 for(const query of ['page=0','limit=61','sort=unknown','catalog=2','store=','store='+('x'.repeat(81)),Array.from({length:21},()=> 'store=Shopee').join('&')]) assert.equal((await noDb(new Request('https://example.invalid?'+query))).status,400);
 assert.equal((await noDb(new Request('https://example.invalid',{method:'POST'}))).status,405);assert.equal(calls,0);
});
test('falha privada do banco é ocultada e não fica em cache público',async()=>{
 const failure=createFeedHandler({getDb:()=>{throw new Error('secret database details');}});const response=await failure(new Request('https://example.invalid'));assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');assert.ok(!(await response.text()).includes('secret'));
});
