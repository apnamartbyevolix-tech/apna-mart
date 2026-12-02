import {describe,it,expect} from 'vitest';
import {checkoutDraftScope,readCheckoutDraft,writeCheckoutDraft,clearCheckoutDraft,reconcileCheckoutAddress} from './checkoutDraft';
const storage=()=>{const data=new Map<string,string>();return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};};
describe('checkout choices survive navigation without restoring authority',()=>{
 it('restores choices, but never a quote, confirmation, secret or submitted flag',()=>{const s=storage(),scope=checkoutDraftScope(1,2,3,4);writeCheckoutDraft(scope,{fulfillmentType:'pickup',notes:'Keep dry',substitution:'Call first'},s,100);expect(readCheckoutDraft(scope,s,101)).toEqual({fulfillmentType:'pickup',addressId:undefined,notes:'Keep dry',substitution:'Call first'});});
 it('isolates customers, sellers and areas',()=>{const s=storage();writeCheckoutDraft(checkoutDraftScope(1,2,3,4),{fulfillmentType:'delivery',addressId:5,notes:'Personal',substitution:''},s,100);for(const scope of [checkoutDraftScope(1,2,3,6),checkoutDraftScope(9,2,3,4),checkoutDraftScope(1,2,8,4)])expect(readCheckoutDraft(scope,s,101)).toBeNull();});
 it('rejects expired, malformed and impossible drafts and tolerates unavailable storage',()=>{const s=storage(),value={fulfillmentType:'pickup' as const,notes:'',substitution:''};writeCheckoutDraft('a',value,s,100);expect(readCheckoutDraft('a',s,100+4*60*60*1000)).toBeNull();writeCheckoutDraft('a',{...value,addressId:-1},s,100);expect(readCheckoutDraft('a',s,101)).toBeNull();const blocked={getItem:()=>{throw Error();},setItem:()=>{throw Error();},removeItem:()=>{throw Error();}};expect(readCheckoutDraft('a',blocked)).toBeNull();expect(()=>writeCheckoutDraft('a',value,blocked)).not.toThrow();});
 it('clears only the confirmed checkout draft',()=>{const s=storage(),v={fulfillmentType:'pickup' as const,notes:'',substitution:''};writeCheckoutDraft('a',v,s,100);writeCheckoutDraft('b',v,s,100);clearCheckoutDraft('a',s);expect(readCheckoutDraft('a',s,101)).toBeNull();expect(readCheckoutDraft('b',s,101)).not.toBeNull();});
 it('keeps a restored nondefault address through loading or failure until the actual list arrives',()=>{
  const s=storage();writeCheckoutDraft('saved',{fulfillmentType:'delivery',addressId:8,notes:'Side entrance',substitution:''},s,100);
  let selected=readCheckoutDraft('saved',s,101)?.addressId;
  selected=reconcileCheckoutAddress(selected,undefined);expect(selected).toBe(8);
  selected=reconcileCheckoutAddress(selected,undefined);expect(selected).toBe(8);
  selected=reconcileCheckoutAddress(selected,[{id:5,isDefault:true},{id:8,isDefault:false}]);expect(selected).toBe(8);
 });
 it('uses a current compatible fallback only after the selected address is confirmed missing',()=>{
  expect(reconcileCheckoutAddress(8,[{id:5,isDefault:false},{id:9,isDefault:true}])).toBe(9);
  expect(reconcileCheckoutAddress(8,[{id:5,isDefault:false}])).toBe(5);
  expect(reconcileCheckoutAddress(8,[])).toBeUndefined();
 });
});
