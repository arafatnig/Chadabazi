-- bd_locations.sql
-- Hierarchical Bangladesh location dataset (English & Bangla) supporting rural & city corporation paths

INSERT INTO locations (location_id, parent_id, name_en, name_bn, level, area_type) VALUES
(1, NULL, 'Dhaka', 'ঢাকা', 'division', 'rural'),
(2, NULL, 'Chattogram', 'চট্টগ্রাম', 'division', 'rural'),
(3, NULL, 'Rajshahi', 'রাজশাহী', 'division', 'rural'),
(4, NULL, 'Khulna', 'খুলনা', 'division', 'rural'),
(5, NULL, 'Sylhet', 'সিলেট', 'division', 'rural'),

(10, 1, 'Dhaka', 'ঢাকা', 'district', 'city_corp'),
(11, 1, 'Gazipur', 'গাজীপুর', 'district', 'rural'),
(12, 2, 'Chattogram', 'চট্টগ্রাম', 'district', 'city_corp'),
(13, 3, 'Rajshahi', 'রাজশাহী', 'district', 'rural'),

(100, 10, 'Uttara West Thana', 'উত্তরা পশ্চিম থানা', 'thana', 'city_corp'),
(101, 10, 'Uttara East Thana', 'উত্তরা পূর্ব থানা', 'thana', 'city_corp'),
(102, 10, 'Mirpur Model Thana', 'মিরপুর মডেল থানা', 'thana', 'city_corp'),
(103, 10, 'Dhanmondi Thana', 'ধানমন্ডি থানা', 'thana', 'city_corp'),

(1000, 100, 'Ward 01 (DNCC)', 'ওয়ার্ড ০১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1001, 100, 'Ward 51 (DNCC)', 'ওয়ার্ড ৫১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1002, 102, 'Ward 11 (DNCC)', 'ওয়ার্ড ১১ (ডিএনসিসি)', 'ward', 'city_corp'),
(1003, 103, 'Ward 15 (DSCC)', 'ওয়ার্ড ১৫ (ডিএসসিসি)', 'ward', 'city_corp'),

(10000, 1000, 'Sector 7', 'সেক্টর ৭', 'area', 'city_corp'),
(10001, 1000, 'Sector 10', 'সেক্টর ১০', 'area', 'city_corp'),
(10002, 1001, 'Sector 11', 'সেক্টর ১১', 'area', 'city_corp'),
(10003, 1001, 'Sector 13', 'সেক্টর ১৩', 'area', 'city_corp'),
(10004, 1002, 'Mirpur 10 Roundabout', 'মিরপুর ১০ গোলচত্বর', 'area', 'city_corp'),
(10005, 1003, 'Satmasjid Road', 'সাতমসজিদ রোড', 'area', 'city_corp'),

(200, 11, 'Sreepur', 'শ্রীপুর', 'upazila', 'rural'),
(201, 11, 'Gazipur Sadar', 'গাজীপুর সদর', 'upazila', 'rural'),

(2000, 200, 'Maona Union', 'মাওনা ইউনিয়ন', 'union', 'rural'),
(2001, 200, 'Telihati Union', 'তেলিহাটি ইউনিয়ন', 'union', 'rural'),

(20000, 2000, 'Maona Chowrasta', 'মাওনা চৌরাস্তা', 'village', 'rural'),
(20001, 2000, 'Barapa', 'বড়পা', 'village', 'rural'),
(20002, 2001, 'Mulaid', 'মুলাইদ', 'village', 'rural'),

(300, 12, 'Kotwali Thana', 'কোতোয়ালী থানা', 'thana', 'city_corp'),
(3000, 300, 'Ward 32 (CCC)', 'ওয়ার্ড ৩২ (চসিক)', 'ward', 'city_corp'),
(30000, 3000, 'Anderkilla', 'আন্দরকিল্লা', 'area', 'city_corp')
ON CONFLICT (location_id) DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('locations', 'location_id'),
  COALESCE((SELECT MAX(location_id) FROM locations), 1)
);
