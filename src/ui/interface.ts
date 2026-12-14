import {DEFAULT_CAR, PLAYER_CARS, isPlayerCarId, isElectricCar, type PlayerCarId} from '../simulation/player-cars.ts';
import type { CameraMode, CityData, DriveInput, LightingMode, Point2, TravelMode, VehicleState } from '../types';
import type { QualityMode } from '../render/graphics';
import {DEFAULT_PEDESTRIAN_DENSITY,DEFAULT_TRAFFIC_DENSITY,isDensityLevel,type DensityLevel} from '../simulation/npc-density.ts';
import { areaAt, indexAreas } from './geography';
import {mapLayer, overlaps, pointBounds} from './map-layer';
import {createDiagnostics} from './diagnostics';
import type {HUDPerformanceData} from './diagnostic-report';
import {closestRoad} from '../simulation/roads';
import {nextIntersection} from '../simulation/next-intersection';
import {isMetroCity} from '../simulation/city-tiles.ts';
import {drawsFarMassing} from '../simulation/far-format.ts';
import {buildingPlans,type BuildingPlan} from '../simulation/building-plans.ts';
import type {Building} from '../types';
import {sampleDriveSurface} from '../simulation/road-surfaces';
import {isMotorway,openStretches} from '../simulation/motorway.ts';
import { AIRFIELD_LAYERS, airfieldPolygons } from '../simulation/logan-airfield';
import {HELICOPTER} from '../simulation/helicopter';
import {WALKER} from '../simulation/walker';
import {createMinimapLabeler} from './minimap-labels';
import {createTouchDrivingControls, TOUCH_DRIVING_MARKUP, type TouchDrivingMode} from './touch-driving';
import {createFlightTouchControls} from './touch-flight';
import {padGlyph as g,spatialNeighbor,type PadButton,type PadDirection,type PadFrame} from './gamepad';
import {abbreviateStreet,createNavigator,type Guidance,type TurnDirection} from '../simulation/navigation.ts';

export interface InterfaceCallbacks {
  onReset(): 'retreated'|'blocked'|void;
  onCamera(mode: CameraMode): void;
  onLighting(mode: LightingMode): void;
  onPause(paused: boolean): void;
  onDestination(landmarkId: string): void;
  onSound?(enabled: boolean): void;
  onStart?(): void;
  onQuality?(mode: QualityMode): void;
  onCar?(id:PlayerCarId):void;
  onTravelMode?(mode: TravelMode): void;
  /** How many ambient cars and sidewalk walkers the city keeps (npc-density.ts). */
  onTrafficDensity?(level: DensityLevel): void;
  onPedestrianDensity?(level: DensityLevel): void;
}

export interface InterfaceStats {
  fps?: number;
  distance?: number;
  travelMode?: TravelMode;
  /** Height above the local ground, in meters. */
  altitude?: number;
  verticalSpeed?: number;
  wheelieRemaining?:number;
  storrowed?:boolean;
  gear?:number;
  rpm?:number;
  performance?:HUDPerformanceData;
  groundHeight?:number;
  quality?:QualityMode;
}

const icons = {
  map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Z"/><path d="M9 3v16M15 5v16"/>',
  camera: '<path d="M3 7h12v12H3zM15 10l6-3v12l-6-3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  target: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
};
const svg = (name: keyof typeof icons) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
// GPS maneuver arrows, drawn turning right; left turns (and the U-turn, made to the left) mirror them.
const turnIcons: Record<string, string> = {
  straight: '<path d="M12 20V4M6.5 9.5 12 4l5.5 5.5"/>',
  right: '<path d="M7 21v-7a5 5 0 0 1 5-5h7M15 5l4 4-4 4"/>',
  'slight-right': '<path d="M9 21v-6.5L17 6.5M11.5 6h6v6"/>',
  'sharp-right': '<path d="M8 21V9a4 4 0 0 1 7-2.6l3.5 6.1M18.5 6.8v5.7h-5.7"/>',
  uturn: '<path d="M8 21V9a4 4 0 0 1 8 0v9M12.5 14.5 16 18l3.5-3.5"/>',
  arrive: '<path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.2"/>',
};
const turnSvg = (turn: TurnDirection | 'arrive') => `<svg viewBox="0 0 24 24" aria-hidden="true"${turn.endsWith('left') || turn === 'uturn' ? ' class="mirror"' : ''}>${turnIcons[turn === 'arrive' ? turn : turn.replace('left', 'right')]}</svg>`;
/** US units, as the speedometer: feet up to 1,000 ft, then tenths of a mile. */
export function formatRouteDistance(meters: number) {
  const feet = meters * 3.28084;
  if (feet < 1000) return `${feet < 100 ? Math.max(10, Math.round(feet / 10) * 10) : Math.round(feet / 50) * 50} ft`;
  const miles = meters / 1609.344; return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}
export function formatRouteTime(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
const cameraNames: Record<CameraMode, string> = { chase: 'Chase camera', hood: 'Hood camera', cockpit: 'Cockpit camera', aerial: 'Aerial camera' };
// Title screen copy. Status lines follow the displayed percentage; tips rotate while the screen is up.
const LOAD_STEPS: [number, string][] = [[12,'Paving the Mass Pike'],[26,'Placing 4,000 orange cones'],[40,'Streaming Back Bay brownstones'],[54,'Timing the lights on Comm Ave'],[68,'Filling the Zakim with traffic'],[82,'Removing turn signals from local drivers'],[100,'Lighting up the Custom House clock']];
const LOAD_TIPS = ['Storrow Drive overpasses are low. Box trucks get “Storrowed” every September.','Rotaries: traffic already in the circle has the right of way. In theory.','The Big Dig put I-93 underground. Follow the overhead signs in the tunnels.','Park in the Seaport and walk to the North End. There are no spots on Hanover Street.','The Harvard Bridge on Mass Ave is 364.4 smoots long, plus or minus one ear.'];
const EMBLEM = '<svg class="welcome-emblem" viewBox="0 0 120 120" role="img" aria-label="Boston Free Drive emblem"><circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" stroke-width="5"/><g stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M60 34 28 78M60 44 42 78M60 34l32 44M60 44l18 34"/></g><g stroke="#f3eee6" stroke-linecap="round" fill="none"><path d="M60 22v36M60 58 50 88M60 58l10 30" stroke-width="7"/><path d="M22 78h76" stroke-width="6"/></g></svg>';

function distanceToSegment(point: Point2, a: Point2, b: Point2) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dz);
}

