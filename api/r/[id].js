import { medicationProductSql } from 'lib/product-safety.js';
import { db } from 'lib/radar-db.js';
import { shouldCountClick } from "lib/click-filter.js";
export const access = "public";
export const methods = ["GET"];
export default async function(req,res){
  const id=String(req.params.id||"");
  const count=await shouldCountClick(req,id);
  const q=await db.query(`SELECT p.id,p.account_id,p.offer_id,p.group_id,o.affiliate_url,o.source FROM publications p JOIN offers o ON o.id=p.offer_id AND o.account_id=p.account_id JOIN accounts a ON a.id=p.account_id WHERE p.id=$1 AND p.status IN ('DISPATCHING','WAITING_CONFIRMATION','PUBLISHED') AND (o.status IN ('APPROVED','PUBLISHED') OR p.status='PUBLISHED') AND o.affiliate_url LIKE 'https://%' AND a.status='ACTIVE' AND NOT ${medicationProductSql('o')}`,[id]);
  if(!q.rows.length){
    const social=await db.query(`SELECT sp.id,sp.affiliate_url FROM social_posts sp JOIN accounts a ON a.id=sp.account_id JOIN offers o ON o.id=sp.offer_id AND o.account_id=sp.account_id WHERE sp.id=$1 AND sp.status='PUBLISHED' AND sp.published_at IS NOT NULL AND o.status IN ('APPROVED','PUBLISHED') AND a.status='ACTIVE' AND NOT ${medicationProductSql('o')}`,[id]);
    if(!social.rows.length)return res.status(404).send("Link não encontrado.");
    if(count)await db.query("UPDATE social_posts SET clicks=clicks+1,updated_at=now() WHERE id=$1",[id]);
    return res.redirect(social.rows[0].affiliate_url);
  }
  if(!count)return res.redirect(q.rows[0].affiliate_url);
  await db.query("UPDATE publications SET clicks=clicks+1 WHERE id=$1",[id]);
  await db.query('INSERT INTO click_events(account_id,publication_id,offer_id,group_id,marketplace) VALUES($1,$2,$3,$4,$5)',[q.rows[0].account_id,id,q.rows[0].offer_id,q.rows[0].group_id,String(q.rows[0].source||'OUTRO').toUpperCase().replace(/ /g,'_')]);
  return res.redirect(q.rows[0].affiliate_url);
}
