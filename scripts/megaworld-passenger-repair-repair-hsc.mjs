import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const [source,out]=process.argv.slice(2);
let h=await fs.readFile(source,'utf8');
for (const [craft,seat] of [['pelican','p-driver'],['spirit','"c_dropship driver"']]) {
  const ship='extraction_'+craft,pilot='pt_'+craft+'_pilot/source_squad';
  const team=craft==='pelican'?'human':'covenant';
  const pattern=new RegExp(`\\(script startup pt_${craft}_initialize\\b[\\s\\S]*?^\\)`,'m');
  assert.match(h,pattern);
  h=h.replace(pattern,`(script startup pt_${craft}_initialize
    (sleep 90)
    (object_create ${ship})
    (unit_set_enterable_by_player ${ship} 0)
    (vehicle_hover ${ship} 0)
    (unit_open ${ship})
    (sleep_until
        (begin
            (if (= (ai_living_count ${pilot}) 0) (ai_place ${pilot}))
            (ai_set_team ${pilot} ${team})
            (object_cannot_take_damage (ai_actors ${pilot}))
            (if (not (vehicle_test_seat_list ${ship} ${seat} (ai_actors ${pilot})))
                (vehicle_load_magic ${ship} ${seat} (ai_actors ${pilot})))
            (vehicle_test_seat_list ${ship} ${seat} (ai_actors ${pilot}))
        )
        30
    )
    (ai_command_list ${pilot} pt_${craft}_hold)
    (set pt_${craft}_initialized 1)
)`);
  h=h.replace(new RegExp(`^    \\(vehicle_hover ${ship} 1\\)\\r?\\n`,'gm'),'');
}
await fs.writeFile(out,h);
