'use strict';
const { Pool } = require('pg');
function postgresStore(url) {
  const pool = new Pool({connectionString:url,max:4,connectionTimeoutMillis:9000,statement_timeout:8000});
  pool.on('error',()=>console.error('Idle database connection error'));
  async function transaction(fn) {
    const c=await pool.connect();
    try {
      await c.query('BEGIN');
      const result=await fn(c);
      await c.query('COMMIT');
      return result;
    } catch(e) { try {await c.query('ROLLBACK');} catch {} throw e; }
    finally {c.release();}
  }
  return {
    async health(){await pool.query('SELECT id FROM bioblast_students LIMIT 0');},
    async register(id,nameKey,record){
      const r=await pool.query('INSERT INTO bioblast_students (id,name_key,record) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING id',[id,nameKey,JSON.stringify(record)]);
      return r.rowCount===1;
    },
    async mutateByName(nameKey,fn){
      return transaction(async c=>{
        const {rows}=await c.query('SELECT id,record FROM bioblast_students WHERE name_key=$1 FOR UPDATE',[nameKey]);
        if(!rows.length)return fn(null,null);
        const {id,record}=rows[0];
        const result=await fn(id,record);
        if(result.save)await c.query('UPDATE bioblast_students SET record=$2::jsonb WHERE id=$1',[id,JSON.stringify(record)]);
        return result;
      });
    },
    async mutateById(id,fn){
      return transaction(async c=>{
        const {rows}=await c.query('SELECT record FROM bioblast_students WHERE id=$1 FOR UPDATE',[id]);
        if(!rows.length)return fn(null);
        const record=rows[0].record;
        const result=await fn(record);
        if(result.remove)await c.query('DELETE FROM bioblast_students WHERE id=$1',[id]);
        else if(result.save)await c.query('UPDATE bioblast_students SET record=$2::jsonb WHERE id=$1',[id,JSON.stringify(record)]);
        return result;
      });
    },
    async list(){
      const {rows}=await pool.query("SELECT id, record->>'name' AS name, record->'lessons' AS lessons, record->>'changedAt' AS \"changedAt\", record->>'receivedAt' AS \"receivedAt\" FROM bioblast_students ORDER BY name_key");
      return rows;
    },
    close:()=>pool.end()
  };
}
module.exports={postgresStore};
