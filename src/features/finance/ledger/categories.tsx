"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Editor,Input,field} from "../../shared/panel";
import {categoryList,directions,type Category,type Direction} from "./model";

type Item = Category["children"][number];
function moved<T>(rows:T[],index:number,offset:number) {
  const next=[...rows];
  [next[index],next[index+offset]]=[next[index+offset],next[index]];
  return next;
}

export function Categories({categories,save,onClose}:{categories:Category[];save:(rows:Category[])=>Promise<boolean>;onClose:()=>void}) {
  const [editing,setEditing]=useState<{direction:Direction;parent?:Category;item?:Item}|null>(null);
  const [deleting,setDeleting]=useState<{parent?:Category;item:Item}|null>(null);
  const [error,setError]=useState("");
  function patch(parent:Category,children:Item[]) {
    return categories.map(row=>row.id===parent.id ? {...row,children} : row);
  }
  async function persist(rows:Category[]) {
    if (!categoryList.safeParse(rows).success) return "중복 분류 이름과 입력 길이를 확인해 주세요.";
    return await save(rows) ? "" : "분류를 저장하지 못했습니다.";
  }
  function tools(rows:Item[],index:number,change:(rows:Item[])=>void,parent?:Category,direction:Direction="지출") {
    const item=rows[index];
    return <div className="row-actions">
      <Button variant="ghost" aria-label={item.name+" 위로"} disabled={!index} onClick={()=>change(moved(rows,index,-1))}>↑</Button>
      <Button variant="ghost" aria-label={item.name+" 아래로"} disabled={index===rows.length-1} onClick={()=>change(moved(rows,index,1))}>↓</Button>
      <Button variant="outline" onClick={()=>setEditing({direction,parent,item})}>수정</Button>
      <Button variant="outline" onClick={()=>change(rows.map(row=>row.id===item.id ? {...row,active:!row.active} : row))}>{item.active ? "비활성화" : "활성화"}</Button>
      <Button variant="ghost" onClick={()=>setDeleting({parent,item})}>삭제</Button>
    </div>;
  }
  async function update(rows:Category[]) {setError(await persist(rows));}
  return <section className="panel">
    <div className="finance-heading"><h2>분류 관리</h2><Button variant="outline" onClick={onClose}>거래 목록으로</Button></div>
    {error && <p role="alert">{error}</p>}
    {directions.map(direction=>{
      const rows=categories.filter(row=>row.group===direction);
      const change=(next:Item[])=>void update([...categories.filter(row=>row.group!==direction),...next as Category[]]);
      return <section key={direction} className="ledger-category">
        <div className="finance-heading"><h3>{direction} 분류</h3><Button variant="outline" onClick={()=>setEditing({direction})}>대분류 추가</Button></div>
        {rows.map((row,index)=><details className="ledger-category-item" key={row.id}>
          <summary>{row.name}{!row.active && " · 비활성"}</summary>
          {tools(rows,index,change,undefined,direction)}
          <ul className="rows finance-rows">{row.children.map((child,childIndex)=><li key={child.id}>
            <span>{child.name}{!child.active && " · 비활성"}</span>
            {tools(row.children,childIndex,next=>void update(patch(row,next)),row,direction)}
          </li>)}</ul>
          <Button variant="outline" onClick={()=>setEditing({direction,parent:row})}>세부 분류 추가</Button>
        </details>)}
      </section>;
    })}
    {editing && <Editor title={editing.item ? "분류 수정" : "분류 추가"} close={()=>setEditing(null)} submit={async form=>{
      const {direction,parent,item}=editing;
      const draft:Item={id:item?.id ?? crypto.randomUUID(),name:field(form,"name"),active:item?.active ?? true};
      const editList=<T extends Item>(rows:T[],next:T)=>item ? rows.map(row=>row.id===item.id ? next : row) : [...rows,next];
      const rows=parent ? patch(parent,editList(parent.children,draft))
        : editList(categories,{...draft,group:direction,children:categories.find(row=>row.id===item?.id)?.children ?? []});
      const issue=await persist(rows);
      if (!issue) setEditing(null);
      return issue;
    }}><Input name="name" label="분류 이름" value={editing.item?.name} required/></Editor>}
    {deleting && <Editor title="분류 삭제" close={()=>setDeleting(null)} submit={async ()=>{
      const {parent,item}=deleting;
      const rows=parent ? patch(parent,parent.children.filter(row=>row.id!==item.id)) : categories.filter(row=>row.id!==item.id);
      const issue=await persist(rows);
      if (!issue) setDeleting(null);
      return issue;
    }}><p>{deleting.item.name} 분류를 삭제할까요? 연결된 거래는 보존됩니다.</p></Editor>}
  </section>;
}
