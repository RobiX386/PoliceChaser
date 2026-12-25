# PoliceChaser — Game Design Document (GDD)

## 1. Viziune & Concept
**PoliceChaser** este un joc arcade 3D de urmăriri cu poliția, inspirat de **Smash Cops Heat**, dar actualizat la standarde moderne: controale arcade precise, hartă și minimapă cu GPS, structură open-world pe districte, stil vizual *stylized low-poly* curat și suport cross-platform în browser.

- **Cameră:** Cameră dinamică de elicopter (*angled top-down*), cu zoom dinamic în funcție de viteză și *lead/framing* automat spre direcția de deplasare și suspectul activ.
- **Senzația țintă (Core Pillars):**
  1. **Condus arcade satisfăcător:** drift controlabil, răspuns instant, zero frustrare la viraje.
  2. **Impact fizic visceral:** ramming pe bază de viteză/masă, *PIT maneuvers*, scântei, fum, *screen shake*, obiecte destructibile în decor.
  3. **Lizibilitate excelentă:** oraș dens și memorabil, minimapă clară, trasee alternative și scurtături.

---

## 2. Controale & Handling
Control **car-relative arcade** (standard PC/Gamepad), cu suport opțional pentru touch:

| Acțiune | Tastatură | Gamepad |
|---|---|---|
| Accelerație | `W` / `↑` | `RT` |
| Frână / Marșarier | `S` / `↓` | `LT` |
| Viraj Stânga / Dreapta | `A` / `D` sau `←` / `→` | Left Stick |
| Handbrake / Drift | `Space` | `A` / `X` |
| Ram Boost (Nitro) | `Shift` | `B` / `RB` |
| Abilitate de clasă (Signature) | `E` (sau `Q`) | `LB` / `Y` |
| Hartă completă | `M` / `Tab` | `Select` / `View` |
| Girofar (toggle în Free Roam) | `F` | `D-Pad Up` |
| Pauză | `Esc` | `Start` |

- **Model de fizică:** Arcade-fisic hibrid (stabilizat contra răsturnării, asistență subtilă de counter-steer la drift, aderență predictibilă pe asfalt vs. iarbă/port).

---

## 3. Core Gameplay Loop: Urmăriri, Ramming & Abilități

### 3.1 Ramming & Takedown
- **Damage la coliziune:** calculat din viteza relativă de impact, masa mașinilor și unghiul de lovire:
  - Lovitură laterală/spate (*PIT maneuver*): bonus de instabilitate (învârte suspectul) + damage moderat.
  - Lovitură frontală/cu Ram Boost: damage maxim + impuls puternic + *hit-stop* scurt (20–40 ms) + scântei + *camera shake*.
- **Bare de HP:**
  - **Suspect:** când HP ajunge la 0 → *Takedown!* (slow-motion scurt, explozie de fum/scântei, scor/recompensă).
  - **Poliție:** avarii vizibile progresive (fum ușor → fum negru → scântei). Dacă HP ajunge la 0 → *Wrecked* (misiune eșuată sau respawn la secție în Free Roam). În oraș există puncte de **Repair** (benzinării / garaje de poliție).
- **Evadare (Escape):** dacă suspectul iese din raza de detecție pentru un interval (ex. 12–15 secunde), misiunea eșuează.

### 3.2 InstaRam Boost (Instant Burst)
- Bară de boost care se încarcă de la `0%` la `100%` (regenerare pasivă + încărcare rapidă din **drift**, **near-miss**, **props distruse** și **lovituri reușite**).
- Când bara ajunge la **100% (READY)**, o singură apăsare pe `Shift` consumă instant toată bara și declanșează un **impuls brusc de viteză** (~0.85s de *Ram Surge* cu bonus masiv de damage și avarii proprii reduse), apoi bara se reîncarcă de la `0%`.

