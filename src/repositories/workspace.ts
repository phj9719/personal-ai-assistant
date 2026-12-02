import type {PoolClient} from "pg";
import type {database} from "../lib/db/pool";
import {hasChat,importChat} from "./chat";
import type {ChatSession, Documents, Domain, Revisioned} from "../features/workspace/data";

export async function documentsFor(userId:string,client:PoolClient|ReturnType<typeof database>):Promise<Documents> {
  const result = await client.query<{domain:Domain;payload:unknown;revision:number}>(
    "SELECT domain,payload,revision FROM workspace_documents WHERE user_id=$1",[userId]);
  return Object.fromEntries(result.rows.map(row=>[row.domain,{value:row.payload,revision:row.revision}]));
}

type Guard = (documents:Documents,changes:[Domain,unknown][])=>string;
export class DocumentConstraint extends Error {}

export async function writeDocument(client:PoolClient,userId:string,domain:Domain,revision:number,prepare:(current:Documents)=>unknown,guard:Guard):Promise<Revisioned|null> {
    // The same owner lock serializes first-time imports and document writes.
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    const current=await documentsFor(userId,client);
    if ((current[domain]?.revision ?? 0)!==revision) return null;
    const value=prepare(current);
    const error=guard(current,[[domain,value]]);
    if (error) throw new DocumentConstraint(error);
    const result = revision===0
      ? await client.query<Revisioned>(
        "INSERT INTO workspace_documents (user_id,domain,payload) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING payload AS value,revision",
        [userId,domain,JSON.stringify(value)])
      : await client.query<Revisioned>(
        "UPDATE workspace_documents SET payload=$3::jsonb,revision=revision+1,updated_at=now() WHERE user_id=$1 AND domain=$2 AND revision=$4 RETURNING payload AS value,revision",
        [userId,domain,JSON.stringify(value),revision]);
    return result.rows[0] ?? null;
}

export async function importDocuments(client:PoolClient,userId:string,entries:[Domain,unknown][],guard:Guard):Promise<Documents|null> {
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    const existing = await client.query("SELECT 1 FROM workspace_documents WHERE user_id=$1 AND domain=ANY($2::text[])",[userId,entries.map(([domain])=>domain)]);
    if (existing.rowCount || (entries.some(([domain])=>domain==="chat") && await hasChat(client,userId))) return null;
    const error=guard(await documentsFor(userId,client),entries);
    if (error) throw new DocumentConstraint(error);
    const claim = await client.query("INSERT INTO workspace_imports(user_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING user_id",[userId]);
    if (!claim.rowCount) return null;
    const result:Documents = {};
    for (const [domain,value] of entries) {
      if (domain==="chat") {
        result.chat = {value:await importChat(client,userId,value as ChatSession[]),revision:0};
        continue;
      }
      await client.query("INSERT INTO workspace_documents(user_id,domain,payload) VALUES($1,$2,$3::jsonb)",[userId,domain,JSON.stringify(value)]);
      result[domain] = {value,revision:1};
    }
    return result;
}
