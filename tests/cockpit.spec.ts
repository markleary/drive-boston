import { test, expect, type Page } from '@playwright/test';
import { PLAYER_CARS } from '../src/simulation/player-cars';

type Snapshot={
  camera:string;carId:string;carBodyVisible:boolean;cockpit:null|{car:string;wheelAngle:number};
  cameraPosition:{x:number;y:number;z:number};state:{x:number;y:number;z:number;steering:number;rpm:number;gear:number;speed:number};
};
const read=(page:Page)=>page.evaluate(()=>{
  const api=window as unknown as {__backbay:{snapshot():Snapshot};digits:Record<string,string>};
  const {camera,carId,carBodyVisible,cockpit,cameraPosition,state}=api.__backbay.snapshot();
  return {camera,carId,carBodyVisible,cockpit,cameraPosition,state,digits:api.digits};
});

test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
    // Observe what actually gets written to the instrument textures, independent
    // of the HUD. Other canvases (plates, maps) also draw text during a drive.
    const digits:Record<string,string>={};
    Object.assign(window,{digits});
    const paint=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...extra){
      if(this.canvas.width===800&&this.canvas.height===288){
        if(y===110||y===115)digits.mph=text;
        if(y===207||y===211)digits.gear=text;
        if(text.endsWith(' rpm'))digits.rpm=text;
      }else if(this.canvas.width===512&&this.canvas.height===288&&y===54)digits.ev=text;
      paint.call(this,text,x,y,...extra);
    };
  });
});

test('driver eye, instruments and steering follow the active car across swaps and view changes',async({page},info)=>{
  test.setTimeout(150000);
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/GL_INVALID|Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text());});
  await page.goto('/');await page.getByTestId('start-drive').click({timeout:75000});
  await page.keyboard.press('c');expect((await read(page)).camera).toBe('hood');
  await page.keyboard.press('c');await expect(page.locator('#camera-label')).toHaveText('Cockpit camera');
  await page.keyboard.press('h');
  for(const id of Object.keys(PLAYER_CARS)){
    if(id!=='harbor-s4'){
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-camera=cockpit]')).toHaveAttribute('aria-pressed','true');
      await page.locator('#car-select').selectOption(id);
      await page.locator('#resume-drive').click();
    }
    await expect.poll(async()=>(await read(page)).cockpit?.car).toBe(id);
    const {state,cameraPosition:eye,carBodyVisible,cockpit}=await read(page);
    expect(carBodyVisible).toBe(false);expect(cockpit!.wheelAngle).toBeCloseTo(0);
    expect(eye.y-state.y).toBeGreaterThan(id==='moving-truck'?1:.36);
    expect(eye.y-state.y).toBeLessThan(id==='moving-truck'?1.4:.75);
    expect(Math.hypot(eye.x-state.x,eye.z-state.z)).toBeLessThan(id==='moving-truck'?2.1:.65);
    await page.keyboard.down('w');
    try{
      await expect.poll(async()=>(await read(page)).state.speed).toBeGreaterThan(1);
      const {digits,state}=await read(page);
      if(id==='tesla-model-3-performance')expect(+digits.ev).toBe(Math.round(state.speed*2.236936));
      else{
        expect(+digits.mph).toBe(Math.round(state.speed*2.236936));expect(+digits.gear).toBe(state.gear);
        if(id.startsWith('mclaren')||id.startsWith('maserati'))expect(Math.abs(parseInt(digits.rpm)-state.rpm)).toBeLessThanOrEqual(5);
      }
    }finally{await page.keyboard.up('w');}
    await page.keyboard.down('a');
    try{
      await expect.poll(async()=>(await read(page)).cockpit!.wheelAngle).toBeGreaterThan(.15);
      const {state,cockpit}=await read(page);
      expect(cockpit!.wheelAngle/state.steering).toBeGreaterThan(10);
    }finally{await page.keyboard.up('a');}
    await page.keyboard.press('r');
    await expect.poll(async()=>Math.abs((await read(page)).cockpit!.wheelAngle)).toBeLessThan(.01);
  }
  await page.keyboard.down('s');
  try{await expect.poll(async()=>(await read(page)).digits.gear).toBe('R');}finally{await page.keyboard.up('s');}
  await page.screenshot({path:info.outputPath('truck-reverse.png')});
  await page.keyboard.press('c');expect((await read(page)).camera).toBe('aerial');
  await page.keyboard.press('c');await expect.poll(async()=>(await read(page)).carBodyVisible).toBe(true);
  expect((await read(page)).cockpit).toBeNull();
  await page.keyboard.press('Escape');await page.locator('[data-camera=cockpit]').click();await page.locator('#resume-drive').click();
  await expect.poll(async()=>(await read(page)).cockpit?.car).toBe('moving-truck');
  await page.keyboard.press('2');await page.keyboard.press('Escape');
  await expect(page.locator('[data-camera=cockpit]')).toBeHidden();expect((await read(page)).cockpit).toBeNull();
  expect(errors).toEqual([]);
});

test.describe('touch cockpit',()=>{
  test.use({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
  test('Model 3 display and touch controls survive portrait to landscape',async({page},info)=>{
    await page.addInitScript(()=>localStorage.setItem('boston-player-car-v1','tesla-model-3-performance'));
    await page.goto('/');await page.getByTestId('start-drive').tap({timeout:75000});
    await page.locator('#cycle-camera').tap();await page.locator('#cycle-camera').tap();
    await expect.poll(async()=>(await read(page)).digits.ev).toBe('0');
    await expect(page.locator('#minimap-button')).toBeHidden();
    await page.screenshot({path:info.outputPath('center-screen-portrait.png')});
    await page.setViewportSize({width:852,height:393});
    await expect(page.getByTestId('touch-steering')).toBeVisible();
    await expect(page.getByTestId('touch-accelerate')).toBeVisible();
    await page.screenshot({path:info.outputPath('center-screen-landscape.png')});
    await page.locator('#cycle-camera').tap();await page.locator('#cycle-camera').tap();
    await expect.poll(async()=>(await read(page)).camera).toBe('chase');
    expect((await read(page)).cockpit).toBeNull();
  });
});
