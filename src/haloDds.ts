/** Strict, offline DXT and RGBA8/BGRA8 decoder for user-supplied DDS files.
 *  Does not scan, decrypt, or modify game caches. The default preview decodes only the top mip.
 *  DXT1/3/5 correspond to BC1/2/3. Original resource attribution remains local.
 */
export type SavedArtworkLayers=[string,string|null,number[]|null];
export type DdsFormat = 'DXT1' | 'DXT3' | 'DXT5' | 'BGRA8' | 'RGBA8' | 'R5G6B5' | 'A1R5G5B5' | 'A4R4G4B4' | 'A8' | 'Y8' | 'A8Y8';
export interface DdsImage { width: number; height: number; format: DdsFormat; pixels: Uint8Array }
const LIMIT = 4096;
const MAX_BYTES = 96 * 1024 * 1024;
const fourcc = (v: DataView, p: number) => String.fromCharCode(v.getUint8(p), v.getUint8(p+1), v.getUint8(p+2), v.getUint8(p+3));
// One explicit copy per editor window. Keep original DDS levels, never decoded
// surfaces or a map handle. Preview and native review own their selected File.
let copiedTexture:File|null=null;
const textureListeners=new Set<()=>void>();
export const currentTexture=()=>copiedTexture;
export function subscribeTexture(listener:()=>void){
  textureListeners.add(listener);
  return ()=>{textureListeners.delete(listener);};
}
const mappings=new WeakMap<File,readonly number[]>();
export const textureMapping=(file:File)=>mappings.get(file);
const detailImages=new WeakMap<File,string>();
export const textureDetail=(file:File)=>detailImages.get(file);
export function copyTexture(file:File|null,mapping?:readonly number[],detail?:string){
  if(file&&(!file.name.toLowerCase().endsWith('.dds')||file.size<128||file.size>16*1024*1024))
    throw Error('Copy a DDS up to 16 MiB for native artwork review.');
  if(file&&mapping){
    if((mapping.length!==4&&mapping.length!==5)||!mapping.every(Number.isFinite))throw Error('Invalid texture placement.');
    mappings.set(file,[...mapping]);
  }
  if(file&&detail)detailImages.set(file,detail);
  copiedTexture=file;
  for(const listener of textureListeners)listener();
}

// Reuse one table per image. A 1024 px texture contains 65,536 blocks.
function rgb565(out: Uint8Array, at: number, c: number) {
  out[at] = Math.round((c >> 11) * 255 / 31);
  out[at+1] = Math.round(((c >> 5) & 63) * 255 / 63);
  out[at+2] = Math.round((c & 31) * 255 / 31);
  out[at+3] = 255;
}
function colors(view: DataView, at: number, explicitAlpha: boolean, palette: Uint8Array) {
  const a = view.getUint16(at, true), b = view.getUint16(at+2, true);
  rgb565(palette,0,a);
  rgb565(palette,4,b);
  const opaque = a > b || explicitAlpha;
  for(let i=0;i<3;i++){
    const c0=palette[i], c1=palette[i+4];
    palette[i+8]=opaque ? Math.round((2*c0+c1)/3) : Math.round((c0+c1)/2);
    palette[i+12]=opaque ? Math.round((c0+2*c1)/3) : 0;
  }
  palette[11]=255;
  palette[15]=opaque ? 255 : 0;
}
/** Inspect the two unsigned BC5 channels directly. No inferred normal Z or source edits. */
export function decodeMaterialPreview(data:ArrayBuffer) {
  const v=new DataView(data);
  if(data.byteLength<128 || fourcc(v,84)!=='ATI2')return decodeHaloDds(data);
  const width=v.getUint32(16,true),height=v.getUint32(12,true);
  const cols=Math.ceil(width/4),rows=Math.ceil(height/4);
  if(fourcc(v,0)!=='DDS ' || v.getUint32(4,true)!==124 || v.getUint32(76,true)!==32 ||
     v.getUint32(80,true)!==4 || v.getUint32(112,true)!==0 || v.getUint32(24,true)>1 ||
     !width || !height || width>LIMIT || height>LIMIT || width*height>16777216 ||
     data.byteLength!==128+cols*rows*16)throw Error('Invalid two-channel texture');
  const pixels=new Uint8Array(width*height*4),table=new Uint8Array(8);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)for(let channel=0;channel<2;channel++){
    const at=128+(y*cols+x)*16+channel*8;
    alphaDxt5(v,at,table);
    for(let j=0;j<4 && y*4+j<height;j++){
      const bits=v.getUint16(at+2+((j*3)>>1),true)>>>((j&1)*4);
      for(let i=0;i<4 && x*4+i<width;i++){
        const dest=((y*4+j)*width+x*4+i)*4;
        pixels[dest+channel]=table[(bits>>>(i*3))&7];
        pixels[dest+3]=255;
      }
    }
  }
  return {width,height,pixels};
}

