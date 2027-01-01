import path from "node:path";
export function privateCaptureEnv(dir,renderer,level,sceneName,shots,compact){
  return {...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('HALO_'))),
    HALO_DATA_ROOT:dir,HALO_RENDERER:renderer,HALO_CACHE_ROOT:path.join(dir,'cache'),HALO_NO_VSYNC:'1',
    HALO_LOG_ROOT:path.join(dir,'logs'),
    HALO_SAVE_ROOT:path.join(dir,'saves'),
    HALO_CONFIG_FILE:path.join(dir,'config.toml'),
    HALO_HIDDEN_WINDOW:'1',
    HALO_NO_AUDIO:'1',
    HALO_NETWORK_TEST:'local:'+level,
    HALO_NETWORK_TEST_START:'2',
    HALO_TEST_INPUT:'bot:7',
    HALO_EXIT_AFTER:'22',
    HALO_MAX_FPS:compact?'30':'60',
    HALO_FULLSCREEN:'false',
    HALO_WINDOW_SIZE:compact?'640x480':'800x600',
    HALO_NET_ONLINE:'false',
    HALO_NET_PUBLIC_LOBBY:'false',
    HALO_NET_REPORT_HOSTED:'false',
    HALO_NET_REPORT_GAMES:'false',
    HALO_NET_REPORT_EVENTS:'false',
    HALO_NET_ALLOW_UPNP:'false',
    HALO_MAP_TORRENTS:'false',
    HALO_WORKSHOP_MAPS:'false',
    HALO_USAGE_STATS:'false',
    HALO_UPDATE_AUTO:'false',
    HALO_CRASH_REPORTS:'no',
    HALO_DISCORD_REGISTER_LAUNCH:'false',
    HALO_PATHTRACE_SCENE:sceneName,
    HALO_PATHTRACE_TEXTURES:'1',
    HALO_SCREENSHOT_DIR:shots,
    HALO_SCREENSHOT_EVERY:'180',
    HALO_SCREENSHOT_LIMIT:'7'};
}
import { setTimeout as delay } from 'node:timers/promises';

// Run after the Workshop exits, under its existing exclusive QA lease.
export async function walkFittedPassage(context, receipt, engine, maps) {
  const fs = await import('node:fs/promises');
  const {spawn} = await import('node:child_process');
  const {createHash} = await import('node:crypto');
  const {default:assert} = await import('node:assert/strict');
  const {windowsResources,intensivePressure,capturePlan,stopQaProcess} = await import('./native-qa-storage.mjs');
  const dir = context.directory;
  const map = 'bsp_workshop_native_ui';
  const output = receipt.nativeBuild.build.output;
  assert(receipt.complete && receipt.nativeBuild.current && receipt.walkStarts.length===4);
  assert.equal(path.basename(output),map+'.map');
  const relative = path.relative(await fs.realpath(dir),await fs.realpath(output));
  assert(!relative.startsWith('..') && !path.isAbsolute(relative));
  const digest = async file => {
    const h = createHash('sha256');
    for await (const chunk of (await fs.open(file,'r')).createReadStream()) h.update(chunk);
    return h.digest('hex');
  };
  const files = new Map();
  async function copy(src,name) {
    const dest = path.join(dir,name), sha = await digest(src);
    await fs.copyFile(src,dest,fs.constants.COPYFILE_EXCL);
    assert.equal(await digest(dest),sha);
    files.set(dest,sha);
    return sha;
  }
  for(const name of ['maps','maps_ce','logs','cache','saves']) await fs.mkdir(path.join(dir,name));
  const runtime = await copy(path.join(engine,'forerunner.exe'),'forerunner.exe');
  for(const name of ['SDL3.dll','openxr_loader.dll','maps/ui.map']) await copy(path.join(engine,name),name);
  for(const name of ['sounds.map','bitmaps.map','loc.map']) await copy(path.join(maps,name),'maps_ce/'+name);
  const cache = await copy(output,'maps_ce/'+map+'.map');
  const control = path.join(dir,'walk.txt');
  await fs.writeFile(control,'wait\n',{flag:'wx'});
  const env = privateCaptureEnv(dir,'d3d11',map+'@ce:slayer','',path.join(dir,'logs'),true);
  delete env.HALO_PATHTRACE_SCENE;
  delete env.HALO_PATHTRACE_TEXTURES;
  Object.assign(env,{HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',HALO_EXIT_AFTER:'77',
    HALO_SCREENSHOT_EVERY:'90',HALO_SCREENSHOT_LIMIT:'2',HALO_NETWORK_TEST_ITEMS:'1',
    HALO_NETWORK_TEST_ACTORS:'0.5',HALO_VIRTUAL_GAMEPADS:'1',HALO_TEST_INPUT:'follow:'+control});
  await context.beginRendering('large');
  const sample=await windowsResources([dir],context.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<7670)throw Error('Insufficient private game headroom');
  const game=spawn(path.join(dir,'forerunner.exe'),[],{cwd:dir,env,windowsHide:true,timeout:84000});
  let log='',error;
  game.on('error',e=>{error=e;});
  const alive=()=>game.exitCode===null&&game.signalCode===null&&!game.killed&&!error;
  for(const stream of [game.stdout,game.stderr]) stream.on('data',chunk=>{log+=chunk;});
  try {
    await context.trackProcess(game);
    const until=Date.now()+30000;
    const first=/network test: tick \d+ player 0: \(([-\d.]+) ([-\d.]+) [-\d.]+\) h[1-9]/;
    while(alive()&&!first.test(log)&&Date.now()<until)await delay(100);
    if(error)throw error;
    const match=log.match(first);
    assert(match,'No living player sample');
    const start=receipt.walkStarts.find(s=>Math.abs(s.position[0]-Number(match[1]))<.25&&Math.abs(s.position[1]-Number(match[2]))<.25);
    assert(start,'Unexpected spawn');
    const [x,y]=start.position;
    const trip=await driveWorkshopRoute({append:line=>fs.appendFile(control,line),log:()=>log,alive,
      crossingPath:[[x,y,0],[28-x,y,0]]});
    const debug=await fs.readFile(path.join(dir,'logs/debug.txt'),'utf8');
    assert(debug.includes('Custom Edition map '+map+'@ce:')&&log.includes('renderer=bgfx-d3d11'));
    const frame=path.join(dir,'logs/frame00090.bmp'), bmp=await fs.readFile(frame);
    assert.equal(bmp.toString('ascii',0,2),'BM');
    assert.deepEqual([bmp.readInt32LE(18),Math.abs(bmp.readInt32LE(22)),bmp.readUInt16LE(28)],[640,480,32]);
    const colors=new Set(), offset=bmp.readUInt32LE(10);
    for(let j=120;j<360;j+=4)for(let i=100;i<540;i+=4)colors.add(bmp.readUInt32LE(offset+(640*j+i)*4)&0xffffff);
    assert(colors.size>32);
    for(const [file,sha] of files)assert.equal(await digest(file),sha);
    console.log('Fitted passage return',JSON.stringify({runtime,cache,trip,colors:colors.size,frame:await digest(frame)}));
  } catch(e) {
    console.error(log.split(/\r?\n/).filter(l=>/network test: tick|error|failed/i.test(l)).slice(-3));
    throw e;
  } finally {
    if(alive())await stopQaProcess(game);
  }
}


