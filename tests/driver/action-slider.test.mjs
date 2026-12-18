import test from 'node:test';
import assert from 'node:assert/strict';
import {slideConfirmed} from '../../components/driver/journey.ts';
test('slide requires 85 percent of the available track, not a tap',()=>{
 assert.equal(slideConfirmed(0,200),false);
 assert.equal(slideConfirmed(169,200),false);
 assert.equal(slideConfirmed(170,200),true);
 assert.equal(slideConfirmed(250,200),true);
 assert.equal(slideConfirmed(0,0),false);
});
