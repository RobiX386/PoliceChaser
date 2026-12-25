/**
 * Generates handcrafted architectural infill for the 11 freed perimeter corridors
 * created by removing dead-end stub roads that previously ran underneath the Perimeter Highway.
 * Each district receives matching houses, pools, plazas, midrise towers, boutiques, or port containers.
 */

export function buildHighwayPerimeterInfill() {
  const suburbs = {
    surfaces: [
      // 1. Freed sub_oak_lane north corridor: x in [-156..-136], z in [-236..-204]
      { id: 'infill_sub_n_lawn', kind: 'lawn', x: -146, z: -220, w: 22, d: 34, color: '#61903d' },
      { id: 'infill_sub_n_drive', kind: 'driveway', x: -146, z: -206, w: 5.5, d: 8, color: '#bfb9a7' },
      { id: 'infill_sub_n_pool', kind: 'pool_water', x: -146, z: -231, w: 8.5, d: 4.5, color: '#2fb8eb' },
      // 2. Freed sub_palm_terrace west corridor: x in [-236..-204], z in [-56..-24]
      { id: 'infill_sub_w_lawn', kind: 'lawn', x: -220, z: -40, w: 32, d: 32, color: '#61903d' },
      { id: 'infill_sub_w_drive', kind: 'driveway', x: -207, z: -38, w: 7, d: 5, color: '#bfb9a7' },
      { id: 'infill_sub_w_pool', kind: 'pool_water', x: -229, z: -48, w: 7.5, d: 4.5, color: '#2fb8eb' },
    ],
    buildings: [
      // Cedar Ridge Estate Villa (fills former north Oakwood stub cleanly!)
      {
        id: 'infill_sub_house_n1',
        name: 'Cedar Ridge Estate Villa',
        kind: 'villa',
        x: -146,
        z: -217,
        w: 14,
        d: 11,
        floors: 2,
        color: '#f2e8d5',
        roofStyle: 'green_shingle',
        roofColor: '#5f8660',
        rooftopDetails: ['chimney'],
      },
      // Palm Cul-de-Sac Cottage (fills former west Palm Terrace stub!)
      {
        id: 'infill_sub_house_w1',
        name: 'Sunset Cove Cottage',
        kind: 'house',
        x: -220,
        z: -36,
        w: 14,
        d: 10.5,
        floors: 1,
        color: '#f5e2cc',
        roofStyle: 'terracotta',
        roofColor: '#b5654d',
        rooftopDetails: ['chimney'],
      },
    ],
    fencesAndHedges: [
      { kind: 'hedge', width: 0.8, points: [[-155, -236], [-137, -236]] },
      { kind: 'picket_fence', width: 0.45, points: [[-155, -236], [-155, -210]] },
      { kind: 'picket_fence', width: 0.45, points: [[-137, -236], [-137, -210]] },
      { kind: 'hedge', width: 0.85, points: [[-235, -55], [-235, -25]] },
      { kind: 'picket_fence', width: 0.45, points: [[-235, -55], [-210, -55]] },
    ],
    greenery: [
      { kind: 'leafy_tree', x: -153, z: -226, radius: 2.8, color: '#4d8230' },
      { kind: 'leafy_tree', x: -139, z: -227, radius: 2.6, color: '#588c34' },
      { kind: 'bush', x: -152, z: -209, radius: 1.1, color: '#3f7324' },
      { kind: 'flower_bush', x: -140, z: -209, radius: 1.0, color: '#ec4899' },
      { kind: 'leafy_tree', x: -231, z: -31, radius: 2.9, color: '#4c7e2c' },
      { kind: 'palm_tree', x: -212, z: -50, radius: 2.4, color: '#569435' },
      { kind: 'bush_cluster', x: -228, z: -42, radius: 1.2, color: '#3b6e24' },
      { kind: 'flower_bush', x: -211, z: -29, radius: 1.0, color: '#f472b6' },
    ],
    props: [
      { kind: 'mailbox', x: -141, z: -203.5, w: 0.6, d: 0.6, color: '#1e3a8a', destructible: true },
      { kind: 'mailbox', x: -204, z: -41, w: 0.6, d: 0.6, color: '#dc2626', destructible: true },
    ],
  };

  const downtown = {
    surfaces: [
      // 3. Freed dt_north_ave north corridor: x in [84..108], z in [-236..-188] -> Police Memorial Plaza
      { id: 'infill_dt_n_plaza', kind: 'concrete_plaza', x: 96, z: -212, w: 24, d: 48, color: '#d4cec0' },
      // 4. Freed dt_east_spine north corridor: x in [178..198], z in [-236..-188] -> Hotel West Wing
      { id: 'infill_dt_ne_plaza', kind: 'concrete_plaza', x: 188, z: -212, w: 20, d: 48, color: '#cbc4b3' },
      // 5. Freed dt_precinct_st east corridor: x in [200..236], z in [-186..-166] -> East Boutique Office
      { id: 'infill_dt_e_plaza', kind: 'concrete_plaza', x: 218, z: -176, w: 36, d: 20, color: '#cfc8b6' },
    ],
    buildings: [
      {
        id: 'infill_dt_civic_tower',
        name: 'Bayview Civic Annex',
        kind: 'office_stepped',
        x: 96,
        z: -222,
        w: 17,
        d: 18,
        floors: 6,
        color: '#d8dee6',
        roofStyle: 'flat',
        roofColor: '#64748b',
        rooftopDetails: ['ac_unit'],
      },
      {
        id: 'infill_dt_hotel_wing',
        name: 'Grand Hotel West Wing',
        kind: 'hotel',
        x: 188,
        z: -214,
        w: 15,
        d: 26,
        floors: 5,
        color: '#e5ddd0',
        roofStyle: 'flat',
        roofColor: '#737c86',
        rooftopDetails: ['ac_unit'],
      },
      {
        id: 'infill_dt_east_office',
        name: 'Harborview Terrace Offices',
        kind: 'office_stepped',
        x: 218,
        z: -176,
        w: 24,
        d: 13,
        floors: 4,
        color: '#d4dce4',
        roofStyle: 'flat',
        roofColor: '#66717e',
        awnings: [{ side: 'W', color: '#0284c7' }],
        rooftopDetails: ['ac_unit'],
      },
    ],
    fencesAndHedges: [
      { kind: 'hedge', width: 0.8, points: [[86, -193], [92, -193]] },
      { kind: 'hedge', width: 0.8, points: [[100, -193], [106, -193]] },
    ],
    greenery: [
      { kind: 'palm_tree', x: 88, z: -200, radius: 2.3, color: '#4d8b31' },
      { kind: 'palm_tree', x: 104, z: -200, radius: 2.3, color: '#4d8b31' },
      { kind: 'leafy_tree', x: 184, z: -195, radius: 2.4, color: '#4f8230' },
      { kind: 'palm_tree', x: 204, z: -183, radius: 2.2, color: '#4d8b31' },
      { kind: 'palm_tree', x: 204, z: -169, radius: 2.2, color: '#4d8b31' },
    ],
    props: [
      { kind: 'fountain', x: 96, z: -200, w: 5.2, d: 5.2, color: '#38bdf8', destructible: false },
      { kind: 'bench', x: 90, z: -197, w: 1.8, d: 0.7, angle: 0, color: '#92400e', destructible: true },
      { kind: 'bench', x: 102, z: -197, w: 1.8, d: 0.7, angle: 0, color: '#92400e', destructible: true },
      { kind: 'umbrella_table', x: 203, z: -176, w: 2.2, d: 2.2, color: '#f59e0b', destructible: true },
    ],
  };

  const commercial = {
    surfaces: [
      // 6. Freed mid_cross_north east stub: x in [200..236], z in [10..34]
      { id: 'infill_com_e1_plaza', kind: 'concrete_plaza', x: 218, z: 22, w: 36, d: 24, color: '#d5cebe' },
      // 7. Freed mid_mall_blvd east stub: x in [200..236], z in [92..112]
      { id: 'infill_com_e2_plaza', kind: 'concrete_plaza', x: 218, z: 102, w: 36, d: 20, color: '#d0c9b8' },
      // 8. Freed mid_south_st east stub: x in [200..236], z in [182..202]
      { id: 'infill_com_e3_plaza', kind: 'concrete_plaza', x: 218, z: 192, w: 36, d: 20, color: '#d6cfb9' },
      // 9. Freed dt_east_spine south stub: x in [178..198], z in [204..236]
      { id: 'infill_com_se_plaza', kind: 'concrete_plaza', x: 188, z: 220, w: 20, d: 32, color: '#cfc8b6' },
      // 10. Freed central_spine south stub: x in [-26..-2], z in [204..236]
      { id: 'infill_com_sw_lawn', kind: 'lawn', x: -14, z: 220, w: 24, d: 32, color: '#61903d' },
    ],
    buildings: [
      {
        id: 'infill_com_sunset_strip',
        name: 'Sunset Corner Shops',
        kind: 'strip_mall',
        x: 219,
        z: 22,
        w: 24,
        d: 14,
        floors: 2,
        color: '#ebd9c0',
        roofStyle: 'flat',
        roofColor: '#7c766d',
        awnings: [{ side: 'W', color: '#ef4444' }],
        rooftopDetails: ['ac_unit'],
      },
      {
        id: 'infill_com_arcade_annex',
        name: 'Palm Arcade & Cinema Annex',
        kind: 'shop',
        x: 219,
        z: 102,
        w: 24,
        d: 13,
        floors: 2,
        color: '#dde2ea',
        roofStyle: 'flat',
        roofColor: '#6b7280',
        awnings: [{ side: 'W', color: '#8b5cf6' }],
        rooftopDetails: ['ac_unit'],
      },
      {
        id: 'infill_com_bayside_cafe',
        name: 'Bayside Espresso House',
        kind: 'cafe',
        x: 220,
        z: 192,
        w: 22,
        d: 12,
        floors: 2,
        color: '#f2e4cf',
        roofStyle: 'terracotta',
        roofColor: '#b5654d',
        awnings: [{ side: 'W', color: '#10b981' }],
      },
      {
        id: 'infill_com_se_pavilion',
        name: 'Southside Corner Market',
        kind: 'shop',
        x: 188,
        z: 220,
        w: 14,
        d: 18,
        floors: 2,
        color: '#e8dcc8',
        roofStyle: 'flat',
        roofColor: '#767a80',
        awnings: [{ side: 'N', color: '#f97316' }],
      },
      {
        id: 'infill_com_canal_kiosk',
        name: 'Canalfront Auto Detailing',
        kind: 'shop',
        x: -13,
        z: 222,
        w: 13,
        d: 14,
        floors: 1,
        color: '#e5e7eb',
        roofStyle: 'flat',
        roofColor: '#475569',
        awnings: [{ side: 'N', color: '#0ea5e9' }],
      },
    ],
    fencesAndHedges: [
      { kind: 'hedge', width: 0.85, points: [[-23, 234], [-4, 234]] },
    ],
    greenery: [
      { kind: 'palm_tree', x: 204, z: 13, radius: 2.3, color: '#4d8b31' },
      { kind: 'palm_tree', x: 204, z: 31, radius: 2.3, color: '#4d8b31' },
      { kind: 'palm_tree', x: 204, z: 95, radius: 2.2, color: '#4d8b31' },
      { kind: 'palm_tree', x: 204, z: 109, radius: 2.2, color: '#4d8b31' },
      { kind: 'leafy_tree', x: -21, z: 210, radius: 2.6, color: '#508230' },
      { kind: 'leafy_tree', x: -5, z: 210, radius: 2.5, color: '#588c34' },
      { kind: 'bush', x: 184, z: 208, radius: 1.0, color: '#467a29' },
      { kind: 'flower_bush', x: 192, z: 208, radius: 1.0, color: '#ec4899' },
    ],
    props: [
      { kind: 'umbrella_table', x: 204, z: 188, w: 2.2, d: 2.2, color: '#10b981', destructible: true },
      { kind: 'umbrella_table', x: 204, z: 196, w: 2.2, d: 2.2, color: '#f59e0b', destructible: true },
    ],
  };

  const industrial = {
    surfaces: [
      // 11. Freed port_quay_road south stub: x in [-114..-82], z in [210..236]
      { id: 'infill_port_s_apron', kind: 'dock_apron', x: -98, z: 223, w: 30, d: 26, color: '#848b91' },
    ],
    buildings: [
      {
        id: 'infill_port_harbor_office',
        name: 'South Quay Customs Office',
        kind: 'warehouse_bay',
        x: -96,
        z: 225,
        w: 14,
        d: 11,
        floors: 2,
        color: '#94a3b8',
        roofStyle: 'flat',
        roofColor: '#475569',
        rooftopDetails: ['ac_unit'],
      },
    ],
    fencesAndHedges: [
      { kind: 'chainlink', width: 0.4, points: [[-111, 235], [-85, 235]] },
    ],
    greenery: [],
    props: [
      { kind: 'shipping_container', x: -108, z: 223, w: 3.0, d: 9.2, angle: 0, color: '#dc2626', destructible: false },
      { kind: 'shipping_container', x: -104, z: 223, w: 3.0, d: 9.2, angle: 0, color: '#2563eb', destructible: false },
      { kind: 'crate', x: -90, z: 216, w: 1.4, d: 1.4, color: '#b45309', destructible: true },
      { kind: 'barrel', x: -87, z: 217, w: 0.8, d: 0.8, color: '#ea580c', destructible: true },
    ],
  };

  return { suburbs, downtown, commercial, industrial };
}
