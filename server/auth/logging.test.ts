import { afterEach, describe, expect, it, vi } from 'vitest';
import { sdk } from '../_core/sdk';
import { COOKIE_NAME } from '../../shared/const';

vi.mock('../db',()=>({ getUserByOpenId:vi.fn(async()=>undefined),upsertUser:vi.fn() }));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

describe('authentication failure logging',()=>{
 it('does not log an HTTP error containing a session token or customer record',async()=>{
  vi.stubEnv('MANUS_PROJECT_ID','logging-test-project');
  vi.stubEnv('MANUS_JWT_SECRET','local-unit-signing-secret-never-deployed');
  const token=await sdk.createSessionToken('logging-test-user');
  const error=Object.assign(Error('Provider failed'),{config:{data:JSON.stringify({jwtToken:token,email:'fictional-private@example.invalid'})}});
  vi.spyOn(sdk,'getUserInfoWithJwt').mockRejectedValue(error);
  const logged=vi.spyOn(console,'error').mockImplementation(()=>{});
  await expect(sdk.authenticateRequest({headers:{cookie:COOKIE_NAME+'='+token},path:'/api/trpc/auth.me'} as any)).rejects.toThrow('Failed to sync user info');
  expect(logged).toHaveBeenCalledWith('[Auth] Failed to sync user from OAuth');
  const text=JSON.stringify(logged.mock.calls);
  expect(text).not.toContain(token);expect(text).not.toContain('fictional-private@example.invalid');
 });
});
