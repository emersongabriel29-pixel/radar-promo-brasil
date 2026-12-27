import { storage } from 'hatchable';
import { db } from 'lib/radar-db.js';
import {createAccountBackup,deleteInternalBackup,sha256} from 'lib/backups.js';
export const access='member';
export const methods=['GET','POST','DELETE'];
export default async function(req,res){
  const account=(await db.query('SELECT id FROM accounts WHERE owner_member_id=$1',[String(req.member.id)])).rows[0];
  if(!account)return res.status(412).json({error:'Abra o painel para iniciar sua conta.'});
  try{
    if(req.method==='DELETE'){
      const id=String(req.query?.id||'');
      if(!id)return res.status(400).json({error:'Informe o id do backup.'});
      return res.json(await deleteInternalBackup(account.id,id));
    }
    if(req.method==='POST'&&(String(req.query?.action||'')==='delete'||String(req.body?.action||'')==='delete')){
      const id=String(req.query?.id||req.body?.id||'');
      if(!id)return res.status(400).json({error:'Informe o id do backup.'});
      return res.json(await deleteInternalBackup(account.id,id));
    }
    if(req.method==='POST'){
      const backup=await createAccountBackup(account.id);
      return res.status(backup.status==='COMPLETE'?201:202).json(backup);
    }
    const id=String(req.query?.id||'');
    if(!id)return res.json({backups:(await db.query('SELECT id,sha256,bytes,row_counts AS "rowCounts",created_at AS "createdAt",storage_key AS "storageKey" FROM operational_backups WHERE account_id=$1 ORDER BY created_at DESC LIMIT 30',[account.id])).rows.map(row=>({...row,status:row.sha256?'COMPLETE':'RUNNING',format:row.storageKey.endsWith('/manifest.json')?'v3-chunked':'v2'}))});
    const row=(await db.query('SELECT storage_key,sha256 FROM operational_backups WHERE id=$1 AND account_id=$2',[id,account.id])).rows[0];if(!row)return res.status(404).json({error:'Backup não encontrado.'});
    if(!row.sha256)return res.status(409).json({error:'Backup ainda em andamento. Aguarde a conclusão para baixar.'});
    const object=await storage.get(row.storage_key),bytes=object.buffer instanceof Uint8Array?object.buffer:new Uint8Array(object.buffer);
    if(row.storage_key.endsWith('/manifest.json')){
      // Formato v3: entrega o manifesto com URL assinada de cada parte;
      // a restauração conferida é scripts/verify-backup.mjs <diretório>.
      const manifest=JSON.parse(new TextDecoder().decode(bytes));
      const parts=[];
      for(const part of manifest.parts){
        let url=null;try{url=await storage.url(part.key);}catch{}
        parts.push({...part,url});
      }
      res.setHeader('Cache-Control','no-store');
      return res.json({...manifest,parts,restore:'Baixe manifesto e partes para um diretório e rode: node scripts/verify-backup.mjs <diretório>'});
    }
    if(await sha256(bytes)!==row.sha256)return res.status(409).json({error:'A integridade do backup não foi confirmada.'});
    res.setHeader('Content-Type','application/json');res.setHeader('Content-Disposition','attachment; filename="radar-backup-'+id+'.json"');res.setHeader('Cache-Control','no-store');return res.send(new TextDecoder().decode(bytes));
  }catch(e){return res.status(e.status||500).json({error:e.status?e.message:'Não foi possível concluir o backup.'});}
}
