import { db } from 'lib/radar-db.js';

export const access = 'member';
export const methods = ['GET','POST','DELETE'];

const tokenHex = bytes => Array.from(bytes).map(x=>x.toString(16).padStart(2,'0')).join('');
const hash = async value => {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return tokenHex(new Uint8Array(digest));
};
const labels = new Set(['Capturador Chrome','Compartilhamento Android']);
const selectedLabel = req => {
  const raw = req.method === 'POST' ? req.body?.label : req.query?.label;
  const value = String(raw || 'Capturador Chrome').trim();
  return labels.has(value) ? value : null;
};
async function accountFor(member){
  return (await db.query("SELECT id FROM accounts WHERE owner_member_id=$1 AND status='ACTIVE' LIMIT 1",[String(member.id)])).rows[0];
}
export default async function handler(req,res){
  if(!req.member)return res.status(401).json({error:'Entre no Radar para gerenciar os tokens.'});
  try{
    const account=await accountFor(req.member);
    if(!account)return res.status(412).json({error:'Abra o painel do Radar para criar sua conta.'});
    const label=selectedLabel(req);
    if(!label)return res.status(400).json({error:'Tipo de token inválido.'});
    if(req.method==='GET'){
      const row=(await db.query('SELECT token_last4 AS "last4",created_at AS "createdAt",last_used_at AS "lastUsedAt",label FROM extension_api_tokens WHERE account_id=$1 AND label=$2 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1',[account.id,label])).rows[0];
      return res.json({configured:!!row,token:row||null,label,endpoint:'https://radar-promo-brasil.hatchable.site/api/extension-offers'});
    }
    if(req.method==='DELETE'){
      await db.query('UPDATE extension_api_tokens SET revoked_at=now() WHERE account_id=$1 AND label=$2 AND revoked_at IS NULL',[account.id,label]);
      return res.json({ok:true,revoked:true,label});
    }
    const bytes=crypto.getRandomValues(new Uint8Array(32));
    const token='rpb_ext_'+tokenHex(bytes);
    const tokenHash=await hash(token),id=crypto.randomUUID(),last4=token.slice(-4);
    await db.query('UPDATE extension_api_tokens SET revoked_at=now() WHERE account_id=$1 AND label=$2 AND revoked_at IS NULL',[account.id,label]);
    await db.query('INSERT INTO extension_api_tokens(id,account_id,token_hash,token_last4,label) VALUES($1,$2,$3,$4,$5)',[id,account.id,tokenHash,last4,label]);
    return res.status(201).json({ok:true,token,label,endpoint:'https://radar-promo-brasil.hatchable.site/api/extension-offers',message:'Copie o token agora. Ele não será exibido novamente.'});
  }catch(error){
    console.error('extension-token error',String(error?.message||error));
    return res.status(500).json({error:'Não foi possível gerenciar o token. Consulte os logs técnicos.'});
  }
}