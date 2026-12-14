import '@fontsource/bebas-neue/latin-400.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import { cityAssets, type CityFiles } from './city-assets';
import { loading } from './ui/loading';
import type { CityData } from './types';

declare const __CITY_FILES__:CityFiles;

async function start(){
  loading.begin();
  const base=new URL(import.meta.env.BASE_URL,document.baseURI);
  const assets=cityAssets(base,__CITY_FILES__,loading.data);
  const game=import('./main').catch(cause=>{
    throw new Error('Game download interrupted. Please try again.',{cause});
  });
  const [{boot},body]=await Promise.all([game,assets.read('data/city.json')]);
  const city=JSON.parse(new TextDecoder().decode(body)) as CityData;
  if(assets.packed&&city.elevation){
    city.elevation.file='terrain-v1.bin';
    city.elevation.encoding='dbe1-gzip';
  }
  await boot(city,assets);
}

start().catch(error=>{
  console.error(error);
  loading.fail(error instanceof Error?error.message:'Unable to load Boston. Check your connection and try again.');
});
