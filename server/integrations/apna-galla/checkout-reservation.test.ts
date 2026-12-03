import {describe,it,expect,vi} from 'vitest';
import {ApnaTransportError} from './transport';
import {confirmCheckoutReservation} from './sandbox';
describe('customer cart confirmation at the signed stock reservation boundary',()=>{
 it.each([400,409])('maps confirmed ERP rejection %s to a reviewable conflict with no retry',async status=>{const send=vi.fn(async()=>{throw new ApnaTransportError('REJECTED',status===409,status)});await expect(confirmCheckoutReservation(send)).rejects.toMatchObject({code:'CONFLICT'});expect(send).toHaveBeenCalledTimes(1)});
 it.each([401,403])('keeps connection rejection %s fail-closed without exposing credentials',async status=>{const send=vi.fn(async()=>{throw new ApnaTransportError('REJECTED',false,status)});await expect(confirmCheckoutReservation(send)).rejects.toMatchObject({code:'PRECONDITION_FAILED'});expect(send).toHaveBeenCalledTimes(1)});
 it.each(['UNAVAILABLE','INVALID_RESPONSE'] as const)('maps %s to a bounded temporary failure without replaying the financial request',async code=>{const send=vi.fn(async()=>{throw new ApnaTransportError(code,true)});await expect(confirmCheckoutReservation(send)).rejects.toMatchObject({code:'SERVICE_UNAVAILABLE'});expect(send).toHaveBeenCalledTimes(1)});
 it('preserves a confirmed reservation result and unexpected programming errors',async()=>{const confirmed={success:true,reservationId:'fictional-reservation'};expect(await confirmCheckoutReservation(async()=>confirmed)).toBe(confirmed);const bug=new Error('unexpected local failure');await expect(confirmCheckoutReservation(async()=>{throw bug})).rejects.toBe(bug)});
});