### 3.3 Abilitate de Clasă (Signature Ability, cooldown-based)
Fiecare dintre cele 4 clase de vehicule are **propria abilitate tactică unică** (activată cu `E`), care definește stilul de joc al clasei (în plus față de **Ram Boost**-ul universal de pe `Shift`):
1. **Patrol Cruiser → Backup Call:** cheamă 1–2 unități de poliție AI care flanchează și ajută la blocarea suspectului timp de 20–30 secunde.
2. **Heavy Enforcer (SUV) → Juggernaut Ram:** activează armură temporară + masă/damage sporit la impact (fără a primi avarii proprii la coliziuni frontale timp de 4–5 secunde).
3. **Muscle Interceptor → Spike Strip:** desfășoară o bandă cu țepi (în spate sau proiectată pe traseul suspectului) care îi scade sever viteza și aderența la trecere.
4. **Hyper Interceptor → EMP Pulse:** undă electromagnetică pe rază scurtă-medie care taie accelerația suspectului și îi dezactivează controlul timp de 3 secunde.

---

## 4. Moduri de Joc

### 4.1 Campanie (Misiuni Structurate)
Misiuni progresive desfășurate pe aceeași hartă open-world, cu dificultate și varietate crescătoare:
- **Intercept (1v1):** oprește un suspect înainte să ajungă la zona de evadare sau înainte să expire timpul.
- **Multi-Takedown:** oprește 2–3 suspecți din aceeași bandă (curse ilegale / jaf).
- **Heavy Escort / Convoy:** oprește un camion blindat protejat de mașini de escortă.
- **High-Speed Highway Chase:** urmărire la viteză maximă pe autostrada perimetrală cu trafic dens.
- **Sistem de stele (1–3 stele):** bazat pe timp, daune încasate și daune colaterale / takedown-uri curate.

### 4.2 Free Roam (Open World)
- Explorare liberă a întregului oraș, cu trafic civil și schimbare liberă între **Zi / Apus / Noapte**.
- **Alarme Radio (opționale):** poți accepta apeluri de urmărire aleatorii în timp ce patrulezi sau poți testa mașini/upgrade-uri fără limită de timp.

---

## 5. Harta Open-World & Sistemul de Navigație

### 5.1 Structura Orașului (~1.5–2 km²)
Un oraș compact-mediu, dens, traversabil în ~90–120 de secunde, împărțit în **4 districte distincte**:
1. **Downtown (Centru):** bulevarde largi cu 2 benzi pe sens, intersecții în grilă, zgârie-nori *low-poly*, parcuri cu scurtături destructibile.
2. **Suburbs (Suburbii):** străzi mai înguste, curbe, case, garduri care pot fi sparte, parcări.
3. **Industrial / Port:** depozite, containere, rampe de săritură, spații largi ideale pentru manevre de ramming.
4. **Perimeter Highway (Autostrada):** inel rapid cu intrări/ieșiri către toate districtele, ideal pentru viteze maxime și urmăriri cu Supercar/Interceptor.

### 5.2 Minimapă & Hartă Completă
- **Minimapă în colț:** rotativă după direcția mașinii (sau fixă Nord — configurabil), afișând drumurile, poziția jucătorului, suspecții (icon roșu pulsează), backup-ul (albastru), punctele de Repair și linia GPS spre obiectiv.
- **Hartă completă (`M`):** vedere de ansamblu a celor 4 districte, filtru pentru misiuni / puncte de interes, plasare manuală de waypoint GPS în Free Roam.

---

## 6. Mașini de Poliție, Police Rank & Progresie

Progresia se salvează local în `localStorage`: **Police Rank (Level + XP)**, misiuni completate, stele, credite, vehicule deblocate și upgrade-uri.

### 6.1 Sistemul de Police Rank (XP & Leveling)
- Jucătorul câștigă **Police XP** din misiuni, stele obținute, takedown-uri, drift/near-miss și urmăriri în Free Roam.
- Pe măsură ce urci în **Police Rank** (ex. *Rookie → Officer → Corporal → Sergeant → Lieutenant → Captain → Commander → Chief*), deblochezi clase noi și **tier-uri superioare de mașini** (2–3 vehicule per clasă, din ce în ce mai performante).

