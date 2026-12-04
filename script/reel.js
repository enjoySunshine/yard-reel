globalThis.self = globalThis;
if (!globalThis.navigator) globalThis.navigator = { userAgent: 'Mozilla/5.0 (Macintosh) node' };
const { default: FLVDemuxer } = await import('../src/demux/flv-demuxer.js');
const { default: Log } = await import('../src/utils/logger.js');
Log.ENABLE_ERROR = Log.ENABLE_INFO = Log.ENABLE_WARN = Log.ENABLE_DEBUG = Log.ENABLE_VERBOSE = false;

function u32(n){return [(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];}
function tag(type, ts, body){
  const size=body.length;
  const header=[type,(size>>16)&255,(size>>8)&255,size&255,(ts>>16)&255,(ts>>8)&255,ts&255,(ts>>24)&255,0,0,0];
  const prev=11+size;
  return Uint8Array.from([...header,...body,...u32(prev)]);
}
function amfStr(s){const b=[...new TextEncoder().encode(s)]; return [2,(b.length>>8)&255,b.length&255,...b];}
function amfNum(n){const buf=new ArrayBuffer(8); new DataView(buf).setFloat64(0,n,false); return [0,...new Uint8Array(buf)];}
function amfArr(nums){
  const parts=[10,...u32(nums.length)];
  for (const n of nums) parts.push(...amfNum(n));
  return parts;
}
function script(times, positions){
  const name = amfStr('onMetaData');
  const kfName = amfStr('keyframes').slice(1);
  const timesName = amfStr('times').slice(1);
  const posName = amfStr('filepositions').slice(1);
  const kf = [3, ...timesName, ...amfArr(times), ...posName, ...amfArr(positions), 0,0,9];
  const obj = [3, ...amfStr('duration').slice(1), ...amfNum(3), ...kfName, ...kf, 0,0,9];
  return [...name, ...obj];
}
function videoTag(packetType, ts){
  const body=[0x17, packetType, 0,0,0, 0x65];
  return tag(9, ts, body);
}
function build(times, packetTypes, timestamps){
  const header=Uint8Array.from([0x46,0x4c,0x56,0x01,0x01,0,0,0,0x09,0,0,0,0]);
  const tags = timestamps.map((ts,i)=>videoTag(packetTypes[i], ts));
  const positions = new Array(times.length).fill(0);
  const scriptTag = tag(18, 0, script(times, positions));
  let cursor = header.length + scriptTag.length;
  const realPos = [];
  for (const t of tags){ realPos.push(cursor); cursor += t.length; }
  const scriptTag2 = tag(18, 0, script(times, realPos));
  if (scriptTag2.length !== scriptTag.length) throw new Error('size shift');
  const chunks=[header, scriptTag2, ...tags];
  let n=0; for (const c of chunks) n+=c.length;
  const out=new Uint8Array(n); let o=0; for (const c of chunks){ out.set(c,o); o+=c.length; }
  return out.buffer;
}
function run(name, times, types, stamps, queries){
  const buffer=build(times, types, stamps);
  const probe=FLVDemuxer.probe(buffer);
  const d=new FLVDemuxer(probe,{});
  d.onError=()=>{};
  d.onMediaInfo=()=>{};
  d.onTrackMetadata=()=>{};
  d.onDataAvailable=()=>{};
  d.parseChunks(buffer,0);
  const mi=d._mediaInfo;
  for (const q of queries){
    const k=mi.getNearestKeyframe(q);
    let kind='-';
    if (k){
      const u=new Uint8Array(buffer);
      kind=String(u[k.fileposition+12]);
    }
    console.log([name, q, k?k.milliseconds:'-', k?k.fileposition:'-', kind].join(' '));
  }
}
run('dup', [0,1,2,2], [1,1,1,1], [0,1000,2000,2000], [0,2000]);
run('head', [0,1,2], [1,1,1], [0,1000,2000], [0]);
run('seq', [0,0.04,1], [0,1,1], [0,40,1000], [0]);
