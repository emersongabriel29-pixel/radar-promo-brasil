import postgres from 'npm:postgres@3.4.7';
import {createFeedHandler} from './handler.js';
let client: ReturnType<typeof postgres> | undefined;
function getDb() {
  const connection = Deno.env.get('SUPABASE_DB_URL');
  if(!connection) throw new Error('DATABASE_URL_NOT_CONFIGURED');
  if(!client) client=postgres(connection,{max:2,idle_timeout:20,connect_timeout:10,prepare:false,ssl:'require'});
  return client;
}
Deno.serve(createFeedHandler({getDb}));
