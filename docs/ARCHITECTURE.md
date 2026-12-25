# PoliceChaser — Arhitectură Tehnică

## 1. Stack Tehnologic
- **Limbaj:** TypeScript (strict mode)
- **Bundler / Dev Server:** Vite
- **Randare 3D:** Three.js (+ `EffectComposer` / `UnrealBloomPass` opțional și ușor pentru girofar/faruri noaptea)
- **Fizică:** `@dimforge/rapier3d-compat` (WASM, determinist, rapid, suport excelent pentru raycast vehicles / rigid bodies / contact events)
- **UI & HUD:** HTML/CSS (sau Preact/lightweight DOM overlay) deasupra `<canvas>` — mai rapid, mai clar și mult mai ușor de stilizat decât UI în WebGL; Minimapă și Full Map randate pe `<canvas>` 2D dedicat.
- **Audio:** Web Audio API (sinteză procedurală + buffering ușor, zero dependențe externe grele).
- **Testare:** Vitest pentru unit tests pe logica pură (Road Graph, AI steering, calcul damage, progresie/misiuni).

---

## 2. Principii Arhitecturale (AI-Friendly)
1. **Separare strictă Simulare vs. Randare:**
   - Logica de joc (fizică, AI, damage, misiuni, road graph) rulează în *fixed timestep* (`1 / 60s`) fără să depindă direct de mesh-urile Three.js.
   - Randarea citește starea entităților și interpolează pozițiile/rotațiile pentru 60–144 Hz fluid.
2. **Data-Driven Configuration:**
   - Parametrii vehiculelor, misiunilor, districtelor și abilităților trăiesc în fișiere de configurare tipizate (`src/data/*.ts`), nu hardcodate în clase.
3. **Entități & Sisteme Modulare:**
   - Fără monolit `Game.ts` de 3000 de linii; fiecare sistem are o responsabilitate clară și interfață explicită.
4. **Debuggability din ziua 1:**
   - Un `DebugOverlay` activabil din tastatură (`F3`) cu FPS, viteză, starea AI-ului, vectori de pathfinding și coliziuni — esențial pentru tuning și verificări rapide.

---

## 3. Structura Proiectului

```text
PoliceChaser/
├── docs/
│   ├── GDD.md
│   └── ARCHITECTURE.md
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.ts                  # Entry point, bootstrap
    ├── core/
    │   ├── GameEngine.ts        # Fixed-timestep loop, state machine (Menu/Playing/Paused)
    │   ├── EventBus.ts          # Pub/Sub tipizat (collision, takedown, mission_complete etc.)
    │   ├── InputManager.ts      # Tastatură, Gamepad API, Touch virtual
    │   └── Storage.ts           # Persistență localStorage (progresie, setări)
    ├── physics/
    │   ├── PhysicsWorld.ts      # Wrapper Rapier3D, collision groups, contact events
    │   ├── ArcadeVehicle.ts     # Controler arcade (suspensie/raycast sau planar stabilizat + drift)
    │   └── DamageSystem.ts      # Calcul damage ramming/PIT din impuls & unghi
    ├── world/
    │   ├── CityLayout.ts        # Definiția celor 4 districte (Downtown, Suburbs, Port, Highway)
    │   ├── RoadGraph.ts         # Graf de noduri/benzi + A* pathfinding pentru AI & GPS
    │   ├── CityBuilder.ts       # Construcție procedurală/modulară de clădiri, drumuri, props
    │   ├── Destructibles.ts     # Stâlpi, garduri, cutii (instanced -> rigid body la impact)
    │   └── LightingManager.ts   # Presets Day / Sunset / Night + lumini stradale
    ├── entities/
    │   ├── VehicleFactory.ts    # Generare mesh low-poly + fizică pentru cele 4 clase & suspecți
    │   ├── PoliceCar.ts         # Player controller, Ram Boost, girofar, abilități
    │   ├── SuspectAI.ts         # AI de evadare (flee, evade, obstacle avoidance, rubber-banding ușor)
    │   ├── BackupAI.ts          # AI de poliție aliat (intercept & box-in)
    │   └── TrafficManager.ts    # Pool de mașini civile care urmează RoadGraph
    ├── gameplay/
    │   ├── MissionManager.ts    # Încărcare misiuni, obiective, timer, stele, XP
    │   ├── FreeRoamManager.ts   # Patrulare liberă & apeluri radio dinamice
    │   ├── AbilitySystem.ts     # Abilitate unică per clasă (Backup, Juggernaut, Spike Strip, EMP)
    │   └── Progression.ts       # Police Rank (XP/Level), deblocare tier-uri per clasă, upgrade-uri
    ├── rendering/
    │   ├── SceneManager.ts      # Three.js Scene, Renderer, resize, shadows, post-processing
    │   ├── HelicopterCamera.ts  # Cameră dinamică top-down (speed zoom, look-ahead, framing, shake)
    │   ├── VFXManager.ts        # Particule (scântei, fum, resturi) + tire skidmarks
    │   └── SirenLights.ts       # Lumini punctuale/emissive sincronizate pentru girofar
    ├── audio/
    │   └── AudioEngine.ts       # Web Audio API (motor, sirenă, drift, impacte, UI SFX)
    ├── ui/
    │   ├── HUD.ts               # HP poliție/suspect, Boost bar, abilități, vitezometru
    │   ├── Minimap.ts           # Canvas 2D rotativ/fix cu drumuri, entități, GPS
    │   ├── FullMap.ts           # Overlay hartă completă (tasta M) + waypoint
    │   ├── Menus.ts             # Main Menu, Mission Select, Garage, Pause, Results
    │   └── DebugOverlay.ts      # Toggle F3 pentru telemetrie & tuning
    └── data/
        ├── vehicles.ts          # Catalog data-driven: 4 clase × 2-3 tier-uri (stats, unlockRank, abilityId, visual preset) + suspecți
        ├── ranks.ts             # Tabel Police Rank (XP necesar, titluri, deblocări per nivel)
        ├── missions.ts          # Definițiile misiunilor de campanie
        └── constants.ts         # Constante fizice, collision layers, tuning global
```

