/** Preserve the original server start time for rentals made before startedAt existed. */
export function rentalTiming<T extends Record<string,any>>(rental:T){
 return {...rental,startedAt:rental.startedAt||rental.createdAt};
}
