export interface LocationItem {
  location_id: number;
  parent_id: number | null;
  name_en: string;
  name_bn: string;
  level: 'division' | 'district' | 'upazila' | 'union' | 'village' | 'thana' | 'ward' | 'area';
  area_type: 'rural' | 'city_corp';
}

export const BD_LOCATIONS: LocationItem[] = [
  // Divisions
  { location_id: 1, parent_id: null, name_en: 'Dhaka', name_bn: 'ঢাকা', level: 'division', area_type: 'rural' },
  { location_id: 2, parent_id: null, name_en: 'Chattogram', name_bn: 'চট্টগ্রাম', level: 'division', area_type: 'rural' },
  { location_id: 3, parent_id: null, name_en: 'Rajshahi', name_bn: 'রাজশাহী', level: 'division', area_type: 'rural' },
  { location_id: 4, parent_id: null, name_en: 'Khulna', name_bn: 'খুলনা', level: 'division', area_type: 'rural' },
  { location_id: 5, parent_id: null, name_en: 'Sylhet', name_bn: 'সিলেট', level: 'division', area_type: 'rural' },

  // Districts
  { location_id: 10, parent_id: 1, name_en: 'Dhaka (City Corp)', name_bn: 'ঢাকা (সিটি কর্পোরেশন)', level: 'district', area_type: 'city_corp' },
  { location_id: 11, parent_id: 1, name_en: 'Gazipur', name_bn: 'গাজীপুর', level: 'district', area_type: 'rural' },
  { location_id: 12, parent_id: 2, name_en: 'Chattogram (City Corp)', name_bn: 'চট্টগ্রাম (সিটি কর্পোরেশন)', level: 'district', area_type: 'city_corp' },
  { location_id: 13, parent_id: 3, name_en: 'Rajshahi', name_bn: 'রাজশাহী', level: 'district', area_type: 'rural' },
  { location_id: 14, parent_id: 4, name_en: 'Khulna', name_bn: 'খুলনা', level: 'district', area_type: 'rural' },
  { location_id: 15, parent_id: 5, name_en: 'Sylhet', name_bn: 'সিলেট', level: 'district', area_type: 'rural' },

  // Dhaka City Corp: Thanas
  { location_id: 100, parent_id: 10, name_en: 'Uttara West Thana', name_bn: 'উত্তরা পশ্চিম থানা', level: 'thana', area_type: 'city_corp' },
  { location_id: 101, parent_id: 10, name_en: 'Uttara East Thana', name_bn: 'উত্তরা পূর্ব থানা', level: 'thana', area_type: 'city_corp' },
  { location_id: 102, parent_id: 10, name_en: 'Mirpur Model Thana', name_bn: 'মিরপুর মডেল থানা', level: 'thana', area_type: 'city_corp' },
  { location_id: 103, parent_id: 10, name_en: 'Dhanmondi Thana', name_bn: 'ধানমন্ডি থানা', level: 'thana', area_type: 'city_corp' },

  // Dhaka City Corp: Wards
  { location_id: 1000, parent_id: 100, name_en: 'Ward 01 (DNCC)', name_bn: 'ওয়ার্ড ০১ (ডিএনসিসি)', level: 'ward', area_type: 'city_corp' },
  { location_id: 1001, parent_id: 100, name_en: 'Ward 51 (DNCC)', name_bn: 'ওয়ার্ড ৫১ (ডিএনসিসি)', level: 'ward', area_type: 'city_corp' },
  { location_id: 1002, parent_id: 102, name_en: 'Ward 11 (DNCC)', name_bn: 'ওয়ার্ড ১১ (ডিএনসিসি)', level: 'ward', area_type: 'city_corp' },
  { location_id: 1003, parent_id: 103, name_en: 'Ward 15 (DSCC)', name_bn: 'ওয়ার্ড ১৫ (ডিএসসিসি)', level: 'ward', area_type: 'city_corp' },

  // Dhaka City Corp: Areas
  { location_id: 10000, parent_id: 1000, name_en: 'Sector 7', name_bn: 'সেক্টর ৭', level: 'area', area_type: 'city_corp' },
  { location_id: 10001, parent_id: 1000, name_en: 'Sector 10', name_bn: 'সেক্টর ১০', level: 'area', area_type: 'city_corp' },
  { location_id: 10002, parent_id: 1001, name_en: 'Sector 11', name_bn: 'সেক্টর ১১', level: 'area', area_type: 'city_corp' },
  { location_id: 10003, parent_id: 1001, name_en: 'Sector 13', name_bn: 'সেক্টর ১৩', level: 'area', area_type: 'city_corp' },
  { location_id: 10004, parent_id: 1002, name_en: 'Mirpur 10 Roundabout', name_bn: 'মিরপুর ১০ গোলচত্বর', level: 'area', area_type: 'city_corp' },
  { location_id: 10005, parent_id: 1003, name_en: 'Satmasjid Road', name_bn: 'সাতমসজিদ রোড', level: 'area', area_type: 'city_corp' },

  // Gazipur Rural Path: Upazilas -> Unions -> Villages
  { location_id: 200, parent_id: 11, name_en: 'Sreepur', name_bn: 'শ্রীপুর', level: 'upazila', area_type: 'rural' },
  { location_id: 201, parent_id: 11, name_en: 'Gazipur Sadar', name_bn: 'গাজীপুর সদর', level: 'upazila', area_type: 'rural' },
  { location_id: 2000, parent_id: 200, name_en: 'Maona Union', name_bn: 'মাওনা ইউনিয়ন', level: 'union', area_type: 'rural' },
  { location_id: 2001, parent_id: 200, name_en: 'Telihati Union', name_bn: 'তেলিহাটি ইউনিয়ন', level: 'union', area_type: 'rural' },
  { location_id: 20000, parent_id: 2000, name_en: 'Maona Chowrasta', name_bn: 'মাওনা চৌরাস্তা', level: 'village', area_type: 'rural' },
  { location_id: 20001, parent_id: 2000, name_en: 'Barapa', name_bn: 'বড়পা', level: 'village', area_type: 'rural' },
  { location_id: 20002, parent_id: 2001, name_en: 'Mulaid', name_bn: 'মুলাইদ', level: 'village', area_type: 'rural' },

  // Chattogram City Corp
  { location_id: 300, parent_id: 12, name_en: 'Kotwali Thana', name_bn: 'কোতোয়ালী থানা', level: 'thana', area_type: 'city_corp' },
  { location_id: 3000, parent_id: 300, name_en: 'Ward 32 (CCC)', name_bn: 'ওয়ার্ড ৩২ (চসিক)', level: 'ward', area_type: 'city_corp' },
  { location_id: 30000, parent_id: 3000, name_en: 'Anderkilla', name_bn: 'আন্দরকিল্লা', level: 'area', area_type: 'city_corp' },
];

export function formatLocationPath(locationId: number, locale: 'en' | 'bn'): string {
  const byId = new Map(BD_LOCATIONS.map((l) => [l.location_id, l]));
  const parts: string[] = [];
  let current = byId.get(locationId);
  while (current) {
    parts.unshift(locale === 'bn' ? current.name_bn : current.name_en);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return parts.join(', ');
}
