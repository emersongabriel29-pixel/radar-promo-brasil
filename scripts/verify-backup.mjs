import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyMigrations} from '../hatchable/migrations.js';
import {BACKUP_TABLES} from '../lib/backups.js';

// Always uses an isolated in-memory database. No destination/production URL is accepted.
//
// Formatos aceitos:
// - v1 (legado): version 1, schemaVersion 20, exatamente as 36 tabelas legadas.
// - v2: version/schemaVersion 2, tabelas dinâmicas da conta em tableOrder.
// - v3 (em partes): manifesto version/schemaVersion 3 + partes; passe
//   {manifest, parts:[{table,rows}|{table:null,files}]} ou, na CLI, o
//   diretório com manifest.json + part-NNNN.json. O sha256 final do manifesto
//   é conferido contra os hashes das partes, na ordem.
function normalize(snapshot){
  if(snapshot?.manifest&&Array.isArray(snapshot.parts))return normalizeChunked(snapshot.manifest,snapshot.parts);
  if(snapshot?.version===3&&Array.isArray(snapshot.parts)&&snapshot.parts.every(p=>Array.isArray(p.rows)||Array.isArray(p.files))){
    return normalizeChunked(snapshot,snapshot.parts);
  }
  return snapshot;
}
function normalizeChunked(manifest,parts){
  if(manifest.status&&manifest.status!=='COMPLETE')throw Error('Backup em partes ainda não concluído.');
  const tables=Object.fromEntries((manifest.tableOrder||[]).map(t=>[t,[]]));
  const files=[];
  const partHashes=[];
  for(const part of parts){
    const bytes=Buffer.from(JSON.stringify(part.table===null||part.files?{table:null,files:part.files}:{table:part.table,rows:part.rows}));
    partHashes.push(createHash('sha256').update(bytes).digest('hex'));
    if(part.files){files.push(...part.files);continue;}
    if(!Object.hasOwn(tables,part.table))throw Error('Parte de tabela fora do manifesto: '+part.table);
    tables[part.table].push(...part.rows);
  }
  // Quando as partes vêm com o hash registrado no manifesto, ele manda;
  // o hash recalculado acima só vale para partes montadas em memória na
  // mesma serialização do exportador.
  const declared=(manifest.parts||[]).map(p=>p.sha256).filter(Boolean);
  if(manifest.sha256&&declared.length){
    const joined=createHash('sha256').update(declared.join(':')).digest('hex');
    if(joined!==manifest.sha256)throw Error('SHA-256 do manifesto divergente (parte adulterada ou faltante).');
    const declaredSet=new Map(declared.map(h=>[h,(declared.filter(x=>x===h).length)]));
    for(const hash of partHashes){
      if(!declaredSet.has(hash))throw Error('Parte não confere com o manifesto (tamper).');
    }
    if(partHashes.length!==declared.length)throw Error('Quantidade de partes divergente do manifesto.');
  }
  return {...manifest,tables,files};
}