// Read each peer independently. The guest must see the host score a point,
// not merely receive the shortened goal or an end-of-round notification.
export function flagScoreReceipt(output,local,{team,scorer}){
  let start;
  for(const line of output.split(/\r?\n/)){
    const row=line.split('network test: tick ')[1];
    if(!row||!row.includes(' | local '+local+' camera '))continue;
    const players=[...row.matchAll(/player ([01]): \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\/[^|]*? s(-?\d+) k(\d+) d(\d+) f(\d+) t(\d+) m\d+/g)];
    if(players.length!==2)continue;
    const states=players.map(m=>({slot:+m[1],health:+m[5],score:+m[6],kills:+m[7],deaths:+m[8],team:+m[10]})).sort((a,b)=>a.slot-b.slot);
    if(states.some((p,i)=>p.slot!==i||p.team!==(i===scorer?team:1-team)||!(p.health>0)||p.kills||p.deaths))
      throw Error('Unexpected CTF teams or casualties '+row);
    const tick=parseInt(row,10);
    const scores=states.map(p=>p.score);
    if(scores[0]===0&&scores[1]===0&&row.includes(' | playing to 1 |'))start??=tick;
    if(start&&tick>start&&scores[scorer]===1&&scores[1-scorer]===0&&row.includes(' | game over to 1 |'))
      return {local,start,tick,scores,teams:states.map(p=>p.team)};
  }
}

