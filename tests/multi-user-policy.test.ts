import {test} from "node:test";
import assert from "node:assert/strict";
import {importAllowed,mergePermitted,projectDocuments,resolveMenus,type Grants,type Menu} from "../src/features/access/policy.ts";
import {emptyData} from "../src/features/workspace/data.ts";

const menu=(code:string,parent:string|null=null,enabled=true):Menu=>({code,parent,enabled,name:code,path:"/"+code,icon:code,position:1,new_member:true,note:""});
test("menu policy uses global activation, overrides, group deny, and closed-by-default dependencies",()=>{
  const menus=[menu("finance"),menu("fixed","finance"),menu("accounts","finance"),menu("schedule",null,false),menu("baseball")];
  const grants:Grants[]=[{finance:true,fixed:true,accounts:true,schedule:true},{fixed:false}];
  assert.deepEqual(resolveMenus(menus,{schedule:true},grants).map(row=>row.code),["finance","accounts"]);
  assert.deepEqual(resolveMenus(menus,{schedule:true,fixed:true},grants).map(row=>row.code),["finance","fixed","accounts"]);
  assert.deepEqual(resolveMenus(menus,{accounts:false,fixed:true},grants).map(row=>row.code),["finance"]);
  assert.deepEqual(resolveMenus([menu("baseball","schedule"),menu("schedule","baseball")],{schedule:true,baseball:true},[]),[]);
});
test("shared document permissions remove restricted data from reads and preserve it when permitted fields are saved",()=>{
  const schedule=[{id:"owned",title:"calendar",date:"2026-01-01",amount:0,detail:"",group:"일정"}];
  const finance=[...schedule];
  const current={...emptyData.records,schedule,finance};
  const next={...emptyData.records,schedule:[]};
  const grants=new Set(["schedule"]);
  const docs=projectDocuments({records:{revision:3,value:current},chat:{revision:0,value:[{title:"private"}]}},grants);
  assert.deepEqual(docs,{records:{revision:3,value:{...emptyData.records,schedule}}});
  assert.deepEqual(mergePermitted("records",current,next,grants),{...emptyData.records,finance});
  assert.equal(importAllowed("records",current,grants),false);
  assert.equal(importAllowed("records",next,grants),true);
});