/** DOM HUD and north-up map. World coordinates are east (+x), south (+z), in meters. */
export function createInterface(city: CityData, callbacks: InterfaceCallbacks) {
  const host = document.querySelector<HTMLElement>('#interface')!;
  if (!host) throw new Error('Missing game interface container');
  host.classList.add('not-started');
  host.innerHTML = `
    <div class="hud brand"><div class="brand-symbol" aria-hidden="true">B</div><div><div class="brand-name">BOSTON</div><div class="brand-subtitle" id="neighborhood-label">Back Bay, Massachusetts</div></div></div>
    <div class="hud location-pill" id="location-pill"><span class="location-dot"></span><span class="location-text"><span id="location-label">Copley Square</span><span class="next-street hidden" id="next-street"><span class="next-prefix">Next</span><span id="next-street-label"></span></span></span><span class="gps-guide hidden" id="gps-guide" data-testid="gps-guide"><span class="gps-arrow" id="gps-arrow"></span><span class="gps-copy"><span class="gps-line"><strong class="gps-distance" id="gps-distance"></strong><span class="gps-instruction" id="gps-instruction"></span></span><span class="gps-summary" id="gps-summary"></span></span><span class="sr-only" id="gps-announce" role="status" aria-live="polite"></span></span></div>
    <nav class="hud travel-switch" aria-label="Travel mode"><button data-travel="drive" data-testid="mode-drive" class="active" aria-pressed="true" aria-label="Drive mode">Drive <kbd>1</kbd></button><button data-travel="bike" data-testid="mode-bike" aria-pressed="false" aria-label="Ultra Bee bike mode">Ultra Bee <kbd>2</kbd></button><button data-travel="helicopter" data-testid="mode-helicopter" aria-pressed="false" aria-label="Helicopter mode">Helicopter <kbd>3</kbd></button><button data-travel="walk" data-testid="mode-walk" aria-pressed="false" aria-label="Walk mode">Walk <kbd>4</kbd></button><span class="pad-only pad-switch">${g('DpadLR')}</span></nav>
    <nav class="hud toolbar" aria-label="Drive controls">
      <button class="tool-btn wide" id="open-map" aria-label="Open map" title="Map · M">${svg('map')}<span>Map <span class="key">M</span><span class="pad-only">${g('View')}</span></span></button>
      <button class="tool-btn" id="cycle-camera" aria-label="Change camera" title="Change camera · C">${svg('camera')}</button>
      <button class="tool-btn" id="open-settings" aria-label="Pause and open settings" title="Pause · Esc">${svg('menu')}</button>
    </nav>
    <div class="hud minimap-wrap"><button class="minimap-button" id="minimap-button" aria-label="Open Boston map"><canvas id="minimap" aria-label="Your position in Boston"></canvas></button><span class="minimap-north">N</span><div class="map-caption">Explore Boston <kbd>M</kbd><span class="pad-only">${g('View')}</span></div></div>
    <div class="hud speed-cluster" aria-label="Vehicle instruments"><div class="speed-label"><span id="gear" class="gear">D</span><span id="journey-label">AFTERNOON DRIVE</span></div><div><span class="speed-value" id="speed-value">0</span><span class="speed-unit">MPH</span></div><div class="altitude-readout hidden" id="altitude-readout"><div class="altitude-number"><span id="altitude-value">0</span><span class="altitude-unit">FT</span></div><div class="altitude-caption">Above ground <span id="vertical-speed">LEVEL</span></div></div><div class="speed-line"><div class="speed-fill" id="speed-fill"></div></div><div class="camera-label" id="camera-label">Chase camera</div></div>
    <div class="hud hint" id="drive-hint"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span><span><kbd>Space</kbd> Handbrake</span><span><kbd>R</kbd> Reset</span></div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
    <div class="storrow-toast" id="storrow-toast" role="status" aria-live="polite"></div>
    <button class="storrow-recovery hidden" id="storrow-recovery" aria-label="Repair truck and return to the road">Repair &amp; return to road <kbd>R</kbd></button>
    <section class="welcome" id="welcome" aria-label="Welcome to Boston">
      <img class="welcome-scene" id="welcome-scene" src="${import.meta.env.BASE_URL}title-scene.jpg" alt="" aria-hidden="true"><div class="welcome-veil" id="welcome-veil" aria-hidden="true"></div><div class="welcome-shade" aria-hidden="true"></div>
      <div class="welcome-top">${EMBLEM}<div class="welcome-wordmark"><span>BOSTON</span><span class="welcome-slash">/</span><span class="welcome-accent">FREE DRIVE</span></div></div>
      <div class="welcome-content"><div class="welcome-eyebrow">NO MISSIONS. NO TIMER.</div><h1>Boston.</h1><p class="welcome-description">Just the city, from the Pike to the Tobin. Pick a direction and drive.</p>
        <div class="welcome-loader"><div class="loading-row"><span class="loading-copy" id="loading-copy" role="status">${LOAD_STEPS[0][1]}</span><span class="loading-pct" id="loading-pct" aria-hidden="true">0%</span></div><div class="loading-track" id="loading-track" role="progressbar" aria-label="Loading Boston" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="loading-progress" id="loading-progress"></div></div>
          <div class="ready-row"><span class="ready-copy">Your car is ready.</span><button class="welcome-start" id="start-drive" disabled data-testid="start-drive">Start driving <span class="pad-only">${g('A')}</span>${svg('arrow')}</button></div></div>
        <div class="welcome-foot" id="welcome-foot">Single player / Keyboard, touch or gamepad</div>
        <div class="previous-session hidden" id="previous-session"><button type="button" class="text-btn" id="copy-session-report">Copy previous session report</button><span id="session-copy-status" role="status"></span><textarea class="hidden" id="session-report" readonly rows="3" aria-label="Previous session report"></textarea></div></div>
      <div class="welcome-tip"><span class="welcome-tip-count" id="welcome-tip-count">TIP 01 / 05</span><p id="welcome-tip">${LOAD_TIPS[0]}</p></div>
      <div class="welcome-coordinate">42.3499° N &nbsp; 71.0773° W</div>
    </section>
    <section class="modal-scrim hidden" id="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="panel"><button class="close-btn" id="close-settings" aria-label="Resume driving">${svg('close')}</button><div class="eyebrow">Take a moment</div><h2 id="settings-title">Your afternoon.</h2>
        <div class="touch-settings"><span class="setting-label">Touch controls</span><div class="segments" aria-label="Touch control layout"><button data-touch-mode="analog" class="active" aria-pressed="true">Steering + pedals</button><button data-touch-mode="joystick" aria-pressed="false">Combined joystick</button></div><p class="touch-help" id="touch-help">Drag left or right to steer. Use Gas and Brake to control speed. Stop before choosing D or R.</p>
        <span class="setting-label">Your vehicle</span><div class="segments" aria-label="Mobile travel mode"><button data-travel="drive" class="active" aria-pressed="true">Car</button><button data-travel="bike" aria-pressed="false">Ultra Bee</button><button data-travel="helicopter" aria-pressed="false">Helicopter</button><button data-travel="walk" aria-pressed="false">On foot</button></div></div>
        <label class="setting-label" for="car-select">Your car</label><select class="car-select" id="car-select" aria-describedby="car-description car-pad-help">${Object.entries(PLAYER_CARS).map(([id,car])=>`<option value="${id}"${id===DEFAULT_CAR?' selected':''}>${car.name}</option>`).join('')}</select><p class="touch-help" id="car-description">${PLAYER_CARS[DEFAULT_CAR].description}</p><p class="touch-help pad-only" id="car-pad-help">${g('DpadLR')} Change car</p>
        <span class="setting-label">Time of day</span><div class="segments" aria-label="Time of day"><button data-light="golden" class="active" aria-pressed="true">Golden hour</button><button data-light="day" aria-pressed="false">Daylight</button><button data-light="night" aria-pressed="false">Night</button></div>
        <span class="setting-label">Your view</span><div class="segments" aria-label="Camera"><button data-camera="chase" class="active" aria-pressed="true">Chase</button><button data-camera="hood" aria-pressed="false">Hood</button><button data-camera="cockpit" aria-pressed="false">Cockpit</button><button data-camera="aerial" aria-pressed="false">Aerial</button></div>
        <span class="setting-label">City sound</span><div class="segments" aria-label="City sound"><button data-sound="on" class="active" aria-pressed="true">Sound on</button><button data-sound="off" aria-pressed="false">Muted</button></div>
        <span class="setting-label">Graphics</span><div class="segments" aria-label="Graphics quality"><button data-quality="high" class="active" aria-pressed="true">Detailed</button><button data-quality="balanced" aria-pressed="false">Balanced</button></div>
        <span class="setting-label">City traffic</span><div class="segments" aria-label="Traffic density"><button data-traffic-density="low" class="active" aria-pressed="true">Low</button><button data-traffic-density="medium" class="" aria-pressed="false">Medium</button><button data-traffic-density="high" class="" aria-pressed="false">High</button></div>
        <span class="setting-label">Pedestrians</span><div class="segments" aria-label="Pedestrian density"><button data-pedestrian-density="low" class="" aria-pressed="false">Low</button><button data-pedestrian-density="medium" class="active" aria-pressed="true">Medium</button><button data-pedestrian-density="high" class="" aria-pressed="false">High</button></div>
        <span class="setting-label">HUD diagnostics</span><div class="segments" aria-label="HUD diagnostics"><button data-hud="performance" aria-pressed="false">Performance <kbd>P</kbd></button><button data-hud="debug" aria-pressed="false">Debug <kbd>&#96;</kbd></button></div>
        <div class="controls-grid" id="controls-help"><span>Accelerate / brake & reverse</span><span><kbd>W</kbd> <kbd>S</kbd></span><span>Steer</span><span><kbd>A</kbd> <kbd>D</kbd></span><span>Handbrake</span><kbd>Space</kbd><span>Car / Ultra Bee / helicopter / on foot</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Map / change camera</span><span><kbd>M</kbd> <kbd>C</kbd></span><span>Horn / mute sound</span><span><kbd>F</kbd> <kbd>N</kbd></span><span>Reset car / hide interface</span><span><kbd>R</kbd> <kbd>H</kbd></span><span>Pause</span><kbd>Esc</kbd></div>
        <div class="panel-actions"><button class="primary" id="resume-drive">Keep driving ${svg('arrow')}</button><button class="text-btn" id="reset-drive">Reset car</button></div><div style="margin-top:20px"><button class="text-btn" id="open-credits">About this city</button></div>
      </div>
    </section>
    <section class="modal-scrim hidden" id="credits-modal" role="dialog" aria-modal="true" aria-labelledby="credits-title"><div class="panel"><button class="close-btn" id="close-credits" aria-label="Back to settings">${svg('close')}</button><div class="eyebrow">An independent prototype</div><h2 id="credits-title">A real place.</h2><div class="credits-copy"><p>Built around Boston’s real streets, building shapes, and hills. Façades and street details are artistic interpretations; this is an exploration game, not a navigation service.</p><ul id="source-list"></ul><p>Original game implementation with Three.js and Rapier.</p></div></div></section>
    <section class="map-modal hidden" id="map-modal" role="dialog" aria-modal="true" aria-labelledby="map-title"><div class="map-header"><div><div class="eyebrow">The Boston atlas</div><h2 id="map-title">Find your next turn.</h2></div><button class="close-map" id="close-map">Back to driving <kbd>M</kbd><span class="pad-only">${g('B')}</span></button></div><canvas id="fullmap" aria-label="Interactive map of Boston streets, buildings and landmarks"></canvas><div class="map-tools"><button id="map-zoom-in" aria-label="Zoom map in">+</button><button id="map-zoom-out" aria-label="Zoom map out">−</button><button id="map-center" aria-label="Center map on car">${svg('target')}</button><button id="map-overview" aria-label="Show all Boston destinations" title="Show all destinations">${svg('map')}</button></div><aside class="map-places" id="map-places"><div class="map-route" id="map-route"><p class="map-route-hint" id="map-route-hint"></p><div class="map-route-card hidden" id="map-route-card" data-testid="map-route-card"><span class="map-route-label">GPS destination</span><strong id="map-route-name"></strong><span class="map-route-meta" id="map-route-meta"></span><button class="map-route-clear" id="clear-destination" data-testid="clear-destination">Clear destination</button></div></div><div class="map-places-heading">Places to explore<span>Choose a place to start nearby</span></div><div class="map-destinations" id="map-destinations" role="navigation" aria-label="Landmark destinations"></div></aside><div class="map-note">Drag to explore · Scroll to zoom</div></section>
    ${TOUCH_DRIVING_MARKUP}
    <div class="flight-touch suspended" id="flight-touch" aria-label="Touch helicopter controls"><div class="flight-movement"><span class="touch-control-caption">Move</span><div class="flight-pad"><button class="touch-btn" data-touch="accelerate" aria-label="Fly forward">↑</button><button class="touch-btn" data-touch="reverse" aria-label="Fly backward">↓</button><button class="touch-btn" data-touch="left" aria-label="Move helicopter left">←</button><button class="touch-btn" data-touch="right" aria-label="Move helicopter right">→</button></div></div><div class="flight-actions"><span class="touch-control-caption">Turn / altitude</span><div class="flight-pad"><button class="touch-btn" data-touch="yaw-left" aria-label="Rotate helicopter left">↶</button><button class="touch-btn" data-touch="yaw-right" aria-label="Rotate helicopter right">↷</button><button class="touch-btn" data-touch="descend" aria-label="Descend">⇩</button><button class="touch-btn" data-touch="ascend" aria-label="Ascend">⇧</button></div></div></div>
    <section class="modal-scrim hidden" id="graphics-modal" role="dialog" aria-modal="true" aria-labelledby="graphics-title">
      <div class="panel"><div class="eyebrow">Drive paused</div><h2 id="graphics-title">Graphics interrupted.</h2>
        <p id="graphics-status" role="status">Waiting for the browser to restore graphics. Your drive is paused here.</p>
        <div class="panel-actions"><button class="primary" id="resume-graphics" disabled>Resume drive</button><button class="text-btn" id="reload-graphics">Reload game</button></div>
        <p><button class="text-btn" id="copy-graphics-report">Copy interruption report</button></p>
        <textarea class="hidden" id="graphics-report" readonly rows="6" aria-label="Graphics interruption report"></textarea>
        <div id="graphics-copy-status" role="status"></div>
      </div>
    </section>
  `;
  const el = <T extends HTMLElement = HTMLElement>(id: string) => host.querySelector<T>(`#${id}`)!;
  const disposers: (() => void)[] = [];
  const on = (target: EventTarget, event: string, listener: EventListener, options?: AddEventListenerOptions) => {
    target.addEventListener(event, listener, options); disposers.push(() => target.removeEventListener(event, listener, options));
  };
  const click = (id: string, fn: () => void) => on(el(id), 'click', fn);
  const mini = el<HTMLCanvasElement>('minimap'), full = el<HTMLCanvasElement>('fullmap');
  const miniContext = mini.getContext('2d')!, fullContext = full.getContext('2d')!;
  // The traces over the drivable Zakim survey mesh carry I-93 across the Charles on both maps.
  const mapRoadList=city.surveyRoads?.length?[...city.roads,...city.surveyRoads]:city.roads;
  const minimapLabels=createMinimapLabeler(mapRoadList);
  // GPS: a destination set from the atlas, its route on both maps and the next maneuver in the location pill.
  const nav=createNavigator(city);
  let guidance:Guidance|null=null,lastGuidance=0,guideIcon='',announced='',reroutes=0;
  let started = false, ready = false, mapOpen = false, settingsOpen = false, creditsOpen = false;
  let graphicsInterrupted = false, graphicsRestored = false;
  let graphicsFocus: HTMLElement | null = null;
  let graphicsReport = '';
  let previousSessionReport='';
  try { graphicsReport = localStorage.getItem('backbay-graphics-interruption-v1') ?? ''; } catch { /* Optional storage. */ }
  let camera: CameraMode = 'chase', lighting: LightingMode = 'golden', sound = true;
  let travelMode: TravelMode = 'drive', altitude = 0;
  let carId:PlayerCarId=DEFAULT_CAR;
  let state: VehicleState = { ...city.spawn, y: 1, speed: 0, steering: 0 };
  let lastMapDraw = 0, lastLocation = 0, toastTimer = 0, storrowTimer = 0, nextShown = false;
  let mapCenter: Point2 = [(city.bounds.minX + city.bounds.maxX) / 2, (city.bounds.minZ + city.bounds.maxZ) / 2];
  let mapZoom = 1;
  let previousFocus: HTMLElement | null = null;
  // Tips follow the last device used: a controller once one is detected or touched, the keyboard again on a key press.
  let inputMode: 'keyboard' | 'gamepad' = 'keyboard', padConnected = false;
  const flightTouch=createFlightTouchControls(el('flight-touch'),()=>!isPaused()&&(travelMode==='helicopter'||travelMode==='walk'));
  const touchMedia = matchMedia('(any-pointer: coarse)');
  let touchSeen = false;
  const touchDriving = createTouchDrivingControls(host,{isPaused});
  let touchMode: TouchDrivingMode = 'analog';
  try { if(localStorage.getItem('boston-touch-controls-v1')==='joystick')touchMode='joystick'; } catch { /* Optional preferences. */ }
  function setTouchMode(mode:TouchDrivingMode,persist=false){
    touchMode=mode;touchDriving.setMode(mode);
    host.querySelectorAll<HTMLButtonElement>('[data-touch-mode]').forEach(button=>{const selected=button.dataset.touchMode===mode;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});
    el('touch-help').textContent=mode==='analog'?'Drag left or right to steer. Use Gas and Brake to control speed. Stop before choosing D or R.':'Push up to accelerate and left or right to steer. Pull down to brake, then reverse. Release to coast.';
    if(persist)try{localStorage.setItem('boston-touch-controls-v1',mode);}catch{/* Optional preferences. */}
  }
  setTouchMode(touchMode);
  function updateTouchAvailability(){const touch=touchMedia.matches||touchSeen;host.classList.toggle('touch-enabled',touch);renderMapHints();resize();}
  on(touchMedia,'change',updateTouchAvailability);
  on(document,'pointerdown',event=>{if((event as PointerEvent).pointerType==='touch'&&!touchSeen){touchSeen=true;updateTouchAvailability();}},{capture:true,passive:true});
  for(const type of ['selectstart','contextmenu'])on(host,type,event=>{
    if(!(event.target instanceof Element&&event.target.matches('textarea#session-report,textarea#graphics-report')))event.preventDefault();
  });
  // These surfaces use pointer events. Suppress their later compatibility click
  // so a held thumb cannot activate a menu that opens during an interruption.
  on(host,'touchstart',event=>{
    if(event.cancelable&&event.target instanceof Element&&event.target.closest('#touch-steering,[data-drive-action]'))event.preventDefault();
  },{passive:false});
  const neighborhoods=indexAreas(city.neighborhoods??[]);
  // Draw order: tunnels beneath the streets, motorway decks above them.
  // A highway's walled cut is a tunnel record too: its open stretches draw as the highway they are, over the dashed line of its roofed parts.
  const roadStretches=mapRoadList.flatMap(road=>[road,...(road.highway?openStretches(road).map(points=>({...road,points,tunnel:undefined})):[])]);
  const mapRoads=mapLayer(roadStretches.map(road=>{
    const highway=!!(isMotorway(road)||road.highway);
    return {road,highway:highway&&!road.tunnel,rank:road.tunnel?0:highway?2:1,...pointBounds(road.points)};
  }).sort((a,b)=>a.rank-b.rank));
  const boxed=<T extends {rings:Point2[][]}>(areas:T[])=>areas.filter(a=>a.rings[0]?.length).map(area=>({area,...pointBounds(area.rings[0])}));
  const mapParks=mapLayer(boxed(city.parks??[])),mapWater=mapLayer(boxed(city.water??[]));
  // Logan's airfield (airfield.json): aprons, taxiways and runways in three greys, the runways named on the large map.
  const AIRFIELD_INK:Record<string,string>={shoulder:'#d3d4cb',apron:'#d0cec4',taxiway:'#bcbdb7',runway:'#8a9190'};
  // Boot attaches the airfield after the interface exists, so its polygons are boxed at the first draw that finds it.
  let airfieldAreas:{area:{rings:Point2[][];layer:string};minX:number;maxX:number;minZ:number;maxZ:number}[]|undefined;
  const mapAirfield=()=>airfieldAreas??=city.airfield?AIRFIELD_LAYERS.flatMap(layer=>Object.keys(city.airfield!.tiles).flatMap(key=>boxed(airfieldPolygons(city.airfield!,key,layer).map(rings=>({rings,layer}))))):undefined;
  const metro=isMetroCity(city)?city:undefined;
  // Footprints come from the hull index in a metro, so the map shows every
  // building whether or not its tile is streamed in; zoomed far out they are skipped.
  // A hidden hull is a bridge or the convex hull of a whole complex (the Prudential's spans
  // Huntington Avenue and the streets around it), so the map draws the complex by its massing
  // fragments instead, beneath the streets since they are coarse terraces.
  type MapBuilding=Pick<Building,'footprint'|'center'>&{landmark?:string|boolean;n?:number;fragment?:boolean};
  const mapBuildings=(minX:number,maxX:number,minZ:number,maxZ:number,scale:number):MapBuilding[]=>metro?(scale<.09?[]:metro.index.query(minX,maxX,minZ,maxZ).filter(drawsFarMassing).slice(0,9000)):city.buildings;
  // Streamed exact-mesh buildings draw their roof outline in place of their hull and fragments.
  const planPaths=new WeakMap<BuildingPlan,Path2D>();
  const planPath=(plan:BuildingPlan)=>{
    let path=planPaths.get(plan);if(path)return path;path=new Path2D();const t=plan.triangles;
    for(let i=0;i<t.length;i+=6){path.moveTo(t[i],t[i+1]);path.lineTo(t[i+2],t[i+3]);path.lineTo(t[i+4],t[i+5]);path.closePath();}
    planPaths.set(plan,path);return path;
  };
  const mapExtent=Math.max(city.bounds.maxX-city.bounds.minX,city.bounds.maxZ-city.bounds.minZ);
  const neighborhoodAt=(x:number,z:number)=>areaAt(neighborhoods,x,z)?.name??'Boston';
  let latestStats:InterfaceStats={};
  const diagnostics=createDiagnostics(host,()=>{
    const road=(travelMode!=='helicopter'?sampleDriveSurface(city,state.x,state.z,state.y).road:undefined)??closestRoad(city,state.x,state.z,false,{height:state.y,survey:true}).road;
    return{state:{...state},groundHeight:latestStats.groundHeight??0,road:{name:road.name,id:road.id},neighborhood:neighborhoodAt(state.x,state.z),camera,lighting,quality:latestStats.quality??'high',travelMode,
      performance:latestStats.performance??{fps:latestStats.fps??0,frameMs:0,drawCalls:0,triangles:0,geometries:0,textures:0,traffic:0,transit:0,pedestrians:0},graphicsInterruption:graphicsReport||undefined,previousSession:previousSessionReport||undefined};
  });
  const statsHelp='<span>Performance / debug stats</span><span><kbd>P</kbd> <kbd>&#96;</kbd></span>';
  el('controls-help').insertAdjacentHTML('beforeend',statsHelp);

  function isPaused() { return graphicsInterrupted || !started || mapOpen || settingsOpen || creditsOpen; }
  function updatePause() {
    const paused = isPaused();
    clearFlightInput();touchDriving.setSuspended(paused);
    el('flight-touch').classList.toggle('suspended', paused);
    callbacks.onPause(paused);
    diagnostics.suspend(paused);
  }
  function focusModal(id: string, first: string) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el(id).classList.remove('hidden'); el(first).focus();
  }
  function restoreFocus() { previousFocus?.focus(); previousFocus = null; }
  function setMap(open: boolean) {
    if (!started) return;
    mapOpen = open;
    if (open) {
      settingsOpen = false; creditsOpen = false;
      el('settings-modal').classList.add('hidden'); el('credits-modal').classList.add('hidden');
      mapCenter = [(city.bounds.minX + city.bounds.maxX) / 2, (city.bounds.minZ + city.bounds.maxZ) / 2];
      mapZoom = 1;
      renderRouteCard(); focusModal('map-modal', 'close-map'); resize(); if (nav.active) frameRoute(); drawFullMap();
    } else { clearMapGesture();el('map-modal').classList.add('hidden'); restoreFocus(); }
    updatePause();
  }
  function setSettings(open: boolean) {
    if (!started) return;
    settingsOpen = open;
    if (open) {
      if (mapOpen) setMap(false);
      const touch=host.classList.contains('touch-enabled');
      focusModal('settings-modal',touch?'close-settings':'resume-drive');
      if(touch)el('settings-modal').querySelector<HTMLElement>('.panel')!.scrollTop=0;
    }
    else { el('settings-modal').classList.add('hidden'); restoreFocus(); }
    updatePause();
  }
  function setCamera(mode: CameraMode, notify = false) {
    host.classList.toggle('in-cockpit',mode==='cockpit');
    if(mode==='cockpit')resizeCanvas(mini);
    camera = mode; const name = travelMode === 'helicopter' && mode === 'hood' ? 'Cockpit camera' : travelMode==='bike'&&mode==='hood'?'Rider camera':travelMode==='walk'&&mode==='hood'?'First-person view':travelMode==='walk'&&mode==='chase'?'Over the shoulder':cameraNames[mode]; el('camera-label').textContent = name;
    host.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach(b => { const active = b.dataset.camera === mode; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active)); });
    if (notify) { callbacks.onCamera(mode); toast(name); }
  }
  function setLighting(mode: LightingMode, notify = false) {
    lighting = mode;
    host.querySelectorAll<HTMLButtonElement>('[data-light]').forEach(b => { const active = b.dataset.light === mode; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active)); });
    if (notify) callbacks.onLighting(mode);
  }
  function cycleCamera() { const modes: CameraMode[] = travelMode==='drive' ? ['chase', 'hood', 'cockpit', 'aerial'] : ['chase', 'hood', 'aerial']; setCamera(modes[(modes.indexOf(camera) + 1) % modes.length], true); }
  function setSound(enabled: boolean, notify = false) {
    sound = enabled;
    host.querySelectorAll<HTMLButtonElement>('[data-sound]').forEach(b => { const active = (b.dataset.sound === 'on') === enabled; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active)); });
    if (notify) { callbacks.onSound?.(enabled); toast(enabled ? 'City sound on' : 'Sound muted'); }
  }
  function setQuality(mode: QualityMode, notify = false) {
    host.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach(button => { const active=button.dataset.quality===mode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active)); });
    if(notify)callbacks.onQuality?.(mode);
  }
  function setTravelMode(mode: TravelMode, notify = false) {
    const changed = travelMode !== mode;
    travelMode = mode;
    const flying = mode === 'helicopter',riding=mode==='bike',walking=mode==='walk';
    host.classList.toggle('riding',riding);
    host.classList.toggle('flying', flying);
    host.classList.toggle('walking', walking);
    // On foot the helicopter's touch pad moves the walker; its altitude pair becomes Run and Jump.
    const pad=el('flight-touch');pad.setAttribute('aria-label',walking?'Touch walking controls':'Touch helicopter controls');
    pad.querySelector('.flight-actions .touch-control-caption')!.textContent=walking?'Turn / run · jump':'Turn / altitude';
    for(const [action,flight,foot,flightText,footText] of [['accelerate','Fly forward','Walk forward','↑','↑'],['reverse','Fly backward','Walk backward','↓','↓'],['left','Move helicopter left','Step left','←','←'],['right','Move helicopter right','Step right','→','→'],['yaw-left','Rotate helicopter left','Turn left','↶','↶'],['yaw-right','Rotate helicopter right','Turn right','↷','↷'],['descend','Descend','Run','⇩','RUN'],['ascend','Ascend','Jump','⇧','JUMP']]){
      const button=pad.querySelector<HTMLButtonElement>(`[data-touch="${action}"]`)!;button.setAttribute('aria-label',walking?foot:flight);button.textContent=walking?footText:flightText;button.classList.toggle('word',walking&&footText.length>1);
    }
    clearFlightInput();touchDriving.setTravelMode(mode);
    host.querySelectorAll<HTMLButtonElement>('[data-travel]').forEach(button => { const active = button.dataset.travel === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
    el('altitude-readout').classList.toggle('hidden', !flying);
    el('journey-label').textContent = flying ? 'ABOVE BOSTON' : riding ? 'ULTRA BEE · ELECTRIC' : walking ? 'ON FOOT' : 'AFTERNOON DRIVE';
    el('resume-drive').innerHTML = `${flying ? 'Keep flying' : walking ? 'Keep walking' : 'Keep driving'} ${svg('arrow')}`;
    el('reset-drive').textContent = flying ? 'Reset helicopter' : riding ? 'Reset bike' : walking ? 'Back to the sidewalk' : 'Reset car';
    el('close-settings').setAttribute('aria-label', flying ? 'Resume flying' : walking ? 'Resume walking' : 'Resume driving');
    el('close-map').innerHTML = `Back to ${flying ? 'flying' : walking ? 'walking' : 'driving'} <kbd>M</kbd><span class="pad-only">${g('B')}</span>`;
    el('map-center').setAttribute('aria-label', flying ? 'Center map on helicopter' : riding ? 'Center map on bike' : walking ? 'Center map on yourself' : 'Center map on car');
    host.querySelector('.toolbar')?.setAttribute('aria-label', flying ? 'Flight controls' : walking ? 'Walking controls' : 'Drive controls');
    host.querySelector<HTMLButtonElement>('[data-camera="hood"]')!.textContent = flying ? 'Cockpit' : riding ? 'Rider' : walking ? 'First person' : 'Hood';
    host.querySelector<HTMLButtonElement>('[data-camera="cockpit"]')!.hidden = mode!=='drive';
    renderControlTips();
    host.querySelectorAll<HTMLButtonElement>('[data-destination]').forEach(button => { const name = button.querySelector('strong')?.textContent; button.setAttribute('aria-label', `${flying ? 'Fly' : walking ? 'Start walking' : 'Start driving'} near ${name}`); });
    setCamera(camera);
    // A deliberate mode switch brings a hidden HUD back so the new mode's instruments show.
    if (notify && changed) { setHudHidden(false); callbacks.onTravelMode?.(mode); toast(flying ? (host.classList.contains('touch-enabled') ? 'Left: move · Right: turn and altitude' : (inputMode==='gamepad'?'Helicopter · RT to rise, LT to descend':'Helicopter · Space to rise, Shift to descend')) : riding ? (host.classList.contains('touch-enabled')?'Ultra Bee · Accelerate, then tap Wheelie':'Ultra Bee · Accelerate, then X for a 3-second wheelie') : walking ? (host.classList.contains('touch-enabled')?'On foot · Hold Run, tap Jump':inputMode==='gamepad'?'On foot · RT to run, A to jump':'On foot · Shift to run, Space to jump') : 'Back behind the wheel.'); }
  }
  /** HUD hint and settings reference for the current vehicle and input device. */
  function renderControlTips(){
    const flying=travelMode==='helicopter',riding=travelMode==='bike',walking=travelMode==='walk';
    renderMapHints();
    if(inputMode==='gamepad'){renderGamepadTips(flying,riding,walking);return;}
    el('drive-hint').innerHTML = flying
      ? '<span><kbd>W</kbd><kbd>S</kbd> Forward / back</span><span><kbd>A</kbd><kbd>D</kbd> Strafe</span><span><kbd>Q</kbd><kbd>E</kbd> Turn</span><span><kbd>Space</kbd> Up</span><span><kbd>Shift</kbd> Down</span>'
      : riding ? '<span><kbd>W</kbd><kbd>S</kbd> Ride / brake</span><span><kbd>A</kbd><kbd>D</kbd> Steer / lean</span><span><kbd>Space</kbd> Brake</span><span><kbd>X</kbd> Wheelie · 3s</span>'
      : '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span><span><kbd>Space</kbd> Handbrake</span><span><kbd>R</kbd> Reset</span>';
    el('controls-help').innerHTML = flying
      ? '<span>Forward / backward</span><span><kbd>W</kbd> <kbd>S</kbd></span><span>Move left / right</span><span><kbd>A</kbd> <kbd>D</kbd></span><span>Turn left / right</span><span><kbd>Q</kbd> <kbd>E</kbd></span><span>Rise / descend</span><span><kbd>Space</kbd> <kbd>Shift</kbd></span><span>Car / Ultra Bee / helicopter / on foot</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Map / change camera</span><span><kbd>M</kbd> <kbd>C</kbd></span><span>Reset helicopter / hide interface</span><span><kbd>R</kbd> <kbd>H</kbd></span><span>Mute sound</span><kbd>N</kbd><span>Pause</span><kbd>Esc</kbd>'
      : '<span>Accelerate / brake & reverse</span><span><kbd>W</kbd> <kbd>S</kbd></span><span>Steer</span><span><kbd>A</kbd> <kbd>D</kbd></span><span>Handbrake</span><kbd>Space</kbd><span>Car / Ultra Bee / helicopter / on foot</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Map / change camera</span><span><kbd>M</kbd> <kbd>C</kbd></span><span>Horn / mute sound</span><span><kbd>F</kbd> <kbd>N</kbd></span><span>Reset car / hide interface</span><span><kbd>R</kbd> <kbd>H</kbd></span><span>Pause</span><kbd>Esc</kbd>';
    if(riding)el('controls-help').innerHTML='<span>Throttle / brake & reverse assist</span><span><kbd>W</kbd> <kbd>S</kbd></span><span>Lean / steer</span><span><kbd>A</kbd> <kbd>D</kbd></span><span>Both brakes</span><kbd>Space</kbd><span>Wheelie · up to 3 seconds while accelerating</span><kbd>X</kbd><span>Car / Ultra Bee / helicopter / on foot</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Map / camera / reset</span><span><kbd>M</kbd> <kbd>C</kbd> <kbd>R</kbd></span><span>Hide interface / mute / pause</span><span><kbd>H</kbd> <kbd>N</kbd> <kbd>Esc</kbd></span>';
    if(walking){
      el('drive-hint').innerHTML='<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Walk</span><span><kbd>Shift</kbd> Run</span><span><kbd>Space</kbd> Jump</span><span><kbd>Q</kbd><kbd>E</kbd> Turn</span><span><kbd>R</kbd> Sidewalk</span>';
      el('controls-help').innerHTML='<span>Walk forward / back</span><span><kbd>W</kbd> <kbd>S</kbd></span><span>Step left / right</span><span><kbd>A</kbd> <kbd>D</kbd></span><span>Run (hold) / jump</span><span><kbd>Shift</kbd> <kbd>Space</kbd></span><span>Turn the view · or drag</span><span><kbd>Q</kbd> <kbd>E</kbd></span><span>Back to the closest sidewalk</span><kbd>R</kbd><span>Car / Ultra Bee / helicopter / on foot</span><span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span>Map / change camera</span><span><kbd>M</kbd> <kbd>C</kbd></span><span>Hide interface / mute / pause</span><span><kbd>H</kbd> <kbd>N</kbd> <kbd>Esc</kbd></span>';
    }
    el('controls-help').insertAdjacentHTML('beforeend',statsHelp);
  }
  /** Controller tips follow the keyboard layout, mode by mode, with Xbox button names. */
  function renderGamepadTips(flying:boolean,riding:boolean,walking=false){
    const vehicle=flying?'helicopter':riding?'bike':'car';
    el('drive-hint').innerHTML=flying
      ?`<span>${g('LS')} Move</span><span>${g('RS')} Turn</span><span>${g('RT')} Up</span><span>${g('LT')} Down</span>`
      :riding?`<span>${g('LS')} Steer / lean</span><span>${g('RT')}${g('LT')} Ride / brake</span><span>${g('A')} Brake</span><span>${g('X')} Wheelie · 3s</span>`
      :`<span>${g('LS')} Steer</span><span>${g('RT')} Accelerate</span><span>${g('LT')} Brake / reverse</span><span>${g('A')} Handbrake</span><span>${g('DpadDown')} Reset</span>`;
    const rows:[string,string][]=flying
      ?[['Fly forward, back and sideways',g('LS')],['Turn / tilt camera',g('RS')],['Turn with the bumpers',g('LB')+g('RB')],['Rise / descend',g('RT')+g('LT')]]
      :riding?[['Throttle / brake & reverse assist',g('RT')+g('LT')],['Lean / steer',g('LS')],['Both brakes',g('A')],['Wheelie · up to 3 seconds while accelerating',g('X')],['Look around / look back',g('RS')+g('R3')]]
      :[['Accelerate / brake & reverse',g('RT')+g('LT')],['Steer',g('LS')],['Handbrake',g('A')],['Horn · press the left stick',g('L3')],['Look around / look back',g('RS')+g('R3')]];
    if(walking){
      el('drive-hint').innerHTML=`<span>${g('LS')} Walk</span><span>${g('RT')} Run</span><span>${g('A')} Jump</span><span>${g('RS')} Look</span><span>${g('DpadDown')} Sidewalk</span>`;
      rows.splice(0,rows.length,['Walk · push further to walk faster',g('LS')],['Run (hold)',g('RT')+g('X')+g('L3')],['Jump',g('A')],['Turn / tilt the view',g('RS')]);
    }
    rows.push(['Change camera',g('Y')],['Car / Ultra Bee / helicopter / on foot',g('DpadLR')],[walking?'Back to the closest sidewalk':`Reset ${vehicle}`,g('DpadDown')],['Map / pause',g('View')+g('Menu')],['Menus: move / select / back',g('Dpad')+g('A')+g('B')]);
    el('controls-help').innerHTML=rows.map(([label,buttons])=>`<span>${label}</span><span class="pad-keys">${buttons}</span>`).join('');
  }
  function mapNote(){return inputMode==='gamepad'?'Left stick to pan · Triggers to zoom · RB to set a destination · D-pad to choose a place':host.classList.contains('touch-enabled')?'Drag to explore · Pinch to zoom · Tap a street for directions':'Drag to explore · Scroll to zoom · Click a street for directions';}
  function renderMapHints(){
    host.querySelector('.map-note')!.textContent=mapNote();
    el('map-route-hint').textContent=inputMode==='gamepad'?'Press RB to set a GPS destination at the center of the map.':`${host.classList.contains('touch-enabled')?'Tap':'Click'} any street on the map for GPS directions.`;
    drawFullMap();
  }
  function setInputMode(mode:'keyboard'|'gamepad'){
    if(inputMode===mode)return;
    inputMode=mode;host.classList.toggle('gamepad',mode==='gamepad');renderControlTips();
  }
  // Menus take controller focus from the D-pad (or left stick) and A presses the focused button.
  const padTargets=(surface:HTMLElement)=>Array.from(surface.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), a[href]')).filter(item=>item.getClientRects().length>0&&getComputedStyle(item).visibility!=='hidden');
  function padFocus(surface:HTMLElement,direction:PadDirection,fallback:HTMLElement){
    const items=padTargets(surface),current=items.find(item=>item===document.activeElement);
    if(!current){(items.includes(fallback)?fallback:items[0])?.focus();return;}
    const next=spatialNeighbor(current.getBoundingClientRect(),items.map(item=>item.getBoundingClientRect()),direction);
    if(next>=0)items[next].focus();
  }
  function padMenu(frame:PadFrame,surface:HTMLElement,fallback:HTMLElement,nav=frame.nav){
    const focused=document.activeElement;
    // Native pickers need a trusted pointer/keyboard event to open. Controllers
    // change the focused select directly; up/down still move through settings.
    if(focused instanceof HTMLSelectElement&&surface.contains(focused)){
      if(nav==='left'||nav==='right'||frame.pressed.has('A')){
        focused.selectedIndex=(focused.selectedIndex+(nav==='left'?-1:1)+focused.options.length)%focused.options.length;
        focused.dispatchEvent(new Event('change',{bubbles:true}));return;
      }
    }
    if(nav)padFocus(surface,nav,fallback);
    if(frame.pressed.has('A')){const current=padTargets(surface).find(item=>item===document.activeElement);if(current)current.click();else fallback.focus();}
  }
  /** One controller frame from the render loop. Driving and flight read the same frame in main.ts. */
  function handleGamepad(frame:PadFrame){
    // Losing the controller in use pauses, even when an idle or virtual device stays connected.
    if(frame.lost){setInputMode('keyboard');if(started){toast('Controller disconnected');if(!isPaused())setSettings(true);}}
    if(frame.connected!==padConnected){
      padConnected=frame.connected;
      el('welcome-foot').textContent=frame.connected?'Single player / Controller connected':'Single player / Keyboard, touch or gamepad';
      if(frame.connected){setInputMode('gamepad');if(started)toast('Controller connected');}
    }
    if(!frame.connected)return;
    if(frame.active)setInputMode('gamepad');
    const pressed=(button:PadButton)=>frame.pressed.has(button);
    if(graphicsInterrupted){padMenu(frame,el('graphics-modal'),el('resume-graphics'));return;}
    if(!started){
      if(!ready)return;
      // Menu, or A with nothing in the title screen focused, starts the drive.
      if(pressed('Menu')||(pressed('A')&&!padTargets(el('welcome')).some(item=>item===document.activeElement)))start();else padMenu(frame,el('welcome'),el('start-drive'));
      return;
    }
    if(creditsOpen){if(pressed('B')||pressed('Menu'))el('close-credits').click();else padMenu(frame,el('credits-modal'),el('close-credits'));return;}
    if(mapOpen){
      if(pressed('B')||pressed('View')){setMap(false);return;}
      if(pressed('Menu')){setSettings(true);return;}
      if(pressed('Y'))el('map-center').click();else if(pressed('X'))el('map-overview').click();
      else if(pressed('RB'))setDestination(...mapCenter);else if(pressed('LB')&&nav.active)clearDestination('Destination cleared');
      // The left stick pans about 700 screen pixels a second; the D-pad picks places.
      if(frame.lx||frame.ly){const step=frame.dt*700/fullScale();mapCenter=[mapCenter[0]+frame.lx*step,mapCenter[1]+frame.ly*step];drawFullMap();}
      if(frame.rt||frame.lt)zoom(Math.exp((frame.rt-frame.lt)*frame.dt*2.2));
      padMenu(frame,el('map-modal'),el('close-map'),frame.lx||frame.ly?null:frame.nav);return;
    }
    if(settingsOpen){
      if(pressed('B')||pressed('Menu'))setSettings(false);else if(pressed('View'))setMap(true);
      else padMenu(frame,el('settings-modal'),el(host.classList.contains('touch-enabled')?'close-settings':'resume-drive'));
      return;
    }
    if(pressed('Menu'))setSettings(true);
    else if(pressed('View'))setMap(true);
    else if(pressed('Y'))cycleCamera();
    else if(pressed('Left')||pressed('Right')){const modes:TravelMode[]=['drive','bike','helicopter','walk'];setTravelMode(modes[(modes.indexOf(travelMode)+(pressed('Right')?1:modes.length-1))%modes.length],true);}
    else if(pressed('Down'))reset();
  }
  function toast(message: string) {
    el('toast').textContent = message; el('toast').classList.add('visible'); window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el('toast').classList.remove('visible'), 2600);
  }
  function clearStorrowed(){
    if(!storrowTimer)return;
    window.clearTimeout(storrowTimer);storrowTimer=0;el('storrow-toast').classList.remove('visible');
  }
  function showStorrowed(){
    clearStorrowed();el('storrow-toast').textContent='You Got Storrowed!';el('storrow-toast').classList.add('visible');
    storrowTimer=window.setTimeout(clearStorrowed,4200);
  }
  // H hides the whole HUD. The toast sits outside .hud so it stays readable and says how to undo it.
  function setHudHidden(hidden: boolean, notify = false) {
    if (host.classList.contains('hud-off') === hidden) return;
    host.classList.toggle('hud-off', hidden);
    if (notify) toast(hidden ? 'Interface hidden · Press H to show it' : 'Interface shown');
  }
  function reset() {
    const result=callbacks.onReset();
    if(result==='blocked'){toast('Road blocked. Try R again when clear.');return;}
    clearStorrowed();toast(result==='retreated'?'Truck repaired · Back before the entrance.':travelMode === 'helicopter' ? 'Ready to lift off.' : travelMode === 'walk' ? 'Back on the sidewalk.' : travelMode === 'bike' ? 'Ready to ride.' : 'Back on the road.');
  }
  /** Routes to the street nearest (x,z), from the map or a test. Returns the snapped point, or null away from every street. */
  function setDestination(x:number,z:number){
    const point=nav.setDestination(x,z,state,travelMode);
    if(!point){toast('No streets near there');return null;}
    guidance=nav.update(state,travelMode);lastGuidance=performance.now();reroutes=nav.reroutes;
    renderRouteCard();renderGuide();drawFullMap();drawMiniMap();
    const plan=nav.plan;
    toast(plan?`Route set · ${formatRouteDistance(plan.length)} · ${formatRouteTime(plan.duration)}`:`Destination set · ${formatRouteDistance(guidance?.distance??0)} away`);
    return point;
  }
  function clearDestination(message?:string){
    const focused=host.querySelector('#clear-destination')===document.activeElement;
    nav.clear();guidance=null;renderRouteCard();renderGuide();drawFullMap();drawMiniMap();
    if(focused)el('close-map').focus();
    if(message)toast(message);
  }
  /** The atlas card: where the route goes and how far, with the button that clears it. */
  function renderRouteCard(){
    const active=nav.active;
    el('map-route-card').classList.toggle('hidden',!active);el('map-route-hint').classList.toggle('hidden',active);
    if(!active)return;
    const point=nav.destination!,plan=nav.plan,street=nav.street;
    el('map-route-name').textContent=street??neighborhoodAt(...point);
    const trip=plan&&travelMode!=='helicopter'?`${formatRouteDistance(guidance?.remaining??plan.length)} · ${formatRouteTime(guidance?.time??plan.duration)}`:`${formatRouteDistance(Math.hypot(point[0]-state.x,point[1]-state.z))} away`;
    el('map-route-meta').textContent=`${street?`${neighborhoodAt(...point)} · `:''}${trip}`;
  }
  const setText=(id:string,text:string)=>{const node=el(id);if(node.textContent!==text)node.textContent=text;};
  /** The location pill turns into the GPS display while a destination is set: the next maneuver, its distance, and the destination with what remains. */
  function renderGuide(){
    const show=nav.active&&!!guidance;
    host.classList.toggle('navigating',show);el('location-pill').classList.toggle('navigating',show);el('gps-guide').classList.toggle('hidden',!show);
    if(!show||!guidance){announced='';return;}
    const street=nav.street,to=`To ${street?abbreviateStreet(street):neighborhoodAt(...nav.destination!)}`;
    let icon:TurnDirection|'arrive'='straight',distance=formatRouteDistance(guidance.distance),instruction:string,summary:string;
    if(guidance.mode==='direct'){instruction=`Destination to the ${guidance.heading}`;summary=to;}
    else if(!guidance.step){instruction='Finding a route';summary=to;}
    else{const step=guidance.step;icon=step.kind==='arrive'?'arrive':step.turn;instruction=step.text;summary=`${to} · ${formatRouteDistance(guidance.remaining)} · ${formatRouteTime(guidance.time)}`;}
    setText('gps-distance',distance);setText('gps-instruction',instruction);setText('gps-summary',summary);
    if(guideIcon!==icon){el('gps-arrow').innerHTML=turnSvg(icon);guideIcon=icon;}
    // Flying, the arrow points at the destination relative to the nose.
    el('gps-arrow').style.transform=guidance.mode==='direct'?`rotate(${(guidance.bearing??0).toFixed(3)}rad)`:'';
    if(instruction!==announced){announced=instruction;el('gps-announce').textContent=guidance.mode==='road'?`${instruction}, ${distance}`:`${instruction}, ${distance} away`;}
  }
  function drawPin(ctx:CanvasRenderingContext2D,[x,y]:Point2,size:number){
    ctx.save();ctx.translate(x,y);ctx.scale(size,size);
    ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-2.5,-5.5,-9,-10,-9,-16);ctx.arc(0,-16,9,Math.PI,0);ctx.bezierCurveTo(9,-10,2.5,-5.5,0,0);ctx.closePath();
    ctx.shadowColor='#12262433';ctx.shadowBlur=5;ctx.shadowOffsetY=1.5;ctx.fillStyle='#d6453a';ctx.fill();
    ctx.shadowColor='transparent';ctx.strokeStyle='#fffaf0';ctx.lineWidth=2;ctx.stroke();
    ctx.beginPath();ctx.arc(0,-16,3.4,0,Math.PI*2);ctx.fillStyle='#fffaf0';ctx.fill();ctx.restore();
  }
  // Title screen progress. Boot reports a few coarse stages, so the shown value eases toward the
  // latest stage, then creeps toward the next while a long step runs. The scene fades in with it.
  let loadTarget=0,loadShown=0,loadSince=performance.now(),loadStep=0,loadFrame=0,loadFailed=false,tipIndex=Math.floor(Math.random()*LOAD_TIPS.length);
  function showTip(){el('welcome-tip').textContent=LOAD_TIPS[tipIndex];el('welcome-tip-count').textContent=`TIP ${String(tipIndex+1).padStart(2,'0')} / ${String(LOAD_TIPS.length).padStart(2,'0')}`;}
  const tipTimer=window.setInterval(()=>{tipIndex=(tipIndex+1)%LOAD_TIPS.length;showTip();},6000);showTip();
  function drawLoading(){
    const pct=Math.floor(loadShown*100),step=Math.max(0,LOAD_STEPS.findIndex(([limit])=>pct<limit));
    el('loading-progress').style.width=`${(loadShown*100).toFixed(1)}%`;el('loading-pct').textContent=`${pct}%`;el('loading-track').setAttribute('aria-valuenow',String(pct));
    el('welcome-veil').style.opacity=(.94-.54*loadShown).toFixed(3);
    if(!loadFailed&&step!==loadStep){loadStep=step;el('loading-copy').textContent=LOAD_STEPS[step][1];}
  }
  function animateLoading(now:number){
    if(ready||loadFailed)return;
    const ceiling=loadTarget+(.97-loadTarget)*.75*(1-Math.exp(-(now-loadSince)/7000));
    loadShown+=(Math.max(loadShown,ceiling)-loadShown)*.06;drawLoading();loadFrame=requestAnimationFrame(animateLoading);
  }
  loadFrame=requestAnimationFrame(animateLoading);
  function start() {
    if (!ready || started) return;
    window.clearInterval(tipTimer);
    started = true; host.classList.remove('not-started'); el('welcome').classList.add('leaving');
    window.setTimeout(() => el('welcome').classList.add('hidden'), 700);
    callbacks.onStart?.(); updatePause();
    el('start-drive').blur();
    if(host.classList.contains('touch-enabled'))toast(touchMode==='analog'?'Left thumb steers · Gas and Brake on the right':'Push up to drive · Down brakes, then reverses');
  }
  click('start-drive', start); click('open-map', () => setMap(true)); click('minimap-button', () => setMap(true)); click('close-map', () => setMap(false));
  click('resume-graphics', () => {
    if (!graphicsRestored || !ready) return;
    graphicsInterrupted = false; el('graphics-modal').classList.add('hidden');
    // Keep any map/settings pause that was already open before the loss.
    updatePause(); if (started && !isPaused()) callbacks.onStart?.();
    if(!started)el('start-drive').focus();else graphicsFocus?.focus();graphicsFocus=null;
  });
  click('reload-graphics', () => location.reload());
  click('copy-graphics-report',()=>{void copyStoredReport(graphicsReport,'graphics-report','graphics-copy-status');});
  click('copy-session-report',()=>{void copyStoredReport(previousSessionReport,'session-report','session-copy-status');});
  async function copyStoredReport(report:string,fieldId:string,statusId:string){
    try{await navigator.clipboard.writeText(report);el(statusId).textContent='Copied. Paste this with your issue.';}
    catch{
      const field=el<HTMLTextAreaElement>(fieldId);field.value=report;
      field.classList.remove('hidden');field.focus();field.select();
      el(statusId).textContent='Select and copy the report.';
    }
  }
  click('cycle-camera', cycleCamera); click('open-settings', () => setSettings(true)); click('close-settings', () => setSettings(false)); click('resume-drive', () => setSettings(false));
  click('reset-drive', () => { reset(); setSettings(false); });
  click('storrow-recovery',()=>reset());
  click('open-credits', () => { creditsOpen = true; el('settings-modal').classList.add('hidden'); focusModal('credits-modal', 'close-credits'); updatePause(); });
  click('close-credits', () => { creditsOpen = false; el('credits-modal').classList.add('hidden'); el('settings-modal').classList.remove('hidden'); el('open-credits').focus(); updatePause(); });
  host.querySelectorAll<HTMLButtonElement>('[data-light]').forEach(b => on(b, 'click', () => setLighting(b.dataset.light as LightingMode, true)));
  host.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach(b => on(b, 'click', () => setCamera(b.dataset.camera as CameraMode, true)));
  host.querySelectorAll<HTMLButtonElement>('[data-sound]').forEach(b => on(b, 'click', () => setSound(b.dataset.sound === 'on', true)));
  host.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach(b => on(b, 'click', () => setQuality(b.dataset.quality as QualityMode, true)));
  host.querySelectorAll<HTMLButtonElement>('[data-touch-mode]').forEach(b=>on(b,'click',()=>setTouchMode(b.dataset.touchMode as TouchDrivingMode,true)));
  host.querySelector('[data-hud="performance"]')!.addEventListener('click',diagnostics.togglePerformance);
  host.querySelector('[data-hud="debug"]')!.addEventListener('click',diagnostics.toggleDebug);
  function setCar(id:PlayerCarId,persist=false){
    carId=id;
    host.classList.toggle('no-dash-map',id==='moving-truck'||id==='supra-mk4');
    (el('car-select') as HTMLSelectElement).value=id;
    el('car-description').textContent=PLAYER_CARS[id].description;
    callbacks.onCar?.(id);
    if(persist)try{localStorage.setItem('boston-player-car-v1',id);}catch{/* Optional preference. */}
  }
  // Ambient population: the buttons, the stored preference and the game's setting together.
  const densities={traffic:{attr:'trafficDensity',key:'boston-traffic-density-v1',noun:'Traffic',notify:(level:DensityLevel)=>callbacks.onTrafficDensity?.(level)},
    pedestrian:{attr:'pedestrianDensity',key:'boston-pedestrian-density-v1',noun:'Pedestrians',notify:(level:DensityLevel)=>callbacks.onPedestrianDensity?.(level)}} as const;
  function setDensity(kind:keyof typeof densities,level:DensityLevel,persist=false){
    const {attr,key,notify}=densities[kind];
    host.querySelectorAll<HTMLButtonElement>(`[data-${kind}-density]`).forEach(button=>{const active=button.dataset[attr]===level;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    notify(level);
    if(persist)try{localStorage.setItem(key,level);}catch{/* Optional preference. */}
  }
  for(const kind of ['traffic','pedestrian'] as const){
    const {attr,key,noun}=densities[kind];
    host.querySelectorAll<HTMLButtonElement>(`[data-${kind}-density]`).forEach(button=>on(button,'click',()=>{const level=button.dataset[attr];if(isDensityLevel(level)){setDensity(kind,level,true);toast(`${noun}: ${level}`);}}));
    let saved:string|null=null;try{saved=localStorage.getItem(key);}catch{/* Optional preference. */}
    setDensity(kind,isDensityLevel(saved)?saved:kind==='traffic'?DEFAULT_TRAFFIC_DENSITY:DEFAULT_PEDESTRIAN_DENSITY);
  }
  on(el('car-select'),'change',()=>{const id=(el('car-select') as HTMLSelectElement).value;if(isPlayerCarId(id)){setCar(id,true);toast(`${PLAYER_CARS[id].name} selected`);}});
  try{const saved=localStorage.getItem('boston-player-car-v1');if(isPlayerCarId(saved))setCar(saved);}catch{/* Optional preference. */}
  host.querySelectorAll<HTMLButtonElement>('[data-travel]').forEach(b => on(b, 'click', () => { if (started && !graphicsInterrupted && (!isPaused()||settingsOpen)) { setTravelMode(b.dataset.travel as TravelMode, true); b.blur(); } }));
  for (const source of city.sources) {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = source.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = source.name;
    li.append(a, document.createTextNode(` — ${source.license}`)); el('source-list').append(li);
  }
  for (const landmark of [...city.landmarks].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    const button = document.createElement('button'); button.className = 'map-destination'; button.dataset.destination = landmark.id;
    const name = document.createElement('strong'), action = document.createElement('span'); name.textContent = landmark.name; action.textContent = `${neighborhoodAt(...landmark.position)} · Start nearby ↗`; button.append(name, action);
    button.setAttribute('aria-label', `Explore ${landmark.name}`);
    on(button, 'click', () => { callbacks.onDestination(landmark.id); setMap(false); toast(`Exploring ${landmark.name}`); }); el('map-destinations').append(button);
  }
  function resizeCanvas(canvas: HTMLCanvasElement) {
    const rect = canvas.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (rect.width > 0 && rect.height > 0) { canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr); }
  }
  let mapViewport={left:30,top:120,right:800,bottom:700};
  function resize() {
    clearFlightInput();clearMapGesture();touchDriving.reset();
    resizeCanvas(mini);
    if(mapOpen){
      resizeCanvas(full);
      const rect=full.getBoundingClientRect(),places=el('map-places').getBoundingClientRect();
      mapViewport=rect.width<=700
        ?{left:18,top:124,right:rect.width-18,bottom:places.top-rect.top-24}
        :{left:78,top:122,right:places.left-rect.left-28,bottom:rect.height-54};
    }
    drawMiniMap();if(mapOpen)drawFullMap();
  }
  /** `pad`: the canvas is the minimap's layer, `pad` px larger than the minimap on every side and without the
   * markers that stay put in the view (see `composeMiniMap`). */
  function drawMap(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, center: Point2, scale: number, large: boolean, pad = 0) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.width / dpr, h = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#edece1'; ctx.fillRect(0, 0, w, h);
    const viewport=large?mapViewport:{left:0,top:0,right:w,bottom:h};
    const centerX=(viewport.left+viewport.right)/2,centerY=(viewport.top+viewport.bottom)/2;
    const project = ([x,z]: Point2): Point2 => [(x - center[0]) * scale + centerX, (z - center[1]) * scale + centerY];
    const inside = (p: Point2, margin = 30) => p[0] > -margin && p[0] < w + margin && p[1] > -margin && p[1] < h + margin;
    // A quiet geographic frame; real road and footprint coordinates carry the map.
    const b1 = project([city.bounds.minX, city.bounds.minZ]), b2 = project([city.bounds.maxX, city.bounds.maxZ]);
    ctx.fillStyle = '#e3e6d7';
    if(city.coverage?.length){for(const polygon of city.coverage){ctx.beginPath();polygon.forEach((point,i)=>{const p=project(point);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);});ctx.closePath();ctx.fill();}}
    else ctx.fillRect(b1[0], b1[1], b2[0] - b1[0], b2[1] - b1[1]);
    const traceRings=(rings:Point2[][])=>{ctx.beginPath();for(const ring of rings){ring.forEach((point,i)=>{const p=project(point);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);});ctx.closePath();}};
    const viewMinX=center[0]-centerX/scale-30,viewMaxX=center[0]+(w-centerX)/scale+30,viewMinZ=center[1]-centerY/scale-30,viewMaxZ=center[1]+(h-centerY)/scale+30;
    const view={minX:viewMinX,maxX:viewMaxX,minZ:viewMinZ,maxZ:viewMaxZ};
    const inView=(item:CityData['bounds'])=>overlaps(view,item);
    for(const {area} of mapParks(view,large)){traceRings(area.rings);ctx.fillStyle='#c6d4b3';ctx.fill('evenodd');}
    for(const {area} of mapWater(view,large)){traceRings(area.rings);ctx.fillStyle='#a7c8ca';ctx.fill('evenodd');}
    for(const {area} of (mapAirfield()??[]).filter(inView)){traceRings(area.rings);ctx.fillStyle=AIRFIELD_INK[area.layer];ctx.fill('evenodd');}
    if(city.airfield&&scale>=.12)for(const runway of city.airfield.runways){
      // A dashed centre line, and the designation at each end where the map is large enough to read it.
      const a=project(runway.ends[0].point),b=project(runway.ends[1].point);if(!inside(a,400)&&!inside(b,400))continue;
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle='#f4f3ec';ctx.lineWidth=Math.max(.7,1.2*scale);ctx.setLineDash([Math.max(3,36*scale),Math.max(2,24*scale)]);ctx.stroke();ctx.setLineDash([]);
      if(large&&scale>=.25){const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);ctx.fillStyle='#f4f3ec';ctx.font=`600 ${Math.max(9,Math.min(22,30*scale))}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
        runway.ends.forEach((end,i)=>{const p=i?b:a,dir=i?-1:1,d=(end.displaced+110)*scale;ctx.save();ctx.translate(p[0]+Math.cos(angle)*d*dir,p[1]+Math.sin(angle)*d*dir);ctx.rotate(angle+(i?-Math.PI/2:Math.PI/2));ctx.fillText(end.name,0,0);ctx.restore();});}
    }
    for(const path of city.parkPaths??[]){
      if(path.points.length<2)continue;
      ctx.beginPath();path.points.forEach((point,i)=>{const p=project(point);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);});
      ctx.strokeStyle='#f4efdb';ctx.lineWidth=Math.max(.6,path.width*scale);ctx.stroke();
    }
    if(large&&scale<.8){
      ctx.strokeStyle='#72857366';ctx.lineWidth=.8;ctx.setLineDash([3,5]);
      for(const area of neighborhoods){traceRings(area.rings);ctx.stroke();}ctx.setLineDash([]);
    }
    const plans=metro&&scale>=.09?[...buildingPlans(metro)].filter(inView):[],replaced=new Set(plans.flatMap(plan=>plan.hulls));
    const footprints=mapBuildings(viewMinX,viewMaxX,viewMinZ,viewMaxZ,scale).filter(b=>!replaced.has(b.n??-1)&&inside(project(b.center),large?180:90)&&b.footprint.length);
    const fillFootprint=(building:MapBuilding)=>{
      ctx.beginPath(); building.footprint.forEach((p,i) => { const q = project(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0],q[1]); }); ctx.closePath();
      ctx.fillStyle = building.landmark ? '#b9a28b' : '#bbc3b7'; ctx.fill();
      if (large && scale > .8) { ctx.strokeStyle = '#8a9b8e55'; ctx.lineWidth = .55; ctx.stroke(); }
    };
    for(const building of footprints)if(building.fragment)fillFootprint(building);
    const visibleRoads=mapRoads(view,large);
    for (const {road,highway} of visibleRoads) {
      if (road.points.length < 2) continue;
      ctx.beginPath(); road.points.forEach((p,i) => { const q = project(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
      if(road.tunnel){ctx.setLineDash([5,4]);ctx.strokeStyle='#778f8c';ctx.lineWidth=Math.max(1.3,road.width*scale*.65);ctx.stroke();ctx.setLineDash([]);continue;}
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = highway ? '#c9ad62' : '#c3ccc0'; ctx.lineWidth = Math.max(2, (road.width + 4) * scale); ctx.stroke();
      ctx.strokeStyle = highway ? '#f5dc96' : '#faf8f0'; ctx.lineWidth = Math.max(1.4, road.width * scale); ctx.stroke();
    }
    for(const building of footprints)if(!building.fragment)fillFootprint(building);
    if(plans.length){
      ctx.save();ctx.setTransform(dpr*scale,0,0,dpr*scale,dpr*(centerX-center[0]*scale),dpr*(centerY-center[1]*scale));
      for(const plan of plans){ctx.fillStyle=plan.landmark?'#b9a28b':'#bbc3b7';ctx.fill(planPath(plan));}
      ctx.restore();
    }
    // The GPS route still ahead, cased in white; a dashed straight line while flying.
    const route=nav.remaining();
    if(route.length>1){
      const width=large?Math.max(4,Math.min(10,9*scale)):Math.max(5,Math.min(8,8*scale));
      ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();route.forEach((point,i)=>{const p=project(point);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);});
      if(travelMode==='helicopter')ctx.setLineDash([width*1.5,width*1.6]);
      ctx.strokeStyle='#fffdf6';ctx.lineWidth=width+4;ctx.stroke();ctx.strokeStyle='#2a78d4';ctx.lineWidth=width;ctx.stroke();ctx.restore();
    }
    const labels:{left:number;right:number;top:number;bottom:number}[]=[];
    const canLabel=(left:number,right:number,top:number,bottom:number)=>left>viewport.left&&right<viewport.right&&top>viewport.top&&bottom<viewport.bottom&&!labels.some(label=>left<label.right+6&&right>label.left-6&&top<label.bottom+4&&bottom>label.top-4);
    if(large&&scale<.45){
      ctx.textAlign='center';ctx.font='600 11px "Avenir Next",sans-serif';
      for(const area of neighborhoods){
        const p=project(area.label),name=area.name.toUpperCase(),width=ctx.measureText(name).width;
        if(!canLabel(p[0]-width/2,p[0]+width/2,p[1]-10,p[1]+3))continue;
        ctx.lineWidth=4;ctx.strokeStyle='#edece1df';ctx.strokeText(name,...p);ctx.fillStyle='#5f7465';ctx.fillText(name,...p);
        labels.push({left:p[0]-width/2,right:p[0]+width/2,top:p[1]-10,bottom:p[1]+3});
      }
    }
    if (large && scale>.22) {
      const names = new Set<string>();
      for (const {road} of visibleRoads) {
        if (!road.name || names.has(road.name) || road.points.length < 2) continue;
        const first = project(road.points[0]), last = project(road.points[road.points.length - 1]);
        if (Math.hypot(last[0] - first[0], last[1] - first[1]) < 75) continue;
        const p: Point2 = [(first[0]+last[0])/2, (first[1]+last[1])/2]; if (!inside(p, -50)) continue;
        let angle = Math.atan2(last[1]-first[1],last[0]-first[0]); if (angle > Math.PI/2) angle -= Math.PI; if (angle < -Math.PI/2) angle += Math.PI;
        ctx.save(); ctx.translate(...p); ctx.rotate(angle); ctx.fillStyle = '#5d7468'; ctx.textAlign = 'center'; ctx.font = '500 9px "DM Sans", sans-serif'; ctx.fillText(road.name,0,3); ctx.restore(); names.add(road.name);
      }
    }
    if(!large){
      // Labels are placed within the minimap itself, not the layer's margin.
      const fontSize=w-2*pad<170?10:11;
      ctx.font=`600 ${fontSize}px "Avenir Next",sans-serif`;
      const roadLabels=minimapLabels({center,scale,width:w-2*pad,height:h-2*pad,fontSize,
        measureText:text=>ctx.measureText(text).width,
        reserved:city.landmarks.map(landmark=>{const [x,y]=project(landmark.position);return{x:x-pad,y:y-pad,radius:7};}),
      });
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
      for(const label of roadLabels){
        ctx.save();ctx.translate(label.x+pad,label.y+pad);ctx.rotate(label.angle);
        ctx.lineWidth=3;ctx.strokeStyle='#faf8f0';ctx.strokeText(label.text,0,0);
        ctx.fillStyle='#344c45';ctx.fillText(label.text,0,0);ctx.restore();
      }
      ctx.textBaseline='alphabetic';
      const description=`Your position in Boston${roadLabels.length?`. Nearby roads: ${roadLabels.map(label=>label.name).join(', ')}`:''}`;
      const described=pad?mini:canvas;if(described.getAttribute('aria-label')!==description)described.setAttribute('aria-label',description);
    }
    for (const landmark of city.landmarks) {
      const p = project(landmark.position); if (!inside(p)) continue;
      ctx.fillStyle = '#b06f49'; ctx.strokeStyle = '#fffaf0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p[0],p[1],large?4.5:3,0,Math.PI*2); ctx.fill();ctx.stroke();
      if (large) {
        ctx.font='600 10px "Avenir Next",sans-serif';ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle='#f3f0e5';
        const width=ctx.measureText(landmark.name).width;
        for(const dy of [-12,22,-29,39]){const y=p[1]+dy;if(!canLabel(p[0]-width/2,p[0]+width/2,y-9,y+2))continue;
          ctx.strokeText(landmark.name,p[0],y);ctx.fillStyle='#3b5148';ctx.fillText(landmark.name,p[0],y);labels.push({left:p[0]-width/2,right:p[0]+width/2,top:y-9,bottom:y+2});break;
        }
      }
    }
    if(pad)return;
    drawDestination(ctx,project,w,h,large);
    if(large&&inputMode==='gamepad'){
      // RB sets the destination under this crosshair.
      ctx.save();ctx.translate(centerX,centerY);ctx.strokeStyle='#233b3b';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);ctx.moveTo(-13,0);ctx.lineTo(-9,0);ctx.moveTo(9,0);ctx.lineTo(13,0);ctx.moveTo(0,-13);ctx.lineTo(0,-9);ctx.moveTo(0,9);ctx.lineTo(0,13);ctx.stroke();ctx.restore();
    }
    drawPlayer(ctx,project,large);
    if (large) {
      ctx.textAlign='left';ctx.fillStyle='#6b8073';ctx.font='600 10px "DM Sans",sans-serif';ctx.fillText('N',32,128);ctx.strokeStyle='#6b8073';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(36,136);ctx.lineTo(36,158);ctx.moveTo(32,141);ctx.lineTo(36,136);ctx.lineTo(40,141);ctx.stroke();
      const meters=[25,50,100,200,500,1000,2000,5000].find(value=>value*scale>=70)??2000;
      const length=meters*scale,rx=viewport.right,y=viewport.bottom+10;ctx.beginPath();ctx.moveTo(rx-length,y);ctx.lineTo(rx,y);ctx.moveTo(rx-length,y-4);ctx.lineTo(rx-length,y+4);ctx.moveTo(rx,y-4);ctx.lineTo(rx,y+4);ctx.stroke();ctx.textAlign='right';ctx.fillText(meters>=1000?`${meters/1000} km`:`${meters} m`,rx,y-9);
    }
  }
  /** The destination: a pin, or beyond the round minimap's edge an arrow on its rim pointing the way. */
  function drawDestination(ctx:CanvasRenderingContext2D,project:(point:Point2)=>Point2,w:number,h:number,large:boolean){
    const destination=nav.destination;if(!destination)return;
    const p=project(destination),radius=Math.min(w,h)/2,angle=Math.atan2(p[1]-h/2,p[0]-w/2);
    if(!large&&Math.hypot(p[0]-w/2,p[1]-h/2)>radius-16){
      ctx.save();ctx.translate(w/2+Math.cos(angle)*(radius-12),h/2+Math.sin(angle)*(radius-12));ctx.rotate(angle);
      ctx.beginPath();ctx.moveTo(8,0);ctx.lineTo(-5,-6.5);ctx.lineTo(-2,0);ctx.lineTo(-5,6.5);ctx.closePath();
      ctx.fillStyle='#d6453a';ctx.strokeStyle='#fffaf0';ctx.lineWidth=1.5;ctx.lineJoin='round';ctx.fill();ctx.stroke();ctx.restore();
    }else drawPin(ctx,p,large?1:.8);
  }
  function drawPlayer(ctx:CanvasRenderingContext2D,project:(point:Point2)=>Point2,large:boolean){
    const player = project([state.x,state.z]);
    ctx.fillStyle='#233b3b13';ctx.beginPath();ctx.arc(player[0],player[1],large?20:17,0,Math.PI*2);ctx.fill();
    ctx.save();ctx.translate(...player);ctx.rotate(Math.PI-state.yaw);ctx.fillStyle='#234b4a';ctx.strokeStyle='#fff9ee';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(6.5,7);ctx.lineTo(0,4);ctx.lineTo(-6.5,7);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
  }
  function fullScale() {
    return Math.min((mapViewport.right-mapViewport.left) / (city.bounds.maxX-city.bounds.minX), (mapViewport.bottom-mapViewport.top) / (city.bounds.maxZ-city.bounds.minZ)) * mapZoom;
  }
  // The minimap's laid-out width, kept by an observer: reading clientWidth in the frame loop forces a layout whenever
  // the HUD's text has changed since the last one, which is every frame while moving.
  let miniWidth = mini.clientWidth; const observed = typeof ResizeObserver !== 'undefined'; if (observed) new ResizeObserver(() => { miniWidth = mini.clientWidth; }).observe(mini);
  // The map itself (roads, footprints, labels) is drawn every 90 ms into a layer MINI_PAD px larger than the minimap
  // on every side; every frame that layer is copied onto the minimap shifted by what the player has travelled since,
  // and the player's arrow and the destination marker are drawn over it. Redrawn only every 90 ms, the map moved in
  // eleven steps a second while the world outside moved every frame.
  const MINI_PAD=16,miniLayer=document.createElement('canvas'),miniLayerContext=miniLayer.getContext('2d')!;
  let miniDrawn:{x:number;z:number;scale:number}|undefined;
  const miniShown=()=>started&&!isPaused()&&!document.hidden&&(camera==='cockpit'&&!host.classList.contains('no-dash-map')||!host.classList.contains('hud-off'));
  function drawMiniMap() {
    if(!miniShown())return;if(!observed)miniWidth=mini.clientWidth;if(miniWidth===0)return;
    const dpr=Math.min(2,window.devicePixelRatio||1),pad=Math.round(MINI_PAD*dpr),scale=miniWidth / (travelMode === 'helicopter' ? 460 + Math.max(0, altitude - 30) * 2 : 460);
    if(miniLayer.width!==mini.width+2*pad||miniLayer.height!==mini.height+2*pad){miniLayer.width=mini.width+2*pad;miniLayer.height=mini.height+2*pad;}
    drawMap(miniLayerContext,miniLayer,[state.x,state.z],scale,false,pad/dpr);
    miniDrawn={x:state.x,z:state.z,scale};composeMiniMap();
  }
  function composeMiniMap() {
    if(!miniDrawn||!miniShown()||!miniLayer.width)return;
    const dpr=Math.min(2,window.devicePixelRatio||1),pad=(miniLayer.width-mini.width)/2,w=mini.width/dpr,h=mini.height/dpr,{scale}=miniDrawn;
    // Resized since the layer was drawn: the next redraw fits it again.
    if(pad<=0||miniLayer.height-mini.height!==2*pad)return;
    // Whole device pixels, so the layer is copied and not resampled: the map stays as sharp as it was drawn.
    const dx=Math.round((miniDrawn.x-state.x)*scale*dpr),dy=Math.round((miniDrawn.z-state.z)*scale*dpr);
    miniContext.setTransform(1,0,0,1,0,0);
    // A stalled frame can carry the player past the margin: the map's ground colour shows there until the redraw.
    if(Math.abs(dx)>pad||Math.abs(dy)>pad){miniContext.fillStyle='#edece1';miniContext.fillRect(0,0,mini.width,mini.height);}
    miniContext.drawImage(miniLayer,dx-pad,dy-pad);
    miniContext.setTransform(dpr,0,0,dpr,0,0);
    const project=([x,z]:Point2):Point2=>[(x-state.x)*scale+w/2,(z-state.z)*scale+h/2];
    drawDestination(miniContext,project,w,h,false);drawPlayer(miniContext,project,false);
  }
  function drawFullMap() { if (mapOpen) drawMap(fullContext,full,mapCenter,fullScale(),true); }
  /** Opening the atlas with a destination set shows the car and the route ahead instead of the whole city. */
  function frameRoute(){
    const points=[[state.x,state.z] as Point2,...nav.remaining()];let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const [x,z] of points){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);}
    const base=fullScale()/mapZoom,fit=Math.min((mapViewport.right-mapViewport.left)/(maxX-minX+160),(mapViewport.bottom-mapViewport.top)/(maxZ-minZ+160));
    mapCenter=[(minX+maxX)/2,(minZ+maxZ)/2];mapZoom=Math.max(.65,Math.min(20,fit/base));
  }
  function zoom(factor: number) { mapZoom = Math.max(.65, Math.min(Math.max(24,mapExtent/150), mapZoom * factor)); drawFullMap(); }
  click('clear-destination', () => clearDestination('Destination cleared'));
  click('map-zoom-in', () => zoom(1.3)); click('map-zoom-out', () => zoom(1/1.3)); click('map-center', () => { mapCenter=[state.x,state.z];mapZoom=Math.max(1.8,Math.min(20,mapExtent/850));drawFullMap(); });
  click('map-overview',()=>{mapCenter=[(city.bounds.minX+city.bounds.maxX)/2,(city.bounds.minZ+city.bounds.maxZ)/2];mapZoom=1;drawFullMap();});
  on(full, 'wheel', event => { const e = event as WheelEvent; e.preventDefault(); zoom(e.deltaY < 0 ? 1.12 : 1/1.12); }, { passive:false });
  const mapPointers=new Map<number,Point2>();
  // A press that neither drags nor pinches is a tap, which sets the GPS destination there.
  let mapTap:{id:number;x:number;y:number;time:number}|null=null;
  function clearMapGesture(){mapTap=null;const pointers=[...mapPointers.keys()];mapPointers.clear();for(const id of pointers)if(full.hasPointerCapture(id))full.releasePointerCapture(id);}
  function mapWorldPoint(clientX:number,clientY:number):Point2{const rect=full.getBoundingClientRect(),scale=fullScale();return [mapCenter[0]+(clientX-rect.left-(mapViewport.left+mapViewport.right)/2)/scale,mapCenter[1]+(clientY-rect.top-(mapViewport.top+mapViewport.bottom)/2)/scale];}
  function mapScreenPoint(x:number,z:number):Point2{const rect=full.getBoundingClientRect(),scale=fullScale();return [rect.left+(mapViewport.left+mapViewport.right)/2+(x-mapCenter[0])*scale,rect.top+(mapViewport.top+mapViewport.bottom)/2+(z-mapCenter[1])*scale];}
  const mapGesture=()=>{const points=[...mapPointers.values()];return{mid:points.length===2?[(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2] as Point2:points[0],distance:points.length===2?Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1]):0};};
  on(full,'pointerdown',event=>{const e=event as PointerEvent;if(e.button!==0||mapPointers.size>=2)return;e.preventDefault();mapTap=mapPointers.size?null:{id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now()};mapPointers.set(e.pointerId,[e.clientX,e.clientY]);full.setPointerCapture(e.pointerId);});
  on(full,'pointerup',event=>{const e=event as PointerEvent,tap=mapTap;mapTap=null;if(mapOpen&&tap?.id===e.pointerId&&performance.now()-tap.time<800&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=8)setDestination(...mapWorldPoint(e.clientX,e.clientY));});
  on(full,'pointercancel',()=>{mapTap=null;});
  on(full,'pointermove',event=>{const e=event as PointerEvent;if(!mapOpen||!mapPointers.has(e.pointerId))return;e.preventDefault();if(mapTap&&Math.hypot(e.clientX-mapTap.x,e.clientY-mapTap.y)>8)mapTap=null;const before=mapGesture(),scale=fullScale();mapPointers.set(e.pointerId,[e.clientX,e.clientY]);const after=mapGesture();const rect=full.getBoundingClientRect(),cx=rect.left+(mapViewport.left+mapViewport.right)/2,cy=rect.top+(mapViewport.top+mapViewport.bottom)/2;const anchor:Point2=[mapCenter[0]+(before.mid[0]-cx)/scale,mapCenter[1]+(before.mid[1]-cy)/scale];if(before.distance>0&&after.distance>0)mapZoom=Math.max(.65,Math.min(Math.max(24,mapExtent/150),mapZoom*after.distance/before.distance));const nextScale=fullScale();mapCenter=[anchor[0]-(after.mid[0]-cx)/nextScale,anchor[1]-(after.mid[1]-cy)/nextScale];drawFullMap();});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])on(full,event,e=>{mapPointers.delete((e as PointerEvent).pointerId);});
  function clearFlightInput(){flightTouch.reset();}
  on(window,'blur',()=>{clearFlightInput();clearMapGesture();if(started&&!isPaused())setSettings(true);});
  on(document,'visibilitychange',()=>{if(document.hidden){clearFlightInput();clearMapGesture();if(started&&!isPaused())setSettings(true);}});
  on(window,'resize',resize);
  on(window,'keydown',event=>{
    const e=event as KeyboardEvent;
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
    setInputMode('keyboard');
    if(e.code==='Tab'&&isPaused()){
      const active=graphicsInterrupted?el('graphics-modal'):mapOpen?el('map-modal'):creditsOpen?el('credits-modal'):settingsOpen?el('settings-modal'):el('welcome');
      const focusable=Array.from(active.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), a[href], textarea:not(.hidden)')).filter(item=>item.getClientRects().length>0);const first=focusable[0],last=focusable[focusable.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}return;
    }
    if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||(e.target instanceof HTMLSelectElement&&e.code!=='Escape')||(e.target instanceof HTMLElement&&e.target.isContentEditable))return;
    if(!started||graphicsInterrupted)return;
    if(e.code==='KeyM'){e.preventDefault();setMap(!mapOpen);}
    else if(e.code==='Escape'){e.preventDefault();if(creditsOpen){el('close-credits').click();}else if(mapOpen)setMap(false);else setSettings(!settingsOpen);}
    else if(e.code==='KeyC'&&!isPaused()){e.preventDefault();cycleCamera();}
    else if(e.code==='KeyR'&&!isPaused()){e.preventDefault();reset();}
    else if(e.code==='KeyH'&&!isPaused()){e.preventDefault();setHudHidden(!host.classList.contains('hud-off'),true);}
    else if(e.code==='KeyP'&&!isPaused()){e.preventDefault();diagnostics.togglePerformance();}
    else if(e.code==='Backquote'&&!isPaused()){e.preventDefault();diagnostics.toggleDebug();}
    else if(e.code==='KeyN'){e.preventDefault();setSound(!sound,true);}
    else if((e.code==='Digit1'||e.code==='Digit2'||e.code==='Digit3'||e.code==='Digit4')&&!isPaused()){e.preventDefault();setTravelMode(e.code==='Digit1'?'drive':e.code==='Digit2'?'bike':e.code==='Digit3'?'helicopter':'walk',true);}
  });

  function update(next: VehicleState, stats?: InterfaceStats) {
    if(stats?.travelMode && stats.travelMode!==travelMode)setTravelMode(stats.travelMode);
    state=next;touchDriving.setSpeed(state.speed);latestStats=stats??{};const speed=Math.abs(state.speed)*2.236936;
    const speedScale=travelMode==='helicopter'?HELICOPTER.cruiseSpeed*2.236936:travelMode==='walk'?WALKER.runSpeed*2.236936:travelMode==='bike'?56:PLAYER_CARS[carId].maxForwardSpeed*2.236936;
    setText('speed-value',String(Math.round(speed)));
    el('speed-fill').style.width=`${Math.min(100,speed/speedScale*100)}%`;
    setText('gear',travelMode==='helicopter'?'H':travelMode==='walk'?'W':state.speed<-.3?'R':travelMode==='bike'?'E':isElectricCar(carId)?'D':`D${stats?.gear&&stats.gear>0?stats.gear:''}`);
    const transmission=carId==='subaru-wrx'||carId==='supra-mk4'?'Six-speed manual with shift assist':carId==='maserati-gt2-stradale'?'Eight-speed dual-clutch transmission':'Automatic transmission';
    const gear=el('gear'),title=travelMode==='drive'?(isElectricCar(carId)?'Dual-motor electric · single-speed drive':stats?.rpm?`${transmission} · ${Math.round(stats.rpm)} rpm`:''):'';
    if(gear.getAttribute('title')!==title)gear.title=title;
    if(travelMode==='drive')setText('journey-label',PLAYER_CARS[carId].name.toUpperCase());
    el('storrow-recovery').classList.toggle('hidden',!stats?.storrowed||travelMode!=='drive'||isPaused());
    el('storrow-toast').classList.toggle('hidden',isPaused()||travelMode!=='drive');
    if(!stats?.storrowed||travelMode!=='drive')clearStorrowed();
    if(travelMode==='bike')setText('journey-label',(stats?.wheelieRemaining??0)>0?`WHEELIE · ${Math.ceil(stats!.wheelieRemaining!)}s`:'ULTRA BEE · ELECTRIC');
    if(travelMode==='walk')setText('journey-label',state.speed>WALKER.walkSpeed+.8?'RUNNING':'ON FOOT');
    if(travelMode==='helicopter'){
      altitude=Math.max(0,stats?.altitude??state.y);setText('altitude-value',String(Math.round(altitude*3.28084)));
      const climb=stats?.verticalSpeed??0;setText('vertical-speed',Math.abs(climb)<.25?'LEVEL':`${climb>0?'↑':'↓'} ${Math.round(Math.abs(climb)*3.28084)} FT/S`);
    }
    const now=performance.now();
    diagnostics.update(now);
    if(now-lastMapDraw>90){drawMiniMap();lastMapDraw=now;}else composeMiniMap();
    if(now-lastLocation>500){
      const neighborhood=neighborhoodAt(state.x,state.z);
      // Stacked carriageways share XY, so the driving HUD must follow the
      // vehicle's actual level instead of naming the first road underneath it.
      const near=closestRoad(city,state.x,state.z,false,travelMode==='helicopter'?{survey:true}:{height:state.y,survey:true});
      const label=near.distance<=110&&near.road?.name?near.road.name:neighborhood;
      setText('neighborhood-label',`${neighborhood}, Massachusetts`);
      if(travelMode==='helicopter')setText('journey-label',`Above ${neighborhood}`);
      setText('location-label',travelMode==='helicopter'?`Above ${label}`:label);lastLocation=now;
      // Cross street ahead in the direction of travel (facing, or behind while reversing). Mid-turn or
      // inside an intersection the car is not lined up with the snapped road, so keep the last answer.
      const onRoad=travelMode!=='helicopter'&&near.distance<=40&&!!near.road?.name;
      if(!onRoad||Math.abs(Math.cos(state.yaw-near.yaw))>.6){
        const next=onRoad?nextIntersection(city,near.road,state.x,state.z,state.yaw+(state.speed<-1?Math.PI:0)):null;
        if(next)setText('next-street-label',next.names.join(' & '));nextShown=!!next;
      }
      el('next-street').classList.toggle('hidden',!nextShown||el('next-street-label').textContent===label);
    }
    if(nav.active&&now-lastGuidance>100){
      lastGuidance=now;guidance=nav.update(state,travelMode,now);
      const count=nav.reroutes;if(count>reroutes&&!isPaused())toast('Rerouting');reroutes=count;
      if(guidance?.arrived)clearDestination('You have arrived');else renderGuide();
    }
  }
  updateTouchAvailability();updatePause();
  return {
    update,isPaused,isMapOpen:()=>mapOpen,handleGamepad,minimap:mini,
    /** Browser specs: set or clear the GPS destination as the atlas does, read the route and HUD, and find a world point on the open atlas. */
    gps:{setDestination,clear:()=>clearDestination(),mapScreenPoint,
      snapshot:()=>({...nav.snapshot(),guidance,remaining:nav.remaining().length,
        hud:{visible:!el('gps-guide').classList.contains('hidden'),distance:el('gps-distance').textContent,instruction:el('gps-instruction').textContent,summary:el('gps-summary').textContent},
        card:{visible:!el('map-route-card').classList.contains('hidden'),name:el('map-route-name').textContent,meta:el('map-route-meta').textContent}})},isTouchEnabled:()=>host.classList.contains('touch-enabled'),
    getTouchInput:():DriveInput=>touchDriving.getInput(),
    getFlightTouchInput:()=>flightTouch.getInput(),
    setLoading(message:string,progress?:number){el('loading-track').setAttribute('aria-valuetext',message);if(progress!==undefined){loadTarget=Math.max(loadTarget,Math.min(1,progress));loadSince=performance.now();}},
    setReady(){ready=true;cancelAnimationFrame(loadFrame);loadShown=1;drawLoading();el('welcome').classList.add('ready');el<HTMLButtonElement>('start-drive').disabled=false;if(graphicsInterrupted)el<HTMLButtonElement>('resume-graphics').disabled=!graphicsRestored;else el('start-drive').focus();},
    setPreviousSessionReport(report:string){previousSessionReport=report;el('previous-session').classList.toggle('hidden',!report);},
    setGraphicsInterrupted(report:string){
      if(!graphicsInterrupted)graphicsFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
      graphicsInterrupted=true;graphicsRestored=false;graphicsReport=report;
      try{localStorage.setItem('backbay-graphics-interruption-v1',report);}catch{/* Optional. */}
      el('graphics-title').textContent='Graphics interrupted.';
      el('graphics-status').textContent='Waiting for the browser to restore graphics. Your drive is paused here.';
      el<HTMLButtonElement>('resume-graphics').disabled=true;
      el('graphics-report').classList.add('hidden');el('graphics-copy-status').textContent='';
      el('graphics-modal').classList.remove('hidden');el('copy-graphics-report').focus();updatePause();
    },
    setGraphicsRestored(){
      graphicsRestored=true;el('graphics-title').textContent='Ready to resume.';
      el('graphics-status').textContent='Graphics restored. Continue from where your drive paused.';
      el<HTMLButtonElement>('resume-graphics').disabled=!ready;
    },
    setError(message:string){loadFailed=true;cancelAnimationFrame(loadFrame);el('loading-copy').textContent=message;el('loading-copy').style.color='#ffd1ad';el('welcome').classList.remove('hidden','leaving','ready');host.classList.add('not-started');el<HTMLButtonElement>('start-drive').disabled=true;ready=false;started=false;updatePause();},
    setCamera:(mode:CameraMode)=>setCamera(mode),setLighting:(mode:LightingMode)=>setLighting(mode),setSound:(enabled:boolean)=>setSound(enabled),setQuality:(mode:QualityMode)=>setQuality(mode),setTravelMode:(mode:TravelMode)=>setTravelMode(mode),toast,showStorrowed,
    destroy(){flightTouch.dispose();touchDriving.dispose();diagnostics.destroy();disposers.forEach(fn=>fn());window.clearTimeout(toastTimer);window.clearTimeout(storrowTimer);host.innerHTML='';},
  };
}
