import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import { packTerrain } from './src/simulation/terrain-pack.ts';
import type { CityFiles } from './src/city-assets.ts';

export default defineConfig(({command})=>{
  const production=command==='build';
  const files:CityFiles={};
  const city=JSON.parse(readFileSync('public/data/city.json','utf8'));
  const paths=['data/city.json','data/transit.json','data/rail.json','data/airfield.json','models/traffic-fleet.glb'];
  for(const road of city.tunnels?.files??[city.tunnels?.file])if(road)paths.push('data/'+road);
  if(city.tiles){
    paths.push('data/'+city.tiles.far);
    if(production){
      const directory='data/'+city.tiles.directory;
      for(const file of readdirSync('public/'+directory))if(file.endsWith('.bin'))paths.push(directory+'/'+file);
    }
  }

  // Keep authoring data and the original public URL intact for tools and older
  // tabs. Only the game requests the smaller lossless copy.
  let packed:Buffer|undefined;
  const grid=city.elevation;
  if(grid?.file){
    const path='data/'+grid.file;
    if(production){
      const raw=gunzipSync(readFileSync('public/'+path));
      packed=gzipSync(new Uint8Array(packTerrain(raw,grid.width,grid.height)),{level:9});
      paths.push('data/terrain-v1.bin');
    }else paths.push(path);
  }
  for(const path of paths){
    const disk='public/'+path;
    if(path!=='data/terrain-v1.bin'&&!existsSync(disk))continue;
    if(!production){files[path]={size:statSync(disk).size};continue;}
    const bytes=path==='data/terrain-v1.bin'?packed!:readFileSync(disk);
    files[path]={size:bytes.length,hash:createHash('sha256').update(bytes).digest('hex')};
  }
  return {
    base:'./',build:{target:'es2022'},
    define:{__CITY_FILES__:JSON.stringify(files)},
    plugins:[{
      name:'drive-boston-terrain',
      generateBundle(){if(packed)this.emitFile({type:'asset',fileName:'data/terrain-v1.bin',source:packed});},
    }],
  };
});
