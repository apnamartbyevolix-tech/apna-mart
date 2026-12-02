import { describe, expect, it } from 'vitest';
import { catalogueSchema } from './sandbox';
const base={revision:'1.2-sandbox',merchantId:'a46f280c-5342-4c09-bcb4-ac07f0cbdb1d',version:1,live:true,shop:{name:'Fictional shop'},eligibility:{isValid:true,tier:'PRO',expiresAt:'2027-01-01T00:00:00.000Z',marketplaceEnabled:true,currency:'INR'},items:[]};
describe('signed first-publication settings',()=>{
 it('accepts old catalogues and explicit pickup-only publication',()=>{
  expect(catalogueSchema.safeParse(base).success).toBe(true);
  expect(catalogueSchema.parse({...base,shop:{...base.shop,initialFulfillment:{deliveryEnabled:false,pickupEnabled:true}}}).shop.initialFulfillment).toEqual({deliveryEnabled:false,pickupEnabled:true});
 });
 it.each([{deliveryEnabled:false,pickupEnabled:false},{deliveryEnabled:'false',pickupEnabled:true},{deliveryEnabled:true,pickupEnabled:true,charge:500},{}])('rejects invalid fulfillment %j',initialFulfillment=>{
  expect(catalogueSchema.safeParse({...base,shop:{...base.shop,initialFulfillment}}).success).toBe(false);
 });
});