// Follow the compiled objectives using ordinary movement. Only a private QA
// process reads these keys. A proximity check alone cannot prove a capture.
export async function captureWorkshopFlag({append,log,alive,flags,paired=false}){
  const until=performance.now()+65000;
  let offset=0,body,scorer,team,flag,taken,first,last,carry,selected=false;
  const identities=new Map(),loose=new Map(),recent=[];
  const fail=message=>Error(message+' '+JSON.stringify({first,body,team,flag,taken,carry,flags,recent}));
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  try{
    while(alive()&&performance.now()<until){
      const text=log(),end=text.lastIndexOf('\n')+1;
      const lines=text.slice(offset,end).split(/\r?\n/);
      offset=end;
      for(const line of lines){
        const row=line.split('network test: ')[1];
        if(!row)continue;
        const [kind,time,id,value,y,z,parent,,tag]=row.split(' ');
        const tick=Number(time);
        if(kind==='game'){
          if(first)throw fail('Unexpected restart');
          selected=row.trim()==='game 1, ctf';
        }
        if(kind==='cheat:')throw fail('Unexpected position override');
        if(kind==='body')identities.set(+id,{tick,value});
        if(kind==='item'&&/(?:^|[\\/])flag$/i.test(tag)){
          if(+parent===-1&&!first)loose.set(id,[+value,+y,+z]);
          if(body&&id===flag&&+parent===(parseInt(body,16)&65535)&&tick>=first.tick) taken??=tick;
        }
        if(kind!=='tick')continue;
        const local=Number(row.match(/\| local ([01]) camera /)?.[1]);
        const identity=identities.get(local);
        const player=row.split(' player '+local+': ')[1]?.split(/ player | \|/)[0]??'';
        const pose=player.match(/^\(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\/[\d.]+/);
        const stats=player.match(/ s([01]) k0 d0 f0 t([01]) m\d+(?: \||$)/);
        const yaw=Number(player.match(/\ba(-?\d+)\//)?.[1])*Math.PI/180;
        if(!first&&(!pose||!stats||!identity))continue;
        if(!selected||!stats||!pose||!(+pose[4]>0)||!Number.isFinite(yaw)||identity?.tick!==tick||
          !/^[\da-f]{8}$/i.test(identity.value)||identity.value==='ffffffff'||row.includes(' riding')||
          row.includes(' player 1:')!==paired||(scorer!=null&&scorer!==local)||!row.includes(') respawn 0 |'))
          throw fail('Unexpected CTF state '+row);
        const position=pose.slice(1,4).map(Number),score=+stats[1];
        scorer??=local;team??=+stats[2];body??=identity.value;
        const home=flags[team],away=flags[1-team];
        const sample={tick,position,score,yaw};
        recent.push(sample);if(recent.length>5)recent.shift();
        if(!first){
          const enemy=[...loose].filter(([,p])=>distance(p,away)<.35);
          if(enemy.length!==1||![...loose.values()].some(p=>distance(p,home)<.35)){
            if(tick<=90)continue;
            throw fail('Expected both flags at their compiled bases '+JSON.stringify([...loose]));
          }
          flag=enemy[0][0];first=sample;
          if(score||distance(position,home)>3||distance(home,away)<4)throw fail('Invalid starting formation');
        }
        if(body!==identity.value||team!==+stats[2]||last&&(tick<=last.tick||tick-last.tick>45||distance(last.position,position)>4))
          throw fail('Player continuity lost');
        last=sample;
        if(taken&&tick>=taken&&distance(position,away)<2)carry??=sample;
        if(score===1&&row.includes(' | game over to 1 |')){
          if(!carry||tick<=carry.tick||distance(position,home)>2)throw fail('Missing carried return');
          return {team,scorer,body,flag,first,taken,carry,finish:sample};
        }
        if(!row.includes(' | playing to 1 |'))throw fail('Unexpected match goal '+row);
        const target=taken?home:away;
        const dx=target[0]-position[0],dy=target[1]-position[1];
        const sector=Math.round((Math.atan2(dy,dx)-yaw)*4/Math.PI);
        const key=['W','W+A','A','S+A','S','S+D','D','W+D'][(sector%8+8)%8];
        const range=distance(target,position);
        if(range<.12){await append('wait\n');continue;}
        await append('hold:'+key+'\n');
        if(range<2.7){
          await delay(Math.min(800,Math.max(120,range*350)));
          await append('wait\n');
        }
      }
      await delay(45);
    }
    throw fail('No capture within the private session');
  }finally{if(alive())await append('wait\n');}
}

// Walk the empty-arena fixture. Check actual native time on hill and a
// discontinuity from each entrance to its own destination on the same life.
export async function walkKingGroups({append,log,alive,groups}){
  const rows=groups.rows;
  const hill=rows.filter(r=>r.type===8&&r.usage===0);
  const gates=[0,1].map(channel=>{
    const endpoint=type=>rows.find(r=>r.type===type&&r.usage===channel).position;
    return {channel,entry:endpoint(6),exit:endpoint(7)};
  });
  const inside=([x,y])=>[x,y].every((v,i)=>v>Math.min(...hill.map(h=>h.position[i]))&&v<Math.max(...hill.map(h=>h.position[i])));
  const target=[0,1.6];
  if(!inside(target)||hill.length!==4)throw Error('Missing the fixed hill around the scoring point');
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const until=performance.now()+65000;
  const recent=[],links=[];
  let offset=0,unit,body,last,stationary,score,selected=false;
  const fail=why=>Error(why+' '+JSON.stringify({body,score,links,recent}));
  try{
    while(alive()&&performance.now()<until){
      const text=log(),end=text.lastIndexOf('\n')+1;
      const lines=text.slice(offset,end).split(/\r?\n/);
      offset=end;
      for(const line of lines){
        const row=line.split('network test: ')[1];
        if(!row)continue;
        if(row.startsWith('game ')){
          if(body)throw fail('Unexpected restart');
          selected=row.trim()==='game 1, king';
        }
        if(row.startsWith('cheat:'))throw fail('Position overridden');
        if(row.startsWith('body ')){
          const [,t,id,value]=row.split(' ');
          if(id==='0')unit={tick:+t,value};
        }
        if(!row.startsWith('tick '))continue;
        const player=row.match(/^tick (\d+) player 0: \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\/.*? a(-?\d+)\/.*? s(\d+) k0 d0 f0 /);
        if(!player&&!body)continue;
        if(!player||!selected||!unit||unit.tick!==+player[1]||!(+player[5]>0)||row.includes(' player 1:')||
          !row.includes(' | local 0 camera ')||!row.includes(') respawn 0 |')||!row.includes(' | playing to '))
          throw fail('Missing King player '+row);
        body??=unit.value;
        const tick=+player[1],position=player.slice(2,5).map(Number),yaw=+player[6],points=+player[7];
        const sample={tick,position,yaw,points};
        recent.push(sample);if(recent.length>5)recent.shift();
        if(unit.value!==body||!/^[a-f0-9]{8}$/i.test(body)||body==='ffffffff'||Math.abs(position[2])>.5||
          last&&(tick-last.tick>45||tick<=last.tick||points<last.points))throw fail('Lost continuity');
        if(!score&&distance(position,target)<.55&&inside(position)){
          if(stationary&&distance(position,stationary.position)<.05&&points>stationary.points)
            score={from:stationary,to:sample};
          else stationary=sample;
          last=sample;
          await append('wait\n');continue;
        }
        const gate=gates[links.length];
        if(score&&last&&distance(last.position,gate.entry)<2.4&&distance(position,gate.exit)<1.9&&
           position[0]-last.position[0]>3&&Math.abs(position[1]-last.position[1])<3){
          const turn=gate.channel===1?90:0;
          if(Math.abs(Math.sin((yaw-last.yaw-turn)*Math.PI/360))>.03)throw fail('Exit heading mismatch');
          links.push({channel:gate.channel,from:last,to:sample});
          if(links.length===2)return {body,score,links};
        }
        last=sample;
        // First approach along the Y axis to avoid passing through an entrance
        // before the scoring sample. Turn toward the next entrance after arrival.
        const destination=score?gates[links.length].entry:
          position[1]<-.5&&Math.abs(position[0])>2?[position[0],target[1]]:target;
        const [dx,dy]=destination.map((v,i)=>v-position[i]);
        const sector=Math.round((Math.atan2(dy,dx)-yaw*Math.PI/180)*4/Math.PI);
        const key=['W','W+A','A','S+A','S','S+D','D','W+D'][(sector%8+8)%8];
        await append('hold:'+key+'\n');
        const range=Math.hypot(dx,dy);
        if(range<2.7){
          await delay(Math.min(780,Math.max(100,range*350)));
          await append('wait\n');
        }
      }
      await delay(45);
    }
    throw fail('King and teleporter walk did not finish');
  }finally{if(alive())await append('wait\n');}
}

// A straight fitted terrain connection, in actual map coordinates. The
// rehearsal's first point is just inside its mouth and faces the second.
function crossingController(send, points) {
  const [a, b] = points;
  const dx=b[0]-a[0], dy=b[1]-a[1], length=Math.hypot(dx,dy);
  if(points.length!==2||!(length>6&&length<=58))throw Error('Choose a straight walk within the private input budget.');
  const samples=[];
  let turn, middleOut, middleBack, returning=false;
  return async function walk({tick,body,position,health,shield,riding}){
    const [x,y,z]=position, u=x-a[0], v=y-a[1];
    const along=(u*dx+v*dy)/length, lateral=(u*dy-v*dx)/length;
    const height=a[2]+(b[2]-a[2])*(along/length);
    const current={tick,position,along,health,shield};
    const previous=samples.at(-1);
    samples.push(current);
    const fail=reason=>new Error('Crossing '+reason+' '+JSON.stringify({body,points,turn,recent:samples.slice(-5)}));
    if(riding||!Number.isSafeInteger(tick)||![...position,health,shield].every(Number.isFinite)
        ||Math.abs(lateral)>.55||Math.abs(height-z)>.42||along < -2.5||along>length+2.5)throw fail('outside the walking lane');
    if(!previous){
      if(Math.abs(along)>.25)throw fail('did not start at the chosen end');
    }else{
      const dt=tick-previous.tick;
      if(dt<=0||dt>45||Math.floor(tick/30)!==Math.floor(previous.tick/30)+1||
          Math.abs(along-previous.along)>dt*.1+.25||Math.abs(z-previous.position[2])>.75)
        throw fail('discontinuous movement');
    }
    if(Math.abs(along-length/2)<1.8){
      if(returning)middleBack??=current;
      else if(!turn)middleOut??=current;
    }
    if(!turn && along>=length-.5){
      if(!middleOut)throw fail('no observation at the join on the way out');
      turn=current;
      console.log('Reached the far landing',JSON.stringify({body,turn,length}));
    }
    if(turn)returning=true;
    if(returning&&along<=.45){
      if(!middleBack)throw fail('no observation at the join on the way back');
      return {body,length,samples:samples.length,first:samples[0],middleOut,turn,middleBack,last:current,returned:true};
    }
    const key=returning?'hold:S':'hold:W';
    await send(key,key);
  };
}

// Forerunner port/linux/game/network_test.c reports the parent vehicle's
// position while riding. Measure that position in the authored road frame.
function crossingDriver(send, points) {
  if (!Array.isArray(points) || points.length !== 2 ||
      !points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))
    throw Error('Choose two XYZ endpoints for the Warthog crossing.');
  const [a, b] = points;
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (!(length > 6 && length <= 58)) throw Error('Choose a straight drive within the private crossing budget.');
  const project = ([x, y]) => ({
    along: ((x-a[0])*dx + (y-a[1])*dy) / length,
    left: ((y-a[1])*dx - (x-a[0])*dy) / length,
  });
  const path = [];
  let start, previousTick, middleOut, middleBack, turn;
  const fail = reason => new Error('Warthog crossing ' + reason + ' ' +
    JSON.stringify({points, start, turn, recent:path.slice(-4)}));
  function observe(tick, position) {
    const pose = project(position);
    if (!Number.isSafeInteger(tick) || !position.every(Number.isFinite))
      throw fail('invalid driving sample at tick ' + tick);
    if (previousTick != null && (tick <= previousTick || tick-previousTick > 45 ||
        Math.floor(tick/30) !== Math.floor(previousTick/30)+1)) throw fail('missing sample at tick ' + tick);
    previousTick = tick;
    if (!start) {
      start = {tick, position, ...pose};
      if (Math.abs(pose.along-.07) > .35 || Math.abs(pose.left-2.26) > .35 || Math.abs(position[2]-a[2]) > 1.5)
        throw fail('unexpected driver approach');
    }
    return pose;
  }
  async function drive({tick, position, along, left, health, shield, body, vehicle, tag}) {
    const last = path.at(-1), current = {tick, position, along, left, health, shield};
    path.push(current);
    const height = a[2] + (b[2]-a[2])*Math.max(0, Math.min(1, along/length));
    if (Math.abs(left) >= 2 || Math.abs(position[2]-height) > 1.5 || along < -7 || along > length+8)
      throw fail('left the road');
    if (!last) {
      if (Math.hypot(along,left) > 1) throw fail('unexpected parked position');
    } else {
      const delta = along-last.along;
      if (Math.hypot(delta,left-last.left) > Math.min(10,(tick-last.tick)/3+.25) ||
          Math.abs(position[2]-last.position[2]) > 1.5) throw fail('discontinuous motion');
      // Retain actual observations, never an interpolated midpoint.
      const distance = sample => Math.abs(sample.along-length/2);
      if (distance(current) <= Math.min(5,length/4)) {
        if (!turn && delta > 0 && (!middleOut || distance(current)<distance(middleOut))) middleOut=current;
        if (turn && delta < 0 && (!middleBack || distance(current)<distance(middleBack))) middleBack=current;
      }
      if (!turn && along >= length-1) {
        if (!middleOut) throw fail('missed outbound midpoint');
        turn=current;
        return send('wait');
      }
      if (turn && along > turn.along) turn=current;
      if (turn && along <= 1) {
        if (!middleBack || middleBack.tick <= turn.tick || !tag) throw fail('missing return midpoint or Warthog tag');
        return {returned:true,body,vehicle,seat:0,tag,length,samples:path.length,start,
          first:path[0],middleOut,turn,middleBack,last:current};
      }
      // Allow one observation interval plus half an interval of coast.
      // Approach the landing in short pulses instead of accelerating again
      // across the end of the road after a coast sample.
      const remaining = turn ? along : length-along;
      const advance = turn ? -delta : delta;
      if (advance > 2 && remaining <= advance * 1.5) return send('wait');
      if (remaining <= 3) return send(turn ? 'hold:S' : 'hold:W', 'wait');
    }
    const key = turn ? 'hold:S' : 'hold:W';
    await send(key,key);
  }
  return {observe, drive};
}

// The CE hill has a flat approach at X=-5, a crest at X=0 and a flat
// turnaround beyond X=5. The cave has a raised floor between X=-6 and X=6,
// with steps out to ±8. Native player telemetry is sampled once a second.
function terrainController(send, cave) {
  const path = [], crossings = [];
  const inside = { out: [], back: [] };
  let returning = false, turn;
  return async function walk({ tick, body, position, health, shield, riding }) {
    const previous = path.at(-1);
    const current = { tick, position, health, shield };
    const [x, y, z] = position;
    path.push(current);
    const fail = reason => new Error((cave ? 'Cave' : 'Terrain') + ' traversal ' + reason + ' ' +
      JSON.stringify({ body, turn, crossings, recent: path.slice(-5) }));
    if (riding || !Number.isSafeInteger(tick) || ![...position, health, shield].every(Number.isFinite) ||
        Math.abs(y) > 2 || z < -.02 || z > (cave ? .42 : .95)) throw fail('left the walking lane');
    if (!previous) {
      if (Math.abs(x + (cave ? 10 : 5)) > .25 || z > .15 ||
          (cave && ![-1.5, -.5, .5, 1.5].some(lane => Math.abs(y - lane) <= .25)))
        throw fail('unexpected start');
    } else {
      const dt = tick - previous.tick;
      const [px, py, pz] = previous.position;
      if (dt <= 0 || dt > 45 || Math.hypot(x - px, y - py) > dt * .1 + .2 ||
          Math.abs(y - path[0].position[1]) > .35 || Math.abs(z - pz) > (cave ? .35 : .7))
        throw fail('discontinuous walk');
      const sign = returning ? -1 : 1;
      if (cave) {
        if (health < previous.health || shield < previous.shield) throw fail('player took damage');
        // Allow a little momentum beyond the reversal, never a second pass through a mouth.
        if (previous !== turn && (x - px) * sign < -.1) throw fail('reversed outside the turnaround');
        const direction = returning ? 'back' : 'out';
        const elevated = inside[direction];
        if (Math.abs(x) < 5.9) {
          if (z < .18 || z > .36) throw fail('missing raised cave floor');
          if (!elevated.length || Math.abs(x - elevated.at(-1).position[0]) >= .5) elevated.push(current);
        }
        for (const plane of [-6, 6]) {
          if ((px - plane) * sign > 0 || (x - plane) * sign <= 0) continue;
          const nearest = Math.abs(px - plane) < Math.abs(x - plane) ? previous : current;
          if (plane !== [-6, 6, 6, -6][crossings.length] || Math.abs(nearest.position[0] - plane) > 1.8 ||
              (sign > 0 ? crossings.length >= 2 : crossings.length < 2))
            throw fail('missed a cave mouth');
          if (plane * sign > 0 && (elevated.length < 3 || elevated[0].position[0] * sign >= 0 ||
              elevated.at(-1).position[0] * sign <= 0)) throw fail('insufficient live samples inside the cave');
          crossings.push({ x: plane, direction, before: previous, after: current, nearest });
        }
      } else if (px * sign <= 0 && x * sign > 0) {
        const nearest = Math.abs(px) < Math.abs(x) ? previous : current;
        if (crossings.length !== Number(returning) || Math.abs(nearest.position[0]) > 1.8 ||
            nearest.position[2] < .35 || Math.min(z, pz) < .1)
          throw fail('missing elevated samples across the ridge');
        crossings.push({ x: 0, direction: returning ? 'back' : 'out', before: previous, after: current, nearest });
      }
    }
    if (!returning && x >= (cave ? 9 : 5)) {
      if (crossings.length !== (cave ? 2 : 1) || z > (cave ? .1 : .2)) throw fail('missing descent to east floor');
      returning = true;
      turn = current;
    }
    if (returning && x <= (cave ? -9 : -3)) {
      if (cave) {
        if (crossings.length !== 4 || z > .1) throw fail('missing descent to west floor');
        return { cave: true, body, first: path[0], turn, last: current, crossings, inside, samples: path.length, path };
      }
      if (crossings.length !== 2 || z >= crossings[1].nearest.position[2] - .08)
        throw fail('missing descent to west tile');
      return { terrain: true, body, first: path[0], turn, last: current, crossings, samples: path.length, path };
    }
    const key = returning ? 'hold:S' : 'hold:W';
    await send(key, key);
  };
}

// The arched branch leaves Room B at (28, 6), turns at (28, 22) and
// enters Room C at (44, 22). Verify physical transit with live samples
// either side of the fitted cuts, not just endpoint proximity.
function branchController(send,inset) {
  const samples = [], outbound = [], walking = [];
  const north = { axis: 1, plane: 6+inset, center: 28 };
  const east = { axis: 0, plane: 44-inset, center: 22 };
  let last, seated, phase = 'north', parkTick, exitTick, walkStart, drive;
  let attempts = 0;
  const fail = why => new Error('Workshop branch ' + why + ' ' +
    JSON.stringify({phase, outbound, walking, recent:samples.slice(-7)}));
  const delta = angle => ((angle % 360 + 540) % 360) - 180;
  function cross(portal, sign, history, current) {
    if (!last) return;
    const {axis, plane, center} = portal;
    const a = last.position, b = current.position;
    if (sign * (a[axis] - plane) > 0 || sign * (b[axis] - plane) <= 0) return;
    const mix = (plane - a[axis]) / (b[axis] - a[axis]);
    const offset = a[1-axis] + mix * (b[1-axis] - a[1-axis]) - center;
    if (Math.abs(offset) >= 5) throw fail('crossed outside opening');
    history.push({axis, plane, sign, before:last, after:current});
  }
  return async function advance({row, tick, body, position, seat, riding, items}) {
    const look = Number(row.match(/\bl(-?\d+)\/-?\d+/)?.[1]);
    const [x,y,z] = position;
    const current = {tick,position,look};
    samples.push(current);
    if (![...position,look].every(Number.isFinite) || z < -.02 || z > 2) throw fail('invalid pose');
    const travel = last ? Math.hypot(x-last.position[0],y-last.position[1]) : 0;
    if (last && (tick<=last.tick || tick-last.tick>45 || travel>10)) throw fail('discontinuous motion');
    if (phase === 'exit' && !riding) {
      if (tick<=exitTick || x<=44) throw fail('did not dismount in Room C');
      phase='west';
      walkStart=current;
      last=null;
    }
    if (!walkStart) {
      if (!riding || seat?.tick!==tick || seat.index!==0) throw fail('not the driver');
      if (!seated) {
        if (Math.abs(x-28)>1 || Math.abs(y)>1) throw fail('vehicle start');
        seated=seat.id;
      }
      if (seated!==seat.id) throw fail('vehicle changed');
      if (outbound.length<2) cross([north,east][outbound.length],1,outbound,current);
    } else {
      if (riding || seat?.tick===tick || (last && travel>4)) throw fail('lost pedestrian');
      if (walking.length<4) cross([east,north,north,east][walking.length], walking.length<2?-1:1,walking,current);
    }
    last=current;
    const hold = key => send('hold:'+key,'hold:'+key);
    function steer(degrees) {
      // Relative mouse input, sensitivity 1. Only the test session receives it.
      if (++attempts>10) throw fail('driver could not steer');
      return send('aim:'+Math.round(delta(look-degrees)*Math.PI/(180*.0022))+':0','wait');
    }
    if (phase==='north') {
      if (outbound.length===1 && y>=12) {
        phase='east';
        return steer(0);
      }
      if (Math.abs(delta(look-90))>4) return steer(90);
      return hold('W');
    }
    if (phase==='east') {
      if (outbound.length===2 && x>=45) {
        phase='park';
        parkTick=tick;
        return send('wait');
      }
      if (y>26.7 || (x>33 && y<17)) throw fail('left the turn');
      const yaw=Math.max(-20,Math.min(20,(22-y)*4));
      if (Math.abs(delta(look))>30) return steer(0);
      if (x>31 && x<42 && Math.abs(delta(look-yaw))>7) return steer(yaw);
      return hold('W');
    }
    if (phase==='park') {
      if (tick-parkTick<60 || travel>.4) return;
      const tag=items.get(parseInt(seated,16)&0xffff);
      if (!tag || x<44) throw fail('parked vehicle identity');
      drive={body,vehicle:seated,seat:0,tag,first:samples[0],last:current,crossings:outbound,samples:samples.length};
      console.log('Arched turn driven',JSON.stringify(drive));
      phase='exit';
      exitTick=tick;
      return send('hold:E');
    }
    if (phase==='exit') {
      if (tick-exitTick>150) throw fail('driver could not dismount');
      return;
    }
    // Follow the road back on foot and through both openings again.
    // The dismount direction depends on the final vehicle pose.
    if (phase==='west' && x<=29) phase='south';
    if (phase==='south' && y<=4) {
      if (walking.length!==2) throw fail('missed return openings');
      phase='backNorth';
    }
    if (phase==='backNorth' && y>=21) phase='backEast';
    if (phase==='backEast' && x>=45) {
      if (walking.length!==4) throw fail('missed outward openings');
      return {...drive,onFoot:{body,first:walkStart,last:current,crossings:walking,
        samples:samples.length-samples.indexOf(walkStart)}};
    }
    const [tx,ty] = {west:[28,22],south:[28,2],backNorth:[28,22],backEast:[47,22]}[phase];
    // Center in the lane before passing a jamb. Keys are relative to camera yaw.
    const horizontal=phase==='west'||phase==='backEast';
    const dx=horizontal?tx-x:Math.abs(28-x)>1.4?28-x:0;
    const dy=horizontal?(Math.abs(22-y)>1.4?22-y:0):ty-y;
    const direction=Math.atan2(dy,dx)*180/Math.PI;
    const keys=['W','W+A','A','A+S','S','S+D','D','D+W'];
    return hold(keys[(Math.round(delta(direction-look)/45)+8)%8]);
  };
}

// Forerunner follow: each newline replaces the active sequence. One token
// lasts one second. Use short renewable holds so stalled telemetry cuts power.
export async function driveWorkshopRoute({ append, log, alive, expectedWarthog, branch = false, branchInset = 11/8, terrain = false, cave = false, crossingPath, crossingVehicle = false }) {
  if ([terrain, branch, cave, crossingPath].filter(Boolean).length > 1) throw Error('Choose one Workshop route.');
  const deadline = performance.now() + (terrain ? 48000 : branch ? 120000 : 72000);
  const send = async (...keys) => { await append(keys.join(' ') + '\n'); };
  const advance = branch && branchController(send,branchInset);
  const road = crossingVehicle && crossingDriver(send, crossingPath);
  const walk = crossingPath ? !road && crossingController(send, crossingPath) : (terrain || cave) && terrainController(send, cave);
  const crossings = [];
  let drive, parkTick, exitTick;
  const items = new Map();
  let offset = 0, phase = 'approach', samples = 0, body, vehicle, tag;
  let unit, seat, boarding, first, last, turn, startTick, coastTick, driving;
  const failure = reason => new Error('Workshop drive ' + reason + ' ' +
    JSON.stringify({ phase, body, vehicle, tag, first, turn, last, boarding, drive }));
  try {
    while (alive() && performance.now() < deadline) {
      const text = log();
      const end = text.lastIndexOf('\n') + 1;
      const lines = text.slice(offset, end).split(/\r?\n/);
      offset = end;
      for (const line of lines) {
        const row = line.split('network test: ')[1];
        if (!row) continue;
        const fields = row.split(' ');
        const tick = Number(fields[1]);
        if (crossingPath && body && (fields[0]==='game' || fields[0]==='cheat:'))
          throw failure('round restarted or position overridden');
        // Native order is player, seat, tick, items, count. Never borrow a
        // vehicle tag from an earlier snapshot of a recycled object slot.
        if (driving && ['tick','item','items','wreck'].includes(fields[0])) {
          if (tick!==driving.tick||fields[0]==='tick') throw failure('incomplete vehicle snapshot');
          if (fields[0]==='wreck'&&fields[2]==='unit'&&fields[3]===vehicle) throw failure('destroyed vehicle');
          if (fields[0]==='item') {
            const slot=Number(fields[2]);
            if(!Number.isSafeInteger(slot)||driving.slots.has(slot))throw failure('duplicate or invalid item');
            driving.slots.add(slot);
            if(slot===(parseInt(vehicle,16)&0xffff)) {
              const path=fields.slice(8).join(' ').replaceAll('\\','/').toLowerCase();
              if (!/^vehicles\/warthog\/(?:mp_)?warthog$/.test(path) || (tag&&tag!==path) ||
                  !driving.position.every((p,i)=>Math.abs(p-Number(fields[3+i]))<=.006))
                throw failure('vehicle tag or position mismatch');
              driving.tag=path;
            }
          } else if (fields[0]==='items') {
            if (!driving.tag||driving.slots.size!==Number(fields[2]))throw failure('missing occupied Warthog');
            tag=driving.tag;
            const trip=await road.drive(driving);
            driving=undefined;
            if (trip) return trip;
          }
          continue;
        }
        if (fields[0] === 'item') {
          const path = fields[8]?.replaceAll('\\', '/').toLowerCase();
          if (expectedWarthog ? path === expectedWarthog : /^vehicles\/warthog\/(?:mp_)?warthog$/.test(path)) items.set(Number(fields[2]), path);
        }
        if (fields[2] === '0') {
          if (cave && fields[0] === 'seated') throw failure('seated during cave walk');
          if (crossingPath && (fields[0]==='body'||fields[0]==='seated')) {
            const lastSeen=fields[0]==='body'?unit:seat;
            if (lastSeen?.tick===tick || !/^[\da-f]{8}$/i.test(fields[3]) || fields[3].toLowerCase()==='ffffffff' ||
                (fields[0]==='seated' && fields[4]!=='seat'))
              throw failure('invalid or duplicate player or seat identity');
          }
          if (fields[0] === 'body') unit = { tick, id: fields[3] };
          if (fields[0] === 'seated') seat = { tick, id: fields[3], index: Number(fields[5]) };
          if (fields[0] === 'boarding') boarding = row.slice(0, 185);
        }
        if (fields[0] !== 'tick') continue;
        startTick ??= tick;
        if (tick - startTick > (terrain ? 1200 : branch ? 3500 : 2050)) throw failure('tick budget reached');
        const player = row.match(/player 0: \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\/([\d.]+)( riding)?/);
        if (!player || !(Number(player[4]) > 0) || unit?.tick !== tick) {
          if (body) throw failure('lost player or body telemetry');
          continue;
        }
        const position = player.slice(1, 4).map(Number);
        const [x, y, z] = position;
        const riding = !!player[6];
        if (crossingPath && (!row.startsWith('tick '+tick+' player 0: (') ||
            !/ k\d+ d0 f/.test(row) || row.includes(' player ',row.indexOf(' player ')+1) ||
            !row.includes(' | playing to ') || !row.includes(' | local 0 camera (') ||
            !row.includes(') respawn 0 | ') || !row.includes(' | host_tick ')))
          throw failure('invalid solo player or respawn at tick '+tick);
        const pose = road && road.observe(tick,position);
        if (walk) {
          phase = crossingPath ? 'crossing' : cave ? 'cave' : 'terrain';
          body ??= unit.id;
          if (!body || unit.id !== body) throw failure('changed player body');
          const trip = await walk({ tick, body, position, health: Number(player[4]), shield: Number(player[5]),
            riding: riding || seat?.tick === tick });
          if (trip) return trip;
          continue;
        }
        if (phase === 'approach') {
          if (riding) throw failure('started seated');
          body = unit.id;
          console.log('Workshop player start', JSON.stringify({ tick, body, position, boarding }));
          await send('hold:D', 'hold:E', 'hold:E');
          phase = 'boarding';
          continue;
        }
        if (unit.id !== body) throw failure('changed player body');
        if (phase === 'boarding' && !riding) {
          if (tick - startTick > 210) throw failure('could not board at ' + position);
          if (tick - startTick === 120 && (road ? pose.left > 1 : branch ? x < 27 : y > 1)) await send('hold:D', 'hold:E');
          continue;
        }
        if (advance) {
          phase = 'branch';
          const trip = await advance({row,tick,body,position,seat,riding,items});
          if (trip?.onFoot) return trip;
          continue;
        }
        if (phase === 'exit' && !riding) {
          if (tick <= exitTick || x >= 8) throw failure('exit outside first room');
          phase = 'walk';
          first = turn = last = undefined;
          samples = 0;
          crossings.length = 0;
        }
        const walking = drive && phase !== 'park' && phase !== 'exit';
        if (walking) {
          if (riding || seat?.tick === tick) throw failure('unexpectedly seated while walking');
        } else {
          if (!riding || seat?.tick !== tick || seat.index !== 0) throw failure('lost driver seat');
          vehicle ??= seat.id;
          if (seat.id !== vehicle) throw failure('changed vehicle');
          if (!road) tag ??= items.get(parseInt(vehicle, 16) & 0xffff);
        }
        if (road) {
          phase = 'crossing';
          last = {tick,position,...pose};
          if (body.slice(-4).toLowerCase()===vehicle.slice(-4).toLowerCase())
            throw failure('invalid player or vehicle identity');
          driving = {...last,body,vehicle,slots:new Set(),health:Number(player[4]),shield:Number(player[5])};
          continue;
        }
        if (phase === 'park') {
          if (tick - parkTick >= 60) {
            phase = 'exit';
            exitTick = tick;
            await send('hold:E');
          }
          continue;
        }
        if (phase === 'exit') {
          if (tick - exitTick > 150) throw failure('could not leave the driver seat');
          continue;
        }
        if (!position.every(Number.isFinite) || Math.abs(y) >= 2 || z < -0.01 || z > 2)
          throw failure('left the lane at ' + position);
        const current = { tick, position };
        if (!first) {
          if (x >= 8 || (!walking && Math.abs(x - 5) > 1)) throw failure('unexpected starting point ' + position);
          first = turn = current;
          phase = 'out';
        } else {
          if (tick <= last.tick || tick - last.tick > 45) throw failure('discontinuous samples');
          if (x > turn.position[0]) turn = current;
          const portal = [8, 20, 20, 8][crossings.length];
          const sign = crossings.length < 2 ? 1 : -1;
          const previous = last.position[0];
          if ((previous - portal) * sign <= 0 && (x - portal) * sign > 0) {
            if ((x - previous) * sign > 10) throw failure('implausible crossing');
            crossings.push({ x: portal, direction: sign > 0 ? 'out' : 'back', before: last,
              after: current, nearest: Math.abs(previous - portal) < Math.abs(x - portal) ? last : current });
          }
        }
        samples++;
        last = current;
        if (phase === 'out' && x >= 21) {
          phase = 'coast';
          coastTick = tick;
          await send('wait');
          continue;
        }
        if (phase === 'coast' && tick > coastTick) phase = 'back';
        if (phase === 'back' && x <= 7) {
          if (crossings.length !== 4 || !tag) throw failure('missing crossing or Warthog identity');
          if (walking) return { ...drive, onFoot: { body, first, turn, last, crossings, samples } };
          drive = { body, vehicle, seat: 0, tag, first, turn, last, crossings: [...crossings], samples };
          console.log('Driver return verified', JSON.stringify(drive));
          phase = 'park';
          parkTick = tick;
          await send('wait');
          continue;
        }
        const key = phase === 'back' ? 'hold:S' : 'hold:W';
        await send(key, key);
      }
      await delay(walk ? 150 : 50);
    }
    throw failure(alive() ? 'timed out' : 'session ended');
  } finally {
    if (alive()) await send('wait');
  }
}
