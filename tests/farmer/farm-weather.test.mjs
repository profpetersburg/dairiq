import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weatherSearchInput, chooseWeatherPlace } from '../../lib/farm-weather.ts';
const base = { town: 'Eldoret', county: 'Uasin Gishu', country: 'Kenya' };
const good = { name: 'Eldoret', country_code: 'KE', country: 'Kenya', admin1: 'Uasin Gishu County', latitude: 0.52036, longitude: 35.26993 };
const read = path => readFileSync(new URL('../../'+path, import.meta.url), 'utf8');
test('Kenyan weather ignores blank and unrecognised optional location', () => {
  for (const location of ['', 'Maili nne', 'Nairobi', null]) {
    const input = weatherSearchInput({ ...base, location });
    assert.equal(input.town, 'Eldoret');
    assert.equal(input.county, 'Uasin Gishu');
    assert.equal(chooseWeatherPlace([good],input),good);
  }
  assert.equal(weatherSearchInput({...base,town:'',location:'Eldoret'}),null);
  assert.equal(weatherSearchInput({...base,county:null}),null);
});
test('exact town and county must match Kenya; no unrelated global or county fallback', () => {
  const input=weatherSearchInput(base);
  const wrongCountry={...good,country_code:'UG',country:'Uganda'};
  const wrongCounty={...good,admin1:'Nairobi County'};
  const prefix={...good,name:'Eldoret West'};
  assert.equal(chooseWeatherPlace([wrongCountry,wrongCounty,prefix,good],input),good);
  assert.equal(chooseWeatherPlace([wrongCountry,wrongCounty,prefix],input),null);
  assert.equal(chooseWeatherPlace([{...good,longitude:NaN}],input),null);
});
test('non-Kenyan farms use a required town or legacy city and avoid cross-country matches', () => {
  const input=weatherSearchInput({country:'Uganda',location:'Kampala'});
  const place={name:'Kampala',country:'Uganda',latitude:0.31,longitude:32.58};
  assert.equal(input.town,'Kampala');
  assert.equal(chooseWeatherPlace([ {...place,country:'Kenya'},place],input),place);
});
test('all farmer setup/settings forms remove optional location entry, preserve legacy records, and wire weather to town/county',()=>{
  for(const p of ['app/app/farm-onboarding/page.tsx','app/app/settings/page.tsx','components/app/farm-details-editor.tsx']){
    assert.doesNotMatch(read(p),/Additional location|edit-farm-location|htmlFor="farm-location"/i);
  }
  assert.match(read('app/app/dashboard/page.tsx'), /<WeatherWidget[^>]+town=\{farm\.town\} county=\{farm\.county\}/);
  assert.match(read('components/app/farm-details-editor.tsx'), /mirrorTown\?\{location:town\.trim\(\)\}:\{\}/);
  assert.match(read('app/app/settings/page.tsx'), /location: town\.trim\(\),/);
  assert.match(read('app/app/farm-onboarding/page.tsx'), /location:submitted\.location\|\|submitted\.town/);
});
