// These labels describe existing states; they do not create a delivery transition.
export function orderStatusLabel(status:string,fulfillmentType?:string){
 const labels:Record<string,string>={placed:'Order received',accepted:'Order acknowledged',preparing:'Preparing your order',ready:fulfillmentType==='pickup'?'Ready for pickup':'Ready for dispatch',out_for_delivery:'Out for delivery',delivered:fulfillmentType==='pickup'?'Collected':'Delivered',cancelled:'Cancelled',rejected:'Not accepted by shop',failed_delivery:'Delivery needs attention'};
 return labels[status]||status.replaceAll('_',' ');
}

export function orderRefreshInterval(state: { status: string; data?: { order: { status: string } } }) {
 const status=state.data?.order.status;
 return state.status!=='error'&&status&&!['delivered','rejected','cancelled','failed_delivery'].includes(status)?10_000:false;
}
