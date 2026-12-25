# Bayview City — Ultra-Detailed 2D Master Plan Schema

Every district planner generates a JSON file (`docs/city-plan/<district>.json`) with this exact structure:

```json
{
  "district": "suburbs | downtown | industrial | commercial",
  "summary": "1-2 sentence overview of the district's architectural identity",
  "surfaces": [
    {
      "id": "string",
      "kind": "lawn | concrete_plaza | asphalt_lot | driveway | patio | walkway | pool_water | flowerbed | gravel | court | dock_apron",
      "x": 0, "z": 0, "w": 20, "d": 15, "angle": 0,
      "points": [[0,0], [10,0], [10,10]],
      "color": "#6da34d"
    }
  ],
  "buildings": [
    {
      "id": "string",
      "name": "optional landmark/building name",
      "kind": "house_l | house_villa | house_cottage | townhouse | garage | shed | skyscraper | office_stepped | police_hq | hotel | bank | mall | diner | gas_canopy | shop | warehouse_bay | silo | crane_cab | parking_deck",
      "x": 0, "z": 0, "w": 12, "d": 10, "angle": 0,
      "polygon": [[x1,z1], ...],
      "radius": 6,
      "floors": 2,
      "color": "#e9d8bd",
      "roofStyle": "green_shingle | terracotta | flat_gravel | stepped_glass | glass_atrium | corrugated | helipad | canopy | gable | hip",
      "roofColor": "#5f8660",
      "awnings": [{ "side": "N|S|E|W", "color": "#ef4444", "stripeColor": "#ffffff" }],
      "rooftopDetails": ["chimney", "ac_unit", "skylight", "helipad", "antenna", "billboard", "solar", "vent"],
      "driveThrough": false
    }
  ],
  "parkingStalls": [
    { "x": 0, "z": 0, "w": 2.8, "d": 5.4, "angle": 0, "parkedCarColor": "#3b82f6" }
  ],
  "fencesAndHedges": [
    {
      "kind": "hedge | picket_fence | chainlink | brick_wall | seawall | curb_planter",
      "width": 1.0,
      "points": [[x1,z1], [x2,z2]]
    }
  ],
  "greenery": [
    {
      "kind": "leafy_tree | palm_tree | bush | bush_cluster | flower_bush | cypress",
      "x": 0, "z": 0, "radius": 2.6, "color": "#4f8630"
    }
  ],
  "props": [
    {
      "kind": "streetlamp | traffic_light | fire_hydrant | mailbox | bench | trash_bin | newspaper_box | umbrella_table | cart_corral | gas_pump | gantry_crane | shipping_container | cargo_crate | barrel_cluster | bollard | moored_boat | semi_trailer | fountain | flagpole | highway_gantry | stop_sign | playground | gazebo | solar_pole | dumpster | forklift",
      "x": 0, "z": 0, "w": 1.2, "d": 1.2, "angle": 0,
      "color": "#dc2626",
      "label": "optional short text",
      "destructible": true
    }
  ]
}
```

## Golden Rules for ZERO Dead Space & Ultra-High Polish
1. **Wall-to-wall ground coverage:** Every parcel in `skeleton.json` MUST be completely covered with base `surfaces` (lawns, plazas, asphalt lots, walkways, driveways) — ZERO raw unstyled background gaps!
2. **Driveways & Sidewalk Connections:** Every house has a driveway connecting cleanly toward its adjacent street! Every commercial building/park has walkways connecting to the street sidewalk!
3. **Neighbor-to-neighbor separation:** Suburban yards are explicitly separated by `fencesAndHedges` (hedges, white picket fences) so yards feel genuinely handcrafted, never floating in empty grass.
4. **Rich Micro-Details:** Include bushes (`bush`, `bush_cluster`, `flower_bush`), trees (`leafy_tree`, `palm_tree`), curbs/planters, fire hydrants, mailboxes, streetlamps, benches, trash bins, umbrellas, containers, crates, parked cars, etc.
5. **Respect Roads & River:** Never place solid `buildings` on top of any road centerline (`road.width / 2 + 2.5m` clearance) or inside `riverCenterline` (`riverWidth / 2 + 2m`), EXCEPT `moored_boat` (which belongs ON the river!) and overhead `highway_gantry` / `gas_canopy` / `warehouse_bay` straddling the designated drive-through lane!
6. **Non-blocky variety:** Use L-shaped / polygonal house & building footprints (`polygon` or composite wing buildings), angled corners along curved roads, circular fountains/silos/plazas, and curved paths inside parks!
