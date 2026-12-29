/** Deterministic, dependency-free ZIP writer for small generated source files.
 * Only STORED entries and safe flat filenames; no filesystem access and no
 * user-controlled archive paths. This is for authoring exports, not compiled maps.
 */
export const SOURCE_FILE_LIMIT=2*1024*1024;
export interface SourceFile { name: string; contents: string | Uint8Array }
const encoder = new TextEncoder();
const table = new Uint32Array(256);
for (let i=0;i<256;i++) {
  let value = i;
  for (let bit=0;bit<8;bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  table[i] = value >>> 0;
}
export function crc32(input: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of input) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const u16 = (v: DataView, at: number, x: number) => v.setUint16(at,x,true);
const u32 = (v: DataView, at: number, x: number) => v.setUint32(at,x,true);
export function sourceZip(files: SourceFile[]): Uint8Array {
  return encodeSourceZip(files,false);
}
/** Safe virtual paths for an HCEEK data staging tree; never extracts anything. */
export function sourceTreeZip(files: SourceFile[]): Uint8Array {
  return encodeSourceZip(files,true);
}
export const SOURCE_TREE_LIMIT=16*1024*1024;

/** Only accept byte-for-byte Spark writer output, including CRCs and central directory.
 * Nothing is extracted to disk. This is a format check, not proof of authorship. */
export function readSourceTree(bytes:Uint8Array){
  const invalid=()=>Error('Choose an unmodified Spark Editing Kit ZIP. Export it again if the file was repacked or damaged.');
  if(bytes.length>SOURCE_TREE_LIMIT)throw invalid();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const entries:{name:string;contents:Uint8Array}[]=[];
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let offset=0;
  while(offset+30<=bytes.length&&view.getUint32(offset,true)===0x04034b50){
    const size=view.getUint32(offset+18,true),length=view.getUint16(offset+26,true);
    const start=offset+30+length,end=start+size;
    if(entries.length>=32||length>240||size>SOURCE_FILE_LIMIT||end>bytes.length||
       view.getUint16(offset+8,true)!==0||view.getUint16(offset+28,true)!==0)throw invalid();
    entries.push({name:decoder.decode(bytes.subarray(offset+30,start)),contents:bytes.subarray(start,end)});
    offset=end;
  }
  if(!entries.length)throw invalid();
  const canonical=sourceTreeZip(entries);
  if(canonical.length!==bytes.length||!canonical.every((byte,i)=>bytes[i]===byte))throw invalid();
  return new Map(entries.map(row=>[row.name,row.contents]));
}

function encodeSourceZip(files: SourceFile[], allowPaths:boolean): Uint8Array {
  if (!Array.isArray(files) || !files.length || files.length > 32) throw new Error('Source bundle requires 1-32 files');
  const items = files.map((file) => {
    if (typeof file.name !== 'string' || (typeof file.contents !== 'string' && !(file.contents instanceof Uint8Array)) ||
        file.name.length > 240 || !(allowPaths ?
          /^(models|physics)\/base superhigh\.jms$/.test(file.name) || file.name.split('/').length<=8 && file.name.split('/').every(part=>part.length<=63 && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(part) && part !== '..') :
          /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(file.name) && file.name !== '..'))
      throw new Error('Unsafe source filename or contents');
    const name = encoder.encode(file.name), bytes = typeof file.contents === 'string' ? encoder.encode(file.contents) : new Uint8Array(file.contents);
    if (bytes.byteLength > SOURCE_FILE_LIMIT) throw new Error('Generated source file exceeds 2 MiB');
    return {name, bytes, crc:crc32(bytes), str:file.name};
  });
  if (new Set(items.map(item => item.str.toLowerCase())).size !== items.length) throw new Error('Duplicate source filename');
  const required = 22 + items.reduce((sum,item) => sum + 30+item.name.length+item.bytes.length+46+item.name.length,0);
  if (required > SOURCE_TREE_LIMIT) throw new Error('Source ZIP exceeds 16 MiB');
  const out = new Uint8Array(required), view = new DataView(out.buffer);
  const central: number[] = [];
  let pos = 0;
  for(const item of items){
    const offset = pos, size=item.bytes.length, n=item.name.length;
    u32(view,pos,0x04034b50); u16(view,pos+4,20); u16(view,pos+6,0x0800); // UTF-8 names
    u16(view,pos+8,0); u16(view,pos+10,0); u16(view,pos+12,0x0021); // 1980-01-01
    u32(view,pos+14,item.crc); u32(view,pos+18,size); u32(view,pos+22,size);
    u16(view,pos+26,n); u16(view,pos+28,0); pos+=30;
    out.set(item.name,pos); pos+=n; out.set(item.bytes,pos); pos+=size;
    central.push(offset);
  }
  const centralAt=pos;
  for(let i=0;i<items.length;i++){
    const item=items[i], n=item.name.length, size=item.bytes.length;
    u32(view,pos,0x02014b50); u16(view,pos+4,20); u16(view,pos+6,20); u16(view,pos+8,0x0800);
    u16(view,pos+10,0); u16(view,pos+12,0); u16(view,pos+14,0x0021);
    u32(view,pos+16,item.crc); u32(view,pos+20,size); u32(view,pos+24,size);
    u16(view,pos+28,n); u16(view,pos+30,0); u16(view,pos+32,0); u16(view,pos+34,0);
    u16(view,pos+36,0); u32(view,pos+38,0); u32(view,pos+42,central[i]); pos+=46;
    out.set(item.name,pos); pos+=n;
  }
  const centralSize=pos-centralAt;
  u32(view,pos,0x06054b50);u16(view,pos+4,0);u16(view,pos+6,0);
  u16(view,pos+8,items.length);u16(view,pos+10,items.length);
  u32(view,pos+12,centralSize);u32(view,pos+16,centralAt);u16(view,pos+20,0);pos+=22;
  if (pos!==out.byteLength) throw new Error('ZIP size calculation mismatch');
  return out;
}
