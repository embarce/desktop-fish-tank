import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const RAW = path.resolve('scripts/_ai_raw');
const PACK = path.resolve('scripts/_pack_candidate');
const SIZE = 132;

// 基于 moss-fish 派生三种情境；每种只改尾/鳍摆动与轻微姿态，不改变鱼形
async function baseFish() {
  const { data, info } = await sharp(path.join(RAW, 'moss-fish.png')).raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, ch = info.channels;
  let rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w*h; i++) { rgba[i*4]=data[i*ch]; rgba[i*4+1]=data[i*ch+1]; rgba[i*4+2]=data[i*ch+2]; rgba[i*4+3]=ch>=4?data[i*ch+3]:255; }
  const visited = new Uint8Array(w*h), stack=[];
  for(let x=0;x<w;x++)stack.push(x,(h-1)*w+x); for(let y=0;y<h;y++)stack.push(y*w,y*w+w-1);
  const isBg=(idx)=>{const p=idx*4,r=rgba[p],g=rgba[p+1],b=rgba[p+2];return r>175&&b>130&&g<110&&(r-g)>90&&(b-g)>55;};
  while(stack.length){const idx=stack.pop();if(visited[idx])continue;visited[idx]=1;if(!isBg(idx))continue;rgba[idx*4+3]=0;const x=idx%w,y=(idx/w)|0;if(x>0)stack.push(idx-1);if(x<w-1)stack.push(idx+1);if(y>0)stack.push(idx-w);if(y<h-1)stack.push(idx+w);}
  const trimmed=await sharp(rgba,{raw:{width:w,height:h,channels:4}}).trim({threshold:8}).raw().toBuffer({resolveWithObject:true});
  const cw=trimmed.info.width,chh=trimmed.info.height,pad=Math.max(2,Math.round(SIZE*0.03));
  const composed=await sharp(trimmed.data,{raw:{width:cw,height:chh,channels:4}})
    .resize(SIZE-pad*2,SIZE-pad*2,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}})
    .extend({top:pad,bottom:pad,left:pad,right:pad,background:{r:0,g:0,b:0,alpha:0}})
    .raw().toBuffer({resolveWithObject:true});
  return {rgba:Buffer.from(composed.data),w:SIZE,h:SIZE,cl:pad,ct:pad,cw:SIZE-pad*2,ch:SIZE-pad*2};
}

// 三种情境的尾部摆幅序列
const MOODS = {
  'mood-calm':  [0, 0.18, 0.32, 0.18, 0, -0.18],         // 柔和放松
  'mood-busy':  [0, 0.5, 0.9, 0.5, 0, -0.5],             // 胸鳍略抬、尾更舒展
  'mood-surge': [0, -0.7, 0.7, -0.7, 0.7, -0.35],        // 短促波纹式回应
};

function frameWithSwing(base, swing) {
  const {rgba,w,h,cl,ct,cw,ch}=base, out=Buffer.from(rgba);
  const tailStart=cl+cw*0.42, maxShift=swing*cw*0.07;
  for(let y=ct;y<ct+ch;y++)for(let x=cl;x<tailStart;x++){
    const idx=y*w+x;
    const srcX=x+maxShift*((tailStart-x)/(tailStart-cl));
    const si=y*w+Math.round(srcX);
    if(si<0||si>=w*h)continue;
    out[idx*4]=rgba[si*4];out[idx*4+1]=rgba[si*4+1];out[idx*4+2]=rgba[si*4+2];out[idx*4+3]=rgba[si*4+3];
  }
  return out;
}

async function main(){
  const base=await baseFish();
  for(const [id,seq] of Object.entries(MOODS)){
    const frames=[];
    for(let i=0;i<6;i++){
      const f=frameWithSwing(base,seq[i]);
      f[((SIZE-1)*SIZE+(SIZE-1))*4+3]=250;
      frames.push(await sharp(f,{raw:{width:SIZE,height:SIZE,channels:4}}).png().toBuffer());
    }
    const dest=path.join(PACK,'assets/art/life',id+'.webp');
    await fs.mkdir(path.dirname(dest),{recursive:true});
    await fs.writeFile(dest, await sharp(frames).webp({animated:true,quality:90,effort:6}).toBuffer());
    console.log(id,'->',path.relative(PACK,dest),`${SIZE}x${SIZE} x6`);
  }
}
main().catch(e=>{console.error(e);process.exit(1);});