---

## 4. Decizii Tehnice Cheie

### 4.1 Fizica Vehiculelor (Arcade stabil peste Rapier3D)
Vehiculele bazate pe suspensie 100% realistă tind să se răstoarne sau să devină greu de controlat la ramming agresiv. Abordarea optimă pentru un joc stil *Smash Cops Heat*:
- Corp rigid Rapier3D cu **rotație blocată/amortizată pe axele Pitch & Roll** (mașina nu se răstoarnă niciodată enervant, dar înclină vizual șasiul la viraje/frânare în mesh-ul copil — *visual body roll*).
- Tracțiune și frecare laterală controlate explicit în `ArcadeVehicle.ts`:
  - `grip` ridicat la condus normal (răspuns precis).
  - La `Space` (Drift), frecarea laterală scade controlat + bonus de yaw rate → drift lung, previzibil, care încarcă `Ram Boost`.
- **Coliziuni (Ramming):** folosim `EventQueue` din Rapier3D pentru a extrage forța de contact și vectorul normal; calculăm `closingSpeed` și unghiul față de orientarea suspectului pentru a distinge *Ram frontal* vs. *PIT maneuver*.

### 4.2 Camera de Elicopter (`HelicopterCamera.ts`)
- Unghi fix-dinamic (~50°–55° pitch), poziționată deasupra și ușor în spate/sud față de punctul de focus.
- **Punct de focus:** poziția mașinii jucătorului + `velocity * lookAhead` + o pondere ușoară (20–30%) spre suspectul activ când acesta e în apropiere, astfel încât ambele mașini rămân în cadru.
- **Zoom dinamic:** distanța camerei crește lin odată cu viteza (și cu distanța față de suspect, până la un plafon maxim), oferind vizibilitate mare la viteze de autostradă.
- **Camera Shake:** impuls amortizat la coliziuni și explozii/takedown.

### 4.3 Orașul, Performanța & Destructibilele
- **Draw calls minime:** clădirile și elementele statice ale fiecărui district sunt construite din geometrii grupate/instanced (`InstancedMesh`) cu palete pe vertex colors sau materiale partajate → ușor de menținut la **60 FPS** chiar și pe laptopuri integrate.
- **Destructibile „lazy”:** stâlpii, hidranții și cutiile stau ca *instanced meshes* statice fără cost fizic până când o mașină intră în raza lor; la impact, devin temporar *dynamic rigid bodies* care zboară și apoi dispar lin după 3–4 secunde.
- **Road Graph (`RoadGraph.ts`):** rețea explicită de intersecții și segmente de drum cu direcții/benzi, generată din aceeași definiție ca și geometria străzilor (`CityLayout.ts`). Aceeași sursă de adevăr alimentează:
  - Randarea străzilor 3D
  - Randarea Minimapei și a Hărții Complete
  - Pathfinding-ul A* pentru GPS, Suspecți, Backup și Trafic civil.

### 4.4 AI-ul Suspecților (`SuspectAI.ts`)
- Navighează pe `RoadGraph` alegând noduri care maximizează distanța față de jucător (cu preferință pentru viraje bruște când poliția e aproape).
- **Avoidance local:** raycast-uri scurte în față pentru a ocoli traficul și clădirile + detecție de blocaj (*stuck recovery*: marșarier automat 1s dacă viteza e ~0).
- **Rubber-banding subtil:** nu trișează flagrant, dar ajustează ușor agresivitatea astfel încât urmăririle să rămână tensionate.

---

## 5. Strategia de Verificare în AGY
- **Unit Tests (Vitest):** `RoadGraph` (conectivitate + A*), `DamageSystem` (formule de impact/PIT), `Progression` (deblocări/upgrade-uri), `MissionManager` (condiții de win/lose).
- **Build & Typecheck:** `tsc --noEmit` + `vite build` curate la fiecare milestone.
- **Verificare vizuală & runtime în Browser:** pornirea dev server-ului și inspectarea directă în browser pentru erori de consolă, framing-ul camerei, lizibilitatea minimapei și performanța FPS.