function alphaDxt5(view: DataView, at: number, table: Uint8Array) {
  const a0 = view.getUint8(at), a1 = view.getUint8(at+1);
  table[0]=a0;
  table[1]=a1;
  if (a0 > a1) {
    for (let i=1;i<=6;i++) table[i+1]=Math.round(((7-i)*a0 + i*a1)/7);
  } else {
    for (let i=1;i<=4;i++) table[i+1]=Math.round(((5-i)*a0 + i*a1)/5);
    table[6]=0;
    table[7]=255;
  }
}
/** Bounded header parsing; unknown DX10/BC7 formats fail closed. */
/** Spark's flat saved model images have tightly packed, sometimes partial
 * chains. Validate all spans before expanding any blocks. */
export function decodeSceneryMipmaps(data:ArrayBuffer):DdsImage[] {
  if(data.byteLength<=128 || data.byteLength>16*1024*1024) throw Error('Invalid saved texture size');
  const view=new DataView(data);
  let width=view.getUint32(16,true),height=view.getUint32(12,true);
  const count=view.getUint32(28,true)||1;
  if(!width||!height||width>LIMIT||height>LIMIT||(width&(width-1))||(height&(height-1))||
      count>1+Math.floor(Math.log2(Math.max(width,height))))throw Error('Invalid saved texture dimensions or mip count');
  const format=fourcc(view,84);
  const stride=format==='DXT1'?8:format==='DXT3'||format==='DXT5'?16:0;
  if(!stride && (view.getUint32(88,true)!==32 || view.getUint32(20,true)!==width*4))
    throw Error('Expected a tightly packed 32-bit or DXT texture');
  const spans=[];
  let offset=128;
  for(let i=0;i<count;i++){
    const size=stride?Math.ceil(width/4)*Math.ceil(height/4)*stride:width*height*4;
    if(offset+size>data.byteLength)throw Error('Saved texture mip '+i+' is incomplete');
    spans.push({offset,width,height,size});
    offset+=size;
    width=Math.max(1,width>>1);
    height=Math.max(1,height>>1);
  }
  if(offset!==data.byteLength)throw Error('Unexpected bytes after the saved mip chain');
  return spans.map(({offset,width,height,size},index)=>{
    if(!index)return decodeHaloDds(data);
    const bytes=new Uint8Array(128+size);
    bytes.set(new Uint8Array(data,0,128));
    bytes.set(new Uint8Array(data,offset,size),128);
    const header=new DataView(bytes.buffer);
    header.setUint32(12,height,true);
    header.setUint32(16,width,true);
    header.setUint32(20,stride?size:width*4,true);
    header.setUint32(28,1,true);
    return decodeHaloDds(bytes.buffer);
  });
}

