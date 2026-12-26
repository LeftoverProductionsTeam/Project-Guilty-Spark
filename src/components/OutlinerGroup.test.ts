import { expect, it } from 'vitest';
import { modelLabels, outlinerFilter } from './OutlinerGroup';

it('finds both placements by the linked filename while retaining the original object name', () => {
  const label = modelLabels([{id:'small',name:'landing_pad reduced.obj'}]);
  const rows = [
    {name:'landing_pad.glb',assetId:'small'},
    {name:'landing_pad reduced.obj',assetId:'small'},
    {name:'landing_pad.glb',assetId:'original'},
  ];
  const find = (query:string) => rows.filter(row=>outlinerFilter(query)('Workshop mesh',label(row)));
  expect(find('landing_pad reduced.obj')).toEqual(rows.slice(0,2));
  expect(find(' .GLB  WORKSHOP reduced ')).toEqual([rows[0]]);
  expect(find('  ')).toEqual(rows);
  expect(label(rows[1])).toBe(rows[1].name);
  expect(label(rows[2])).toBe(rows[2].name);
  expect(label({name:'Start'})).toBe('Start');
});