### 6.2 Cele 4 Clase de Vehicule & Abilități Unice (cu 2–3 Tier-uri per Clasă)
| Clasă | Abilitate Unică | Rol | Exemple Tier 1 → Tier 3 (pe Police Rank) |
|---|---|---|---|
| **1. Patrol Cruiser** | **Backup Call** | Echilibrat, control bun, sprijin AI | *Standard Sedan (Lv.1)* → *Tactical Patrol (Lv.5)* → *Command Cruiser (Lv.10)* |
| **2. Heavy Enforcer** | **Juggernaut Ram** | Tanc de ramming, armură & masă maximă | *Patrol SUV (Lv.2)* → *SWAT Bearcat (Lv.6)* → *Armored Juggernaut (Lv.11)* |
| **3. Muscle Interceptor** | **Spike Strip** | Accelerație brută, drift & capcane rutiere | *V8 Muscle (Lv.3)* → *Twin-Turbo Pursuit (Lv.7)* → *Apex Street Enforcer (Lv.12)* |
| **4. Hyper Interceptor** | **EMP Pulse** | Viteză extremă & tech pentru fugari exotici | *Sport Coupe (Lv.4)* → *Track Interceptor (Lv.8)* → *Hyper Prototype (Lv.13)* |

### 6.3 Economie simplă (fără upgrade-uri)
- **Police Rank (XP):** deblochează accesul la mașini de tier superior din fiecare clasă.
- **Credits (`$`):** câștigate din takedown-uri și misiuni, folosite pentru a **cumpăra mașinile deblocate**.
- **Stele (`★`):** câștigate din performanța în misiuni (1–3 stele), folosite pentru a **cumpăra skin-uri / livery-uri** (urmează să fie adăugate).

---

## 7. Stil Vizual & Audio

### 7.1 Estetică *Stylized Low-Poly*
- Geometrie curată, *flat/faceted shading*, palete de culori coerente pe districte (inspirație *Art of Rally* / *Smashy Road* modern).
- **Moduri de iluminare (selectabile):**
  - **Day / Golden Hour (Apus):** lumină caldă, umbre lungi moi, lizibilitate maximă.
  - **Night:** cer închis, iluminat stradal cald, faruri volumetrice/conuri de lumină și girofar roșu-albastru cu *bloom* subtil care luminează clădirile și asfaltul.
- **Feedback vizual (Juice):** urme de cauciuc la drift, particule de fum/scântei/resturi, faruri de frână, girofar animat, obiecte destructibile (hidranți, stâlpi, lăzi, conuri).

### 7.2 Audio Procedural (Web Audio API)
- Sunet de motor dinamic (pitch & filtru corelate cu RPM/viteză).
- Sirenă de poliție (wail/yelp toggle) + efect subtil Doppler pe mașinile de backup.
- Scârțâit de cauciucuri la drift, impacte metalice proporționale cu forța coliziunii, sunet de activare Ram Boost / EMP / Takedown.

---

## 8. Roadmap pe Milestone-uri

1. **Milestone 1 — Vertical Slice („Toy” jucabil):**
   - Setup Vite + TypeScript + Three.js + Rapier3D.
   - O zonă de test cu câteva intersecții și props destructibile.
   - Patrol Cruiser jucabil (WASD + Drift + Ram Boost), cameră dinamică de elicopter, 1 suspect AI, fizică de ramming, HUD minimal + minimapă, sunete procedurale de bază.
2. **Milestone 2 — Orașul Open-World & Trafic:**
   - Harta completă cu cele 4 districte + Road Graph pentru navigație AI.
   - Trafic civil, Minimapă + Hartă completă (`M`) cu GPS, mod Free Roam, toggle Zi/Apus/Noapte.
3. **Milestone 3 — Abilități pe Clasă & Campanie:**
   - Cele 4 abilități unice pe clasă (Backup Call, Juggernaut Ram, Spike Strip, EMP Pulse).
   - 8–10 misiuni structurate (Intercept, Multi-Takedown, Convoy, Highway) cu sistem de stele și XP.
4. **Milestone 4 — Police Rank, Garaj Multi-Tier & Polish:**
   - Sistem complet de **Police Rank (XP/Leveling)** + garaj cu cele 4 clase × 2–3 tier-uri de mașini + upgrade-uri + salvare `localStorage`.
   - Polish vizual/audio, meniu principal, setări, optimizare 60 FPS și suport touch/gamepad.
