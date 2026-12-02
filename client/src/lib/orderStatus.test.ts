import {it,expect} from 'vitest';
import {orderStatusLabel} from './orderStatus';
it('distinguishes collected pickup from delivery without inventing GPS/ETA',()=>{
 expect(orderStatusLabel('ready','pickup')).toBe('Ready for pickup');
 expect(orderStatusLabel('ready','delivery')).toBe('Ready for dispatch');
 expect(orderStatusLabel('delivered','pickup')).toBe('Collected');
 expect(orderStatusLabel('delivered','delivery')).toBe('Delivered');
 expect(orderStatusLabel('failed_delivery','delivery')).toBe('Delivery needs attention');
 expect(orderStatusLabel('future_state')).toBe('future state');
});
