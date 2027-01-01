import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterFeatureNavigation } from '../../lib/feature-navigation.ts';

const groups = [
 {labelKey:'overview',items:[{href:'/app/dashboard'},{href:'/app/ai'}]},
 {labelKey:'insurance',items:[{href:'/app/insurance'},{href:'/app/insurance/policies'}]},
 {labelKey:'admin',items:[{href:'/app/platform/insurance'},{href:'/app/platform/insurance/logs'}]},
];
const paths = (flags) => filterFeatureNavigation(groups, flags).flatMap(group=>group.items.map(item=>item.href));
test('disabled and restricted insurance hide customer navigation but preserve administration',()=>{
 const hidden=filterFeatureNavigation(groups,{aiAvailable:true,insuranceAvailable:false});
 assert.deepEqual(hidden.map(group=>group.labelKey),['overview','admin']);
 assert.deepEqual(paths({aiAvailable:true,insuranceAvailable:false}),['/app/dashboard','/app/ai','/app/platform/insurance','/app/platform/insurance/logs']);
});
test('re-enabling restores insurance independently of AI; original navigation is unchanged',()=>{
 assert.deepEqual(paths({aiAvailable:false,insuranceAvailable:true}),['/app/dashboard','/app/insurance','/app/insurance/policies','/app/platform/insurance','/app/platform/insurance/logs']);
 assert.equal(paths({aiAvailable:true,insuranceAvailable:true}).length,6);
 assert.equal(groups[1].items.length,2);
});
test('unconfirmed switches are hidden across desktop/mobile navigation, search and tour',()=>{
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
 const shell=read('app/app/app-shell.tsx');
 assert.match(shell,/useFeatureAvailability\('insurance', true\)/);
 assert.match(shell,/filterFeatureNavigation\(/);
 assert.match(shell,/<CommandPalette groups=\{visibleGroups\}/);
 assert.match(shell,/<GuidedTour groups=\{visibleGroups\}/);
 assert.match(read('components/app/command-palette.tsx'),/groups\.map/);
 assert.match(read('components/app/guided-tour.tsx'),/groups\.flatMap/);
 const insurance=read('app/app/insurance/page.tsx');
 assert.match(insurance,/useFeatureAvailability\('insurance', true\)/);
 assert.match(insurance,/if \(!newApplicationsAvailable\) return;/);
 assert.match(insurance,/\.from\('insurance_applications'\)/);
 const hook=read('lib/feature-availability.ts');
 assert.match(hook,/useState\(!requireConfirmed\)/);
 assert.match(hook,/if \(error\) \{ if \(requireConfirmed\) setAvailable\(false\)/);
 assert.match(hook,/data\?\.availability === 'enabled'/);
});
