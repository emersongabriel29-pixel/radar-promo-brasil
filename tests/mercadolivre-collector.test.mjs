import test from 'node:test';import assert from 'node:assert/strict';
import {collectMeliDryRun,rankMeliOffers,normalizeMeliItem} from '../lib/mercadolivre-collector.js';
test('ranking mais vendidas primeiro, desconhecido neutro 99',()=>{
 const r=rankMeliOffers([{itemId:'A',salesCount:10},{itemId:'B',salesCount:null},{itemId:'C',salesCount:5000}]);
 assert.deepEqual(r.map(x=>x.itemId),['C','B','A']);
});
test('normalize item preco oficial sem afiliado nem autopublish',()=>{
 const o=normalizeMeliItem({id:'MLB123',title:'X',price:99.9,sold_quantity:1234,available_quantity:5,status:'active',permalink:'https://produto.mercadolivre.com.br/MLB-123'});
 assert.equal(o.priceStatus,'OFFICIAL_LISTING_PRICE');assert.equal(o.salesCount,1234);
 assert.equal(o.affiliateLink,null);assert.equal(o.safeToAutoPublish,false);
});
test('dry-run highlights ITEM vira oferta, nada publica',async()=>{
 const meliGet=async(_a,path)=>{
  if(path.startsWith('/highlights/'))return{status:200,body:{content:[{position:1,type:'ITEM',id:'MLB111'},{position:2,type:'PRODUCT',id:'MLB999'}]}};
  if(path==='/items/MLB111')return{status:200,body:{id:'MLB111',title:'Fone',price:50,sold_quantity:900,available_quantity:3,status:'active',permalink:'https://x'}};
  if(path.endsWith('/items'))return{status:403,body:{code:'PA_UNAUTHORIZED_RESULT_FROM_POLICIES'}};
  return{status:404,body:{}};
 };
 const r=await collectMeliDryRun({meliGet,accountId:'a',categories:['MLB1051']});
 assert.equal(r.dryRun,true);assert.equal(r.published,false);assert.equal(r.queued,false);
 assert.equal(r.offers.length,1);assert.equal(r.offers[0].salesCount,900);
 assert.ok(r.evidence.some(e=>e.status===403));
});
test('dry-run highlights 403 vira blocker nomeado',async()=>{
 const r=await collectMeliDryRun({meliGet:async()=>({status:403,body:{code:'PA_UNAUTHORIZED_RESULT_FROM_POLICIES'}}),accountId:'a',categories:['MLB1051']});
 assert.equal(r.offers.length,0);assert.equal(r.blocker,'HIGHLIGHTS_SEM_OFERTA_COM_PRECO_OFICIAL');
});
