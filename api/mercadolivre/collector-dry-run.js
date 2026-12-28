import { db } from 'lib/radar-db.js';
import { meliGet } from 'lib/direct-connectors.js';
import { collectMeliDryRun,MELI_DEFAULT_CATEGORIES } from 'lib/mercadolivre-collector.js';
export const access='member'; export const methods=['GET'];
// Dry-run somente leitura: nao grava oferta, nao enfileira, nao publica.
export default async function(req,res){
 const a=(await db.query('SELECT id FROM accounts WHERE owner_member_id=$1',[String(req.member.id)])).rows[0];
 if(!a)return res.status(412).json({error:'Conta nao encontrada.'});
 const cats=String(req.query.categories||'').split(',').map(s=>s.trim()).filter(s=>/^MLB\d+$/.test(s)).slice(0,5);
 try{
  const result=await collectMeliDryRun({meliGet,accountId:a.id,categories:cats.length?cats:MELI_DEFAULT_CATEGORIES,maxItems:Math.min(20,Math.max(1,Number(req.query.maxItems)||10))});
  return res.json(result);
 }catch(e){
  if(e.code==='MELI_NOT_CONNECTED')return res.status(412).json({error:'Conecte o Mercado Livre.',connectPath:'/api/mercadolivre/connect'});
  console.error('meli/collector-dry-run',JSON.stringify({code:String(e?.code||'').slice(0,60),status:Number(e?.status)||0}));
  return res.status(502).json({error:'Falha no coletor seco do Mercado Livre.'});
 }
}
