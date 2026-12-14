'use client';

import React, { useMemo, useState } from 'react';
import { BD_LOCATIONS, type LocationItem } from '../lib/locationsData';
import { useApp } from '../lib/appStore';

interface LocationSelectorProps {
  selectedLocationId: number | null;
  onSelectLocation: (locationId: number | null) => void;
}

export default function LocationSelector({ onSelectLocation }: LocationSelectorProps) {
  const { locale, t } = useApp();

  const [divisionId, setDivisionId] = useState<number | ''>('');
  const [districtId, setDistrictId] = useState<number | ''>('');
  const [level3Id, setLevel3Id] = useState<number | ''>('');
  const [level4Id, setLevel4Id] = useState<number | ''>('');
  const [level5Id, setLevel5Id] = useState<number | ''>('');

  const labelFor = (row: LocationItem) => (locale === 'bn' ? row.name_bn : row.name_en);

  const divisions = useMemo(
    () => BD_LOCATIONS.filter((l) => l.parent_id === null),
    []
  );
  const districts = useMemo(
    () => (divisionId ? BD_LOCATIONS.filter((l) => l.parent_id === divisionId) : []),
    [divisionId]
  );
  const selectedDistrict = useMemo(
    () => districts.find((d) => d.location_id === districtId) ?? null,
    [districts, districtId]
  );
  const isCityCorp = selectedDistrict?.area_type === 'city_corp';

  const level3List = useMemo(
    () => (districtId ? BD_LOCATIONS.filter((l) => l.parent_id === districtId) : []),
    [districtId]
  );
  const level4List = useMemo(
    () => (level3Id ? BD_LOCATIONS.filter((l) => l.parent_id === level3Id) : []),
    [level3Id]
  );
  const level5List = useMemo(
    () => (level4Id ? BD_LOCATIONS.filter((l) => l.parent_id === level4Id) : []),
    [level4Id]
  );

  const selectClass =
    'mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] transition-colors focus:border-[#0071E3] focus:outline-none disabled:bg-[#F5F5F7] disabled:text-[#86868B]';

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3">
      <div>
        <label className="block text-xs font-medium text-[#6E6E73]">
          {t.reportForm.division}
        </label>
        <select
          required
          value={divisionId}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setDivisionId(val);
            setDistrictId('');
            setLevel3Id('');
            setLevel4Id('');
            setLevel5Id('');
            onSelectLocation(null);
          }}
          className={selectClass}
        >
          <option value="">{t.reportForm.selectOption}</option>
          {divisions.map((d) => (
            <option key={d.location_id} value={d.location_id}>
              {labelFor(d)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#6E6E73]">
          {t.reportForm.district}
        </label>
        <select
          required
          disabled={!districts.length}
          value={districtId}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setDistrictId(val);
            setLevel3Id('');
            setLevel4Id('');
            setLevel5Id('');
            onSelectLocation(null);
          }}
          className={selectClass}
        >
          <option value="">{t.reportForm.selectOption}</option>
          {districts.map((d) => (
            <option key={d.location_id} value={d.location_id}>
              {labelFor(d)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#6E6E73]">
          {isCityCorp ? t.reportForm.thana : t.reportForm.upazila}
        </label>
        <select
          required
          disabled={!level3List.length}
          value={level3Id}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setLevel3Id(val);
            setLevel4Id('');
            setLevel5Id('');
            onSelectLocation(val ? Number(val) : null);
          }}
          className={selectClass}
        >
          <option value="">{t.reportForm.selectOption}</option>
          {level3List.map((item) => (
            <option key={item.location_id} value={item.location_id}>
              {labelFor(item)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#6E6E73]">
          {isCityCorp ? t.reportForm.ward : t.reportForm.union}
        </label>
        <select
          disabled={!level4List.length}
          value={level4Id}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setLevel4Id(val);
            setLevel5Id('');
            onSelectLocation(val ? Number(val) : level3Id ? Number(level3Id) : null);
          }}
          className={selectClass}
        >
          <option value="">{t.reportForm.selectOption}</option>
          {level4List.map((item) => (
            <option key={item.location_id} value={item.location_id}>
              {labelFor(item)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#6E6E73]">
          {isCityCorp ? t.reportForm.area : t.reportForm.village}
        </label>
        <select
          disabled={!level5List.length}
          value={level5Id}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : '';
            setLevel5Id(val);
            onSelectLocation(val ? Number(val) : level4Id ? Number(level4Id) : null);
          }}
          className={selectClass}
        >
          <option value="">{t.reportForm.selectOption}</option>
          {level5List.map((item) => (
            <option key={item.location_id} value={item.location_id}>
              {labelFor(item)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
