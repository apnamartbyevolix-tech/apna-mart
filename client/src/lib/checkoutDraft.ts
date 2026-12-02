export type CheckoutDraft = { fulfillmentType:'delivery'|'pickup'; addressId?:number; notes:string; substitution:string };
const prefix='apna-mart-checkout-draft-v1:';
const lifetime=4*60*60*1000;
type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export const checkoutDraftScope=(shopId?:number,townId?:number,zoneId?:number,userId?:number)=>shopId&&townId&&zoneId?`${shopId}:${townId}:${zoneId}:${userId??'guest'}`:'';
export function reconcileCheckoutAddress(current:number|undefined,addresses:readonly {id:number;isDefault:boolean}[]|undefined){
  if(addresses===undefined||addresses.some(address=>address.id===current))return current;
  return addresses.find(address=>address.isDefault)?.id??addresses[0]?.id;
}
export function readCheckoutDraft(scope:string,storage?:DraftStorage,now=Date.now()):CheckoutDraft|null {
  if(!scope)return null;
  try{
    const row=JSON.parse((storage??sessionStorage).getItem(prefix+scope)||'null');
    const value=row?.value;
    if(row?.version!==1||!Number.isFinite(row.expires)||row.expires<=now||row.expires>now+lifetime||!value||!['pickup','delivery'].includes(value.fulfillmentType)||typeof value.notes!=='string'||value.notes.length>2000||typeof value.substitution!=='string'||value.substitution.length>80||value.addressId!==undefined&&(!Number.isSafeInteger(value.addressId)||value.addressId<1))return null;
    return {fulfillmentType:value.fulfillmentType,addressId:value.addressId,notes:value.notes,substitution:value.substitution};
  }catch{return null;}
}
export function writeCheckoutDraft(scope:string,value:CheckoutDraft,storage?:DraftStorage,now=Date.now()){
  if(!scope)return;
  try{(storage??sessionStorage).setItem(prefix+scope,JSON.stringify({version:1,expires:now+lifetime,value}));}catch{/* Mounted checkout remains usable without storage. */}
}
export function clearCheckoutDraft(scope:string,storage?:DraftStorage){try{(storage??sessionStorage).removeItem(prefix+scope);}catch{/* Optional recovery storage. */}}