export function decodeHaloDds(data: ArrayBuffer): DdsImage {
  if (data.byteLength < 128 || data.byteLength > MAX_BYTES) throw new Error('DDS size outside supported bounds');
  const v = new DataView(data);
  if (fourcc(v,0) !== 'DDS ' || v.getUint32(4,true) !== 124 || v.getUint32(76,true) !== 32)
    throw new Error('Not a supported DDS header');
  const height = v.getUint32(12,true), width = v.getUint32(16,true);
  // Halo's resource exports can include uncompressed 32-bit pixels, but a 2D
  // preview must never silently interpret a volume/cubemap as a flat image.
  if (v.getUint32(112,true) !== 0 || v.getUint32(24,true)>1)
    throw new Error('Volume and cubemap DDS resources are not supported as flat textures');
  if (!width || !height || width>LIMIT || height>LIMIT || width*height>16_777_216)
    throw new Error('DDS dimensions exceed preview safety limits');
  const format = fourcc(v,84);
  const flags=v.getUint32(80,true);
  if(flags===0x2||flags===0x20000||flags===0x20001){
    const format:DdsFormat=flags===0x2?'A8':flags===0x20000?'Y8':'A8Y8',stride=format==='A8Y8'?2:1;
    const alpha=v.getUint32(104,true),red=v.getUint32(92,true);
    if(v.getUint32(88,true)!==stride*8||red!==(format==='A8'?0:0xff)||alpha!==(format==='A8'?0xff:format==='A8Y8'?0xff00:0)||v.getUint32(96,true)||v.getUint32(100,true))
      throw new Error('Unsupported luminance/alpha DDS masks');
    const pitch=v.getUint32(20,true)||width*stride;if(pitch<width*stride||pitch>width*stride+65536||128+pitch*height>data.byteLength)throw new Error('Luminance/alpha top mip truncated');
    const pixels=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const at=128+y*pitch+x*stride,lum=format==='A8'?255:v.getUint8(at),a=format==='A8'?v.getUint8(at):format==='A8Y8'?v.getUint8(at+1):255;
      const out=(y*width+x)*4;
      pixels[out]=pixels[out+1]=pixels[out+2]=lum;
      pixels[out+3]=a;
    }return {width,height,format,pixels};
  }
  if ((flags & 0x40) && !(flags & 0x4) && v.getUint32(88,true)===16) {
    const red=v.getUint32(92,true),green=v.getUint32(96,true),blue=v.getUint32(100,true),alpha=v.getUint32(104,true);
    let format:DdsFormat;
    if(red===0xf800&&green===0x07e0&&blue===0x001f&&alpha===0&&flags===0x40)format='R5G6B5';
    else if(red===0x7c00&&green===0x03e0&&blue===0x001f&&alpha===0x8000&&flags===0x41)format='A1R5G5B5';
    else if(red===0x0f00&&green===0x00f0&&blue===0x000f&&alpha===0xf000&&flags===0x41)format='A4R4G4B4';
    else throw new Error('Unsupported 16-bit DDS masks or alpha flags');
    const pitch=v.getUint32(20,true)||width*2;
    if(pitch<width*2 || pitch>width*2+65536 || 128+pitch*height>data.byteLength)
      throw new Error('Packed 16-bit top mip truncated or has invalid row pitch');
    const pixels=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const color=v.getUint16(128+y*pitch+x*2,true);
      const out=(y*width+x)*4;
      if(format==='R5G6B5')rgb565(pixels,out,color);
      else if(format==='A1R5G5B5'){
        pixels[out]=Math.round(((color>>10)&31)*255/31);
        pixels[out+1]=Math.round(((color>>5)&31)*255/31);
        pixels[out+2]=Math.round((color&31)*255/31);
        pixels[out+3]=(color&0x8000)?255:0;
      }else{
        pixels[out]=((color>>8)&15)*17;
        pixels[out+1]=((color>>4)&15)*17;
        pixels[out+2]=(color&15)*17;
        pixels[out+3]=(color>>12)*17;
      }
    }
    return {width,height,format,pixels};
  }
  if ((flags & 0x40) && v.getUint32(88,true)===32 && !(flags & 0x4)) {
    const red=v.getUint32(92,true),green=v.getUint32(96,true),blue=v.getUint32(100,true),alpha=v.getUint32(104,true);
    const bgra=red===0x00ff0000 && green===0x0000ff00 && blue===0x000000ff;
    const rgba=red===0x000000ff && green===0x0000ff00 && blue===0x00ff0000;
    if ((!bgra && !rgba) || ![0,0xff000000].includes(alpha))
      throw new Error('Unsupported DDS RGB masks; only standard 32-bit RGBA/BGRA layouts are decoded');
    const minimumPitch=width*4,pitch=v.getUint32(20,true)||minimumPitch;
    if(pitch<minimumPitch || pitch>minimumPitch+65536 || 128+pitch*height>data.byteLength)
      throw new Error('DDS uncompressed top mip truncated or has invalid row pitch');
    const pixels=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
      const src=128+y*pitch+x*4,dest=(y*width+x)*4;
      pixels[dest]=v.getUint8(src+(rgba?0:2));
      pixels[dest+1]=v.getUint8(src+1);
      pixels[dest+2]=v.getUint8(src+(rgba?2:0));
      pixels[dest+3]=alpha===0?255:v.getUint8(src+3);
    }
    return {width,height,format:bgra?'BGRA8':'RGBA8',pixels};
  }
  if (format !== 'DXT1' && format !== 'DXT3' && format !== 'DXT5')
    throw new Error(`Unsupported DDS format ${JSON.stringify(format)}. Only DXT1/3/5 or 32-bit RGBA/BGRA DDS is decoded.`);
  const blocksX = Math.ceil(width/4), blocksY = Math.ceil(height/4), stride = format==='DXT1'?8:16;
  const topBytes = blocksX * blocksY * stride;
  if (128 + topBytes > data.byteLength) throw new Error('DDS mip 0 truncated');
  const pixels = new Uint8Array(width*height*4);
  const palette=new Uint8Array(16), alphaTable=new Uint8Array(8);
  for (let by=0;by<blocksY;by++) for (let bx=0;bx<blocksX;bx++) {
    const at = 128+(by*blocksX+bx)*stride;
    const colorAt = at + (format==='DXT1'?0:8);
    colors(v,colorAt,format!=='DXT1',palette);
    const indexBits = v.getUint32(colorAt+4,true);
    if(format==='DXT5')alphaDxt5(v,at,alphaTable);
    for(let py=0;py<4 && by*4+py<height;py++){
      // Four DXT5 selectors fit in 12 bits. Adjacent rows share one byte.
      const alphaBits = format==='DXT5'
        ? v.getUint16(at+2+((py*3)>>1),true) >>> ((py&1)*4)
        : format==='DXT3' ? v.getUint16(at+py*2,true) : 0;
      for(let px=0;px<4 && bx*4+px<width;px++){
        const c=((indexBits >>> (py*8+px*2)) & 3)*4;
        const out=((by*4+py)*width+bx*4+px)*4;
        pixels[out]=palette[c];
        pixels[out+1]=palette[c+1];
        pixels[out+2]=palette[c+2];
        pixels[out+3]=format==='DXT5' ? alphaTable[(alphaBits >>> (px*3))&7]
          : format==='DXT3' ? ((alphaBits >>> (px*4))&15)*17 : palette[c+3];
      }
    }
  }
  return { width,height,format,pixels };
}
