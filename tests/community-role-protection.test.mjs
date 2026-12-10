import test from "node:test";
import assert from "node:assert/strict";
import {publishRolePanel,togglePanelRole,ROLE_BUTTON} from "../lib/reaction-roles.js";
const guild="100000000000000001",app="100000000000000002",id="100000000000000003",user="100000000000000004",channel="100000000000000005";
const role={id,name:"Noctien / Noctienne",managed:false,permissions:"0"};
test("generic role panel cannot publish community role",async()=>{
 const i={data:{options:[{name:"salon",value:channel},{name:"role1",value:id}],resolved:{roles:{[id]:role}}}};
 const result=await publishRolePanel(i,guild,"test",async()=>{throw Error("unexpected network");});
 assert.match(result,/communautaire de base/);
});
test("generic legacy button cannot change community role",async()=>{
 for(const roles of [[],[id]]){
  let requests=0;
  const i={data:{custom_id:ROLE_BUTTON+id},message:{author:{id:app}},member:{user:{id:user},roles}};
  const result=await togglePanelRole(i,{application:app,guild},"test",async(url,o)=>{requests++;assert.equal(o.method,"GET");return Response.json(role);});
  assert.equal(requests,1);assert.match(result,/plus disponible/);
 }
});
