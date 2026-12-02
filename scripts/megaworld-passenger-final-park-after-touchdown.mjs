import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
let h=await fs.readFile(process.argv[2],'utf8');
for(const vehicle of ['pelican','spirit']){
 const marker=`(script continuous pt_${vehicle}_operation`;
 const start=h.indexOf(marker),end=h.indexOf('\n)',start);
 assert.ok(start>=0&&end>start);
 const control=`    (unit_set_enterable_by_player extraction_${vehicle} 1)`;
 let block=h.slice(start,end);
 assert.equal(block.split(control).length,2);
 block=block.replace(control,`    (vehicle_hover extraction_${vehicle} 1)\n${control}`);
 h=h.slice(0,start)+block+h.slice(end);
}
await fs.writeFile(process.argv[3],h);
