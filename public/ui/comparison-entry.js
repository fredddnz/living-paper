import {put,get} from '../store.js';
import {verifyComparison} from '../core/paper-comparison.js';
import {showComparison} from './comparison-reader.js';
import {api} from './public-client.js';

const HEX64=/^[0-9a-f]{64}$/,HEX32=/^[0-9a-f]{32}$/;

export async function rememberComparison(bundle){
const {ok}=await verifyComparison(bundle);
if(!ok)throw new Error('Comparison verification failed');
const suffix=bundle.digest.slice(7);
await put('settings',{id:'comparison-'+suffix,bundle});
return suffix;
}

export async function renderImported(root,suffix){
if(!HEX64.test(suffix)){root.textContent='Invalid comparison identifier.';return;}
const rec=await get('settings','comparison-'+suffix);
if(!rec||!rec.bundle){root.textContent='No saved comparison found for this identifier.';return;}
await showComparison(root,rec.bundle);
}

export async function renderEdition(root,id){
if(!HEX32.test(id)){root.textContent='Edition id must be 32 hex characters.';return;}
try{
const bundle=await api('/api/editions/'+id);
await rememberComparison(bundle);
await showComparison(root,bundle);
}catch(e){
root.textContent='Edition comparison unavailable on this static deployment or server error.';
}
}
