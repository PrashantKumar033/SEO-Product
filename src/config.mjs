import {resolve} from 'node:path';
export const dataDir=resolve(process.env.DATA_DIR || 'data');
export const port=Number(process.env.PORT || 3000);
export const origin=`http://127.0.0.1:${port}`;
export const products=['audit','visibility'];
export const productOf=v=>products.includes(v)?v:'audit';
