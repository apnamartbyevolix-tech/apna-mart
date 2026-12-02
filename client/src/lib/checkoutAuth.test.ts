import { describe, expect, it } from 'vitest';
import { checkoutRequiresMobile } from './checkoutAuth';

describe('checkout mobile verification entry',()=>{
 it.each([undefined,null,'google','email','erp-managed','standalone-dev-test'])('asks identity %s for OTP',method=>{
  expect(checkoutRequiresMobile(method)).toBe(true);
 });
 it.each(['phone-otp','review-demo'])('keeps supported session %s without another OTP',method=>{
  expect(checkoutRequiresMobile(method)).toBe(false);
 });
 it('allows only the existing explicit local test persona in the development UI',()=>{
  expect(checkoutRequiresMobile('standalone-dev-test',true)).toBe(false);
  expect(checkoutRequiresMobile('google',true)).toBe(true);
 });
});
