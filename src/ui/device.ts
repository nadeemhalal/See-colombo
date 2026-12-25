/** a phone or tablet: the main pointer is a finger */
export const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