export async function verifyBackup(input){
  const snapshot=normalize(input);
  const version=snapshot.version;
  const schemaOk=(version===1&&snapshot.schemaVersion===20)||(version===2&&snapshot.schemaVersion===2)||(version===3&&snapshot.schemaVersion===3);
  if(snapshot.format!=='radar-account-backup'||!schemaOk||snapshot.portable||!snapshot.accountId||snapshot.restorePolicy!=='ISOLATED_DATABASE_ONLY')throw Error('Formato de backup não restaurável.');
  const tables=snapshot.tables;
  if(!tables||typeof tables!=='object')throw Error('Tabelas de backup inválidas.');
  const tableOrder=version===1?BACKUP_TABLES:(snapshot.tableOrder||Object.keys(tables));
  if(!Array.isArray(tableOrder)||!tableOrder.length||tableOrder.some(t=>!/^[a-z_][a-z0-9_]*$/.test(t)))throw Error('Tabelas de backup inválidas.');
  if(Object.keys(tables).some(t=>!tableOrder.includes(t))||tableOrder.some(t=>!Array.isArray(tables[t])))throw Error('Tabelas de backup inválidas.');
  if(!tableOrder.includes('accounts'))throw Error('Backup sem a tabela accounts.');
  for(const table of tableOrder){
    if(tables[table].length!==snapshot.rowCounts?.[table])throw Error('Contagem divergente: '+table);
    for(const row of tables[table])if(row[table==='accounts'?'id':'account_id']!==snapshot.accountId)throw Error('Dados de outra conta no backup.');
  }
  if(tables.accounts.length!==1)throw Error('O backup precisa conter uma única conta.');
  for(const file of snapshot.files||[])if(createHash('sha256').update(Buffer.from(file.base64,'base64')).digest('hex')!==file.sha256)throw Error('Upload corrompido.');
  const isolated=new PGlite();
  try{
    await applyMigrations(isolated,path.resolve(fileURLToPath(new URL('../migrations/',import.meta.url))));
    // Toda tabela do backup precisa existir no schema atual; tabela
    // desconhecida é rejeitada antes de inserir qualquer linha.
    const existing=new Set((await isolated.query("SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE'")).rows.map(r=>r.table_name));
    for(const table of tableOrder)if(!existing.has(table))throw Error('Tabela desconhecida no schema atual: '+table);
    await isolated.transaction(async tx=>{
      for(const table of tableOrder){
        const metadata=(await tx.query('SELECT column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1',[table])).rows;
        const types=new Map(metadata.map(c=>[c.column_name,c.data_type]));
        // Inserção em lotes (mesma assinatura de colunas) para restaurar
        // tabelas com dezenas/centenas de milhares de linhas em tempo útil.
        let batch=[],batchKeys=null;
        const flush=async()=>{
          if(!batch.length)return;
          const values=batch.map((_,r)=>'('+batchKeys.map((_,i)=>'$'+(r*batchKeys.length+i+1)).join(',')+')').join(',');
          await tx.query('INSERT INTO '+table+'('+batchKeys.map(k=>'"'+k+'"').join(',')+') VALUES'+values,batch.flat());
          batch=[];
        };
        for(const row of tables[table]){
          const keys=Object.keys(row);if(keys.some(k=>!types.has(k)))throw Error('Coluna desconhecida: '+table);
          if(batchKeys&&keys.join(',')!==batchKeys.join(','))await flush();
          batchKeys=keys;
          batch.push(keys.map(k=>row[k]!==null&&(types.get(k)==='jsonb'||types.get(k)==='json')?JSON.stringify(row[k]):row[k]));
          if(batch.length>=500)await flush();
        }
        await flush();
      }
    });
    const counts={};
    for(const table of tableOrder){const column=table==='accounts'?'id':'account_id';counts[table]=Number((await isolated.query('SELECT count(*) AS n FROM '+table+' WHERE '+column+'=$1',[snapshot.accountId])).rows[0].n);}
    if(tableOrder.some(t=>counts[t]!==snapshot.rowCounts[t]))throw Error('Contagens não coincidem após restauração.');
    return {restored:true,isolated:true,version,tables:tableOrder.length,rows:Object.values(counts).reduce((a,b)=>a+b,0),uploads:(snapshot.files||[]).length,rowCounts:counts};
  }finally{await isolated.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(!process.argv[2])throw Error('Uso: node scripts/verify-backup.mjs arquivo.json SHA256_DO_PAINEL | diretorio-do-backup-v3');
    const stat=await fs.stat(process.argv[2]);
    if(stat.isDirectory()){
      const manifest=JSON.parse(await fs.readFile(path.join(process.argv[2],'manifest.json'),'utf8'));
      const parts=[];
      for(const part of manifest.parts){
        const bytes=await fs.readFile(path.join(process.argv[2],path.basename(part.key)));
        if(createHash('sha256').update(bytes).digest('hex')!==part.sha256)throw Error('Parte corrompida: '+part.key);
        parts.push(JSON.parse(bytes.toString()));
      }
      console.log(JSON.stringify(await verifyBackup({manifest,parts}),null,2));
    }else{
      if(!process.argv[3])throw Error('Uso: node scripts/verify-backup.mjs arquivo.json SHA256_DO_PAINEL');
      const bytes=await fs.readFile(process.argv[2]);
      if(createHash('sha256').update(bytes).digest('hex')!==process.argv[3])throw Error('SHA-256 divergente.');
      console.log(JSON.stringify(await verifyBackup(JSON.parse(bytes.toString())),null,2));
    }
  }catch(error){console.error(error.message);process.exitCode=1;}
}
